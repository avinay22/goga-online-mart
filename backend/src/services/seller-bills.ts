import type { Pool, PoolClient } from 'pg';
import { loadSellerSchedule, sellerCycle } from './seller-cycle.js';

// An order is waiting on a complaint or on a seller-borne refund that has not finished.
// It moves to a later bill as a whole, so no money is left half-held.
const unsettled = `(
  EXISTS (SELECT 1 FROM issue_reports i LEFT JOIN order_items oi ON oi.id=i.order_item_id
    WHERE i.order_id=s.order_id AND i.reporter_id=o.customer_id AND COALESCE(oi.shop_order_id,i.shop_order_id,s.id)=s.id
      AND (i.status='open' OR (i.status='approved' AND i.bearer='seller' AND NOT EXISTS (
        SELECT 1 FROM refunds f WHERE f.order_id=i.order_id AND f.status='completed' AND f.bearer='seller'
          AND f.shop_order_id=s.id AND f.order_item_id IS NOT DISTINCT FROM i.order_item_id))))
  OR EXISTS (SELECT 1 FROM refunds r LEFT JOIN order_items ri ON ri.id=r.order_item_id
    WHERE r.order_id=s.order_id AND r.bearer='seller' AND r.status NOT IN ('rejected','completed')
      AND COALESCE(ri.shop_order_id,r.shop_order_id,s.id)=s.id)
  OR EXISTS (SELECT 1 FROM refunds r WHERE r.order_id=s.order_id AND r.bearer='seller' AND r.status<>'rejected'
    AND r.shop_order_id IS NULL AND r.order_item_id IS NULL)
)`;

const eligible = `SELECT s.id,s.seller_payable_paise::text AS amount
  FROM shop_orders s JOIN shops sh ON sh.id=s.shop_id JOIN orders o ON o.id=s.order_id
  JOIN deliveries d ON d.order_id=o.id
  WHERE sh.seller_user_id=$1 AND o.status='completed' AND s.status='delivered' AND d.status='delivered'
    AND d.delivered_at<=$2 AND o.payment_status IN ('paid','partially_refunded')
    AND NOT EXISTS (SELECT 1 FROM payout_lines pl WHERE pl.ref_type='shop_order' AND pl.ref_id=s.id)
    AND NOT ${unsettled}
  ORDER BY s.id`;

// Seller-borne refunds are deducted once, in the first bill after the order itself was billed.
const deductions = `SELECT r.id,r.amount_paise::text AS amount
  FROM refunds r LEFT JOIN order_items ri ON ri.id=r.order_item_id
  JOIN shop_orders s ON s.id=COALESCE(ri.shop_order_id,r.shop_order_id) JOIN shops sh ON sh.id=s.shop_id
  WHERE sh.seller_user_id=$1 AND r.bearer='seller' AND r.status='completed'
    AND NOT EXISTS (SELECT 1 FROM payout_lines pl WHERE pl.ref_type='refund_adjustment' AND pl.ref_id=r.id)
    AND (s.id=ANY($2::uuid[]) OR EXISTS (SELECT 1 FROM payout_lines pl WHERE pl.ref_type='shop_order' AND pl.ref_id=s.id))
  ORDER BY r.id`;

export type SellerBill = { id: string; sellerId: string; net: string };

// One bill per seller per cut-off. A seller whose total is not positive gets no bill and nothing is
// consumed, so those orders and deductions simply roll into the next bill.
export async function billSeller(c: PoolClient, sellerId: string, cutoff: Date, due: Date, deliveredBy: Date): Promise<SellerBill | null> {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('seller-bill:'||$1))", [sellerId]);
  if ((await c.query("SELECT 1 FROM payouts WHERE kind='seller' AND owner_user_id=$1 AND cutoff_at=$2", [sellerId, cutoff])).rowCount)
    return null;
  const orders = (await c.query(eligible, [sellerId, deliveredBy])).rows as { id: string; amount: string }[];
  const refunds = (await c.query(deductions, [sellerId, orders.map((o) => o.id)])).rows as { id: string; amount: string }[];
  const gross = orders.reduce((n, o) => n + BigInt(o.amount), 0n);
  const taken = refunds.reduce((n, r) => n + BigInt(r.amount), 0n);
  if (gross - taken <= 0n) return null;
  const bill = (await c.query(
    `INSERT INTO payouts(kind,owner_user_id,cutoff_at,gross_paise,deductions_paise,net_paise,status,due_at)
     VALUES('seller',$1,$2,$3,$4,$5,'ready',$6) RETURNING id`,
    [sellerId, cutoff, gross.toString(), taken.toString(), (gross - taken).toString(), due])).rows[0];
  await c.query(
    `INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise,note)
     SELECT $1,'shop_order',x.id,x.amount,'Delivered order' FROM unnest($2::uuid[],$3::bigint[]) AS x(id,amount)`,
    [bill.id, orders.map((o) => o.id), orders.map((o) => o.amount)]);
  await c.query(
    `INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise,note)
     SELECT $1,'refund_adjustment',x.id,-x.amount,'Refund paid by seller' FROM unnest($2::uuid[],$3::bigint[]) AS x(id,amount)`,
    [bill.id, refunds.map((r) => r.id), refunds.map((r) => r.amount)]);
  return { id: bill.id, sellerId, net: (gross - taken).toString() };
}

export async function generateSellerBills(pool: Pool, now: Date) {
  const { cycles, holdHours } = await loadSellerSchedule(pool);
  const { cutoff, due, deliveredBy } = sellerCycle(now, cycles, holdHours);
  const sellers = (await pool.query(
    `SELECT DISTINCT sh.seller_user_id AS id FROM shops sh JOIN shop_orders s ON s.shop_id=sh.id
     WHERE sh.seller_user_id IS NOT NULL AND (
       (s.status='delivered' AND NOT EXISTS (SELECT 1 FROM payout_lines pl WHERE pl.ref_type='shop_order' AND pl.ref_id=s.id))
       OR EXISTS (SELECT 1 FROM refunds r LEFT JOIN order_items ri ON ri.id=r.order_item_id
         WHERE COALESCE(ri.shop_order_id,r.shop_order_id)=s.id AND r.bearer='seller' AND r.status='completed'
           AND NOT EXISTS (SELECT 1 FROM payout_lines pl WHERE pl.ref_type='refund_adjustment' AND pl.ref_id=r.id)))
     ORDER BY 1`)).rows as { id: string }[];
  const bills: SellerBill[] = [];
  let failed = 0;
  for (const seller of sellers) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const bill = await billSeller(c, seller.id, cutoff, due, deliveredBy);
      await c.query('COMMIT');
      if (bill) bills.push(bill);
    } catch {
      await c.query('ROLLBACK');
      failed += 1;
    } finally {
      c.release();
    }
  }
  // Only a complete pass marks the cut-off done; otherwise the next tick tries the rest again.
  if (!failed)
    await pool.query(
      'INSERT INTO seller_bill_runs(cutoff_at,completed_at,bills) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [cutoff, now, bills.length]);
  return { cutoff, due, deliveredBy, bills, failed };
}

// Called by the scheduler: does the work once per cut-off.
export async function runSellerBills(pool: Pool, clock = Date.now) {
  const now = new Date(clock());
  const { cycles, holdHours } = await loadSellerSchedule(pool);
  const { cutoff } = sellerCycle(now, cycles, holdHours);
  if ((await pool.query('SELECT 1 FROM seller_bill_runs WHERE cutoff_at=$1', [cutoff])).rowCount) return null;
  return generateSellerBills(pool, now);
}
