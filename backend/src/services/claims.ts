import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { postLedger } from './ledger.js';
import { reserveAllocatedClaim } from './financial-ledger.js';
import { transaction } from './dispatch.js';

export const claimKind = z.enum(['missing_item','damaged']);
export const claimBody = z.object({
  itemId: z.string().uuid(),
  kind: claimKind,
  quantity: z.number().int().min(1).max(2147483647),
  description: z.string().trim().min(5).max(500),
  image: z.string().min(16).max(200000),
}).strict();
export type ClaimBody = z.infer<typeof claimBody>;
export const issueDecision = z.discriminatedUnion('status', [
  z.object({status:z.literal('approved'), bearer:z.enum(['seller','driver','platform']),
    reason:z.string().trim().min(5).max(500), approvedQuantity:z.number().int().min(1).max(2147483647).optional(),
    platformFundsDriverFault:z.literal(true).optional()}).strict(),
  z.object({status:z.literal('rejected'),reason:z.string().trim().min(5).max(500)}).strict(),
]);
type Decision = z.infer<typeof issueDecision>;
const unavailable = () => new HttpError(404,'Order or item not found');
const invalid = (message:string) => new HttpError(409,message);
const jpeg = (value:string) => {
  const bytes=Buffer.from(value,'base64');
  if(bytes.length<4 || bytes.length>150000 || bytes.toString('base64')!==value ||
    bytes.readUInt16BE(0)!==0xffd8 || bytes.readUInt16BE(bytes.length-2)!==0xffd9)
    throw new HttpError(400,'Upload a JPEG image (maximum 150 KB).');
  return bytes;
};
const claimKey = (pepper:string) => Buffer.from(hkdfSync('sha256',pepper,'nijomart.local','customer-claim-images.v1',32));
function encryptEvidence(image:Buffer,pepper:string,id:string) {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',claimKey(pepper),iv);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([iv,cipher.update(image),cipher.final(),cipher.getAuthTag()]);
}
export function decryptEvidence(bytes:Buffer,pepper:string,id:string) {
  const decipher=createDecipheriv('aes-256-gcm',claimKey(pepper),bytes.subarray(0,12));
  decipher.setAAD(Buffer.from(id.toLowerCase()));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString('base64');
}

type Order = {id:string; status:string; payment_status:string; delivered_at:Date|null;
  delivery_status:string|null; window_hours:number; decision_hours:number};
type Item = {id:string; shop_order_id:string; name_snapshot:string; qty:number; unit_price_paise:string;
  line_total_paise:string; commission_paise:string; status:string; shop_status:string; perishable:boolean; retained:boolean; reserved:string; claimed:boolean};
