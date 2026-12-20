import { describe, expect, it } from 'vitest';
import { generateSellerBills } from '../src/services/seller-bills.js';
import { createScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';
import { buildApp } from '../src/app.js';
import { MockGateway } from '../src/services/gateway.js';
import { generateOpaqueToken } from '../src/services/crypto.js';

const tue = new Date('2026-12-22T13:30:00Z');
const fri = new Date('2026-12-25T07:30:00Z');
const minus = (from: Date, minutes: number) => new Date(+from - minutes * 60000);
const PEPPER = 'test-auth-pepper-0123456789abcdef';

async function world() {
  const db = await createScratchDatabase();
  const q = db.pool.query.bind(db.pool);
  const user = async (phone: string) => (await q('INSERT INTO users(phone) VALUES($1) RETURNING id', [phone])).rows[0].id;
  const seller = await user('+919000008601'), customer = await user('+919000008602'), admin = await user('+919000008603');
  const shop = (await q(`INSERT INTO shops(seller_user_id,name,address_text,lat,lng,onboarding_status)
    VALUES($1,'Pay shop','Demo',0,0,'approved') RETURNING id`, [seller])).rows[0].id;
  const sale = async (amount: number, deliveredAt: Date) => {
    const order = (await q(`INSERT INTO orders(customer_id,mode,status,payment_status,delivery_address_text,
      delivery_lat,delivery_lng,rule_version,distance_m,town_pricing,items_total_paise,platform_fee_paise,
      delivery_fee_paise,gst_paise,total_payable_paise,completed_at)
      VALUES($1,'on_demand','completed','paid','Test',0,0,1,100,true,$2,0,0,0,$2,$3) RETURNING id`,
      [customer, amount + 1, deliveredAt])).rows[0].id;
    await q(`INSERT INTO shop_orders(order_id,shop_id,status,items_total_paise,commission_paise,seller_payable_paise)
      VALUES($1,$2,'delivered',$3,1,$4)`, [order, shop, amount + 1, amount]);
    await q(`INSERT INTO deliveries(order_id,mode,status,full_fee_paise,driver_earning_paise,delivered_at)
      VALUES($1,'on_demand','delivered',0,0,$2)`, [order, deliveredAt]);
  };
  const verify = () => q(`INSERT INTO payout_accounts(owner_user_id,kind,holder_name,upi_id_cipher,verified_at)
    VALUES($1,'upi','Seller','cipher',$2)`, [seller, tue]);
  let nowMs = +tue;
  const app = db.registerApp(await buildApp({ pool: db.pool, corsOrigin: 'http://localhost:3000',
    otpPepper: 'test-otp-pepper-0123456789abcdef', authTokenPepper: PEPPER, logLevel: 'silent',
    nowFn: () => nowMs, paymentGateway: new MockGateway(generateOpaqueToken()) }));
  const headers = { authorization: 'Bearer ' + await adminSession(db.pool, PEPPER, admin, nowMs) };
  const call = (path: string, body?: object, h: Record<string, string> = headers) =>
    app.inject({ method: 'POST', url: '/admin/seller-bills/' + path, headers: h, payload: body });
  const bill = async (n = 0) => (await q("SELECT * FROM payouts WHERE kind='seller' ORDER BY cutoff_at")).rows[n];
  return { db, q, seller, sale, verify, app, headers, call, bill, setNow: (ms: number) => { nowMs = ms; } };
}

describe('recording seller bill payments (real Postgres)', () => {
  it('pays a bill once, checking amount, destination and reference', async () => {
    const w = await world();
    try {
      await w.sale(1000, minus(tue, 300));
      await generateSellerBills(w.db.pool, tue);
      const b = await w.bill();
      const pay = (body: object, h?: Record<string, string>) => w.call(b.id + '/pay', body, h);
      const ok = { expectedNet: '1000', reference: 'UTR123456789' };
      expect((await pay(ok, {})).statusCode).toBe(401);
      expect((await pay({ ...ok, reference: 'x' })).statusCode).toBe(400);
      expect((await pay({ ...ok, extra: 1 })).statusCode).toBe(400);
      // No verified destination yet.
      expect((await pay(ok)).statusCode).toBe(409);
      await w.verify();
      // Wrong amount, unknown bill.
      expect((await pay({ ...ok, expectedNet: '999' })).statusCode).toBe(409);
      expect((await w.call('00000000-0000-4000-8000-000000000000/pay', ok)).statusCode).toBe(404);
      const paid = await pay(ok);
      expect(paid.statusCode, paid.body).toBe(200);
      expect(paid.json()).toMatchObject({ status: 'paid', net: '1000', reference: 'UTR123456789', repeated: false });
      const row = await w.bill();
      expect(row).toMatchObject({ status: 'paid', utr_ref: 'UTR123456789', paid_by: expect.any(String) });
      expect(row.payout_account_id).not.toBeNull();
      expect(row.failure_reason).toBeNull();
      // Repeating the same reference is safe; a different one is refused.
      expect((await pay(ok)).json()).toMatchObject({ status: 'paid', repeated: true });
      expect((await pay({ ...ok, reference: 'UTR999999999' })).statusCode).toBe(409);
      expect((await w.call(b.id + '/fail', { reason: 'Bank rejected the transfer' })).statusCode).toBe(409);
      const list = (await w.app.inject({ url: '/admin/seller-bills', headers: w.headers })).json().bills[0];
      expect(list).toMatchObject({ status: 'paid', reference: 'UTR123456789', overdue: false, destinationVerified: true });
      expect((await w.q("SELECT count(*)::int AS n FROM audit_logs WHERE action='admin.seller_bill.pay'")).rows[0].n).toBeGreaterThan(0);
    } finally { await w.db.cleanup(); }
  });

  it('marks a failed transfer, shows it overdue after the deadline and lets finance pay again', async () => {
    const w = await world();
    try {
      await w.sale(1000, minus(tue, 300));
      await w.verify();
      await generateSellerBills(w.db.pool, tue);
      const b = await w.bill();
      expect((await w.call(b.id + '/fail', { reason: 'no' })).statusCode).toBe(400);
      const failed = await w.call(b.id + '/fail', { reason: 'Bank rejected the transfer' });
      expect(failed.json()).toMatchObject({ status: 'failed', reason: 'Bank rejected the transfer' });
      expect((await w.call(b.id + '/fail', { reason: 'Bank rejected again' })).statusCode).toBe(409);
      w.setNow(+new Date('2026-12-23T13:30:01Z'));
      const later = (await w.q("INSERT INTO users(phone) VALUES('+919000008604') RETURNING id")).rows[0].id;
      const headers = { authorization: 'Bearer ' + await adminSession(w.db.pool, PEPPER, later, +new Date('2026-12-23T13:30:01Z')) };
      const list = (await w.app.inject({ url: '/admin/seller-bills', headers })).json().bills[0];
      expect(list).toMatchObject({ status: 'failed', failureReason: 'Bank rejected the transfer', overdue: true });
      const paid = await w.call(b.id + '/pay', { expectedNet: '1000', reference: 'UTR555555555' }, headers);
      expect(paid.statusCode, paid.body).toBe(200);
      expect(await w.bill()).toMatchObject({ status: 'paid', failure_reason: null, utr_ref: 'UTR555555555' });
    } finally { await w.db.cleanup(); }
  });

  it('records one payment when two clicks race and never reuses a reference on another bill', async () => {
    const w = await world();
    try {
      await w.sale(1000, minus(tue, 300));
      await w.verify();
      await generateSellerBills(w.db.pool, tue);
      const first = await w.bill();
      const results = await Promise.all([
        w.call(first.id + '/pay', { expectedNet: '1000', reference: 'UTR111111111' }),
        w.call(first.id + '/pay', { expectedNet: '1000', reference: 'UTR222222222' }),
      ]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect((await w.q("SELECT count(*)::int AS n FROM payouts WHERE status='paid'")).rows[0].n).toBe(1);
      const winner = (await w.bill()).utr_ref;
      await w.sale(500, minus(fri, 300));
      await generateSellerBills(w.db.pool, fri);
      const second = await w.bill(1);
      expect((await w.call(second.id + '/pay', { expectedNet: '500', reference: winner })).statusCode).toBe(409);
      expect((await w.bill(1)).status).toBe('ready');
      expect((await w.call(second.id + '/pay', { expectedNet: '500', reference: 'UTR333333333' })).statusCode).toBe(200);
      // A tampered statement is refused even with a matching headline amount.
      await w.sale(700, minus(new Date('2026-12-29T13:30:00Z'), 300));
      await generateSellerBills(w.db.pool, new Date('2026-12-29T13:30:00Z'));
      const third = await w.bill(2);
      await w.q("UPDATE payout_lines SET amount_paise=amount_paise+1 WHERE payout_id=$1", [third.id]);
      expect((await w.call(third.id + '/pay', { expectedNet: '700', reference: 'UTR444444444' })).statusCode).toBe(409);
      expect((await w.bill(2)).status).toBe('ready');
    } finally { await w.db.cleanup(); }
  });
  it('refuses a balanced-looking bill if the same order is over-allocated across cycles', async () => {
    const w=await world();
    try {
      await w.sale(1000,minus(tue,300));
      await w.verify();
      await generateSellerBills(w.db.pool,tue);
      const first=await w.bill();
      const order=(await w.q("SELECT ref_id FROM payout_lines WHERE payout_id=$1 AND ref_type='shop_order'",[first.id])).rows[0].ref_id;
      const extra=(await w.q(`INSERT INTO payouts(kind,owner_user_id,cutoff_at,due_at,gross_paise,deductions_paise,net_paise,status)
        VALUES('seller',$1,$2,$2,100,0,100,'ready') RETURNING id`,[w.seller,fri])).rows[0].id;
      await w.q("INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise) VALUES($1,'shop_order',$2,100)",[extra,order]);
      expect((await w.call(first.id+'/pay',{expectedNet:'1000',reference:'UTR111222333'})).statusCode).toBe(409);
      expect((await w.bill()).status).toBe('ready');
    } finally { await w.db.cleanup(); }
  });

});
