import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { MockGateway } from '../src/services/gateway.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';
import { RefundService } from '../src/services/refunds.js';
import { generateSellerBills, sellerNextBill } from '../src/services/seller-bills.js';
import { createScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';

const PEPPER='test-claim-auth-pepper-0123456789abcdef';
const tue=new Date('2026-12-22T13:30:00Z');
const fri=new Date('2026-12-25T07:30:00Z');
const start=+tue-60*60000;
// Synthetic JPEG-framed bytes: validates evidence transport/encryption, not image content.
const image=Buffer.from([255,216,1,2,3,4,5,6,7,8,255,217]).toString('base64');
async function world(perishable=false,fee=1000) {
  const db=await createScratchDatabase();
  const q=db.pool.query.bind(db.pool);
  let now=start;
  const gateway=new MockGateway(generateOpaqueToken());
  const user=async(phone:string)=>(await q('INSERT INTO users(phone) VALUES($1) RETURNING id',[phone])).rows[0].id as string;
  const seller=await user('+919000009101'), customer=await user('+919000009102'),
    other=await user('+919000009103'), admin=await user('+919000009104');
  async function token(uid:string) {
    const t=generateOpaqueToken();
    await q('INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at) VALUES($1,$2,$3,$4)',
      [uid,uid,hmacSha256Hex(PEPPER,t),new Date(+fri+86400000)]);
    return {authorization:'Bearer '+t};
  }
  const auth=await token(customer), stranger=await token(other);
  const staff={authorization:'Bearer '+await adminSession(db.pool,PEPPER,admin,now)};
  const shop=(await q("INSERT INTO shops(seller_user_id,name,address_text,lat,lng,onboarding_status) VALUES($1,'Shop','Test',0,0,'approved') RETURNING id",[seller])).rows[0].id;
  const product=(await q(`INSERT INTO products(shop_id,category_id,name,price_paise,is_active,is_perishable)
    SELECT $1,id,'Item',20000,NOT $2,$2 FROM categories WHERE slug='pharmacy' RETURNING id`,[shop,perishable])).rows[0].id;
  const delivered=new Date(+tue-125*60000);
  const order=(await q(`INSERT INTO orders(customer_id,mode,status,payment_status,delivery_address_text,
    delivery_lat,delivery_lng,rule_version,distance_m,town_pricing,items_total_paise,platform_fee_paise,delivery_fee_paise,gst_paise,total_payable_paise,completed_at)
    VALUES($1,'on_demand','completed','paid','Test',0,0,1,100,true,100000,$2::bigint,0,0,100000+$2::bigint,$3) RETURNING id`,[customer,fee,delivered])).rows[0].id;
  const shopOrder=(await q(`INSERT INTO shop_orders(order_id,shop_id,status,items_total_paise,commission_paise,seller_payable_paise)
    VALUES($1,$2,'delivered',100000,0,100000) RETURNING id`,[order,shop])).rows[0].id;
  const item=(await q(`INSERT INTO order_items(shop_order_id,product_id,name_snapshot,qty,unit_price_paise,line_total_paise,commission_bp,commission_paise)
    VALUES($1,$2,'Item',5,20000,100000,0,0) RETURNING id`,[shopOrder,product])).rows[0].id;
  await q(`INSERT INTO deliveries(order_id,mode,status,full_fee_paise,driver_earning_paise,delivered_at)
    VALUES($1,'on_demand','delivered',0,0,$2)`,[order,delivered]);
  const payment=(await q(`INSERT INTO payments(order_id,gateway,gateway_order_id,gateway_payment_id,amount_paise,status,captured_at)
    VALUES($1,'mock','mock-order','mock-pay',$2,'captured',$3) RETURNING id`,[order,100000+fee,delivered])).rows[0].id;
  const app=db.registerApp(await buildApp({pool:db.pool,authTokenPepper:PEPPER,otpPepper:'test-otp-pepper-0123456789',corsOrigin:'http://localhost',logLevel:'silent',paymentGateway:gateway,nowFn:()=>now}));
  const url='/customer/orders/'+order+'/claims';
  const payload={itemId:item,kind:'missing_item',quantity:1,description:'Missing item from bag',image};
  const submit=(body:unknown=payload,headers=auth)=>app.inject({method:'POST',url,headers,payload:body as object});
  const list=(headers=auth)=>app.inject({method:'GET',url,headers});
  const decide=(id:string,body:object,headers=staff)=>app.inject({method:'POST',url:'/admin/issues/'+id+'/decision',headers,payload:body});
  const photo=(id:string,headers=staff)=>app.inject({method:'GET',url:'/admin/issues/'+id+'/evidence',headers});
  const setNow=async(ms:number)=>{now=ms;await q('UPDATE admin_sessions SET last_seen_at=$1,verified_at=$1,expires_at=$2',[new Date(now),new Date(now+3600000)]);};
  const refunds=new RefundService(db.pool,gateway,()=>now);
  return {db,q,gateway,refunds,seller,customer,other,admin,order,item,payment,shopOrder,auth,stranger,staff,app,url,payload,submit,list,decide,photo,setNow,delivered};
}
const approval={status:'approved',bearer:'seller',reason:'Evidence verified'};
describe('structured post-delivery claims (real PostgreSQL, mock gateway)',()=>{
  it('reports 200 rupees, bills 800, then approves one linked refund and reconciles it exactly once',async()=>{
    const w=await world();
    try {
      const res=await w.submit();expect(res.statusCode,res.body).toBe(201);
      const {id}=res.json();
      expect(res.json()).toMatchObject({status:'open',amountPaise:'20000'});
      expect((await w.list()).json().claims[0]).toMatchObject({id,quantity:1,refundId:null});
      expect((await w.photo(id)).json()).toEqual({image});
      const stored=(await w.q('SELECT evidence_cipher FROM issue_reports WHERE id=$1',[id])).rows[0].evidence_cipher;
      expect(stored.equals(Buffer.from(image,'base64'))).toBe(false);
      expect((await sellerNextBill(w.db.pool,w.seller,new Date(start))).net).toBe('80000');
      expect((await generateSellerBills(w.db.pool,tue)).bills).toMatchObject([{net:'80000'}]);
      await w.setNow(+tue+60000);
      const results=await Promise.all([w.decide(id,approval),w.decide(id,approval)]);
      expect(results.map(r=>r.statusCode).sort(),results.map(r=>r.body).join(' ')).toEqual([200,409]);
      const queued=results.find(r=>r.statusCode===200)!.json();
      expect(queued).toMatchObject({status:'approved',amountPaise:'20000',refundBearer:'seller'});
      expect(w.gateway.refunds.size).toBe(0);
      expect((await w.q('SELECT issue_report_id,amount_paise,status FROM refunds')).rows).toEqual([{issue_report_id:id,amount_paise:'20000',status:'requested'}]);
      expect((await sellerNextBill(w.db.pool,w.seller,new Date(+fri-60000))).held.amount).toBe('20000');
      w.gateway.refundOutcome='pending';await w.refunds.processRefunds();
      expect((await w.list()).json().claims[0]).toMatchObject({status:'approved',refundStatus:'processing'});
      w.gateway.refundOutcome='completed';
      await Promise.all([w.refunds.processRefunds(),w.refunds.processRefunds()]);
      expect(w.gateway.refunds.size).toBe(1);
      expect((await w.list()).json().claims[0]).toMatchObject({status:'resolved',refundStatus:'completed'});
      expect((await w.q("SELECT kind,count(*)::int n FROM ledger_transactions GROUP BY kind ORDER BY kind")).rows).toEqual([
        {kind:'claim_refund_reserved',n:1},{kind:'refund_paid',n:1}]);
      expect((await w.q("SELECT payment_status FROM orders")).rows[0].payment_status).toBe('partially_refunded');
      expect(await sellerNextBill(w.db.pool,w.seller,new Date(+fri-60000))).toMatchObject({net:'0',held:{amount:'0'},deductions:{amount:'20000'}});
    } finally {await w.db.cleanup();}
  });
  it('protects ownership, bounds quantities, validates evidence and rejects duplicate/concurrent claims and late reports',async()=>{
    const w=await world();
    try {
      expect((await w.list(w.stranger)).statusCode).toBe(404);
      expect((await w.submit(w.payload,w.stranger)).statusCode).toBe(404);
      expect((await w.submit({...w.payload,quantity:6})).statusCode).toBe(409);
      expect((await w.submit({...w.payload,amountPaise:1})).statusCode).toBe(400);
      expect((await w.submit({...w.payload,image:'not-a-jpeg-not-a-jpeg'})).statusCode).toBe(400);
      expect((await w.submit({...w.payload,itemId:generateOpaqueToken()})).statusCode).toBe(400);
      const race=await Promise.all([w.submit(),w.submit()]);
      expect(race.map(r=>r.statusCode).sort()).toEqual([201,409]);
      const id=race.find(r=>r.statusCode===201)!.json().id;
      expect((await w.photo(id,w.auth)).statusCode).toBe(403);
      expect((await w.decide(id,{...approval,approvedQuantity:2})).statusCode).toBe(409);
      expect((await w.decide(id,{status:'rejected',reason:'Evidence does not establish loss'})).statusCode).toBe(200);
      expect((await w.q('SELECT count(*)::int n FROM refunds')).rows[0].n).toBe(0);
      expect((await sellerNextBill(w.db.pool,w.seller,new Date(start))).net).toBe('100000');
      await w.setNow(+w.delivered+120*60000);
      expect((await w.submit()).statusCode).toBe(409);
      expect((await w.list()).json().items[0].canClaim).toBe(false);
    } finally {await w.db.cleanup();}
  });
  it('allows genuine perishable claims with partial approval, records driver fault without automatically charging earnings',async()=>{
    const w=await world(true);
    try {
      expect((await w.list()).json().items[0]).toMatchObject({perishable:true,canClaim:true});
      const res=await w.submit({...w.payload,kind:'damaged',quantity:2});expect(res.statusCode,res.body).toBe(201);
      expect(res.json().amountPaise).toBe('40000');
      expect((await w.decide(res.json().id,{...approval,bearer:'driver',approvedQuantity:1})).statusCode).toBe(409);
      expect((await w.q('SELECT count(*)::int n FROM refunds')).rows[0].n).toBe(0);
      expect((await w.decide(res.json().id,{...approval,bearer:'driver',approvedQuantity:1,platformFundsDriverFault:true})).json()).toMatchObject({refundBearer:'platform',amountPaise:'20000'});
      await w.refunds.processRefunds();
      expect((await w.list()).json().claims[0]).toMatchObject({status:'resolved',bearer:'driver',refundBearer:'platform',approvedQuantity:1});
      expect((await w.q('SELECT count(*)::int n FROM driver_earnings')).rows[0].n).toBe(0);
      expect((await sellerNextBill(w.db.pool,w.seller,new Date(start))).net).toBe('100000');
    } finally {await w.db.cleanup();}
  });
  it('requires remaining captured funds, and status-checked failed refund retries preserve the linked claim',async()=>{
    const w=await world();
    try {
      const res=await w.submit();expect(res.statusCode,res.body).toBe(201);
      const id=res.json().id;
      await w.q("UPDATE payments SET status='failed' WHERE id=$1",[w.payment]);
      expect((await w.decide(id,approval)).statusCode).toBe(409);
      await w.q("UPDATE payments SET status='captured' WHERE id=$1",[w.payment]);
      const approved=await w.decide(id,approval);expect(approved.statusCode,approved.body).toBe(200);
      const refundId=approved.json().refundId;
      w.gateway.refundOutcome='failed';await w.refunds.processRefunds();
      expect((await w.list()).json().claims[0]).toMatchObject({status:'approved',refundStatus:'failed'});
      await w.refunds.processRefunds();expect(w.gateway.refunds.size).toBe(1);
      const retry=await w.app.inject({method:'POST',url:'/admin/refunds/'+refundId+'/retry',headers:w.staff,payload:{reason:'Provider verified failure'}});
      expect(retry.statusCode,retry.body).toBe(200);
      w.gateway.refundOutcome='completed';await w.refunds.processRefunds();
      expect((await w.list()).json().claims[0]).toMatchObject({status:'resolved',refundStatus:'completed'});
      expect((await w.q("SELECT count(*)::int n FROM ledger_transactions WHERE kind='refund_paid'")).rows[0].n).toBe(1);
    } finally {await w.db.cleanup();}
  });
  it('preserves seller entitlement after a full platform-funded structured refund',async()=>{
    const w=await world(false,0);
    try {
      const res=await w.submit({...w.payload,quantity:5});expect(res.statusCode,res.body).toBe(201);
      expect((await w.decide(res.json().id,{...approval,bearer:'platform'})).statusCode).toBe(200);
      await w.refunds.processRefunds();
      expect((await w.q('SELECT payment_status FROM orders')).rows[0].payment_status).toBe('refunded');
      expect((await w.q('SELECT status FROM payments')).rows[0].status).toBe('refunded');
      expect((await generateSellerBills(w.db.pool,tue)).bills).toMatchObject([{net:'100000'}]);
    } finally {await w.db.cleanup();}
  });
});