async function orderFor(db:Pool|PoolClient, owner:string, id:string, lock=false) {
  const row=(await db.query<Order>(`SELECT o.id,o.status,o.payment_status,d.delivered_at,d.status delivery_status,
    (SELECT value::text::int FROM settings WHERE key='claims.report_window_hours') window_hours,
    (SELECT value::text::int FROM settings WHERE key='claims.decision_hours') decision_hours
    FROM orders o LEFT JOIN deliveries d ON d.order_id=o.id WHERE o.id=$1 AND o.customer_id=$2
    ${lock?'FOR UPDATE OF o':''}`,[id,owner])).rows[0];
  if(!row) throw unavailable();
  if(!Number.isSafeInteger(row.window_hours)||row.window_hours<0||!Number.isSafeInteger(row.decision_hours)||row.decision_hours<1)
    throw new Error('Invalid claim policy');
  return row;
}
function deadline(order:Order) {
  return order.delivered_at ? new Date(+order.delivered_at+order.window_hours*3600000) : null;
}
function orderClaimable(order:Order, now:number) {
  return order.status==='completed' && order.delivery_status==='delivered' &&
    ['paid','partially_refunded'].includes(order.payment_status) &&
    order.delivered_at!==null && +order.delivered_at<=now && now<+deadline(order)!;
}
async function itemsFor(db:Pool|PoolClient, orderId:string, itemId:string|null=null) {
  return (await db.query<Item>(`SELECT i.id,i.shop_order_id,i.name_snapshot,i.qty,i.unit_price_paise,i.line_total_paise,i.commission_paise,
    i.status,s.status shop_status,i.perishable,
    (i.perishable AND EXISTS(SELECT 1 FROM delivery_returns r JOIN delivery_attempts a ON a.id=r.attempt_id
      JOIN deliveries d ON d.id=a.delivery_id WHERE r.item_id=i.id AND d.order_id=s.order_id
        AND d.attempt_no=2 AND a.attempt_no=1 AND a.proof_ok AND a.resolved_at IS NOT NULL
        AND a.status='failed_customer_unavailable' AND r.state IN ('returned','disposed'))) AS retained,
    coalesce((SELECT sum(r.amount_paise) FROM refunds r WHERE r.order_item_id=i.id AND r.status<>'rejected'),0)::text reserved,
    EXISTS(SELECT 1 FROM issue_reports x WHERE x.order_item_id=i.id AND x.claim_kind IS NOT NULL) claimed
    FROM order_items i JOIN shop_orders s ON s.id=i.shop_order_id
    WHERE s.order_id=$1 AND ($2::uuid IS NULL OR i.id=$2) ORDER BY i.id`,[orderId,itemId])).rows;
}
function eligibleItem(i:Item) {
  return i.status==='ok' && i.shop_status==='delivered' && !i.retained &&
    BigInt(i.line_total_paise)-BigInt(i.reserved)>=BigInt(i.unit_price_paise);
}
export async function listClaims(pool:Pool, owner:string, orderId:string, now:number) {
  const order=await orderFor(pool,owner,orderId);
  const allowed=orderClaimable(order,now);
  const items=(await itemsFor(pool,orderId)).map(i=>({
    id:i.id,shopOrderId:i.shop_order_id,name:i.name_snapshot,quantity:i.qty,unitPricePaise:i.unit_price_paise,
    perishable:i.perishable,canClaim:allowed && eligibleItem(i) && !i.claimed,
  }));
  const claims=(await pool.query(`SELECT x.id,x.order_item_id AS "itemId",x.claim_kind AS kind,x.claim_qty AS quantity,
    x.reason AS description,x.status,x.bearer,x.refund_paise AS "amountPaise",x.approved_qty AS "approvedQuantity",
    x.created_at AS "createdAt",x.decision_due_at AS "decisionDueAt",
    r.id AS "refundId",r.status AS "refundStatus",r.bearer AS "refundBearer"
    FROM issue_reports x LEFT JOIN refunds r ON r.issue_report_id=x.id
    WHERE x.order_id=$1 AND x.reporter_id=$2 AND x.claim_kind IS NOT NULL ORDER BY x.created_at,x.id`,[orderId,owner])).rows;
  return {orderId,reportUntil:deadline(order)?.toISOString()??null,items,claims};
}
export async function submitClaim(pool:Pool,pepper:string,owner:string,orderId:string,b:ClaimBody,clock:()=>number) {
  const bytes=jpeg(b.image);
  return transaction(pool,async c=>{
    const order=await orderFor(c,owner,orderId,true);
    const now=clock();
    if(!orderClaimable(order,now)) throw invalid('This order is outside the claim window or not delivered.');
    const item=(await itemsFor(c,orderId,b.itemId))[0];
    if(!item) throw unavailable();
    if(!eligibleItem(item)) throw invalid('This item is not eligible for a claim.');
    if(item.claimed) throw invalid('A claim for this item already exists.');
    const amount=BigInt(item.unit_price_paise)*BigInt(b.quantity);
    if(b.quantity>item.qty || amount>BigInt(item.line_total_paise)-BigInt(item.reserved) || amount>BigInt(Number.MAX_SAFE_INTEGER))
      throw invalid('Claim quantity exceeds the remaining paid item amount.');
    const id=randomUUID(), due=new Date(now+order.decision_hours*3600000);
    await c.query(`INSERT INTO issue_reports(id,order_id,shop_order_id,order_item_id,reporter_id,reason,claim_kind,
      claim_qty,refund_paise,evidence_cipher,created_at,decision_due_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [id,orderId,item.shop_order_id,item.id,owner,b.description,b.kind,b.quantity,amount.toString(),
       encryptEvidence(bytes,pepper,id),new Date(now),due]);
    return {id,status:'open' as const,amountPaise:amount.toString(),decisionDueAt:due.toISOString()};
  });
}

/** Caller writes the audit record in the same transaction. Lock the parent order
 * first, like billing and payment capture. Legacy operational reports remain decision-only. */
export async function decideIssue(c:PoolClient,id:string,actor:string,body:Decision,now:Date) {
  const seen=(await c.query('SELECT order_id FROM issue_reports WHERE id=$1',[id])).rows[0];
  if(!seen) throw invalid('Issue unavailable or already reviewed');
  await c.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE',[seen.order_id]);
  const issue=(await c.query('SELECT * FROM issue_reports WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!issue || issue.status!=='open') throw invalid('Issue unavailable or already reviewed');
  if(body.status==='rejected' || !issue.claim_kind) {
    if(body.status==='approved' && (body.approvedQuantity!==undefined||body.platformFundsDriverFault!==undefined))
      throw new HttpError(400,'Claim-specific fields apply only to structured claims.');
    await c.query('UPDATE issue_reports SET status=$2,bearer=$3,decided_by=$4,decided_at=$5 WHERE id=$1',
      [id,body.status,body.status==='approved'?body.bearer:null,actor,now]);
    return body;
  }
  const order=await orderFor(c,issue.reporter_id,issue.order_id);
  const item=(await itemsFor(c,issue.order_id,issue.order_item_id))[0];
  if(order.status!=='completed'||order.delivery_status!=='delivered'||!['paid','partially_refunded'].includes(order.payment_status)||
    !item||item.shop_order_id!==issue.shop_order_id||!eligibleItem(item))
    throw invalid('Order or item is no longer eligible. Review before approving.');
  const quantity=body.approvedQuantity??issue.claim_qty;
  const amount=BigInt(item.unit_price_paise)*BigInt(quantity);
  if(quantity>issue.claim_qty||quantity>item.qty||amount>BigInt(issue.refund_paise)||
    amount>BigInt(item.line_total_paise)-BigInt(item.reserved)||amount>BigInt(Number.MAX_SAFE_INTEGER))
    throw invalid('Approved quantity exceeds the remaining claim amount.');
  // Refuse ambiguous/duplicate captures. Extra captures or cancelled payments cannot fund a claim.
  const payments=(await c.query(`SELECT p.id,p.amount_paise-coalesce((SELECT sum(r.amount_paise)
      FROM refunds r WHERE r.payment_id=p.id),0) AS remaining
    FROM payments p WHERE p.order_id=$1 AND p.purpose='order' AND p.status='captured'
      AND p.gateway_order_id IS NOT NULL AND p.gateway_payment_id IS NOT NULL
      AND p.amount_paise=(SELECT total_payable_paise FROM orders WHERE id=$1)
      AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.reason IN ('other','customer_cancel'))
    FOR UPDATE OF p`,[issue.order_id])).rows;
  if(payments.length!==1||BigInt(payments[0].remaining)<amount) throw invalid('Captured payment balance is unavailable. Reconcile first.');
  // No automatic driver deduction or implicit platform funding. A fresh Super Admin must
  // explicitly choose platform funding for a driver-attributed claim until policy is finalized.
  if(body.bearer==='driver'&&body.platformFundsDriverFault!==true)
    throw invalid('Driver deduction policy is not enabled. Explicitly confirm platform funding or review the claim.');
  if(body.bearer!=='driver'&&body.platformFundsDriverFault!==undefined)
    throw new HttpError(400,'Platform funding confirmation applies only to driver-attributed claims.');
  const refundBearer=body.bearer==='driver'?'platform':body.bearer;
  // A seller never bears the platform's own commission on a refunded item.
  let sellerCharge:bigint|null=null;
  if(refundBearer==='seller') {
    const row=(await c.query<{charge:string|null}>(
      'SELECT seller_claim_charge($1,$2,$3)::text AS charge',
      [amount.toString(),item.line_total_paise,item.commission_paise])).rows[0];
    if(row?.charge==null) throw invalid('Invalid booked item commission. Reconcile before approval.');
    sellerCharge=BigInt(row.charge);
  }
  const refund=(await c.query(`INSERT INTO refunds(order_id,shop_order_id,order_item_id,payment_id,
    amount_paise,reason,bearer,requested_by,decided_by,decided_at,issue_report_id,created_at,seller_charge_paise)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$10,$12) RETURNING id`,
    [issue.order_id,item.shop_order_id,item.id,payments[0].id,amount.toString(),issue.claim_kind,
     refundBearer,issue.reporter_id,actor,now,id,sellerCharge===null?null:sellerCharge.toString()])).rows[0];
  // Allocated orders charge the selected bearer. Unallocated historical or
  // exceptional orders retain the prior reservation and are flagged for review.
  if(!await reserveAllocatedClaim(c,issue.order_id,id,item.shop_order_id,refundBearer,amount,sellerCharge??undefined))
    await postLedger(c,{kind:'claim_refund_reserved',orderId:issue.order_id,key:'claim:'+id,
      debit:'ORDER_HOLD',credit:'CUSTOMER_REFUND_PAYABLE',amountPaise:Number(amount)});
  await c.query(`UPDATE issue_reports SET status='approved',bearer=$2,decided_by=$3,decided_at=$4,
    approved_qty=$5,refund_paise=$6 WHERE id=$1`,[id,body.bearer,actor,now,quantity,amount.toString()]);
  return {...body,approvedQuantity:quantity,refundId:refund.id,amountPaise:amount.toString(),refundBearer};
}
