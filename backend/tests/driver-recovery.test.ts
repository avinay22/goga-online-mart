import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { createScratchDatabase } from './helpers/db.js';
import { adminConfirmReturned, recoverReturns } from '../src/services/recovery.js';
import { auditedChange } from '../src/routes/admin-reviews.js';
import { buildApp } from '../src/app.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';
import { MockGateway } from '../src/services/gateway.js';
import { transaction } from '../src/services/dispatch.js';
import { postLedger } from '../src/services/ledger.js';

it('scopes confirmations to one shop, rolls back mixed selections and serializes duplicate decisions', async () => {
  const db = await createScratchDatabase(false);
  try {
    const {pool} = db;
    await pool.query(`
      CREATE TABLE audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,after_data jsonb);
      CREATE TABLE order_items(id uuid PRIMARY KEY, shop_order_id uuid, perishable boolean);
      CREATE TABLE delivery_returns(item_id uuid PRIMARY KEY,attempt_id uuid,state text,
        escalated_at timestamptz,confirmed_at timestamptz,confirmed_by uuid);`);
    const attempt=randomUUID(), a=randomUUID(), b=randomUUID();
    const items=Array.from({length:5},()=>randomUUID());
    for(const [index,id] of items.entries()){
      await pool.query('INSERT INTO order_items VALUES($1,$2,$3)',[id,index===2?b:a,index===3]);
      await pool.query("INSERT INTO delivery_returns VALUES($1,$2,'pending',$3)",[id,attempt,index===4?null:new Date()]);
    }
    const confirm=(shopOrderId?:string,itemIds?:string[])=>{
      const actor=randomUUID();
      return auditedChange(pool,actor,'delivery_attempt',attempt,'admin.returns.confirm',
        c=>adminConfirmReturned(c,attempt,actor,new Date(),{shopOrderId,itemIds,reason:'Confirmed by seller'}));
    };
    await expect(confirm()).rejects.toThrow();
    for(const other of [0,2,3,4]){
      await expect(confirm(a,[items[0]!,items[other]!])).rejects.toThrow();
    }
    expect((await pool.query("SELECT * FROM delivery_returns WHERE state='returned'")).rowCount).toBe(0);
    const race=await Promise.allSettled([confirm(a,[items[0]!]),confirm(a,[items[0]!])]);
    expect(race.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    await expect(confirm(a)).resolves.toMatchObject({items:[items[1]]});
    await expect(confirm()).rejects.toThrow();
    expect((await pool.query("SELECT * FROM delivery_returns WHERE state='pending'")).rowCount).toBe(3);
    await expect(confirm(b)).resolves.toMatchObject({items:[items[2]]});
    expect((await pool.query('SELECT * FROM audit_logs')).rowCount).toBe(3);
  } finally { await db.cleanup(); }
});

it('preserves the refusal reason on final cancellation after perishable disposal', async()=>{
  const db=await createScratchDatabase();
  try {
    const q=db.pool.query.bind(db.pool);
    const customer=(await q("INSERT INTO users(phone) VALUES('+919000003010') RETURNING id")).rows[0].id;
    const seller=(await q("INSERT INTO users(phone) VALUES('+919000003011') RETURNING id")).rows[0].id;
    const shop=(await q("INSERT INTO shops(seller_user_id,name,address_text,lat,lng,onboarding_status) VALUES($1,'Recovery fixture','Test',0,0,'approved') RETURNING id",[seller])).rows[0].id;
    const product=(await q("INSERT INTO products(shop_id,category_id,name,price_paise,is_perishable,is_active) SELECT $1,id,'Produce',500,true,false FROM categories WHERE slug='pharmacy' RETURNING id",[shop])).rows[0].id;
    for(const [index,kind] of ['refused','unavailable'].entries()) {
      const order=(await q(`INSERT INTO orders(customer_id,mode,status,payment_status,delivery_address_text,delivery_lat,delivery_lng,
        rule_version,distance_m,town_pricing,items_total_paise,platform_fee_paise,delivery_fee_paise,gst_paise,total_payable_paise)
        VALUES($1,'on_demand','placed','paid','Test',0,0,1,100,true,500,100,300,0,900) RETURNING id`,[customer])).rows[0].id;
      const so=(await q("INSERT INTO shop_orders(order_id,shop_id,status,items_total_paise,commission_paise,seller_payable_paise) VALUES($1,$2,'picked_up',500,50,450) RETURNING id",[order,shop])).rows[0].id;
      const item=(await q("INSERT INTO order_items(shop_order_id,product_id,name_snapshot,qty,unit_price_paise,line_total_paise,commission_bp,commission_paise) VALUES($1,$2,'Produce',1,500,500,1000,50) RETURNING id",[so,product])).rows[0].id;
      const delivery=(await q("INSERT INTO deliveries(order_id,mode,status,full_fee_paise,driver_earning_paise) VALUES($1,'on_demand','failed',300,0) RETURNING id",[order])).rows[0].id;
      const attempt=(await q("INSERT INTO delivery_attempts(delivery_id,attempt_no,status,proof_ok,failure_kind) VALUES($1,1,'failed_customer_unavailable',true,$2) RETURNING id",[delivery,kind])).rows[0].id;
      await q("INSERT INTO delivery_returns(attempt_id,item_id,state,confirmed_by,confirmed_at) VALUES($1,$2,'disposed',$3,now())",[attempt,item,seller]);
      // Keep the second order without a capture journal: resolution still records
      // the true cancellation reason, but must not invent seller liability.
      if(index===0) {
        await q("INSERT INTO payments(order_id,gateway,gateway_order_id,gateway_payment_id,amount_paise,status,captured_at) VALUES($1,'mock','recovery-fixture','recovery-fixture',900,'captured',now())",[order]);
        await transaction(db.pool,c=>postLedger(c,{kind:'customer_payment',orderId:order,key:'capture:mock:recovery-fixture',debit:'GATEWAY_CLEARING',credit:'ORDER_HOLD',amountPaise:900}));
      }
    }
    await recoverReturns(db.pool);
    await recoverReturns(db.pool);
    expect((await q('SELECT cancel_reason,recovery_settled_at IS NOT NULL AS allocated FROM orders ORDER BY order_no')).rows)
      .toEqual([{cancel_reason:'Customer refused delivery',allocated:true},{cancel_reason:'Customer unavailable',allocated:false}]);
    expect((await q("SELECT recovery_seller_payable_paise FROM shop_orders WHERE recovery_seller_payable_paise IS NOT NULL")).rows)
      .toEqual([{recovery_seller_payable_paise:'450'}]);
    expect((await q("SELECT count(*)::int AS n FROM ledger_transactions WHERE kind='order_allocated'")).rows[0].n).toBe(1);
  } finally { await db.cleanup(); }
});
it('requires driver login for reading and submitting problem reports',async()=>{
  const db=await createScratchDatabase();
  try {
    const authTokenPepper='test-driver-session-pepper-0123456789';
    const app=db.registerApp(await buildApp({pool:db.pool,corsOrigin:'http://localhost:3000',
      otpPepper:'test-otp-pepper-0123456789abcdef',authTokenPepper,logLevel:'silent',
      nowFn:Date.now,paymentGateway:new MockGateway(generateOpaqueToken())}));
    const token=generateOpaqueToken();
    const uid=(await db.pool.query("INSERT INTO users(phone,email,email_verified_at) VALUES('+919000003001','test@example.invalid',now()) RETURNING id")).rows[0].id;
    await db.pool.query("INSERT INTO driver_profiles(user_id,vehicle_type,bag_capacity_units,status) VALUES($1,'bike',3,'approved')",[uid]);
    await db.pool.query("INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at,audience) VALUES($1,'abc',$2,now()+interval '1 hour','driver')",
      [uid,hmacSha256Hex(authTokenPepper,token)]);
    const url='/driver/trips/'+randomUUID()+'/problems';
    const headers={authorization:'Bearer '+token};
    expect((await app.inject({url,headers})).statusCode).toBe(403);
    expect((await app.inject({url,headers,method:'POST',payload:{category:'other',note:'Broken chain'}})).statusCode).toBe(403);
    await db.pool.query('UPDATE device_sessions SET password_login_at=now() WHERE user_id=$1',[uid]);
    expect((await app.inject({url,headers})).statusCode).toBe(200);
  } finally { await db.cleanup(); }
});
