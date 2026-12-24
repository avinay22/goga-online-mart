import { describe, expect, it } from 'vitest';
import { generateSellerBills, runSellerBills, sellerNextBill } from '../src/services/seller-bills.js';
import { createScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';
import { buildApp } from '../src/app.js';
import { MockGateway } from '../src/services/gateway.js';
import { generateOpaqueToken } from '../src/services/crypto.js';

// Tuesday 19:00 IST: a bill has just closed. Orders delivered before 17:00 IST are in it.
const tue = new Date('2026-12-22T13:30:00Z');
const fri = new Date('2026-12-25T07:30:00Z');
const minus = (from: Date, minutes: number) => new Date(+from - minutes * 60000);

async function world() {
  const db = await createScratchDatabase();
  const q = db.pool.query.bind(db.pool);
  const user = async (phone: string) => (await q('INSERT INTO users(phone) VALUES($1) RETURNING id', [phone])).rows[0].id;
  const seller = await user('+919000008501'), customer = await user('+919000008502'), admin = await user('+919000008503');
  const shop = (await q(`INSERT INTO shops(seller_user_id,name,address_text,lat,lng,onboarding_status)
    VALUES($1,'Bill shop','Demo',0,0,'approved') RETURNING id`, [seller])).rows[0].id;
  const sale = async (amount: number, deliveredAt: Date, payment = 'paid') => {
    const order = (await q(`INSERT INTO orders(customer_id,mode,status,payment_status,delivery_address_text,
      delivery_lat,delivery_lng,rule_version,distance_m,town_pricing,items_total_paise,platform_fee_paise,
      delivery_fee_paise,gst_paise,total_payable_paise,completed_at)
      VALUES($1,'on_demand','completed',$4,'Test',0,0,1,100,true,$2,0,0,0,$2,$3) RETURNING id`,
      [customer, amount + 1, deliveredAt, payment])).rows[0].id;
    const id = (await q(`INSERT INTO shop_orders(order_id,shop_id,status,items_total_paise,commission_paise,seller_payable_paise)
      VALUES($1,$2,'delivered',$3,1,$4) RETURNING id`, [order, shop, amount + 1, amount])).rows[0].id;
    await q(`INSERT INTO deliveries(order_id,mode,status,full_fee_paise,driver_earning_paise,delivered_at)
      VALUES($1,'on_demand','delivered',0,0,$2)`, [order, deliveredAt]);
    return { id, order };
  };
  const bills = async () => (await q("SELECT * FROM payouts WHERE kind='seller' ORDER BY cutoff_at")).rows;
  return { db, q, seller, customer, admin, shop, sale, bills };
}

describe('seller bills (real Postgres)', () => {
  it('bills each delivered order once, locks the bill and waits out the claim window', async () => {
    const w = await world();
    try {
      const a = await w.sale(1000, minus(tue, 120));
      await w.sale(500, minus(tue, 300));
      await w.sale(700, minus(tue, 119));          // inside the two-hour claim window: next bill
      await w.sale(900, minus(tue, 600), 'refunded'); // fully refunded: never billed
      const first = await generateSellerBills(w.db.pool, tue);
      expect(first.failed).toBe(0);
      expect(first.bills).toHaveLength(1);
      const [bill] = await w.bills();
      expect(bill).toMatchObject({ gross_paise: '1500', deductions_paise: '0', net_paise: '1500', status: 'ready' });
      expect(bill.due_at.toISOString()).toBe('2026-12-23T13:30:00.000Z');
      expect(bill.cutoff_at.toISOString()).toBe(tue.toISOString());
      expect((await w.q('SELECT count(*)::int AS n FROM payout_lines WHERE payout_id=$1', [bill.id])).rows[0].n).toBe(2);
      // Running again creates nothing and changes nothing.
      expect((await generateSellerBills(w.db.pool, tue)).bills).toHaveLength(0);
      expect((await w.bills())).toHaveLength(1);
      // The next bill picks up the order that was inside the claim window, never the first two again.
      const next = await generateSellerBills(w.db.pool, fri);
      expect(next.bills).toMatchObject([{ net: '700' }]);
      const all = await w.bills();
      expect(all.map((b) => b.net_paise)).toEqual(['1500', '700']);
      expect(all[1].due_at.toISOString()).toBe('2026-12-26T04:30:00.000Z');
      expect(a.id).toBeTruthy();
    } finally { await w.db.cleanup(); }
  });

  it('pays the undisputed amount and releases only the remaining dispute once rejected', async () => {
    const w = await world();
    try {
      const held = await w.sale(1000, minus(tue, 300));
      await w.sale(200, minus(tue, 300));
      await w.q(`INSERT INTO issue_reports(order_id,shop_order_id,reporter_id,reason,refund_paise)
        VALUES($1,$2,$3,'Missing item',99)`, [held.order, held.id, w.customer]);
      expect((await generateSellerBills(w.db.pool, tue)).bills).toMatchObject([{ net: '1101' }]);
      await w.q("UPDATE issue_reports SET status='rejected'");
      expect((await generateSellerBills(w.db.pool, fri)).bills).toMatchObject([{ net: '99' }]);
      // A driver's customer-unavailable report on the same kind of order must not block billing.
      const other = await w.sale(300, minus(fri, 300));
      const driver = (await w.q("INSERT INTO users(phone) VALUES('+919000008599') RETURNING id")).rows[0].id;
      await w.q("INSERT INTO issue_reports(order_id,reporter_id,reason) VALUES($1,$2,'Customer unavailable')", [other.order, driver]);
      const later = new Date('2026-12-29T13:30:00Z');
      expect((await generateSellerBills(w.db.pool, later)).bills).toMatchObject([{ net: '300' }]);
    } finally { await w.db.cleanup(); }
  });

  it('settles 800 of 1000 rupees, keeps the pending 200 and offsets the completed refund once', async () => {
    const w = await world();
    try {
      const sale = await w.sale(100000, minus(tue, 300));
      const issue = (await w.q(`INSERT INTO issue_reports(order_id,shop_order_id,reporter_id,reason,refund_paise)
        VALUES($1,$2,$3,'Missing item',20000) RETURNING id`, [sale.order,sale.id,w.customer])).rows[0].id;
      const before = await sellerNextBill(w.db.pool,w.seller,minus(tue,60));
      expect(before).toMatchObject({ net:'80000', billable:{amount:'80000'}, held:{amount:'20000'},
        orders:[{amount:'100000',billableAmount:'80000',heldAmount:'20000',waitingAmount:'0',status:'partially_held'}] });
      const first = await Promise.all([generateSellerBills(w.db.pool,tue),generateSellerBills(w.db.pool,tue)]);
      expect(first.flatMap(x=>x.bills).map(b=>b.net)).toEqual(['80000']);
      await w.q("UPDATE issue_reports SET status='approved',bearer='seller',decided_by=$2,decided_at=now() WHERE id=$1",[issue,w.admin]);
      const refund=(await w.q(`INSERT INTO refunds(order_id,shop_order_id,amount_paise,reason,bearer,status)
        VALUES($1,$2,20000,'damaged','seller','processing') RETURNING id`,[sale.order,sale.id])).rows[0].id;
      const pending=await sellerNextBill(w.db.pool,w.seller,minus(fri,60));
      expect(pending).toMatchObject({net:'0',held:{amount:'20000'},willBill:false});
      expect((await generateSellerBills(w.db.pool,fri)).bills).toHaveLength(0);
      await w.q("UPDATE refunds SET status='completed' WHERE id=$1",[refund]);
      const later=new Date('2026-12-29T13:30:00Z');
      const resolved=await sellerNextBill(w.db.pool,w.seller,minus(later,60));
      expect(resolved).toMatchObject({net:'0',billable:{amount:'20000'},held:{amount:'0'},deductions:{amount:'20000'},willBill:false});
      expect((await generateSellerBills(w.db.pool,later)).bills).toHaveLength(0);
      const next=new Date('2027-01-01T07:30:00Z');
      await w.sale(30000,minus(next,300));
      expect((await generateSellerBills(w.db.pool,next)).bills).toMatchObject([{net:'30000'}]);
      expect((await w.q(`SELECT sum(amount_paise)::text total,count(*)::int n FROM payout_lines
        WHERE ref_type='shop_order' AND ref_id=$1`,[sale.id])).rows[0]).toEqual({total:'100000',n:2});
      expect((await w.q(`SELECT amount_paise::text amount FROM payout_lines
        WHERE ref_type='refund_adjustment' AND ref_id=$1`,[refund])).rows).toEqual([{amount:'-20000'}]);
      expect((await generateSellerBills(w.db.pool,new Date('2027-01-05T13:30:00Z'))).bills).toHaveLength(0);
    } finally { await w.db.cleanup(); }
  });

  it('fully holds unknown and unallocated complaint amounts, but not a separate clean order', async () => {
    const w=await world();
    try {
      const unknown=await w.sale(1000,minus(tue,300));
      const unallocated=await w.sale(700,minus(tue,300));
      await w.sale(500,minus(tue,300));
      const capped=await w.sale(600,minus(tue,300));
      await w.q(`INSERT INTO issue_reports(order_id,shop_order_id,reporter_id,reason,refund_paise)
        VALUES($1,$2,$3,'Unknown amount',NULL),($4,NULL,$3,'Unknown allocation',99),
        ($5,$6,$3,'Claim A',400),($5,$6,$3,'Claim B',400)`,
        [unknown.order,unknown.id,w.customer,unallocated.order,capped.order,capped.id]);
      const before=await sellerNextBill(w.db.pool,w.seller,minus(tue,60));
      expect(before).toMatchObject({billable:{amount:'500'},held:{amount:'2300'},net:'500'});
      expect((await generateSellerBills(w.db.pool,tue)).bills).toMatchObject([{net:'500'}]);
      await w.q("UPDATE issue_reports SET status='rejected'");
      expect((await generateSellerBills(w.db.pool,fri)).bills).toMatchObject([{net:'2300'}]);
      expect((await generateSellerBills(w.db.pool,new Date('2026-12-29T13:30:00Z'))).bills).toHaveLength(0);
    } finally { await w.db.cleanup(); }
  });

  it('keeps global refund uniqueness and per-bill seller allocation uniqueness', async () => {
    const w=await world();
    try {
      const s=await w.sale(1000,minus(tue,300));
      await generateSellerBills(w.db.pool,tue);
      const bill=(await w.bills())[0];
      await expect(w.q("INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise) VALUES($1,'shop_order',$2,1)",[bill.id,s.id])).rejects.toThrow();
      const refund=(await w.q(`INSERT INTO refunds(order_id,shop_order_id,amount_paise,reason,bearer,status)
        VALUES($1,$2,100,'damaged','seller','completed') RETURNING id`,[s.order,s.id])).rows[0].id;
      await w.sale(200,minus(fri,300));
      await generateSellerBills(w.db.pool,fri);
      await expect(w.q("INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise) VALUES($1,'refund_adjustment',$2,-100)",[bill.id,refund])).rejects.toThrow();
    } finally { await w.db.cleanup(); }
  });

  it('deducts a seller-borne refund once and carries a negative total forward without billing', async () => {
    const w = await world();
    try {
      const a = await w.sale(1000, minus(tue, 300));
      await generateSellerBills(w.db.pool, tue);
      await w.q(`INSERT INTO refunds(order_id,shop_order_id,amount_paise,reason,bearer,status)
        VALUES($1,$2,400,'damaged','seller','completed'),($1,$2,50,'other','platform','completed')`, [a.order, a.id]);
      await w.sale(300, minus(fri, 300));
      // 300 earned, 400 owed: no bill, and nothing is consumed.
      expect((await generateSellerBills(w.db.pool, fri)).bills).toHaveLength(0);
      expect(await w.bills()).toHaveLength(1);
      expect((await w.q("SELECT count(*)::int AS n FROM payout_lines WHERE ref_type='refund_adjustment'")).rows[0].n).toBe(0);
      // The next bill settles both: 300 + 500 - 400.
      await w.sale(500, minus(new Date('2026-12-29T13:30:00Z'), 300));
      const third = await generateSellerBills(w.db.pool, new Date('2026-12-29T13:30:00Z'));
      expect(third.bills).toMatchObject([{ net: '400' }]);
      const [, bill] = await w.bills();
      expect(bill).toMatchObject({ gross_paise: '800', deductions_paise: '400', net_paise: '400' });
      const lines = (await w.q('SELECT ref_type,amount_paise::text AS amount FROM payout_lines WHERE payout_id=$1 ORDER BY ref_type,amount_paise', [bill.id])).rows;
      expect(lines).toEqual([
        { ref_type: 'refund_adjustment', amount: '-400' },
        { ref_type: 'shop_order', amount: '300' },
        { ref_type: 'shop_order', amount: '500' },
      ]);
      // Nothing is deducted or paid a second time.
      expect((await generateSellerBills(w.db.pool, new Date('2027-01-01T13:30:00Z'))).bills).toHaveLength(0);
      expect(await w.bills()).toHaveLength(2);
    } finally { await w.db.cleanup(); }
  });

  it('creates one bill when two runs overlap and the scheduler works once per cut-off', async () => {
    const w = await world();
    try {
      await w.sale(1000, minus(tue, 300));
      const both = await Promise.all([generateSellerBills(w.db.pool, tue), generateSellerBills(w.db.pool, tue)]);
      expect(both.reduce((n, r) => n + r.bills.length, 0)).toBe(1);
      expect(await w.bills()).toHaveLength(1);
      expect(await runSellerBills(w.db.pool, () => +tue)).toBeNull();
      await w.sale(200, minus(fri, 300));
      expect(await runSellerBills(w.db.pool, () => +fri)).toMatchObject({ bills: [{ net: '200' }] });
      expect(await runSellerBills(w.db.pool, () => +fri)).toBeNull();
      expect((await w.q('SELECT count(*)::int AS n FROM seller_bill_runs')).rows[0].n).toBe(2);
    } finally { await w.db.cleanup(); }
  });

  it('lists bills with overdue and destination status for finance only', async () => {
    const w = await world();
    try {
      await w.sale(1000, minus(tue, 300));
      let nowMs = +tue;
      const pepper = 'test-auth-pepper-0123456789abcdef';
      const app = w.db.registerApp(await buildApp({ pool: w.db.pool, corsOrigin: 'http://localhost:3000',
        otpPepper: 'test-otp-pepper-0123456789abcdef', authTokenPepper: pepper, logLevel: 'silent',
        nowFn: () => nowMs, paymentGateway: new MockGateway(generateOpaqueToken()) }));
      expect((await app.inject({ url: '/admin/seller-bills' })).statusCode).toBe(401);
      const headers = { authorization: 'Bearer ' + await adminSession(w.db.pool, pepper, w.admin, nowMs) };
      const run = () => app.inject({ method: 'POST', url: '/admin/seller-bills/run', headers });
      expect((await run()).json()).toMatchObject({ created: 1, failed: 0 });
      expect((await run()).json()).toMatchObject({ created: 0 });
      const list = (await app.inject({ url: '/admin/seller-bills', headers })).json();
      expect(list.bills).toHaveLength(1);
      expect(list.bills[0]).toMatchObject({ sellerId: w.seller, shops: 'Bill shop', net: '1000', status: 'ready',
        overdue: false, destinationVerified: false, lines: 1 });
      nowMs = +new Date('2026-12-23T13:30:01Z');
      const later = (await w.q("INSERT INTO users(phone) VALUES('+919000008504') RETURNING id")).rows[0].id;
      headers.authorization = 'Bearer ' + await adminSession(w.db.pool, pepper, later, nowMs);
      expect((await app.inject({ url: '/admin/seller-bills', headers })).json().bills[0].overdue).toBe(true);
      expect((await w.q("SELECT count(*)::int AS n FROM audit_logs WHERE action='admin.seller_bills.run'")).rows[0].n).toBe(2);
    } finally { await w.db.cleanup(); }
  });
});
