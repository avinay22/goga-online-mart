import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { runManualDriverPayouts } from '../src/routes/manual-driver-payouts.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';
import { loadEnv } from '../src/config/env.js';
import { MockGateway } from '../src/services/gateway.js';
const PEPPER='fixture-auth-pepper-0123456789';
const KEY='ab'.repeat(32); // Synthetic test value only.
const base='/admin/driver-payouts';
describe('manual driver payout pilot (real Postgres, no transfers)',()=>{
  let db: ScratchDatabase,app: FastifyInstance, now: number;
  let driverId:string, otherId:string, adminId:string;
  let driverToken:string,otherToken:string,adminToken:string;
  async function addDriver(phone:string){
    const uid=(await db.pool.query("INSERT INTO users(phone,email,email_verified_at,full_name) VALUES($1,$2,$3,'Fixture driver') RETURNING id",[phone,phone.slice(-10)+'@example.invalid',new Date(now)])).rows[0].id;
    await db.pool.query("INSERT INTO driver_profiles(user_id,vehicle_type,bag_capacity_units,status) VALUES($1,'cycle',1,'approved')",[uid]);
    const token=generateOpaqueToken();
    await db.pool.query("INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,password_login_at,expires_at,audience) VALUES($1,'fixture',$2,$3,$4,'driver')",[uid,hmacSha256Hex(PEPPER,token),new Date(now),new Date(now+86400000)]);
    return {uid,token};
  }
  const options=()=>({pool:db.pool,authTokenPepper:PEPPER,otpPepper:'fixture-otp-pepper-0123456789',corsOrigin:'http://localhost:3000',nowFn:()=>now,logLevel:'silent'});
  beforeEach(async()=>{
    db=await createScratchDatabase(true);
    now=Date.parse('2026-12-22T16:00:00Z'); // 21:30 IST, cutoff 21:00.
    const d=await addDriver('+919876500001'),other=await addDriver('+919876500002');
    driverId=d.uid;driverToken=d.token;otherId=other.uid;otherToken=other.token;
    adminId=(await db.pool.query("INSERT INTO users(phone) VALUES('+919876500003') RETURNING id")).rows[0].id;
    adminToken=await adminSession(db.pool,PEPPER,adminId,now);
    app=db.registerApp(await buildApp({...options(),manualDriverPayoutKey:KEY}));
  });
  afterEach(async()=>{await db?.cleanup()});
  const req=(method:'GET'|'POST'|'PUT',url:string,token:string,payload?:object)=>
    app.inject({method,url,headers:{authorization:'Bearer '+token},...(payload?{payload}:{})});
  async function earning(amount:number,uid=driverId,at=now-3600000){
    return (await db.pool.query("INSERT INTO driver_earnings(driver_id,kind,amount_paise,created_at) VALUES($1,'adjustment',$2,$3) RETURNING id",[uid,amount,new Date(at)])).rows[0].id;
  }
  async function submit(token=driverToken,previous:string|null=null){
    const r=await req('PUT','/driver/payout-destination',token,{kind:'bank',previous,holderName:'Fixture holder',accountNumber:'000000123456',ifsc:'TEST0000000'});
    expect(r.statusCode,r.body).toBe(200);return r.json().id as string;
  }
  async function verify(id:string,reference='EVIDENCE001'){
    const r=await req('POST','/admin/driver-payout-destinations/'+id+'/decision',adminToken,{action:'verify',method:'bank_evidence',reference,confirmedOwner:true,reason:'Fixture ownership evidence reviewed'});
    expect(r.statusCode,r.body).toBe(200);
  }
  async function list(){
    const r=await req('GET',base,adminToken);expect(r.statusCode,r.body).toBe(200);return r.json();
  }
  async function batch(){
    const dest=await submit();await verify(dest);await earning(90000);await earning(-10000);
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:1,failed:0});
    const p=(await list()).batches[0];return {id:p.id as string,destinationId:dest,expectedNet:'80000'};
  }
  const step=(p:{id:string,destinationId:string,expectedNet:string},action:string,extras:object={})=>req('POST',base+'/'+p.id+'/decision',adminToken,{action,expectedNet:p.expectedNet,destinationId:p.destinationId,...extras});
  async function reconciled(){const r=await req('GET',base+'/reconciliation',adminToken);expect(r.statusCode,r.body).toBe(200);return r.json()}

  it('requests closure, blocks new availability immediately, isolates requests, and allows withdrawal',async()=>{
    const point={lat:27.4,lng:94.2,accuracyM:10,capturedAt:new Date(now).toISOString(),mocked:false};
    expect((await req('PUT','/driver/availability',driverToken,point)).statusCode).toBe(200);
    const requested=await req('POST','/driver/offboarding',driverToken,{reason:'Fixture driver requests closure'});
    expect(requested.statusCode,requested.body).toBe(200);
    const id=requested.json().id;
    expect((await req('GET','/driver/availability',driverToken)).json().online).toBe(false);
    expect((await req('PUT','/driver/availability',driverToken,point)).statusCode).toBe(409);
    expect((await req('POST','/driver/offboarding',driverToken,{reason:'Duplicate fixture request'})).statusCode).toBe(409);
    expect((await req('GET','/driver/offboarding',otherToken)).json().latest).toBeNull();
    expect((await req('POST','/driver/offboarding/'+id+'/withdraw',otherToken,{reason:'Not my request'})).statusCode).toBe(404);
    expect((await req('POST','/admin/driver-offboarding/'+id+'/decision',driverToken,{action:'approve',reason:'Not an administrator'})).statusCode).toBe(403);
    expect((await req('POST','/driver/offboarding/'+id+'/withdraw',driverToken,{reason:'Fixture changed plans'})).statusCode).toBe(200);
    expect((await req('GET','/driver/availability',driverToken)).json().online).toBe(false);
    expect((await req('PUT','/driver/availability',driverToken,point)).statusCode).toBe(200);
  });
  it('permits only approved, verified, explicit final payouts below ₹800; closes without deleting account or earnings',async()=>{
    await earning(35000);await earning(-5000);
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:0,failed:0});
    const d=await submit();
    const request=await req('POST','/driver/offboarding',driverToken,{reason:'Fixture driver leaves pilot'});
    expect(request.statusCode,request.body).toBe(200);
    const id=request.json().id,root='/admin/driver-offboarding/'+id;
    const final={expectedNet:'30000',destinationId:d,reason:'Approved final settlement'};
    const close={expectedNet:'0',reason:'All driver earnings reconciled'};
    expect((await req('POST',root+'/final-payout',adminToken,final)).statusCode).toBe(409);
    const approved=await req('POST',root+'/decision',adminToken,{action:'approve',reason:'Operations clearance complete'});
    expect(approved.statusCode,approved.body).toBe(200);
    expect((await req('POST',root+'/close',adminToken,close)).statusCode).toBe(409);
    expect((await req('POST',root+'/final-payout',adminToken,final)).statusCode).toBe(409);
    await verify(d);
    expect((await req('POST',root+'/final-payout',adminToken,{...final,expectedNet:'30001'})).statusCode).toBe(409);
    const attempts=await Promise.all([req('POST',root+'/final-payout',adminToken,final),req('POST',root+'/final-payout',adminToken,final)]);
    expect(attempts.map(r=>r.statusCode).sort(),attempts.map(r=>r.body).join(' ')).toEqual([200,409]);
    const p=attempts.find(r=>r.statusCode===200)!.json();
    expect(p).toMatchObject({net:'30000',status:'ready',offboardingRequestId:id,destinationId:d});
    expect((await req('POST',root+'/close',adminToken,close)).statusCode).toBe(409);
    const payment={id:p.id,destinationId:d,expectedNet:'30000'};
    expect((await step(payment,'begin')).statusCode).toBe(200);
    expect((await req('POST',root+'/close',adminToken,close)).statusCode).toBe(409);
    const paid=await step(payment,'pay',{reference:'BANKFINAL001',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true});
    expect(paid.statusCode,paid.body).toBe(200);
    const closed=await req('POST',root+'/close',adminToken,close);
    expect(closed.statusCode,closed.body).toBe(200);
    const archive=await req('GET','/driver/offboarding',driverToken);
    expect(archive.statusCode,archive.body).toBe(200);
    expect(archive.json()).toMatchObject({profileStatus:'removed',latest:{id,status:'closed'},balance:{unbatchedNet:'0',unpaidBatches:0},statements:[{id:p.id,status:'paid',reference:'BANKFINAL001',offboardingRequestId:id}]});
    expect((await db.pool.query('SELECT is_active,deleted_at FROM users WHERE id=$1',[driverId])).rows[0]).toEqual({is_active:true,deleted_at:null});
    expect((await db.pool.query('SELECT count(*)::int AS n FROM driver_earnings WHERE payout_id=$1',[p.id])).rows[0].n).toBe(2);
    expect((await req('POST','/driver/offboarding',driverToken,{reason:'Closed profile cannot restart'})).statusCode).toBe(409);
    expect(await reconciled()).toMatchObject({ok:true});
  });
  it('blocks ordinary batches once approved and requires fresh admin verification, with no automatic forfeiture',async()=>{
    const d=await submit();await verify(d);await earning(90000);
    const requested=await req('POST','/driver/offboarding',driverToken,{reason:'Fixture closure request'});
    const id=requested.json().id,root='/admin/driver-offboarding/'+id;
    expect((await req('POST',root+'/decision',adminToken,{action:'approve',reason:'Operations cleared'})).statusCode).toBe(200);
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:0,failed:0});
    expect((await list()).pending[0]).toMatchObject({net:'90000',eligible:false,blocked:true});
    await db.pool.query("UPDATE admin_sessions SET verified_at=$1 WHERE user_id=$2",[new Date(now-3600000),adminId]);
    expect((await req('POST',root+'/final-payout',adminToken,{expectedNet:'90000',destinationId:d,reason:'Fresh finance approval required'})).statusCode).toBe(403);
    expect((await req('POST',root+'/close',adminToken,{expectedNet:'0',reason:'Not paid yet'})).statusCode).toBe(403);
    expect((await req('GET','/driver/offboarding',driverToken)).json().balance.unbatchedNet).toBe('90000');
  });
  it('keeps bank data encrypted, masked and isolated; fresh Finance details are audited',async()=>{
    const d=await submit();
    const raw=(await db.pool.query('SELECT * FROM payout_accounts WHERE id=$1',[d])).rows[0];
    expect(raw.holder_name).toBe('Private driver holder');
    expect(raw.manual_holder_cipher).toMatch(/^manual-v1\./);expect(raw.bank_account_cipher).toMatch(/^manual-v1\./);
    expect(raw.bank_account_cipher).not.toContain('000000123456');
    const mine=await req('GET','/driver/payout-destination',driverToken);
    expect(mine.json().destination).toMatchObject({id:d,last4:'3456',verifiedAt:null});
    expect(mine.body).not.toContain('Fixture holder');expect(mine.body).not.toContain('000000123456');
    expect((await req('GET','/driver/payout-destination',otherToken)).json().destination).toBeNull();
    const path='/admin/driver-payout-destinations/'+d+'/details';
    expect((await req('GET',path,otherToken)).statusCode).toBe(403);
    const details=await req('GET',path,adminToken);
    expect(details.statusCode,details.body).toBe(200);
    expect(details.json()).toMatchObject({holderName:'Fixture holder',accountNumber:'000000123456'});
    expect(details.headers['cache-control']).toContain('no-store');
    expect((await db.pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='driver.manual_destination_view'")).rows[0].n).toBe(1);
    await db.pool.query("UPDATE admin_sessions SET verified_at=$1 WHERE user_id=$2",[new Date(now-3600000),adminId]);
    expect((await req('GET',path,adminToken)).statusCode).toBe(403);
  });
  it('requires ₹800 net, excludes post-cutoff earnings and never batches twice',async()=>{
    const d=await submit();
    await earning(90000);await earning(-10001);await earning(30000,driverId,now-1000);
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:0,failed:0});
    await verify(d);
    expect((await list()).minimum).toBe('80000');
    expect((await list()).pending[0]).toMatchObject({net:'79999',eligible:false});
    await earning(1);
    expect((await list()).pending[0]).toMatchObject({net:'80000',eligible:true});
    const runs=await Promise.all([runManualDriverPayouts(db.pool,new Date(now)),runManualDriverPayouts(db.pool,new Date(now))]);
    expect(runs.reduce((n,r)=>n+r.created,0)).toBe(1);
    const p=(await list()).batches[0];expect(p).toMatchObject({net:'80000',gross:'90001',deductions:'10001',status:'ready',destinationId:d});
    expect((await db.pool.query('SELECT count(*)::int AS n FROM driver_earnings WHERE payout_id IS NULL')).rows[0].n).toBe(1);
    expect(await reconciled()).toMatchObject({ok:true,transferPending:0,unbatched:{net:'30000',count:1}});
  });
  it('requires verified destinations, prevents stale replacement, and reserves once before recording payment',async()=>{
    const p=await batch();
    expect((await step(p,'pay',{reference:'BANKREF001',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true})).statusCode).toBe(409);
    const begins=await Promise.all([step(p,'begin'),step(p,'begin')]);
    expect(begins.map(r=>r.statusCode).sort()).toEqual([200,409]);
    expect((await reconciled()).transferPending).toBe(1);
    const replace=await req('PUT','/driver/payout-destination',driverToken,{kind:'upi',previous:p.destinationId,holderName:'Fixture holder',upiId:'fixture@invalid'});
    expect(replace.statusCode).toBe(409);
    expect((await step(p,'pay',{reference:'MOCK-1234',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true})).statusCode).toBe(400);
    const paid={reference:'BANKREF001',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true};
    const r=await step(p,'pay',paid);expect(r.statusCode,r.body).toBe(200);expect(r.json().status).toBe('paid');
    expect((await step(p,'pay',paid)).json().repeated).toBe(true);
    expect((await step(p,'pay',{...paid,reference:'BANKREF002'})).statusCode).toBe(409);
    expect(await reconciled()).toMatchObject({ok:true,transferPending:0,batches:1});
    expect((await db.pool.query("SELECT count(*)::int AS n FROM ledger_transactions WHERE ref_id=$1",[p.id])).rows[0].n).toBe(2);
    expect((await req('GET','/driver/payout-destination',otherToken)).json().destination).toBeNull();
  });
  it('requires explicit confirmation of no transfer, permits re-verification and retry without duplicate liability',async()=>{
    const p=await batch();expect((await step(p,'begin')).statusCode).toBe(200);
    expect((await step(p,'fail',{confirmedNoTransfer:false,evidenceReference:'FAILURE001',reason:'Checked externally'})).statusCode).toBe(400);
    expect((await step(p,'fail',{confirmedNoTransfer:true,evidenceReference:'FAILURE001',reason:'Confirmed no transfer'})).statusCode).toBe(200);
    const next=await submit(driverToken,p.destinationId);
    expect((await step(p,'retry')).statusCode).toBe(409);
    await verify(next,'EVIDENCE002');
    const rebind=await step(p,'rebind',{newDestinationId:next,reason:'New verified destination'});expect(rebind.statusCode,rebind.body).toBe(200);
    const updated={...p,destinationId:next};
    expect((await step(updated,'retry')).statusCode).toBe(200);
    expect((await step(updated,'begin')).statusCode).toBe(200);
    expect((await step(updated,'pay',{reference:'EVIDENCE002',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true})).statusCode).toBe(409);
    expect((await step(updated,'pay',{reference:'BANKREF002',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true})).statusCode).toBe(200);
    expect((await list()).batches[0]).toMatchObject({attempts:2,status:'paid'});
    expect(await reconciled()).toMatchObject({ok:true,transferPending:0});
  });
  it('blocks tampered amounts and identifies legacy/simulated history instead of treating it as real',async()=>{
    const p=await batch();
    await db.pool.query('UPDATE driver_earnings SET amount_paise=amount_paise+1 WHERE payout_id=$1 AND amount_paise>0',[p.id]);
    expect((await step(p,'begin')).statusCode).toBe(409);
    expect(await reconciled()).toMatchObject({ok:false,checks:{statement:1}});
    const dest=await submit(otherToken);await verify(dest,'OTHERREF001');await earning(90000,otherId);
    await db.pool.query("INSERT INTO payouts(kind,owner_user_id,cutoff_at,due_at,gross_paise,net_paise,status,simulated) VALUES('driver',$1,$2,$3,100,100,'ready',true)",[otherId,new Date(now-86400000),new Date(now-82800000)]);
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:0,failed:0});
    expect(await reconciled()).toMatchObject({ok:false,legacy:1});
  });
  it('rejects reuse of an already-confirmed real payout reference across recipients',async()=>{
    const p=await batch();await step(p,'begin');
    await db.pool.query("INSERT INTO payouts(kind,owner_user_id,cutoff_at,due_at,gross_paise,net_paise,status,paid_at,utr_ref) VALUES('seller',$1,$2,$2,100,100,'paid',$2,'bankref001')",[otherId,new Date(now)]);
    expect((await step(p,'pay',{reference:'BANKREF001',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true})).statusCode).toBe(409);
    expect((await list()).batches[0].status).toBe('transfer_pending');
  });
  it('does not enable manual routes by default or permit a mock gateway together with them',async()=>{
    const disabled=db.registerApp(await buildApp(options()));
    const res=await disabled.inject({method:'POST',url:base+'/run',headers:{authorization:'Bearer '+adminToken}});
    expect(res.statusCode).toBe(403);
    await expect(buildApp({...options(),manualDriverPayoutKey:KEY,paymentGateway:new MockGateway('fixture-secret-123456')})).rejects.toThrow(/payment provider off/);
    const env={NODE_ENV:'development',DATABASE_URL:'test',OTP_PEPPER:PEPPER,AUTH_TOKEN_PEPPER:PEPPER};
    expect(loadEnv(env).ENABLE_MANUAL_DRIVER_PAYOUTS).toBe(false);
    expect(()=>loadEnv({...env,ENABLE_MANUAL_DRIVER_PAYOUTS:'true',PAYMENT_PROVIDER:'off'})).toThrow(/dedicated encryption key/);
    expect(()=>loadEnv({...env,ENABLE_MANUAL_DRIVER_PAYOUTS:'true',PAYMENT_PROVIDER:'mock',PAYOUT_ENCRYPTION_KEY:KEY})).toThrow(/PAYMENT_PROVIDER=off/);
    expect(loadEnv({...env,ENABLE_MANUAL_DRIVER_PAYOUTS:'true',PAYMENT_PROVIDER:'off',PAYOUT_ENCRYPTION_KEY:KEY}).ENABLE_MANUAL_DRIVER_PAYOUTS).toBe(true);
  });
});
