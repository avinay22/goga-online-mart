import { describe, expect, it } from 'vitest';
import { generateSellerBills, reconcileSellerBills, sellerNextBill } from '../src/services/seller-bills.js';
import { createScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';
import { buildApp } from '../src/app.js';
import { MockGateway } from '../src/services/gateway.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';

const tue = new Date('2026-12-22T13:30:00Z');
const fri = new Date('2026-12-25T07:30:00Z');
// Friday 12:00 IST: the Friday bill closes in an hour, so its claim window is already open.
const beforeFri = new Date('2026-12-25T06:30:00Z');
const minus = (from: Date, minutes: number) => new Date(+from - minutes * 60000);
const PEPPER = 'test-auth-pepper-0123456789abcdef';

async function world() {
  const db = await createScratchDatabase();
  const q = db.pool.query.bind(db.pool);
  const user = async (phone: string) => (await q('INSERT INTO users(phone) VALUES($1) RETURNING id', [phone])).rows[0].id;
  const seller = await user('+919000008701'), other = await user('+919000008702');
  const customer = await user('+919000008703'), admin = await user('+919000008704');
  const shopFor = async (owner: string, name: string) => (await q(`INSERT INTO shops(seller_user_id,name,address_text,lat,lng,onboarding_status)
    VALUES($1,$2,'Demo',0,0,'approved') RETURNING id`, [owner, name])).rows[0].id;
  const shop = await shopFor(seller, 'Statement shop');
  const otherShop = await shopFor(other, 'Other shop');
  const sale = async (amount: number, deliveredAt: Date, inShop = shop) => {
    const order = (await q(`INSERT INTO orders(customer_id,mode,status,payment_status,delivery_address_text,
      delivery_lat,delivery_lng,rule_version,distance_m,town_pricing,items_total_paise,platform_fee_paise,
      delivery_fee_paise,gst_paise,total_payable_paise,completed_at)
      VALUES($1,'on_demand','completed','paid','Secret street 1',0,0,1,100,true,$2,0,0,0,$2,$3) RETURNING id`,
      [customer, amount + 1, deliveredAt])).rows[0].id;
    const id = (await q(`INSERT INTO shop_orders(order_id,shop_id,status,items_total_paise,commission_paise,seller_payable_paise)
      VALUES($1,$2,'delivered',$3,1,$4) RETURNING id`, [order, inShop, amount + 1, amount])).rows[0].id;
    await q(`INSERT INTO deliveries(order_id,mode,status,full_fee_paise,driver_earning_paise,delivered_at)
      VALUES($1,'on_demand','delivered',0,0,$2)`, [order, deliveredAt]);
    return { id, order };
  };
  const token = async (userId: string) => {
    const t = generateOpaqueToken();
    await q(`INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at,audience) VALUES($1,'d',$2,$3,'seller')`,
      [userId, hmacSha256Hex(PEPPER, t), new Date('2027-12-01T00:00:00Z')]);
    return { authorization: 'Bearer ' + t };
  };
  let nowMs = +tue;
  const app = db.registerApp(await buildApp({ pool: db.pool, corsOrigin: 'http://localhost:3000',
    otpPepper: 'test-otp-pepper-0123456789abcdef', authTokenPepper: PEPPER, logLevel: 'silent',
    nowFn: () => nowMs, paymentGateway: new MockGateway(generateOpaqueToken()) }));
  return { db, q, seller, other, customer, admin, shop, otherShop, sale, token, app, setNow: (d: Date) => { nowMs = +d; } };
}

describe('seller statements and reconciliation (real Postgres)', () => {
  it('previews the next bill with the same rules that later create it', async () => {
    const w = await world();
    try {
      // A bill already issued, then a refund the seller must bear.
      const old = await w.sale(2000, minus(tue, 300));
      await generateSellerBills(w.db.pool, tue);
      await w.q(`INSERT INTO refunds(order_id,shop_order_id,amount_paise,reason,bearer,status)
        VALUES($1,$2,300,'damaged','seller','completed')`, [old.order, old.id]);
      await w.sale(1000, new Date('2026-12-25T05:00:00Z'));   // before the claim window: billable
      await w.sale(700, new Date('2026-12-25T06:00:00Z'));    // inside the claim window: waiting
      const held = await w.sale(400, new Date('2026-12-25T04:00:00Z'));
      await w.q(`INSERT INTO issue_reports(order_id,shop_order_id,reporter_id,reason,refund_paise)
        VALUES($1,$2,$3,'Missing item',99)`, [held.order, held.id, w.customer]);
      await w.sale(5000, new Date('2026-12-25T05:00:00Z'), w.otherShop); // another seller's order
      const preview = await sellerNextBill(w.db.pool, w.seller, beforeFri);
      expect(preview).toMatchObject({
        cutoff: fri.toISOString(), due: '2026-12-26T04:30:00.000Z', deliveredBy: '2026-12-25T05:30:00.000Z',
        billable: { count: 2, amount: '1301' }, waiting: { count: 1, amount: '700' }, held: { count: 1, amount: '99' },
        deductions: { count: 1, amount: '300' }, net: '1001', willBill: true, destinationVerified: false,
      });
      expect(preview.orders.map((o) => o.status).sort()).toEqual(['billable', 'partially_held', 'waiting']);
      // The bill that follows is exactly what was previewed.
      const run = await generateSellerBills(w.db.pool, fri);
      expect(run.bills.find((b) => b.sellerId === w.seller)?.net).toBe(preview.net);
      // After a bill, the claim-window order and the held order are still in the next preview.
      const after = await sellerNextBill(w.db.pool, w.seller, new Date('2026-12-25T08:00:00Z'));
      // The order that was inside the claim window is now billable for the following cut-off; the complaint still holds one.
      expect(after).toMatchObject({ billable: { count: 1, amount: '700' }, waiting: { count: 0 }, held: { count: 1, amount: '99' } });
      expect(after.cutoff).toBe('2026-12-29T13:30:00.000Z');
    } finally { await w.db.cleanup(); }
  });

  it('shows a seller only their own bills, without customer details', async () => {
    const w = await world();
    try {
      await w.sale(1000, minus(tue, 300));
      const refunded = await w.sale(500, minus(tue, 300));
      await w.q(`INSERT INTO refunds(order_id,shop_order_id,amount_paise,reason,bearer,status)
        VALUES($1,$2,100,'damaged','seller','completed')`, [refunded.order, refunded.id]);
      await w.sale(900, minus(tue, 300), w.otherShop);
      await generateSellerBills(w.db.pool, tue);
      const mine = await w.token(w.seller), theirs = await w.token(w.other);
      const get = (url: string, headers?: Record<string, string>) => w.app.inject({ url, headers });
      expect((await get('/seller/bills')).statusCode).toBe(401);
      const list = (await get('/seller/bills', mine)).json().bills;
      expect(list).toHaveLength(1);
      // The seller-borne refund was completed before this bill, so it is deducted in this same bill.
      expect(list[0]).toMatchObject({ gross: '1500', deductions: '100', net: '1400', state: 'due', overdue: false, reference: null });
      expect((await get('/seller/bills', theirs)).json().bills[0]).toMatchObject({ net: '900' });
      expect((await get('/seller/bills', await w.token(w.customer))).json().bills).toHaveLength(0);
      const detail = (await get('/seller/bills/' + list[0].id, mine)).json();
      expect(detail.lines).toHaveLength(3);
      expect(detail.lines.filter((l: { type: string }) => l.type === 'order')).toHaveLength(2);
      expect(detail.lines).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'refund', amount: '-100', reason: 'damaged', shopName: 'Statement shop' })]));
      expect(JSON.stringify(detail)).not.toMatch(/Secret street|customer|phone|address/i);
      expect((await get('/seller/bills/' + list[0].id, theirs)).statusCode).toBe(404);
      expect((await get('/seller/bills/not-a-uuid', mine)).statusCode).toBe(400);
      // The following bill is separate and never repeats the first one's lines.
      await w.sale(800, minus(fri, 300));
      w.setNow(fri);
      await generateSellerBills(w.db.pool, fri);
      const second = (await get('/seller/bills', mine)).json().bills[0];
      expect(second).toMatchObject({ gross: '800', deductions: '0', net: '800' });
      expect((await get('/seller/bills/' + second.id, mine)).json().lines).toHaveLength(1);
      // Overdue after the deadline, then paid.
      w.setNow(new Date('2026-12-23T13:31:00Z'));
      expect((await get('/seller/bills', mine)).json().bills.find((b: { id: string }) => b.id === list[0].id).overdue).toBe(true);
      await w.q("UPDATE payouts SET status='paid',utr_ref='UTR000111222',paid_at=$1 WHERE id=$2", [fri, list[0].id]);
      const paid = (await get('/seller/bills', mine)).json().bills.find((b: { id: string }) => b.id === list[0].id);
      expect(paid).toMatchObject({ state: 'paid', overdue: false, reference: 'UTR000111222' });
      const next = (await get('/seller/bills/next', mine)).json();
      expect(next).toMatchObject({ sellerId: w.seller });
      expect(next.cutoff).toBe(fri.toISOString());
    } finally { await w.db.cleanup(); }
  });

  it('reconciles healthy data and flags a broken bill or a missed order', async () => {
    const w = await world();
    try {
      await w.sale(1000, minus(tue, 300));
      await generateSellerBills(w.db.pool, tue);
      const clean = await reconcileSellerBills(w.db.pool, tue);
      expect(clean.ok).toBe(true);
      expect(clean.checks.every((c) => c.problems === 0)).toBe(true);
      expect(clean.totals).toEqual([{ status: 'ready', bills: 1, net: '1000' }]);
      // An eligible order that appears after the run was recorded must be noticed.
      await w.sale(250, minus(tue, 500));
      const missed = await reconcileSellerBills(w.db.pool, tue);
      expect(missed.ok).toBe(false);
      expect(missed.checks.find((c) => c.name.startsWith('Billable orders'))?.problems).toBe(1);
      // A tampered bill is caught on its totals.
      await w.q("UPDATE payout_lines SET amount_paise=amount_paise+1");
      const broken = await reconcileSellerBills(w.db.pool, tue);
      expect(broken.checks.find((c) => c.name.startsWith('Every bill equals'))?.problems).toBe(1);
      expect(broken.checks.find((c) => c.name.startsWith('Gross and deductions'))?.problems).toBe(1);
      // The admin route is finance only.
      const adminHeaders = { authorization: 'Bearer ' + await adminSession(w.db.pool, PEPPER, w.admin, +tue) };
      expect((await w.app.inject({ url: '/admin/seller-bills/reconciliation' })).statusCode).toBe(401);
      const api = (await w.app.inject({ url: '/admin/seller-bills/reconciliation', headers: adminHeaders })).json();
      expect(api).toMatchObject({ ok: false, cutoff: tue.toISOString() });
    } finally { await w.db.cleanup(); }
  });

  it('serves the next-bill preview to finance only', async () => {
    const w = await world();
    try {
      await w.sale(1000, minus(tue, 300));
      const url = '/admin/seller-settlements/preview?sellerId=';
      expect((await w.app.inject({ url: url + w.seller })).statusCode).toBe(401);
      const headers = { authorization: 'Bearer ' + await adminSession(w.db.pool, PEPPER, w.admin, +tue) };
      expect((await w.app.inject({ url: '/admin/seller-settlements/preview?sellerId=nope', headers })).statusCode).toBe(400);
      const res = (await w.app.inject({ url: url + w.seller, headers })).json();
      expect(res).toMatchObject({ sellerId: w.seller, billable: { count: 1, amount: '1000' }, net: '1000', willBill: true });
      expect(res.cutoff).toBe(fri.toISOString());
    } finally { await w.db.cleanup(); }
  });
});
