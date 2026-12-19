import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { adminGuard } from '../middleware/admin.js';
import { HttpError } from '../errors.js';

export const sellerPreviewQuery = z.object({ sellerId: z.string().uuid() }).strict();

// Preview policy only. Never change the production scheduler or reserve payment lines.
export function sellerCycle(now: Date) {
  const local = new Date(now.getTime() + 330 * 60000);
  const close = new Date(local);
  close.setUTCHours(10, 0, 0, 0);
  if (close > local) close.setUTCDate(close.getUTCDate() - 1);
  while (![2, 5].includes(close.getUTCDay())) close.setUTCDate(close.getUTCDate() - 1);
  const cutoff = new Date(close.getTime() - 330 * 60000);
  return { cutoff, deliveredBy: new Date(cutoff.getTime() - 2 * 3600000) };
}

// One database snapshot. Claim holds and destination checks use current information,
// even when reviewing a previously closed cycle. Amounts remain integral paise.
const statement = `
WITH sales AS (
  SELECT s.id,s.shop_id,s.order_id,s.seller_payable_paise,o.customer_id,o.payment_status,
    p.status AS payout_status
  FROM shop_orders s JOIN shops sh ON sh.id=s.shop_id
  JOIN orders o ON o.id=s.order_id JOIN deliveries d ON d.order_id=o.id
  LEFT JOIN payout_lines pl ON pl.ref_type='shop_order' AND pl.ref_id=s.id
  LEFT JOIN payouts p ON p.id=pl.payout_id
  WHERE sh.seller_user_id=$1 AND o.status='completed' AND s.status='delivered'
    AND d.status='delivered' AND d.delivered_at <= $2 AND o.payment_status IN ('paid','partially_refunded','refunded')
), amounts AS (
  SELECT s.*,
    COALESCE((SELECT sum(COALESCE(i.refund_paise,oi.line_total_paise,s.seller_payable_paise))
      FROM issue_reports i LEFT JOIN order_items oi ON oi.id=i.order_item_id
      WHERE i.order_id=s.order_id AND i.reporter_id=s.customer_id AND (i.status='open' OR (i.status='approved' AND i.bearer='seller'
          AND NOT EXISTS(SELECT 1 FROM refunds f WHERE f.order_id=i.order_id AND f.status='completed'
            AND f.bearer='seller' AND f.shop_order_id=s.id AND f.order_item_id=i.order_item_id)))
        AND COALESCE(oi.shop_order_id,i.shop_order_id,s.id)=s.id),0) AS disputed,
    COALESCE((SELECT sum(r.amount_paise) FROM refunds r
      LEFT JOIN order_items ri ON ri.id=r.order_item_id
      WHERE r.order_id=s.order_id AND r.bearer='seller' AND r.status='completed'
        AND COALESCE(ri.shop_order_id,r.shop_order_id)=s.id
        AND NOT EXISTS (SELECT 1 FROM payout_lines l WHERE l.ref_type='refund_adjustment' AND l.ref_id=r.id)
      ),0) AS liability,
    EXISTS (SELECT 1 FROM refunds r WHERE r.order_id=s.order_id AND r.bearer='seller'
      AND r.status NOT IN ('rejected','completed') AND COALESCE(r.shop_order_id,
        (SELECT shop_order_id FROM order_items WHERE id=r.order_item_id),s.id)=s.id) AS unresolved
  FROM sales s
), lines AS (
  SELECT id AS "shopOrderId",shop_id AS "shopId",order_id AS "orderId",
    (CASE WHEN payout_status IS NULL AND payment_status<>'refunded' THEN seller_payable_paise ELSE 0 END)::text AS gross,
    (CASE WHEN payout_status IS NULL AND payment_status<>'refunded'
      THEN least(disputed,greatest(0,seller_payable_paise-liability)) ELSE 0 END)::text AS held,
    liability::text AS deduction,unresolved
  FROM amounts WHERE (payout_status IS NULL AND payment_status<>'refunded') OR
    (payout_status='paid' AND (liability>0 OR unresolved))
)
SELECT
  (SELECT count(*)=1 AND bool_and(verified_at IS NOT NULL AND verified_at<=$3 AND NOT demo_failed)
   FROM payout_accounts WHERE owner_user_id=$1 AND is_active AND NOT demo_driver) AS verified,
  EXISTS(SELECT 1 FROM amounts WHERE
    (payout_status IS NOT NULL AND payout_status<>'paid' AND liability>0)
    OR EXISTS(SELECT 1 FROM refunds r WHERE r.order_id=amounts.order_id AND r.bearer='seller'
      AND r.status<>'rejected' AND ((r.shop_order_id IS NULL AND r.order_item_id IS NULL)
        OR (r.shop_order_id IS NOT NULL AND r.order_item_id IS NOT NULL AND NOT EXISTS
          (SELECT 1 FROM order_items oi WHERE oi.id=r.order_item_id AND oi.shop_order_id=r.shop_order_id))))) AS ambiguous,
  COALESCE((SELECT json_agg(lines ORDER BY "shopOrderId") FROM lines),'[]') AS lines
`;

type Line = { shopOrderId: string; shopId: string; orderId: string; gross: string;
  held: string; deduction: string; unresolved: boolean };

export async function sellerPreview(pool: Pool, sellerId: string, now: Date) {
  const {cutoff, deliveredBy} = sellerCycle(now);
  const {rows:[row]} = await pool.query<{verified:boolean; ambiguous:boolean; lines:Line[]}>(
    statement,[sellerId,deliveredBy,now]);
  if (!row) throw new HttpError(409,'Could not calculate seller preview');
  const sum = (key:'gross'|'held'|'deduction') => row.lines.reduce((n,l)=>n+BigInt(l[key]),0n);
  const gross=sum('gross'), held=sum('held'), deductions=sum('deduction');
  const net=gross-held-deductions;
  const review = row.ambiguous || row.lines.some(l=>l.unresolved || BigInt(l.gross)<0n);
  return { sellerId, cutoff:cutoff.toISOString(), deliveredBy:deliveredBy.toISOString(),
    gross:String(gross), held:String(held), deductions:String(deductions), net:String(net),
    verified:row.verified, review, payable:row.verified && !review && net>0n ? String(net) : '0',
    carryForward:String(net<0n ? -net : 0n), lines:row.lines };
}

export function registerSellerPreview(app:FastifyInstance,pool:Pool,pepper:string,clock:()=>number) {
  app.get('/admin/seller-settlements/preview',
    {preHandler:adminGuard(pool,pepper,clock,['finance'])},async(req,reply)=>{
      reply.header('Cache-Control','private, no-store');
      const {sellerId}=sellerPreviewQuery.parse(req.query);
      return sellerPreview(pool,sellerId,new Date(clock()));
    });
}
