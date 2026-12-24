import type { Pool, PoolClient } from 'pg';

type Line = { code: string; owner?: string; debit?: bigint; credit?: bigint };
type Posting = {
  key: string; kind: string; refType: 'order' | 'payout' | 'driver_earning';
  refId: string; actor?: string; lines: Line[];
};
const amount = (value: string | number | bigint) => BigInt(value);
const sum = (values: bigint[]) => values.reduce((a,b) => a+b,0n);
const debit = (code:string, value:bigint, owner?:string):Line => ({code,owner,debit:value});
const credit = (code:string, value:bigint, owner?:string):Line => ({code,owner,credit:value});

// All callers are inside the same transaction as the business event. Resolve
// existing accounts exactly; only these two owner-specific accounts may be created.
async function account(c:PoolClient, line:Line):Promise<string> {
  if(line.owner) {
    if(!['SELLER_PAYABLE','DRIVER_ACCRUED_PAYABLE'].includes(line.code))
      throw new Error('Unexpected owner ledger account');
    await c.query(`INSERT INTO ledger_accounts(code,name,type,owner_id)
      VALUES($1,$2,'liability',$3) ON CONFLICT DO NOTHING`,
      [line.code,line.code==='SELLER_PAYABLE'?'Seller payable':'Driver accrued payable',line.owner]);
  }
  const rows=(await c.query<{id:string;type:string}>(`SELECT id,type FROM ledger_accounts
    WHERE code=$1 AND owner_id IS NOT DISTINCT FROM $2::uuid`,[line.code,line.owner??null])).rows;
  if(rows.length!==1 || (line.owner && rows[0]!.type!=='liability'))
    throw new Error('Missing or invalid financial ledger account');
  return rows[0]!.id;
}

// Never overwrite posted money. A replay is accepted only if the exact journal
// (including reference and all account/amount pairs) already exists.
export async function postFinancialJournal(c:PoolClient,p:Posting):Promise<void> {
  const entries=new Map<string,{debit:bigint;credit:bigint}>();
  // Resolve owner accounts in a stable order when different orders complete concurrently.
  for(const l of [...p.lines].sort((a,b)=>(a.code+':'+(a.owner??'')).localeCompare(b.code+':'+(b.owner??'')))) {
    const d=l.debit??0n,cr=l.credit??0n;
    if(d<0n||cr<0n||(d>0n&&cr>0n)) throw new Error('Invalid financial journal line');
    if(d===0n&&cr===0n)continue;
    const id=await account(c,l);
    const v=entries.get(id)??{debit:0n,credit:0n};
    v.debit+=d;v.credit+=cr;entries.set(id,v);
  }
  const lines=Array.from(entries,([id,v])=>({id,debit:v.debit,credit:v.credit}));
  if(lines.length<2||lines.some(l=>l.debit>0n&&l.credit>0n)||
    sum(lines.map(l=>l.debit))!==sum(lines.map(l=>l.credit))) throw new Error('Unbalanced financial journal');
  const saved=(await c.query<{id:string}>(`INSERT INTO ledger_transactions(kind,ref_type,ref_id,idempotency_key,created_by)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`,
    [p.kind,p.refType,p.refId,p.key,p.actor??null])).rows[0];
  if(saved) {
    const result=await c.query(`INSERT INTO ledger_entries(txn_id,account_id,debit_paise,credit_paise)
      SELECT $1,x.id,x.debit,x.credit FROM unnest($2::uuid[],$3::bigint[],$4::bigint[]) x(id,debit,credit)`,
      [saved.id,lines.map(l=>l.id),lines.map(l=>String(l.debit)),lines.map(l=>String(l.credit))]);
    if(result.rowCount!==lines.length)throw new Error('Missing financial journal entries');
    return;
  }
  const existing=(await c.query(`SELECT t.kind,t.ref_type,t.ref_id,e.account_id,e.debit_paise,e.credit_paise
    FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id=t.id WHERE t.idempotency_key=$1`,[p.key])).rows;
  if(existing.length!==lines.length||new Set(existing.map(r=>r.account_id)).size!==lines.length||!existing.every(r=>{
    const l=entries.get(r.account_id);
    return r.kind===p.kind&&r.ref_type===p.refType&&r.ref_id===p.refId&&l&&
      amount(r.debit_paise)===l.debit&&amount(r.credit_paise)===l.credit;
  }))throw new Error('Conflicting financial journal replay');
}

export async function hasOrderAllocation(c:PoolClient,orderId:string) {
  return !!(await c.query(`SELECT 1 FROM ledger_transactions
    WHERE idempotency_key=$1 AND kind='order_allocated' AND ref_type='order' AND ref_id=$2`,
    ['order-allocation:'+orderId,orderId])).rowCount;
}

