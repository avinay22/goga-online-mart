import type { Pool, PoolClient } from 'pg';
import { loadSellerSchedule, nextSellerCutoff, sellerCycle } from './seller-cycle.js';

// One snapshot for both the read-only preview and the writer. Amounts are bigint paise.
// All previously issued gross lines count, even failed/cancelled bills: never silently
// re-issue a recorded obligation. Finance can investigate those bills separately.
const planSql = `
WITH sales AS (
  SELECT s.id,s.order_id,sh.name AS shop_name,coalesce(s.recovery_seller_payable_paise,s.seller_payable_paise) AS original,
    o.customer_id,o.payment_status,d.delivered_at,coalesce(o.recovery_settled_at,d.delivered_at) AS eligible_at,
    CASE WHEN o.recovery_settled_at IS NULL THEN 'delivery'
      WHEN o.status='completed' THEN 'reattempt' ELSE 'retained_perishable' END AS basis,
    (EXISTS(SELECT 1 FROM refunds r WHERE r.order_id=o.id AND r.issue_report_id IS NOT NULL AND r.status='completed')
      AND NOT EXISTS(SELECT 1 FROM refunds r JOIN payments p ON p.id=r.payment_id
        WHERE r.order_id=o.id AND p.purpose='order' AND r.status='completed'
          AND r.issue_report_id IS NULL AND r.reason NOT IN ('shop_rejected','other'))) AS structured_full_refund,
    coalesce((SELECT sum(greatest(l.amount_paise,0)) FROM payout_lines l
      JOIN payouts p ON p.id=l.payout_id AND p.kind='seller'
      WHERE l.ref_type='shop_order' AND l.ref_id=s.id),0)::bigint AS issued
  FROM shop_orders s JOIN shops sh ON sh.id=s.shop_id JOIN orders o ON o.id=s.order_id
  JOIN deliveries d ON d.order_id=o.id
  WHERE sh.seller_user_id=$1 AND o.payment_status IN ('paid','partially_refunded','refunded')
    AND ((o.status='completed' AND d.attempt_no=1 AND s.status='delivered' AND d.status='delivered')
      OR (o.recovery_settled_at IS NOT NULL AND s.recovery_seller_payable_paise IS NOT NULL))
),
-- Attribution must identify an actual shop order on this parent order. Conflicting
-- item/shop references and order-wide claims are deliberately not guessed.
claims_base AS (
  SELECT i.id,i.order_id,i.order_item_id,i.status,i.created_at,i.claim_kind,
    coalesce(i.refund_paise,oi.line_total_paise) AS amount,
    oi.line_total_paise AS item_total,oi.commission_paise AS item_commission,
    target.id AS target,
    (target.id IS NOT NULL AND target.order_id=i.order_id
      AND (i.order_item_id IS NULL OR oi.id IS NOT NULL)
      AND (i.shop_order_id IS NULL OR i.order_item_id IS NULL OR i.shop_order_id=oi.shop_order_id)) AS valid
  FROM issue_reports i JOIN orders o ON o.id=i.order_id AND o.customer_id=i.reporter_id
  LEFT JOIN order_items oi ON oi.id=i.order_item_id
  LEFT JOIN shop_orders target ON target.id=coalesce(oi.shop_order_id,i.shop_order_id)
  WHERE i.status='open' OR (i.status IN ('approved','resolved') AND i.bearer='seller')
),
-- What the seller actually bears for a structured claim: the item value minus the
-- platform commission on it (rounded half up). Older claims keep the full amount.
claims AS (
  SELECT b.*,CASE WHEN b.claim_kind IS NOT NULL
      THEN seller_claim_charge(b.amount,b.item_total,b.item_commission)
      ELSE b.amount END AS charge
  FROM claims_base b
),
refunds_scoped AS (
  SELECT r.id,r.order_id,r.order_item_id,r.status,r.created_at,r.amount_paise AS amount,
    coalesce(r.seller_charge_paise,r.amount_paise) AS charge,r.issue_report_id,
    target.id AS target,
    (target.id IS NOT NULL AND target.order_id=r.order_id
      AND (r.order_item_id IS NULL OR oi.id IS NOT NULL)
      AND (r.shop_order_id IS NULL OR r.order_item_id IS NULL OR r.shop_order_id=oi.shop_order_id)) AS valid,
    EXISTS (SELECT 1 FROM payout_lines l WHERE l.ref_type='refund_adjustment' AND l.ref_id=r.id) AS deducted
  FROM refunds r LEFT JOIN order_items oi ON oi.id=r.order_item_id
  LEFT JOIN shop_orders target ON target.id=coalesce(oi.shop_order_id,r.shop_order_id)
  WHERE r.bearer='seller' AND r.status<>'rejected'
),
-- Structured claims use the exact linked refund; legacy claims retain conservative matching.
claim_reserves AS (
  SELECT i.* FROM claims i
  WHERE NOT (i.valid AND i.status IN ('approved','resolved') AND i.amount IS NOT NULL AND (
    (i.claim_kind IS NOT NULL AND EXISTS(SELECT 1 FROM refunds_scoped r WHERE r.issue_report_id=i.id
      AND r.valid AND r.target=i.target AND r.order_item_id=i.order_item_id AND r.amount=i.amount))
    OR (i.claim_kind IS NULL
      AND (SELECT count(*) FROM claims c WHERE c.valid AND c.claim_kind IS NULL AND c.target=i.target
        AND c.status IN ('approved','resolved') AND c.order_item_id IS NOT DISTINCT FROM i.order_item_id
        AND c.amount=i.amount)=1
      AND (SELECT count(*) FROM refunds_scoped r WHERE r.valid AND r.issue_report_id IS NULL AND r.target=i.target
        AND r.order_item_id IS NOT DISTINCT FROM i.order_item_id AND r.amount=i.amount
        AND r.created_at>=i.created_at)=1)))
),
balances AS (
  SELECT s.*,
    greatest(s.original-s.issued,0) AS remaining,
    EXISTS (SELECT 1 FROM claim_reserves i WHERE i.order_id=s.order_id
      AND (i.valid IS NOT TRUE OR (i.target=s.id AND i.charge IS NULL)))
    OR EXISTS (SELECT 1 FROM refunds_scoped r WHERE r.order_id=s.order_id AND r.valid IS NOT TRUE) AS ambiguous,
    coalesce((SELECT sum(i.charge) FROM claim_reserves i WHERE i.valid AND i.target=s.id),0)
    +coalesce((SELECT sum(r.charge) FROM refunds_scoped r WHERE r.valid AND r.target=s.id AND r.status<>'completed'),0) AS reserve,
    coalesce((SELECT sum(r.charge) FROM refunds_scoped r WHERE r.valid AND r.target=s.id AND r.status='completed' AND NOT r.deducted),0) AS completed_due
  FROM sales s
),
amounts AS (
  SELECT b.*,
    -- Legacy fully-refunded orders do not create new positive earnings. For linked
    -- completed customer claims, the explicitly recorded bearer decides the seller
    -- deduction: a platform-funded refund must not wipe out seller entitlement.
    -- A legacy issued partial gross may offset an attributable completed deduction.
    CASE WHEN payment_status='refunded' AND NOT structured_full_refund
      THEN CASE WHEN issued>0 THEN least(remaining,completed_due) ELSE 0 END
      ELSE remaining END AS amount
  FROM balances b
),
planned AS (
  SELECT a.*,
    CASE WHEN eligible_at>$2 THEN amount ELSE 0 END AS waiting,
    CASE WHEN eligible_at<=$2 THEN CASE WHEN ambiguous THEN amount ELSE least(amount,reserve) END ELSE 0 END AS held,
    CASE WHEN eligible_at<=$2 AND NOT ambiguous THEN greatest(amount-reserve,0) ELSE 0 END AS billable
  FROM amounts a
),
deductions AS (
  SELECT r.id,r.charge AS amount FROM refunds_scoped r JOIN planned s ON r.target=s.id
  WHERE r.valid AND r.status='completed' AND NOT r.deducted
    AND NOT s.ambiguous AND (s.issued>0 OR s.billable>0)
)
SELECT
  coalesce((SELECT json_agg(json_build_object('id',id,'orderId',order_id,'shopName',shop_name,
    'amount',amount::text,'deliveredAt',delivered_at,'eligibleAt',eligible_at,'basis',basis,'billableAmount',billable::text,
    'heldAmount',held::text,'waitingAmount',waiting::text)
    ORDER BY eligible_at,id) FROM planned WHERE amount>0),'[]') AS orders,
  coalesce((SELECT json_agg(json_build_object('id',id,'amount',amount::text) ORDER BY id) FROM deductions),'[]') AS refunds
`;

