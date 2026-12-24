import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { accrueDriverEarning } from '../src/services/financial-ledger.js';
import { runManualDriverPayouts } from '../src/routes/manual-driver-payouts.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';
import { loadEnv } from '../src/config/env.js';
import { MockGateway } from '../src/services/gateway.js';
const PEPPER='fixture-auth-pepper-0123456789';
const KEY='ab'.repeat(32); // Synthetic test value only.
const base='/admin/driver-payouts';
describe('driver statement cancel, suspended drivers, IFSC input (real Postgres, no transfers)',()=>{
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

  async function accruedDelivery(amount:number){
    const id=(await db.pool.query("INSERT INTO driver_earnings(driver_id,kind,amount_paise,created_at) VALUES($1,'delivery',$2,$3) RETURNING id",[driverId,amount,new Date(now-3600000)])).rows[0].id;
    const c=await db.pool.connect();try{await c.query('BEGIN');await accrueDriverEarning(c,id);await c.query('COMMIT')}finally{c.release()}
    return id as string;
  }
  const financial=async()=>(await req('GET','/admin/reports/financial-reconciliation',adminToken)).json();

  it('cancels an unstarted statement, releases earnings, reverses the ledger exactly and is replay-safe',async()=>{
    const dest=await submit();await verify(dest);
    await accruedDelivery(90000);await earning(-10000);
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:1,failed:0});
    const p={id:(await list()).batches[0].id as string,destinationId:dest,expectedNet:'80000'};
    expect((await financial()).checks).toMatchObject({driverBatchJournalMismatches:0,driverBatchLiabilityMismatch:0,cancelledStatementMismatches:0});
    expect((await step(p,'cancel',{reason:'x'})).statusCode).toBe(400);
    expect((await req('POST',base+'/'+p.id+'/decision',driverToken,{action:'cancel',expectedNet:'80000',destinationId:dest,reason:'Driver is not an admin'})).statusCode).toBe(403);
    expect((await step({...p,expectedNet:'80001'},'cancel',{reason:'Wrong amount shown'})).statusCode).toBe(409);
    const cancelled=await step(p,'cancel',{reason:'Fraud review before payment'});
    expect(cancelled.statusCode,cancelled.body).toBe(200);
    expect(cancelled.json()).toMatchObject({status:'cancelled',repeated:false});
    const row=(await db.pool.query('SELECT status,cancel_reason,cancelled_by FROM payouts WHERE id=$1',[p.id])).rows[0];
    expect(row).toMatchObject({status:'cancelled',cancel_reason:'Fraud review before payment',cancelled_by:adminId});
    expect((await db.pool.query('SELECT count(*)::int n FROM payout_lines WHERE payout_id=$1',[p.id])).rows[0].n).toBe(0);
    const archived=(await db.pool.query('SELECT earning_id,amount_paise,note FROM cancelled_driver_payout_lines WHERE payout_id=$1 ORDER BY amount_paise',[p.id])).rows;
    expect(archived).toMatchObject([{amount_paise:'-10000',note:'adjustment'},{amount_paise:'90000',note:'delivery'}]);
    const detail=await req('GET','/admin/payouts/'+p.id,adminToken);
    expect(detail.statusCode,detail.body).toBe(200);
    expect(detail.json()).toMatchObject({status:'cancelled',lines_total_paise:'80000'});
    expect(detail.json().lines).toHaveLength(2);
    expect((await db.pool.query('SELECT count(*)::int n FROM driver_earnings WHERE payout_id=$1',[p.id])).rows[0].n).toBe(0);
    expect((await db.pool.query('SELECT count(*)::int n FROM driver_earnings WHERE driver_id=$1 AND payout_id IS NULL',[driverId])).rows[0].n).toBe(2);
    // exact replay is accepted; anything else is refused
    expect((await step(p,'cancel',{reason:'Fraud review before payment'})).json()).toMatchObject({status:'cancelled',repeated:true});
    for(const a of ['begin','retry']) expect((await step(p,a)).statusCode).toBe(409);
    expect((await step(p,'pay',{reference:'BANKCANCEL1',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true})).statusCode).toBe(409);
    // ledger: the batch is fully reversed and the earnings are back in the driver's accrued balance
    const f=await financial();
    expect(f.checks).toMatchObject({driverBatchJournalMismatches:0,driverBatchLiabilityMismatch:0,cancelledStatementMismatches:0,
      driverAccrualMismatches:0,driverEarningMismatches:0,unbalancedTransactions:0});
    expect(f.totals).toMatchObject({driverBatchedPayable:'0',driverAccruedPayable:'90000'});
    expect((await reconciled()).ok).toBe(true);
    // the same cutoff is never prepared twice; the next cycle picks the earnings up again
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:0,failed:0});
    expect(await runManualDriverPayouts(db.pool,new Date(now+86400000))).toEqual({created:1,failed:0});
    expect((await db.pool.query('SELECT count(*)::int n FROM cancelled_driver_payout_lines WHERE payout_id=$1',[p.id])).rows[0].n).toBe(2);
    expect((await financial()).checks.cancelledStatementMismatches).toBe(0);
    // Corruption must be reported, not silently ignored.
    await db.pool.query('UPDATE cancelled_driver_payout_lines SET amount_paise=amount_paise+1 WHERE payout_id=$1 AND amount_paise>0',[p.id]);
    expect((await financial()).checks.cancelledStatementMismatches).toBe(1);
    expect((await reconciled()).cancelledMismatches).toBe(1);
  });

  it('cannot cancel once a transfer has started; a failed unstarted statement can be cancelled',async()=>{
    const p=await batch();
    expect((await step(p,'begin')).statusCode).toBe(200);
    expect((await step(p,'cancel',{reason:'Too late, transfer started'})).statusCode).toBe(409);
    expect((await step(p,'fail',{confirmedNoTransfer:true,evidenceReference:'BANKFAIL001',reason:'Bank rejected transfer'})).statusCode).toBe(200);
    const done=await step(p,'cancel',{reason:'Driver account under review'});
    expect(done.statusCode,done.body).toBe(200);
    expect((await financial()).checks).toMatchObject({cancelledStatementMismatches:0,driverBatchJournalMismatches:0,driverBatchLiabilityMismatch:0});
  });

  it('a cancelled statement does not block offboarding; the released balance goes through the final payout',async()=>{
    const p=await batch();
    expect((await step(p,'cancel',{reason:'Re-issue through final settlement'})).statusCode).toBe(200);
    const request=await req('POST','/driver/offboarding',driverToken,{reason:'Fixture driver leaves pilot'});
    const root='/admin/driver-offboarding/'+request.json().id;
    expect((await req('POST',root+'/decision',adminToken,{action:'approve',reason:'Operations clearance complete'})).statusCode).toBe(200);
    const final=await req('POST',root+'/final-payout',adminToken,{expectedNet:'80000',destinationId:p.destinationId,reason:'Approved final settlement'});
    expect(final.statusCode,final.body).toBe(200);
    const pay={id:final.json().id,destinationId:p.destinationId,expectedNet:'80000'};
    expect((await step(pay,'begin')).statusCode).toBe(200);
    expect((await step(pay,'pay',{reference:'BANKFINAL002',transferredAt:new Date(now).toISOString(),confirmedExternalPayment:true})).statusCode).toBe(200);
    const closed=await req('POST',root+'/close',adminToken,{expectedNet:'0',reason:'All driver earnings reconciled'});
    expect(closed.statusCode,closed.body).toBe(200);
    expect((await financial()).checks).toMatchObject({cancelledStatementMismatches:0,driverBatchJournalMismatches:0,driverBatchLiabilityMismatch:0});
  });

  it('prepares no automatic statement for suspended, removed or deactivated drivers',async()=>{
    const dest=await submit();await verify(dest);await earning(90000);
    for(const status of ['suspended','removed','pending']) {
      await db.pool.query('UPDATE driver_profiles SET status=$2 WHERE user_id=$1',[driverId,status]);
      expect(await runManualDriverPayouts(db.pool,new Date(now)),status).toEqual({created:0,failed:0});
    }
    await db.pool.query("UPDATE driver_profiles SET status='approved' WHERE user_id=$1",[driverId]);
    await db.pool.query('UPDATE users SET is_active=false WHERE id=$1',[driverId]);
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:0,failed:0});
    const pending=(await list()).pending.find((x:{driverId:string})=>x.driverId===driverId);
    expect(pending).toMatchObject({blocked:true,eligible:false});
    await db.pool.query('UPDATE users SET is_active=true WHERE id=$1',[driverId]);
    expect(await runManualDriverPayouts(db.pool,new Date(now))).toEqual({created:1,failed:0});
  });

  it('accepts a lowercase IFSC code and stores it in capitals',async()=>{
    const r=await req('PUT','/driver/payout-destination',driverToken,{kind:'bank',previous:null,holderName:'Fixture holder',accountNumber:'000000123456',ifsc:' test0000000 '});
    expect(r.statusCode,r.body).toBe(200);
    expect((await db.pool.query('SELECT ifsc FROM payout_accounts WHERE id=$1',[r.json().id])).rows[0].ifsc).toBe('TEST0000000');
    expect((await req('PUT','/driver/payout-destination',driverToken,{kind:'bank',previous:r.json().id,holderName:'Fixture holder',accountNumber:'000000123456',ifsc:'BAD'})).statusCode).toBe(400);
  });

  it('reports a failed statement to the caller instead of swallowing it',async()=>{
    const dest=await submit();await verify(dest);await earning(90000);
    const seen:{driverId:string;error:unknown}[]=[];
    await db.pool.query("CREATE OR REPLACE FUNCTION fixture_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture failure'; END $$");
    await db.pool.query("CREATE TRIGGER fixture_fail BEFORE INSERT ON payouts FOR EACH ROW EXECUTE FUNCTION fixture_fail()");
    expect(await runManualDriverPayouts(db.pool,new Date(now),(driverId,error)=>seen.push({driverId,error}))).toEqual({created:0,failed:1});
    expect(seen).toHaveLength(1);expect(seen[0]!.driverId).toBe(driverId);expect(String((seen[0]!.error as Error).message)).toContain('fixture failure');
  });
});