// Normal first-attempt delivery, including a fully refunded rejected shop.
// Recognize only immutable booked amounts; don't infer tax or revenue for
// rewards, retries, returned goods, or historical data without a matching capture.
// Unallocated completed orders are visible in the reconciliation endpoint.
export async function allocateDeliveredOrder(c:PoolClient,orderId:string):Promise<boolean> {
  const o=(await c.query(`SELECT o.*,d.status AS delivery_status,d.attempt_no,d.full_fee_paise
    FROM orders o JOIN deliveries d ON d.order_id=o.id WHERE o.id=$1 FOR UPDATE OF o`,[orderId])).rows[0];
  if(!o||o.status!=='completed'||o.delivery_status!=='delivered'||o.attempt_no!==1||
    amount(o.delivery_discount_paise)!==0n||o.reward_id||amount(o.full_fee_paise)!==amount(o.delivery_fee_paise))return false;
  if(await hasOrderAllocation(c,orderId))return true;
  const captures=(await c.query(`SELECT p.id FROM payments p JOIN ledger_transactions t
    ON t.idempotency_key='capture:'||p.gateway||':'||p.gateway_payment_id AND t.kind='customer_payment'
    AND t.ref_type='order' AND t.ref_id=p.order_id
    JOIN ledger_entries e ON e.txn_id=t.id JOIN ledger_accounts a ON a.id=e.account_id
    WHERE p.order_id=$1 AND p.purpose='order' AND p.status IN ('captured','refunded')
    AND p.amount_paise=$2 AND a.code='ORDER_HOLD' AND a.owner_id IS NULL AND e.credit_paise=p.amount_paise
    AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.reason IN ('other','customer_cancel'))`,
    [orderId,o.total_payable_paise])).rows;
  if(captures.length!==1)return false;
  const shops=(await c.query(`SELECT s.status,s.items_total_paise,s.seller_payable_paise,s.commission_paise,
    sh.seller_user_id,coalesce((SELECT sum(r.amount_paise) FROM refunds r
      WHERE r.order_id=$1 AND r.shop_order_id=s.id AND r.payment_id=$2 AND r.reason='shop_rejected'
      AND r.status<>'rejected'),0)::text AS rejected_refund
    FROM shop_orders s JOIN shops sh ON sh.id=s.shop_id WHERE s.order_id=$1 ORDER BY s.id`,
    [orderId,captures[0].id])).rows;
  const delivered=shops.filter(s=>s.status==='delivered');
  if(!delivered.length||sum(shops.map(s=>amount(s.items_total_paise)))!==amount(o.items_total_paise)||
    shops.some(s=>amount(s.seller_payable_paise)+amount(s.commission_paise)!==amount(s.items_total_paise)||
      (s.status==='delivered'?amount(s.rejected_refund)!==0n:
        !['rejected','cancelled'].includes(s.status)||amount(s.rejected_refund)!==amount(s.items_total_paise))))return false;
  if((await c.query(`SELECT 1 FROM payments WHERE order_id=$1 AND purpose='reattempt' AND status IN ('captured','refunded') LIMIT 1`,[orderId])).rowCount)return false;
  const total=sum(delivered.map(s=>amount(s.items_total_paise)))+
    amount(o.platform_fee_paise)+amount(o.delivery_fee_paise)+amount(o.gst_paise);
  const hold=(await c.query(`SELECT coalesce(sum(e.credit_paise-e.debit_paise),0)::text AS net
    FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id=t.id JOIN ledger_accounts a ON a.id=e.account_id
    WHERE t.ref_type='order' AND t.ref_id=$1 AND a.code='ORDER_HOLD' AND a.owner_id IS NULL`,[orderId])).rows[0].net;
  if(total<=0n||amount(hold)!==total)return false;
  await postFinancialJournal(c,{kind:'order_allocated',key:'order-allocation:'+orderId,refType:'order',refId:orderId,
    lines:[debit('ORDER_HOLD',total),...delivered.map(s=>credit('SELLER_PAYABLE',amount(s.seller_payable_paise),s.seller_user_id)),
      credit('COMMISSION_INCOME',sum(delivered.map(s=>amount(s.commission_paise)))),
      credit('PLATFORM_FEE_INCOME',amount(o.platform_fee_paise)),
      credit('DELIVERY_FEE_INCOME',amount(o.delivery_fee_paise)),credit('GST_PAYABLE',amount(o.gst_paise))]});
  return true;
}

