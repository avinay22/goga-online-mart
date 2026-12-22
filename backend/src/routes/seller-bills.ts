import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { adminGuard } from '../middleware/admin.js';
import { HttpError } from '../errors.js';
import { auditedChange, page } from './admin-reviews.js';
import { generateSellerBills, reconcileSellerBills } from '../services/seller-bills.js';
import { recordSellerPayment } from '../services/financial-ledger.js';

const money = z.string().regex(/^[1-9]\d*$/);
// What the bank or UPI app shows after the transfer.
export const payBody = z.object({ expectedNet: money, reference: z.string().trim().regex(/^[A-Za-z0-9/_-]{6,40}$/) }).strict();
export const failBody = z.object({ reason: z.string().trim().min(5).max(250) }).strict();
const billParams = z.object({ id: z.string().uuid() });

export const billsQuery = page.extend({ status: z.enum(['ready', 'paid', 'failed', 'cancelled']).optional() });

export function registerSellerBills(app: FastifyInstance, pool: Pool, pepper: string, clock: () => number) {
  const read = { preHandler: adminGuard(pool, pepper, clock, ['finance']) };
  const write = { preHandler: adminGuard(pool, pepper, clock, ['finance'], true) };
  app.get('/admin/seller-bills', read, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const { limit, offset, status } = billsQuery.parse(req.query);
    const now = new Date(clock());
    const rows = (await pool.query(
      `SELECT p.id,p.owner_user_id AS "sellerId",
         (SELECT string_agg(sh.name,', ' ORDER BY sh.name) FROM shops sh WHERE sh.seller_user_id=p.owner_user_id) AS "shops",
         p.cutoff_at AS cutoff,p.due_at AS due,p.gross_paise::text AS gross,p.deductions_paise::text AS deductions,
         p.net_paise::text AS net,p.status,p.utr_ref AS reference,p.paid_at AS "paidAt",p.failure_reason AS "failureReason",
         (SELECT count(*)::int FROM payout_lines l WHERE l.payout_id=p.id) AS lines,
         EXISTS (SELECT 1 FROM payout_accounts a WHERE a.owner_user_id=p.owner_user_id AND a.is_active
           AND a.verified_at IS NOT NULL AND NOT a.demo_driver AND NOT a.demo_failed AND NOT a.driver_manual) AS "destinationVerified",
         (p.status IN ('ready','failed') AND p.due_at < $3) AS overdue
       FROM payouts p WHERE p.kind='seller' AND ($4::text IS NULL OR p.status::text=$4)
       ORDER BY (p.status IN ('ready','failed') AND p.due_at < $3) DESC,p.due_at,p.id LIMIT $1 OFFSET $2`,
      [limit, offset, now, status ?? null])).rows;
    return { now: now.toISOString(), bills: rows };
  });
  app.get('/admin/seller-bills/reconciliation', read, async (_req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    return reconcileSellerBills(pool, new Date(clock()));
  });
  // Creates the bills for the latest closed cut-off. Safe to repeat: each seller is billed once.
  app.post('/admin/seller-bills/run', write, async (req) => {
    const result = await generateSellerBills(pool, new Date(clock()));
    await pool.query(
      'INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,after_data) VALUES($1,$2,$3,$4,$5)',
      [req.auth!.userId, 'seller_bill_run', result.cutoff.toISOString(), 'admin.seller_bills.run',
        { created: result.bills.length, failed: result.failed }]);
    return { cutoff: result.cutoff.toISOString(), due: result.due.toISOString(), created: result.bills.length, failed: result.failed };
  });
  // Finance records a payment only after paying through the bank. Amount, statement and destination
  // are re-checked under a lock, so two clicks or a changed statement can never pay twice.
  app.post('/admin/seller-bills/:id/pay', write, async (req) => {
    const { id } = billParams.parse(req.params);
    const actor = req.auth!.userId;
    const body = payBody.parse(req.body);
    return auditedChange(pool, actor, 'payout', id, 'admin.seller_bill.pay', async (c) => {
      const bill = (await c.query("SELECT * FROM payouts WHERE id=$1 AND kind='seller' AND NOT simulated FOR UPDATE", [id])).rows[0];
      if (!bill) throw new HttpError(404, 'Bill not found');
      if (bill.status === 'paid') {
        if (bill.utr_ref === body.reference) return { status: 'paid', net: bill.net_paise, reference: bill.utr_ref, repeated: true };
        throw new HttpError(409, 'This bill is already paid with a different reference.');
      }
      if (!['ready', 'failed'].includes(bill.status)) throw new HttpError(409, 'This bill cannot be paid.');
      const lines = (await c.query(
        `SELECT coalesce(sum(l.amount_paise),0)::text AS total,
           coalesce(sum(l.amount_paise) FILTER (WHERE l.amount_paise>0),0)::text AS gross,
           (-coalesce(sum(l.amount_paise) FILTER (WHERE l.amount_paise<0),0))::text AS deductions,
           coalesce(bool_or(CASE
             WHEN l.ref_type='shop_order' THEN l.amount_paise<=0 OR sh.seller_user_id IS DISTINCT FROM $2::uuid
               OR (SELECT coalesce(sum(greatest(x.amount_paise,0)),0) FROM payout_lines x
                   JOIN payouts xp ON xp.id=x.payout_id AND xp.kind='seller'
                   WHERE x.ref_type='shop_order' AND x.ref_id=l.ref_id)>coalesce(s.recovery_seller_payable_paise,s.seller_payable_paise)
             WHEN l.ref_type='refund_adjustment' THEN rsh.seller_user_id IS DISTINCT FROM $2::uuid
               OR r.status IS DISTINCT FROM 'completed'::refund_status OR r.bearer IS DISTINCT FROM 'seller'::cost_bearer
               OR l.amount_paise<>-coalesce(r.seller_charge_paise,r.amount_paise) OR rs.order_id<>r.order_id
               OR (r.order_item_id IS NOT NULL AND r.shop_order_id IS NOT NULL AND ri.shop_order_id<>r.shop_order_id)
             ELSE true END),false) AS invalid
         FROM payout_lines l
         LEFT JOIN shop_orders s ON l.ref_type='shop_order' AND s.id=l.ref_id
         LEFT JOIN shops sh ON sh.id=s.shop_id
         LEFT JOIN refunds r ON l.ref_type='refund_adjustment' AND r.id=l.ref_id
         LEFT JOIN order_items ri ON ri.id=r.order_item_id
         LEFT JOIN shop_orders rs ON rs.id=coalesce(ri.shop_order_id,r.shop_order_id)
         LEFT JOIN shops rsh ON rsh.id=rs.shop_id
         WHERE l.payout_id=$1`, [id,bill.owner_user_id])).rows[0];
      if (body.expectedNet !== bill.net_paise || lines.total !== bill.net_paise ||
        lines.gross !== bill.gross_paise || lines.deductions !== bill.deductions_paise || lines.invalid)
        throw new HttpError(409, 'Amount or statement changed. Refresh and review before paying.');
      const account = (await c.query(
        `SELECT id FROM payout_accounts WHERE owner_user_id=$1 AND is_active AND verified_at IS NOT NULL
           AND NOT demo_driver AND NOT demo_failed AND NOT driver_manual ORDER BY verified_at DESC LIMIT 1 FOR UPDATE`, [bill.owner_user_id])).rows[0];
      if (!account) throw new HttpError(409, "Verify the seller's payout account first.");
      try {
        await c.query(
          `UPDATE payouts SET status='paid',utr_ref=$2,paid_by=$3,paid_at=$4,payout_account_id=$5,failure_reason=NULL WHERE id=$1`,
          [id, body.reference, actor, new Date(clock()), account.id]);
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'This reference is already recorded on another bill.');
        throw e;
      }
      await recordSellerPayment(c,id,bill.owner_user_id,bill.net_paise,actor);
      return { status: 'paid', net: bill.net_paise, reference: body.reference, repeated: false };
    });
  });
  // The bank rejected or could not complete the transfer. The bill stays due and can be paid again.
  app.post('/admin/seller-bills/:id/fail', write, async (req) => {
    const { id } = billParams.parse(req.params);
    const body = failBody.parse(req.body);
    return auditedChange(pool, req.auth!.userId, 'payout', id, 'admin.seller_bill.fail', async (c) => {
      const bill = (await c.query("SELECT status,net_paise FROM payouts WHERE id=$1 AND kind='seller' AND NOT simulated FOR UPDATE", [id])).rows[0];
      if (!bill) throw new HttpError(404, 'Bill not found');
      if (bill.status !== 'ready') throw new HttpError(409, 'Only an unpaid bill can be marked failed.');
      await c.query("UPDATE payouts SET status='failed',failure_reason=$2 WHERE id=$1", [id, body.reason]);
      return { status: 'failed', net: bill.net_paise, reason: body.reason };
    });
  });
}