type OrderPlan = { id: string; orderId: string; shopName: string; amount: string; deliveredAt: string|null; eligibleAt: string; basis: 'delivery'|'reattempt'|'retained_perishable';
  billableAmount: string; heldAmount: string; waitingAmount: string };
type RefundPlan = { id: string; amount: string };
type Plan = { orders: OrderPlan[]; refunds: RefundPlan[] };
type QueryDb = Pool | PoolClient;

async function sellerPlan(db: QueryDb, sellerId: string, deliveredBy: Date) {
  const plan = (await db.query<Plan>(planSql, [sellerId, deliveredBy])).rows[0];
  if (!plan) throw new Error('Seller plan query returned no result.');
  const orders = plan.orders.filter(o => BigInt(o.billableAmount)>0n);
  const gross = orders.reduce((n,o)=>n+BigInt(o.billableAmount),0n);
  const taken = plan.refunds.reduce((n,r)=>n+BigInt(r.amount),0n);
  return { ...plan, gross, taken, net: gross-taken, payableOrders: orders };
}

const sellerCandidates = `SELECT DISTINCT sh.seller_user_id AS id FROM shops sh JOIN shop_orders s ON s.shop_id=sh.id
  WHERE sh.seller_user_id IS NOT NULL AND (s.status='delivered' OR s.recovery_seller_payable_paise IS NOT NULL) AND (
    coalesce(s.recovery_seller_payable_paise,s.seller_payable_paise) > coalesce((SELECT sum(greatest(l.amount_paise,0)) FROM payout_lines l
      JOIN payouts p ON p.id=l.payout_id AND p.kind='seller'
      WHERE l.ref_type='shop_order' AND l.ref_id=s.id),0)
    OR EXISTS (SELECT 1 FROM refunds r LEFT JOIN order_items ri ON ri.id=r.order_item_id
      WHERE COALESCE(ri.shop_order_id,r.shop_order_id)=s.id AND r.bearer='seller' AND r.status='completed'
        AND NOT EXISTS (SELECT 1 FROM payout_lines pl WHERE pl.ref_type='refund_adjustment' AND pl.ref_id=r.id)))
  ORDER BY 1`;