// Verified failed-delivery recovery. Preserve original shop totals and fulfilment
// status. Book a separate entitlement snapshot only when the captured balances,
// original shop lines, confirmed returns and terminal attempt all agree.
// A paid retry earns the original items exactly once; a failed final attempt
// refunds the returned non-perishables and earns only retained perishables.
export async function allocateRecoveredOrder(c:PoolClient,orderId:string,now:Date):Promise<boolean> {
  const o=(await c.query(`SELECT o.*,d.id AS delivery_id,d.status AS delivery_status,d.attempt_no,d.full_fee_paise
    FROM orders o JOIN deliveries d ON d.order_id=o.id WHERE o.id=$1 FOR UPDATE OF o`,[orderId])).rows[0];
  if(!o || !['completed','cancelled'].includes(o.status) || amount(o.delivery_discount_paise)!==0n || o.reward_id ||
    amount(o.full_fee_paise)!==amount(o.delivery_fee_paise))return false;
  if(await hasOrderAllocation(c,orderId))return o.recovery_settled_at!==null;
  const success=o.status==='completed';
  if(success ? o.delivery_status!=='delivered'||o.attempt_no!==2 : o.delivery_status!=='failed')return false;
  const attempts=(await c.query(`SELECT * FROM delivery_attempts WHERE delivery_id=$1 ORDER BY attempt_no`,[o.delivery_id])).rows;
  const first=attempts[0],last=attempts.at(-1);
  if(!first||!last||attempts.length!==o.attempt_no||first.attempt_no!==1||last.attempt_no!==o.attempt_no||
    first.status!=='failed_customer_unavailable'||!first.proof_ok||!first.resolved_at||
    (success ? last.status!=='delivered'||!last.proof_ok :
      last.status!=='failed_customer_unavailable'||!last.proof_ok||!last.resolved_at))return false;
  const extra=o.attempt_no===2 ? amount(first.extra_fee_paise??0) : 0n;
  if(o.attempt_no===2 ? !first.retry_paid_at||extra<=0n||extra!==amount(o.full_fee_paise) : !!first.retry_paid_at)return false;
  // Match distinct accepted capture journals, never count a duplicate/refund-due capture as revenue.
  const accepted=(await c.query(`SELECT p.id,p.purpose,p.amount_paise FROM payments p JOIN ledger_transactions t
    ON t.idempotency_key='capture:'||p.gateway||':'||p.gateway_payment_id AND t.kind='customer_payment'
    AND t.ref_type='order' AND t.ref_id=p.order_id
    JOIN ledger_entries e ON e.txn_id=t.id JOIN ledger_accounts a ON a.id=e.account_id
    WHERE p.order_id=$1 AND p.status IN ('captured','refunded') AND a.code='ORDER_HOLD'
      AND a.owner_id IS NULL AND e.credit_paise=p.amount_paise
      AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.reason IN ('other','customer_cancel'))`,[orderId])).rows;
  const orig=accepted.filter(p=>p.purpose==='order'),retry=accepted.filter(p=>p.purpose==='reattempt');
  if(orig.length!==1||amount(orig[0].amount_paise)!==amount(o.total_payable_paise)||
    accepted.length!==orig.length+retry.length||retry.length!==(o.attempt_no===2?1:0)||
    (retry[0]&&amount(retry[0].amount_paise)!==extra))return false;
  const shops=(await c.query(`SELECT s.*,sh.seller_user_id,coalesce((SELECT sum(r.amount_paise) FROM refunds r
      WHERE r.order_id=$1 AND r.shop_order_id=s.id AND r.payment_id=$2 AND r.reason='shop_rejected'
      AND r.status<>'rejected'),0)::text AS rejected_refund
    FROM shop_orders s JOIN shops sh ON sh.id=s.shop_id WHERE s.order_id=$1 ORDER BY s.id`,[orderId,orig[0].id])).rows;
  if(!shops.length||sum(shops.map(s=>amount(s.items_total_paise)))!==amount(o.items_total_paise))return false;
  const items=(await c.query(`SELECT i.id,i.shop_order_id,i.line_total_paise,i.commission_paise,i.perishable,i.status,
      r.state AS first_state,r.confirmed_at AS first_confirmed,r.confirmed_by AS first_actor,
      f.state AS last_state,f.confirmed_at AS last_confirmed,f.confirmed_by AS last_actor
    FROM order_items i JOIN shop_orders s ON s.id=i.shop_order_id
    LEFT JOIN delivery_returns r ON r.item_id=i.id AND r.attempt_id=$2
    LEFT JOIN delivery_returns f ON f.item_id=i.id AND f.attempt_id=$3
    WHERE s.order_id=$1 ORDER BY i.id`,[orderId,first.id,last.id])).rows;
  const entitlements:{id:string;seller:string;net:bigint;commission:bigint}[]=[];
  let refundedItems=0n;
  for(const s of shops) {
    const lines=items.filter(i=>i.shop_order_id===s.id);
    if(!lines.length||sum(lines.map(i=>amount(i.line_total_paise)))!==amount(s.items_total_paise)||
      sum(lines.map(i=>amount(i.commission_paise)))!==amount(s.commission_paise)||
      amount(s.seller_payable_paise)+amount(s.commission_paise)!==amount(s.items_total_paise)||
      lines.some(i=>amount(i.commission_paise)<0n||amount(i.commission_paise)>amount(i.line_total_paise)))return false;
    if(lines.every(i=>!i.first_state)) {
      if(!['cancelled','rejected'].includes(s.status)||amount(s.rejected_refund)!==amount(s.items_total_paise))return false;
      continue;
    }
    if(amount(s.rejected_refund)!==0n||lines.some(i=>i.status!=='ok'||!i.first_confirmed||!i.first_actor||
      (i.perishable?!['returned','disposed'].includes(i.first_state):i.first_state!=='returned')))return false;
    if(success ? s.status!==(lines.some(i=>!i.perishable)?'delivered':'cancelled') : s.status!=='cancelled')return false;
    if(!success && lines.some(i=>!i.perishable&&(i.last_state!=='returned'||!i.last_confirmed||!i.last_actor)))return false;
    const kept=lines.filter(i=>success||i.perishable);
    if(!success)refundedItems+=sum(lines.filter(i=>!i.perishable).map(i=>amount(i.line_total_paise)));
    const commission=sum(kept.map(i=>amount(i.commission_paise)));
    entitlements.push({id:s.id,seller:s.seller_user_id,commission,net:sum(kept.map(i=>amount(i.line_total_paise)))-commission});
  }
  if(!entitlements.length)return false;
  const failures=(await c.query(`SELECT payment_id,amount_paise FROM refunds WHERE order_id=$1 AND reason='failed_delivery' AND status<>'rejected'`,[orderId])).rows;
  if(failures.length!==(refundedItems>0n?1:0)||(failures[0]&&(failures[0].payment_id!==orig[0].id||amount(failures[0].amount_paise)!==refundedItems)))return false;
  const total=sum(entitlements.map(s=>s.net+s.commission))+amount(o.platform_fee_paise)+amount(o.delivery_fee_paise)+amount(o.gst_paise)+extra;
  const hold=(await c.query(`SELECT coalesce(sum(e.credit_paise-e.debit_paise),0)::text AS net
    FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id=t.id JOIN ledger_accounts a ON a.id=e.account_id
    WHERE t.ref_type='order' AND t.ref_id=$1 AND a.code='ORDER_HOLD' AND a.owner_id IS NULL`,[orderId])).rows[0].net;
  if(total<=0n||amount(hold)!==total)return false;
  await postFinancialJournal(c,{key:'order-allocation:'+orderId,kind:'order_allocated',refType:'order',refId:orderId,
    lines:[debit('ORDER_HOLD',total),...entitlements.map(s=>credit('SELLER_PAYABLE',s.net,s.seller)),
      credit('COMMISSION_INCOME',sum(entitlements.map(s=>s.commission))),credit('PLATFORM_FEE_INCOME',amount(o.platform_fee_paise)),
      credit('DELIVERY_FEE_INCOME',amount(o.delivery_fee_paise)),credit('REATTEMPT_FEE_INCOME',extra),credit('GST_PAYABLE',amount(o.gst_paise))]});
  for(const s of entitlements)await c.query(`UPDATE shop_orders SET recovery_seller_payable_paise=$2,recovery_commission_paise=$3 WHERE id=$1`,
    [s.id,String(s.net),String(s.commission)]);
  await c.query('UPDATE orders SET recovery_settled_at=$2,recovery_fee_paise=$3 WHERE id=$1',[orderId,now,String(extra)]);
  return true;
}

