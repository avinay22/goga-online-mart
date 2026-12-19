import {expect,it} from 'vitest';
import {sellerCycle,sellerPreview} from '../src/routes/seller-preview.js';
import {createScratchDatabase} from './helpers/db.js';
import {adminSession} from './helpers/admin.js';
import {buildApp} from '../src/app.js';
import {MockGateway} from '../src/services/gateway.js';
import {generateOpaqueToken} from '../src/services/crypto.js';

const now = new Date('2026-12-22T04:30:00Z');
it('uses Tuesday and Friday 10 AM IST across week boundaries',()=>{
  const at=(stamp:string)=>sellerCycle(new Date(stamp)).cutoff.toISOString();
  expect(at('2026-12-22T04:29:59Z')).toBe('2026-12-18T04:30:00.000Z');
  expect(at(now.toISOString())).toBe(now.toISOString());
  expect(at('2026-12-24T23:59:59Z')).toBe(now.toISOString());
  expect(at('2026-12-25T04:30:00Z')).toBe('2026-12-25T04:30:00.000Z');
  expect(sellerCycle(now).deliveredBy.toISOString()).toBe('2026-12-22T02:30:00.000Z');
});

it('previews claim holds and later seller deductions without writing payout records',async()=>{
  const db=await createScratchDatabase();
  try {
    const q=db.pool.query.bind(db.pool);
    const user=async(phone:string)=>(await q('INSERT INTO users(phone) VALUES($1) RETURNING id',[phone])).rows[0].id;
    const seller=await user('+919000008401'), customer=await user('+919000008402'), admin=await user('+919000008403');
    const shop=(await q(`INSERT INTO shops(seller_user_id,name,address_text,lat,lng,onboarding_status)
      VALUES($1,'Test shop','Demo',0,0,'approved') RETURNING id`,[seller])).rows[0].id;
    const sale=async(amount:number,age=120)=>{
      const order=(await q(`INSERT INTO orders(customer_id,mode,status,payment_status,delivery_address_text,
        delivery_lat,delivery_lng,rule_version,distance_m,town_pricing,items_total_paise,platform_fee_paise,
        delivery_fee_paise,gst_paise,total_payable_paise,completed_at)
        VALUES($1,'on_demand','completed','paid','Test',0,0,1,100,true,$2,0,0,0,$2,$3) RETURNING id`,
        [customer,amount+1,new Date(+now-age*60000)])).rows[0].id;
      const id=(await q(`INSERT INTO shop_orders(order_id,shop_id,status,items_total_paise,commission_paise,seller_payable_paise)
        VALUES($1,$2,'delivered',$3,1,$4) RETURNING id`,[order,shop,amount+1,amount])).rows[0].id;
      await q(`INSERT INTO deliveries(order_id,mode,status,full_fee_paise,driver_earning_paise,delivered_at)
        SELECT id,mode,'delivered',0,0,completed_at FROM orders WHERE id=$1`,[order]);
      return {id,order};
    };
    const view=()=>sellerPreview(db.pool,seller,now);
    const first=await sale(100);
    await sale(200,119);
    expect(await view()).toMatchObject({gross:'100',verified:false,payable:'0'});
    await q(`INSERT INTO payout_accounts(owner_user_id,kind,holder_name,upi_id_cipher,verified_at)
      VALUES($1,'upi','Test','placeholder',$2)`,[seller,now]);
    await q(`INSERT INTO issue_reports(order_id,shop_order_id,reporter_id,reason,refund_paise)
      VALUES($1,$2,$3,'Missing item',99)`,[first.order,first.id,customer]);
    expect(await view()).toMatchObject({gross:'100',held:'99',payable:'1'});
    await q("UPDATE issue_reports SET status='rejected'");
    const payout=(await q(`INSERT INTO payouts(kind,owner_user_id,cutoff_at,gross_paise,net_paise,status,paid_at,utr_ref)
      VALUES('seller',$1,$2,100,100,'paid',$2,'TEST-ONLY') RETURNING id`,[seller,now])).rows[0].id;
    await q("INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise) VALUES($1,'shop_order',$2,100)",[payout,first.id]);
    await q(`INSERT INTO refunds(order_id,shop_order_id,amount_paise,reason,bearer,status)
      VALUES($1,$2,40,'damaged','seller','completed'),($1,$2,5,'other','platform','completed')`,[first.order,first.id]);
    expect(await view()).toMatchObject({gross:'0',deductions:'40',payable:'0',carryForward:'40'});
    await sale(41);
    expect(await view()).toMatchObject({net:'1',payable:'1'});
    await q(`INSERT INTO payout_lines(payout_id,ref_type,ref_id,amount_paise)
      SELECT $1,'refund_adjustment',id,-40 FROM refunds WHERE bearer='seller'`,[payout]);
    const pepper='test-auth-pepper-0123456789abcdef';
    const app=db.registerApp(await buildApp({pool:db.pool,corsOrigin:'http://localhost:3000',
      otpPepper:'test-otp-pepper-0123456789abcdef',authTokenPepper:pepper,logLevel:'silent',
      nowFn:()=>+now,paymentGateway:new MockGateway(generateOpaqueToken())}));
    const url='/admin/seller-settlements/preview?sellerId='+seller;
    expect((await app.inject({url})).statusCode).toBe(401);
    const token=await adminSession(db.pool,pepper,admin,+now);
    const response=await app.inject({url,headers:{authorization:'Bearer '+token}});
    expect(response.statusCode,response.body).toBe(200);
    expect(response.json()).toMatchObject({payable:'41',deductions:'0'});
    expect((await sellerPreview(db.pool,customer,now)).lines).toEqual([]);
    await q(`INSERT INTO refunds(order_id,amount_paise,reason,bearer,status)
      VALUES($1,5,'damaged','seller','completed')`,[first.order]);
    expect(await view()).toMatchObject({review:true,payable:'0'});
    expect(response.body).not.toContain('placeholder');
    expect((await q('SELECT id FROM payouts')).rowCount).toBe(1);
    expect((await q('SELECT id FROM payout_lines')).rowCount).toBe(2);
  } finally { await db.cleanup(); }
});
