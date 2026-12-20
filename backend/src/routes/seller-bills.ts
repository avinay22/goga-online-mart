import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { adminGuard } from '../middleware/admin.js';
import { page } from './admin-reviews.js';
import { generateSellerBills } from '../services/seller-bills.js';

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
         p.net_paise::text AS net,p.status,p.utr_ref AS reference,p.paid_at AS "paidAt",
         (SELECT count(*)::int FROM payout_lines l WHERE l.payout_id=p.id) AS lines,
         EXISTS (SELECT 1 FROM payout_accounts a WHERE a.owner_user_id=p.owner_user_id AND a.is_active
           AND a.verified_at IS NOT NULL AND NOT a.demo_driver AND NOT a.demo_failed) AS "destinationVerified",
         (p.status IN ('ready','failed') AND p.due_at < $3) AS overdue
       FROM payouts p WHERE p.kind='seller' AND ($4::text IS NULL OR p.status::text=$4)
       ORDER BY (p.status IN ('ready','failed') AND p.due_at < $3) DESC,p.due_at,p.id LIMIT $1 OFFSET $2`,
      [limit, offset, now, status ?? null])).rows;
    return { now: now.toISOString(), bills: rows };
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
}