export async function accrueDriverEarning(c:PoolClient,earningId:string) {
  const e=(await c.query(`SELECT driver_id,amount_paise,kind FROM driver_earnings WHERE id=$1`,[earningId])).rows[0];
  if(!e||e.kind!=='delivery'||amount(e.amount_paise)<0n)throw new Error('Invalid delivery earning');
  const net=amount(e.amount_paise);if(!net)return;
  await postFinancialJournal(c,{key:'driver-earning:'+earningId,kind:'driver_earning_accrued',refType:'driver_earning',refId:earningId,
    lines:[debit('DRIVER_EARNING_COST',net),credit('DRIVER_ACCRUED_PAYABLE',net,e.driver_id)]});
}

// The original manual due journal is preserved. Move previously accrued
// earnings into that batch liability by offsetting its existing cost posting.
// Unclassified adjustments and legacy earnings remain visible in reconciliation.
export async function reclassifyDriverBatch(c:PoolClient,payoutId:string,driverId:string) {
  const rows=(await c.query(`SELECT e.id,e.amount_paise FROM driver_earnings e JOIN ledger_transactions t
    ON t.idempotency_key='driver-earning:'||e.id::text AND t.kind='driver_earning_accrued' AND t.ref_id=e.id
    AND t.ref_type='driver_earning' WHERE e.payout_id=$1 AND e.driver_id=$2`,[payoutId,driverId])).rows;
  for(const row of rows)await accrueDriverEarning(c,row.id); // validate existing accrual before moving it
  const net=sum(rows.map(r=>amount(r.amount_paise)));if(!net)return;
  await postFinancialJournal(c,{key:'driver-accrual-move:'+payoutId,kind:'driver_accrual_reclassified',
    refType:'payout',refId:payoutId,lines:[debit('DRIVER_ACCRUED_PAYABLE',net,driverId),credit('DRIVER_PAYOUT_COST',net)]});
}

// Cancelling an unstarted statement: reverse its due journal and give the
// accrued earnings back to the driver's accrued balance. Ledger rows are never edited.
export async function reverseDriverBatch(c:PoolClient,payoutId:string,driverId:string,net:bigint,actor:string) {
  const accrued=sum((await c.query(`SELECT e.amount_paise FROM driver_earnings e JOIN ledger_transactions t
    ON t.idempotency_key='driver-earning:'||e.id::text AND t.kind='driver_earning_accrued' AND t.ref_id=e.id
    AND t.ref_type='driver_earning' WHERE e.payout_id=$1 AND e.driver_id=$2`,[payoutId,driverId])).rows.map(r=>amount(r.amount_paise)));
  const rest=net-accrued;
  await postFinancialJournal(c,{key:'driver-cancel:'+payoutId,kind:'driver_manual_cancelled',refType:'payout',refId:payoutId,actor,
    lines:[debit('DRIVER_PAYOUT_DUE',net),credit('DRIVER_ACCRUED_PAYABLE',accrued,driverId),
      rest>0n?credit('DRIVER_PAYOUT_COST',rest):debit('DRIVER_PAYOUT_COST',-rest)]});
}

export async function recordSellerPayment(c:PoolClient,payoutId:string,sellerId:string,net:string,actor:string) {
  await postFinancialJournal(c,{key:'seller-paid:'+payoutId,kind:'seller_paid',refType:'payout',refId:payoutId,actor,
    lines:[debit('SELLER_PAYABLE',amount(net),sellerId),credit('BANK',amount(net))]});
}