export type SellerBill = { id: string; sellerId: string; net: string };

// One bill per seller per cut-off. A non-positive net consumes neither sale
// balance nor deductions; an exactly offset amount can roll into a later bill.
export async function billSeller(c: PoolClient, sellerId: string, cutoff: Date, due: Date, deliveredBy: Date): Promise<SellerBill | null> {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('seller-bill:'||$1))", [sellerId]);
  if ((await c.query("SELECT 1 FROM payouts WHERE kind='seller' AND owner_user_id=$1 AND cutoff_at=$2", [sellerId, cutoff])).rowCount)
    return null;
  // Lock parent orders in stable order, consistent with refund processing.
  await c.query(`SELECT o.id FROM orders o WHERE o.status IN ('completed','cancelled') AND EXISTS (
    SELECT 1 FROM shop_orders s JOIN shops sh ON sh.id=s.shop_id
    WHERE s.order_id=o.id AND sh.seller_user_id=$1 AND ((o.status='completed' AND s.status='delivered')
      OR (o.recovery_settled_at IS NOT NULL AND s.recovery_seller_payable_paise IS NOT NULL)))
    ORDER BY o.id FOR UPDATE OF o`, [sellerId]);
  const { payableOrders: orders, refunds, gross, taken, net } = await sellerPlan(c, sellerId, deliveredBy);
  if (net <= 0n) return null;
  const bill = (await c.query(
    `INSERT INTO payouts(kind,owner_user_id,cutoff_at,gross_paise,deductions_paise,net_paise,status,due_at)
     VALUES('seller',$1,$2,$3,$4,$5,'ready',$6) RETURNING id`,
    [sellerId, cutoff, gross.toString(), taken.toString(), net.toString(), due])).rows[0];
  await c.query(
    `INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise,note)
     SELECT $1,'shop_order',x.id,x.amount,CASE WHEN o.recovery_settled_at IS NULL THEN 'Delivered order balance'
       WHEN o.status='completed' THEN 'Reattempt order balance' ELSE 'Verified retained perishable balance' END
     FROM unnest($2::uuid[],$3::bigint[]) AS x(id,amount)
     JOIN shop_orders s ON s.id=x.id JOIN orders o ON o.id=s.order_id`,
    [bill.id, orders.map(o=>o.id), orders.map(o=>o.billableAmount)]);
  await c.query(
    `INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise,note)
     SELECT $1,'refund_adjustment',x.id,-x.amount,'Refund paid by seller' FROM unnest($2::uuid[],$3::bigint[]) AS x(id,amount)`,
    [bill.id, refunds.map(r=>r.id), refunds.map(r=>r.amount)]);
  return { id: bill.id, sellerId, net: net.toString() };
}

