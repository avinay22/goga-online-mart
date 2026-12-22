import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { createRequireRole } from '../middleware/auth.js';
import { page } from './admin-reviews.js';
import { sellerNextBill } from '../services/seller-bills.js';

// Read-only statements for the owner of a shop. Customers' names and addresses are never included.
export function registerSellerStatements(app: FastifyInstance, pool: Pool, pepper: string, clock: () => number) {
  const owner = { preHandler: createRequireRole(pool, pepper, ['customer'], clock) };
  const idParams = z.object({ id: z.string().uuid() });
  const state = `CASE WHEN p.status='paid' THEN 'paid' WHEN p.status='cancelled' THEN 'cancelled' ELSE 'due' END`;
  app.get('/seller/bills', owner, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const { limit, offset } = page.parse(req.query);
    const now = new Date(clock());
    return { bills: (await pool.query(
      `SELECT p.id,p.cutoff_at AS cutoff,p.due_at AS due,p.gross_paise::text AS gross,p.deductions_paise::text AS deductions,
         p.net_paise::text AS net,${state} AS state,p.utr_ref AS reference,p.paid_at AS "paidAt",
         (p.status IN ('ready','failed') AND p.due_at < $4) AS overdue
       FROM payouts p WHERE p.kind='seller' AND p.owner_user_id=$1 ORDER BY p.cutoff_at DESC,p.id LIMIT $2 OFFSET $3`,
      [req.auth!.userId, limit, offset, now])).rows };
  });
  // What the next bill will contain, with the same rules that create it.
  app.get('/seller/bills/next', owner, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    return sellerNextBill(pool, req.auth!.userId, new Date(clock()));
  });
  app.get('/seller/bills/:id', owner, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const { id } = idParams.parse(req.params);
    const now = new Date(clock());
    const bill = (await pool.query(
      `SELECT p.id,p.cutoff_at AS cutoff,p.due_at AS due,p.gross_paise::text AS gross,p.deductions_paise::text AS deductions,
         p.net_paise::text AS net,${state} AS state,p.utr_ref AS reference,p.paid_at AS "paidAt",
         (p.status IN ('ready','failed') AND p.due_at < $3) AS overdue
       FROM payouts p WHERE p.id=$1 AND p.kind='seller' AND p.owner_user_id=$2`, [id, req.auth!.userId, now])).rows[0];
    if (!bill) throw new HttpError(404, 'Bill not found');
    const lines = (await pool.query(
      `SELECT l.ref_type AS type,l.amount_paise::text AS amount,
         COALESCE(s.order_id,rs.order_id,r.order_id) AS "orderId",
         COALESCE(sh.name,rsh.name) AS "shopName",d.delivered_at AS "deliveredAt",coalesce(r.reason::text,CASE WHEN s.recovery_seller_payable_paise IS NOT NULL THEN l.note END) AS reason
       FROM payout_lines l
       LEFT JOIN shop_orders s ON l.ref_type='shop_order' AND s.id=l.ref_id
       LEFT JOIN shops sh ON sh.id=s.shop_id
       LEFT JOIN deliveries d ON d.order_id=s.order_id
       LEFT JOIN refunds r ON l.ref_type='refund_adjustment' AND r.id=l.ref_id
       LEFT JOIN order_items ri ON ri.id=r.order_item_id
       LEFT JOIN shop_orders rs ON rs.id=COALESCE(ri.shop_order_id,r.shop_order_id)
       LEFT JOIN shops rsh ON rsh.id=rs.shop_id
       WHERE l.payout_id=$1 ORDER BY l.ref_type DESC,d.delivered_at,l.id`, [id])).rows;
    return { ...bill, lines: lines.map((l) => ({ type: l.type === 'refund_adjustment' ? 'refund' : 'order', amount: l.amount,
      orderId: l.orderId, shopName: l.shopName, deliveredAt: l.deliveredAt, reason: l.reason })) };
  });
}