export async function reserveAllocatedClaim(c:PoolClient,orderId:string,claimId:string,shopOrderId:string,bearer:string,net:bigint,sellerCharge?:bigint) {
  if(!await hasOrderAllocation(c,orderId))return false;
  const seller=(await c.query(`SELECT sh.seller_user_id FROM shop_orders s JOIN shops sh ON sh.id=s.shop_id
    WHERE s.id=$1 AND s.order_id=$2 AND s.status='delivered'`,[shopOrderId,orderId])).rows[0];
  if(!seller||!['seller','platform'].includes(bearer))throw new Error('Unexpected claim accounting attribution');
  // The customer gets the full refund. For a seller-borne claim the seller is charged
  // the refund minus the platform commission on it; the platform returns that share.
  const sellerBears=sellerCharge??net;
  if(sellerBears<0n||sellerBears>net)throw new Error('Unexpected seller charge');
  const lines=bearer==='seller'
    ?[debit('SELLER_PAYABLE',sellerBears,seller.seller_user_id),debit('COMMISSION_INCOME',net-sellerBears),credit('CUSTOMER_REFUND_PAYABLE',net)]
    :[debit('CUSTOMER_CLAIM_COST',net),credit('CUSTOMER_REFUND_PAYABLE',net)];
  await postFinancialJournal(c,{key:'claim:'+claimId,kind:'claim_refund_reserved',refType:'order',refId:orderId,lines});
  return true;
}