export async function generateSellerBills(pool: Pool, now: Date) {
  const { cycles, holdHours } = await loadSellerSchedule(pool);
  const { cutoff, due, deliveredBy } = sellerCycle(now, cycles, holdHours);
  const sellers = (await pool.query(sellerCandidates)).rows as { id: string }[];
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
  if (!failed)
    await pool.query(
      'INSERT INTO seller_bill_runs(cutoff_at,completed_at,bills) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [cutoff, now, bills.length]);
  return { cutoff, due, deliveredBy, bills, failed };
}

export async function runSellerBills(pool: Pool, clock = Date.now) {
  const now = new Date(clock());
  const { cycles, holdHours } = await loadSellerSchedule(pool);
  const { cutoff } = sellerCycle(now, cycles, holdHours);
  if ((await pool.query('SELECT 1 FROM seller_bill_runs WHERE cutoff_at=$1', [cutoff])).rowCount) return null;
  return generateSellerBills(pool, now);
}

export type NextBillOrder = OrderPlan & { status: 'billable' | 'waiting' | 'held' | 'partially_held' };

export async function sellerNextBill(pool: Pool, sellerId: string, now: Date) {
  const { cycles, holdHours } = await loadSellerSchedule(pool);
  const cutoff = nextSellerCutoff(now, cycles);
  const { due, deliveredBy } = sellerCycle(cutoff, cycles, holdHours);
  const plan = await sellerPlan(pool, sellerId, deliveredBy);
  const tally = (key: 'billableAmount' | 'waitingAmount' | 'heldAmount') => ({
    count: plan.orders.filter(o=>BigInt(o[key])>0n).length,
    amount: plan.orders.reduce((n,o)=>n+BigInt(o[key]),0n).toString(),
  });
  const verified = (await pool.query(
    `SELECT EXISTS (SELECT 1 FROM payout_accounts a WHERE a.owner_user_id=$1 AND a.is_active AND a.verified_at IS NOT NULL
       AND NOT a.demo_driver AND NOT a.demo_failed AND NOT a.driver_manual) AS ok`, [sellerId])).rows[0].ok as boolean;
  const orders: NextBillOrder[] = plan.orders.map(o=>({ ...o, deliveredAt: o.deliveredAt ? new Date(o.deliveredAt).toISOString() : null, eligibleAt: new Date(o.eligibleAt).toISOString(),
    status: BigInt(o.waitingAmount)>0n ? 'waiting' : BigInt(o.heldAmount)>0n ?
      (BigInt(o.billableAmount)>0n ? 'partially_held' : 'held') : 'billable' }));
  return { sellerId, now: now.toISOString(), cutoff: cutoff.toISOString(), due: due.toISOString(), deliveredBy: deliveredBy.toISOString(),
    destinationVerified: verified, billable: tally('billableAmount'), waiting: tally('waitingAmount'), held: tally('heldAmount'),
    deductions: { count: plan.refunds.length, amount: plan.taken.toString() }, net: plan.net.toString(),
    willBill: plan.net>0n, orders };
}

export async function reconcileSellerBills(pool: Pool, now: Date) {
  const { cycles, holdHours } = await loadSellerSchedule(pool);
  const { cutoff, deliveredBy } = sellerCycle(now, cycles, holdHours);
  const count = async (sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows[0].n as number;
  const checks = [
    { name: 'Every bill equals the sum of its lines', n: await count(
      `SELECT count(*)::int AS n FROM payouts p WHERE p.kind='seller' AND p.net_paise <>
         (SELECT coalesce(sum(amount_paise),0) FROM payout_lines WHERE payout_id=p.id)`) },
    { name: 'Gross and deductions match the line signs', n: await count(
      `SELECT count(*)::int AS n FROM payouts p WHERE p.kind='seller' AND (
         p.gross_paise <> (SELECT coalesce(sum(amount_paise) FILTER (WHERE amount_paise>0),0) FROM payout_lines WHERE payout_id=p.id)
         OR p.deductions_paise <> -(SELECT coalesce(sum(amount_paise) FILTER (WHERE amount_paise<0),0) FROM payout_lines WHERE payout_id=p.id))`) },
    { name: "No seller line points at another seller's order", n: await count(
      `SELECT count(*)::int AS n FROM payout_lines l JOIN payouts p ON p.id=l.payout_id AND p.kind='seller'
         LEFT JOIN shop_orders s ON l.ref_type='shop_order' AND s.id=l.ref_id LEFT JOIN shops sh ON sh.id=s.shop_id
         LEFT JOIN refunds r ON l.ref_type='refund_adjustment' AND r.id=l.ref_id
         LEFT JOIN order_items ri ON ri.id=r.order_item_id LEFT JOIN shop_orders rs ON rs.id=COALESCE(ri.shop_order_id,r.shop_order_id)
         LEFT JOIN shops rsh ON rsh.id=rs.shop_id
         WHERE (l.ref_type='shop_order' AND sh.seller_user_id IS DISTINCT FROM p.owner_user_id)
            OR (l.ref_type='refund_adjustment' AND rsh.seller_user_id IS DISTINCT FROM p.owner_user_id)`) },
    { name: 'No order gross is over-allocated across bills', n: await count(
      `SELECT count(*)::int AS n FROM (
        SELECT s.id FROM shop_orders s JOIN payout_lines l ON l.ref_type='shop_order' AND l.ref_id=s.id
        JOIN payouts p ON p.id=l.payout_id AND p.kind='seller'
        GROUP BY s.id,s.seller_payable_paise,s.recovery_seller_payable_paise
        HAVING sum(greatest(l.amount_paise,0))>coalesce(s.recovery_seller_payable_paise,s.seller_payable_paise) OR bool_or(l.amount_paise<=0)) bad`) },
    { name: 'No unallocated seller-borne refund requires review', n: await count(
      `SELECT count(*)::int AS n FROM refunds r LEFT JOIN order_items ri ON ri.id=r.order_item_id
        LEFT JOIN shop_orders s ON s.id=coalesce(ri.shop_order_id,r.shop_order_id)
        WHERE r.bearer='seller' AND r.status<>'rejected' AND
          (s.id IS NULL OR s.order_id<>r.order_id OR
           (r.order_item_id IS NOT NULL AND r.shop_order_id IS NOT NULL AND ri.shop_order_id<>r.shop_order_id))`) },
    { name: 'Every paid bill has a bank reference, payer and account', n: await count(
      `SELECT count(*)::int AS n FROM payouts WHERE kind='seller' AND status='paid'
         AND (utr_ref IS NULL OR paid_by IS NULL OR payout_account_id IS NULL OR paid_at IS NULL)`) },
  ];
  let backlog = 0;
  if ((await pool.query('SELECT 1 FROM seller_bill_runs WHERE cutoff_at=$1',[cutoff])).rowCount) {
    const sellers = (await pool.query(sellerCandidates)).rows as {id:string}[];
    for (const seller of sellers) if ((await sellerPlan(pool,seller.id,deliveredBy)).net>0n) backlog++;
  }
  // This is a current review signal, not a reconstruction of complaint status at the historical cut-off.
  checks.push({ name: 'Billable orders at the last cut-off were billed or rolled forward', n: backlog });
  const totals = (await pool.query(
    `SELECT status,count(*)::int AS bills,coalesce(sum(net_paise),0)::text AS net FROM payouts WHERE kind='seller' GROUP BY status ORDER BY status`)).rows;
  return { now: now.toISOString(), cutoff: cutoff.toISOString(), ok: checks.every((c) => c.n === 0),
    checks: checks.map((c) => ({ name: c.name, problems: c.n })), totals };
}