// Consistent read snapshot. This is an INTERNAL reconciliation, not bank
// statement matching, a GST return or sign-off to enable live payments.
export async function reconcileFinancialLedger(pool:Pool) {
  const c=await pool.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const row=(await c.query(`WITH entries AS (
      SELECT t.id AS txn_id,t.kind,t.ref_type,t.ref_id,t.idempotency_key,a.code,a.owner_id,e.debit_paise,e.credit_paise
      FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id=t.id JOIN ledger_accounts a ON a.id=e.account_id
    ), allocated AS (
      SELECT DISTINCT o.id,o.platform_fee_paise,o.delivery_fee_paise,o.gst_paise,o.recovery_settled_at,
        coalesce(o.recovery_fee_paise,0) AS recovery_fee_paise FROM orders o
      JOIN ledger_transactions t ON t.ref_type='order' AND t.ref_id=o.id AND t.kind='order_allocated'
      WHERE o.status='completed' OR (o.status='cancelled' AND o.recovery_settled_at IS NOT NULL)
    ), allocated_shops AS (
      SELECT s.id,s.order_id,s.shop_id,
        CASE WHEN a.recovery_settled_at IS NULL THEN s.seller_payable_paise ELSE s.recovery_seller_payable_paise END AS payable,
        CASE WHEN a.recovery_settled_at IS NULL THEN s.commission_paise ELSE s.recovery_commission_paise END AS commission
      FROM allocated a JOIN shop_orders s ON s.order_id=a.id
      WHERE (a.recovery_settled_at IS NULL AND s.status='delivered') OR
        (a.recovery_settled_at IS NOT NULL AND s.recovery_seller_payable_paise IS NOT NULL)
    ), allocation_expected AS (
      SELECT a.id AS ref_id,'ORDER_HOLD' AS code,NULL::uuid AS owner_id,
        (SELECT coalesce(sum(payable+commission),0) FROM allocated_shops WHERE order_id=a.id)+
        a.platform_fee_paise+a.delivery_fee_paise+a.gst_paise+a.recovery_fee_paise AS net FROM allocated a
      UNION ALL SELECT s.order_id,'SELLER_PAYABLE',sh.seller_user_id,-s.payable
        FROM allocated_shops s JOIN shops sh ON sh.id=s.shop_id
      UNION ALL SELECT s.order_id,'COMMISSION_INCOME',NULL,-s.commission FROM allocated_shops s
      UNION ALL SELECT id,'REATTEMPT_FEE_INCOME',NULL,-recovery_fee_paise FROM allocated
      UNION ALL SELECT id,'PLATFORM_FEE_INCOME',NULL,-platform_fee_paise FROM allocated
      UNION ALL SELECT id,'DELIVERY_FEE_INCOME',NULL,-delivery_fee_paise FROM allocated
      UNION ALL SELECT id,'GST_PAYABLE',NULL,-gst_paise FROM allocated
    ), allocation_differences AS (
      SELECT ref_id,code,owner_id FROM (
        SELECT ref_id,code,owner_id,net FROM allocation_expected
        UNION ALL SELECT ref_id,code,owner_id,credit_paise-debit_paise FROM entries WHERE kind='order_allocated'
      ) x GROUP BY ref_id,code,owner_id HAVING sum(net)<>0
    ), driver_batch_expected AS (
      SELECT p.id AS ref_id,'driver_manual_due' AS kind,'DRIVER_PAYOUT_COST' AS code,NULL::uuid AS owner_id,p.net_paise AS net
        FROM payouts p WHERE p.manual_driver AND p.status<>'cancelled'
      UNION ALL SELECT id,'driver_manual_due','DRIVER_PAYOUT_DUE',NULL,-net_paise FROM payouts WHERE manual_driver AND status<>'cancelled'
      UNION ALL SELECT id,'driver_manual_paid','DRIVER_PAYOUT_DUE',NULL,net_paise FROM payouts WHERE manual_driver AND status='paid'
      UNION ALL SELECT id,'driver_manual_paid','BANK',NULL,-net_paise FROM payouts WHERE manual_driver AND status='paid'
      UNION ALL SELECT p.id,'driver_accrual_reclassified','DRIVER_ACCRUED_PAYABLE',e.driver_id,e.amount_paise
        FROM payouts p JOIN driver_earnings e ON e.payout_id=p.id JOIN ledger_transactions t
        ON t.idempotency_key='driver-earning:'||e.id::text AND t.kind='driver_earning_accrued' AND t.ref_type='driver_earning' AND t.ref_id=e.id
        WHERE p.manual_driver AND p.status<>'cancelled'
      UNION ALL SELECT p.id,'driver_accrual_reclassified','DRIVER_PAYOUT_COST',NULL,-e.amount_paise
        FROM payouts p JOIN driver_earnings e ON e.payout_id=p.id JOIN ledger_transactions t
        ON t.idempotency_key='driver-earning:'||e.id::text AND t.kind='driver_earning_accrued' AND t.ref_type='driver_earning' AND t.ref_id=e.id
        WHERE p.manual_driver AND p.status<>'cancelled'
    ), driver_batch_differences AS (
      SELECT ref_id,kind,code,owner_id FROM (
        SELECT ref_id,kind,code,owner_id,net FROM driver_batch_expected
        UNION ALL SELECT ref_id,kind,code,owner_id,credit_paise-debit_paise FROM entries
        WHERE kind IN ('driver_manual_due','driver_manual_paid','driver_accrual_reclassified')
          AND ref_id NOT IN (SELECT id FROM payouts WHERE status='cancelled')
      ) x GROUP BY ref_id,kind,code,owner_id HAVING sum(net)<>0
    ), cancelled_driver_batches AS (
      SELECT p.id FROM payouts p WHERE p.manual_driver AND p.status='cancelled' AND (
        NOT cancelled_driver_statement_ok(p.id)
        OR NOT EXISTS(SELECT 1 FROM entries e WHERE e.kind='driver_manual_cancelled' AND e.ref_type='payout' AND e.ref_id=p.id
          AND e.idempotency_key='driver-cancel:'||p.id::text)
        OR EXISTS(SELECT 1 FROM entries e WHERE e.ref_type='payout' AND e.ref_id=p.id
          AND e.kind IN ('driver_manual_due','driver_accrual_reclassified','driver_manual_cancelled')
          GROUP BY e.code,e.owner_id HAVING sum(e.credit_paise-e.debit_paise)<>0)
        OR EXISTS(SELECT 1 FROM entries e WHERE e.ref_type='payout' AND e.ref_id=p.id AND e.kind='driver_manual_paid'))
    ), balances AS (
      SELECT code,owner_id,sum(debit_paise-credit_paise) AS net FROM entries GROUP BY code,owner_id
    ), holds AS (
      SELECT ref_id,sum(credit_paise-debit_paise) AS net FROM entries WHERE code='ORDER_HOLD' AND ref_type='order' GROUP BY ref_id
    ), seller_expected AS (
      SELECT owner_id,sum(net) AS net FROM (
        SELECT sh.seller_user_id AS owner_id,coalesce(s.recovery_seller_payable_paise,s.seller_payable_paise) AS net
        FROM shop_orders s JOIN shops sh ON sh.id=s.shop_id JOIN orders o ON o.id=s.order_id
        JOIN deliveries d ON d.order_id=o.id
        WHERE (o.status='completed' AND d.attempt_no=1 AND s.status='delivered') OR
          (o.recovery_settled_at IS NOT NULL AND s.recovery_seller_payable_paise IS NOT NULL)
        UNION ALL SELECT sh.seller_user_id,-coalesce(r.seller_charge_paise,r.amount_paise) FROM refunds r
        JOIN shop_orders s ON s.id=r.shop_order_id JOIN shops sh ON sh.id=s.shop_id
        WHERE r.issue_report_id IS NOT NULL AND r.bearer='seller' AND r.status<>'rejected'
        UNION ALL SELECT owner_user_id,-net_paise FROM payouts WHERE kind='seller' AND NOT simulated AND status='paid'
      ) x GROUP BY owner_id
    ), seller_actual AS (SELECT owner_id,-net AS net FROM balances WHERE code='SELLER_PAYABLE'),
    driver_expected AS (
      SELECT driver_id AS owner_id,sum(amount_paise) AS net FROM driver_earnings
      WHERE kind='delivery' AND payout_id IS NULL GROUP BY driver_id
    ), driver_actual AS (SELECT owner_id,-net AS net FROM balances WHERE code='DRIVER_ACCRUED_PAYABLE')
    SELECT
      (SELECT count(*)::int FROM ledger_transactions t LEFT JOIN entries e ON e.txn_id=t.id
        WHERE e.txn_id IS NULL) AS "emptyTransactions",
      (SELECT count(*)::int FROM (SELECT txn_id FROM entries GROUP BY txn_id
        HAVING sum(debit_paise)<>sum(credit_paise)) x) AS "unbalancedTransactions",
      (SELECT count(*)::int FROM orders o WHERE o.status='completed' AND NOT EXISTS(
        SELECT 1 FROM ledger_transactions t WHERE t.kind='order_allocated' AND t.ref_type='order' AND
          t.ref_id=o.id AND t.idempotency_key='order-allocation:'||o.id::text)) AS "unallocatedCompletedOrders",
      (SELECT count(*)::int FROM orders o JOIN deliveries d ON d.order_id=o.id
        WHERE o.status IN ('completed','cancelled') AND EXISTS(SELECT 1 FROM delivery_attempts a
          WHERE a.delivery_id=d.id AND a.status='failed_customer_unavailable' AND a.proof_ok AND a.resolved_at IS NOT NULL)
        AND (o.recovery_settled_at IS NULL OR NOT EXISTS(SELECT 1 FROM allocated x WHERE x.id=o.id)
          OR NOT EXISTS(SELECT 1 FROM allocated_shops x WHERE x.order_id=o.id))) AS "unallocatedRecoveryOrders",
      (SELECT count(DISTINCT ref_id)::int FROM allocation_differences) AS "orderAllocationMismatches",
      (SELECT count(DISTINCT ref_id)::int FROM driver_batch_differences) AS "driverBatchJournalMismatches",
      (SELECT count(*)::int FROM cancelled_driver_batches) AS "cancelledStatementMismatches",
      (SELECT count(*)::int FROM holds h JOIN orders o ON o.id=h.ref_id
        WHERE h.net<0 OR (h.net<>0 AND o.status IN ('completed','cancelled'))) AS "terminalOrNegativeHolds",
      (SELECT count(*)::int FROM payments p WHERE p.status IN ('captured','refunded') AND NOT EXISTS(
        SELECT 1 FROM entries e WHERE e.kind='customer_payment' AND e.ref_type='order' AND e.ref_id=p.order_id
        AND e.idempotency_key='capture:'||p.gateway||':'||p.gateway_payment_id
        AND e.code='GATEWAY_CLEARING' AND e.owner_id IS NULL AND e.debit_paise=p.amount_paise
        AND (SELECT count(*) FROM entries x WHERE x.txn_id=e.txn_id)=2
        AND EXISTS(SELECT 1 FROM entries x WHERE x.txn_id=e.txn_id AND x.owner_id IS NULL
          AND x.credit_paise=p.amount_paise AND x.code=CASE WHEN EXISTS(
          SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.reason='other') THEN 'CUSTOMER_REFUND_PAYABLE' ELSE 'ORDER_HOLD' END))) AS "captureMismatches",
      (SELECT count(*)::int FROM refunds r WHERE r.status='completed' AND NOT EXISTS(
        SELECT 1 FROM entries e WHERE e.kind='refund_paid' AND e.ref_type='order' AND e.ref_id=r.order_id
        AND e.idempotency_key='refund:'||r.id::text AND e.code='GATEWAY_CLEARING' AND e.owner_id IS NULL AND e.credit_paise=r.amount_paise
        AND (SELECT count(*) FROM entries x WHERE x.txn_id=e.txn_id)=2
        AND EXISTS(SELECT 1 FROM entries x WHERE x.txn_id=e.txn_id AND x.owner_id IS NULL
          AND x.code='CUSTOMER_REFUND_PAYABLE' AND x.debit_paise=r.amount_paise))) AS "refundMismatches",
      (SELECT count(*)::int FROM refunds r JOIN shop_orders s ON s.id=r.shop_order_id JOIN shops sh ON sh.id=s.shop_id
        WHERE r.issue_report_id IS NOT NULL AND r.status<>'rejected'
        AND EXISTS(SELECT 1 FROM allocated a WHERE a.id=r.order_id)
        AND NOT EXISTS(SELECT 1 FROM entries e WHERE e.kind='claim_refund_reserved' AND e.ref_type='order' AND e.ref_id=r.order_id
          AND e.idempotency_key='claim:'||r.issue_report_id::text AND e.code='CUSTOMER_REFUND_PAYABLE' AND e.owner_id IS NULL
          AND e.credit_paise=r.amount_paise
          AND (SELECT count(*) FROM entries x WHERE x.txn_id=e.txn_id)=
            CASE WHEN r.bearer='seller' AND coalesce(r.seller_charge_paise,r.amount_paise) BETWEEN 1 AND r.amount_paise-1 THEN 3 ELSE 2 END
          AND ((r.bearer='seller' AND r.seller_charge_paise=0) OR EXISTS(SELECT 1 FROM entries x WHERE x.txn_id=e.txn_id AND
            ((r.bearer='seller' AND x.code='SELLER_PAYABLE' AND x.owner_id=sh.seller_user_id
                AND x.debit_paise=coalesce(r.seller_charge_paise,r.amount_paise)) OR
             (r.bearer='platform' AND x.code='CUSTOMER_CLAIM_COST' AND x.owner_id IS NULL AND x.debit_paise=r.amount_paise))))
          AND (NOT (r.bearer='seller' AND coalesce(r.seller_charge_paise,r.amount_paise)<r.amount_paise) OR
            EXISTS(SELECT 1 FROM entries x WHERE x.txn_id=e.txn_id AND x.code='COMMISSION_INCOME' AND x.owner_id IS NULL
              AND x.debit_paise=r.amount_paise-r.seller_charge_paise)))) AS "claimReservationMismatches",
      (SELECT count(*)::int FROM payouts p WHERE p.kind='seller' AND NOT p.simulated AND p.status='paid'
        AND NOT EXISTS(SELECT 1 FROM entries e WHERE e.kind='seller_paid' AND e.ref_type='payout' AND e.ref_id=p.id
        AND e.idempotency_key='seller-paid:'||p.id::text AND e.code='SELLER_PAYABLE' AND e.owner_id=p.owner_user_id
        AND e.debit_paise=p.net_paise AND (SELECT count(*) FROM entries x WHERE x.txn_id=e.txn_id)=2
        AND EXISTS(SELECT 1 FROM entries x WHERE x.txn_id=e.txn_id AND x.code='BANK' AND x.owner_id IS NULL
          AND x.credit_paise=p.net_paise))) AS "sellerPaymentMismatches",
      (SELECT count(*)::int FROM driver_earnings d WHERE d.kind='delivery' AND d.amount_paise<>0 AND NOT EXISTS(
        SELECT 1 FROM entries e WHERE e.kind='driver_earning_accrued' AND e.ref_type='driver_earning' AND e.ref_id=d.id
        AND e.idempotency_key='driver-earning:'||d.id::text AND e.code='DRIVER_ACCRUED_PAYABLE' AND e.owner_id=d.driver_id
        AND e.credit_paise=d.amount_paise AND (SELECT count(*) FROM entries x WHERE x.txn_id=e.txn_id)=2
        AND EXISTS(SELECT 1 FROM entries x WHERE x.txn_id=e.txn_id AND x.code='DRIVER_EARNING_COST' AND x.owner_id IS NULL
          AND x.debit_paise=d.amount_paise))) AS "driverEarningMismatches",
      (SELECT count(*)::int FROM driver_earnings WHERE kind<>'delivery' AND amount_paise<>0) AS "unclassifiedDriverAdjustments",
      (SELECT count(*)::int FROM payouts WHERE kind='driver' AND NOT manual_driver) AS "legacyDriverPayouts",
      (SELECT count(*)::int FROM seller_expected s FULL JOIN seller_actual a USING(owner_id)
        WHERE coalesce(s.net,0)<>coalesce(a.net,0)) AS "sellerLiabilityMismatches",
      (SELECT count(*)::int FROM driver_expected d FULL JOIN driver_actual a USING(owner_id)
        WHERE coalesce(d.net,0)<>coalesce(a.net,0)) AS "driverAccrualMismatches",
      coalesce((SELECT sum(net) FROM balances WHERE code='GATEWAY_CLEARING'),0)::text AS "gatewayClearing",
      coalesce((SELECT sum(net) FROM balances WHERE code='BANK'),0)::text AS "bankRecordedNet",
      coalesce((SELECT sum(net) FROM holds),0)::text AS "orderHold",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='CUSTOMER_REFUND_PAYABLE'),0))::text AS "refundPayable",
      coalesce((SELECT sum(amount_paise) FROM refunds WHERE status NOT IN ('completed','rejected')),0)::text AS "expectedRefundPayable",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='SELLER_PAYABLE'),0))::text AS "sellerPayable",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='DRIVER_ACCRUED_PAYABLE'),0))::text AS "driverAccruedPayable",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='DRIVER_PAYOUT_DUE'),0))::text AS "driverBatchedPayable",
      coalesce((SELECT sum(net_paise) FROM payouts WHERE manual_driver AND status NOT IN ('paid','cancelled')),0)::text AS "expectedDriverBatchedPayable",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='GST_PAYABLE'),0))::text AS "bookedGst",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='PLATFORM_FEE_INCOME'),0))::text AS "platformFeeIncome",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='COMMISSION_INCOME'),0))::text AS "commissionIncome",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='DELIVERY_FEE_INCOME'),0))::text AS "deliveryFeeIncome",
      (-coalesce((SELECT sum(net) FROM balances WHERE code='REATTEMPT_FEE_INCOME'),0))::text AS "reattemptFeeIncome",
      coalesce((SELECT sum(net) FROM balances WHERE code IN ('DRIVER_EARNING_COST','DRIVER_PAYOUT_COST')),0)::text AS "driverCompensationCost",
      coalesce((SELECT sum(net) FROM balances WHERE code='CUSTOMER_CLAIM_COST'),0)::text AS "platformClaimCost"
    `)).rows[0];
    const {emptyTransactions,unbalancedTransactions,unallocatedCompletedOrders,terminalOrNegativeHolds,captureMismatches,refundMismatches,
      sellerPaymentMismatches,driverEarningMismatches,unclassifiedDriverAdjustments,legacyDriverPayouts,sellerLiabilityMismatches,driverAccrualMismatches,
      unallocatedRecoveryOrders,orderAllocationMismatches,driverBatchJournalMismatches,cancelledStatementMismatches,claimReservationMismatches,...totals}=row;
    const checks={emptyTransactions,unbalancedTransactions,unallocatedCompletedOrders,terminalOrNegativeHolds,captureMismatches,refundMismatches,
      sellerPaymentMismatches,driverEarningMismatches,unclassifiedDriverAdjustments,legacyDriverPayouts,sellerLiabilityMismatches,driverAccrualMismatches,
      unallocatedRecoveryOrders,orderAllocationMismatches,driverBatchJournalMismatches,cancelledStatementMismatches,claimReservationMismatches,
      refundLiabilityMismatch:totals.refundPayable===totals.expectedRefundPayable?0:1,
      driverBatchLiabilityMismatch:totals.driverBatchedPayable===totals.expectedDriverBatchedPayable?0:1};
    await c.query('COMMIT');
    return {internalOk:Object.values(checks).every(v=>v===0),externalBankReconciled:false,taxReviewRequired:true,
      checks,totals:{...totals,deliveryContribution:(amount(totals.deliveryFeeIncome)+amount(totals.reattemptFeeIncome)-amount(totals.driverCompensationCost)).toString()}};
  }catch(err){await c.query('ROLLBACK').catch(()=>undefined);throw err;}finally{c.release();}
}
