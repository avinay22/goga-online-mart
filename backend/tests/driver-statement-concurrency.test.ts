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
describe('driver statement concurrency (real Postgres, no transfers)',()=>{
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

  it('begin and cancel racing on one statement: exactly one wins, state and ledger stay consistent',async()=>{
    {
      const p=await batch();
      const [a,b]=await Promise.all([step(p,'begin'),step(p,'cancel',{reason:'Race test cancel reason'})]);
      const codes=[a.statusCode,b.statusCode].sort();
      expect(codes,a.body+' '+b.body).toEqual([200,409]);
      const row=(await db.pool.query('SELECT status,transfer_started_at FROM payouts WHERE id=$1',[p.id])).rows[0];
      if(b.statusCode===200) expect(row.status).toBe('cancelled'); else expect(row).toMatchObject({status:'ready'});
      const f=await financial();
      expect(f.checks,JSON.stringify(f.checks)).toMatchObject({cancelledStatementMismatches:0,driverBatchJournalMismatches:0,driverBatchLiabilityMismatch:0});
    }
  });
  it('two cancels with different reasons: one wins, the other is refused',async()=>{
    const p=await batch();
    const [a,b]=await Promise.all([step(p,'cancel',{reason:'First reason given here'}),step(p,'cancel',{reason:'Second reason given here'})]);
    expect([a.statusCode,b.statusCode].sort(),a.body+b.body).toEqual([200,409]);
  });
  it('a concurrent pair of statement runs never creates two statements',async()=>{
    const dest=await submit();await verify(dest);await earning(90000);
    const r=await Promise.all([runManualDriverPayouts(db.pool,new Date(now)),runManualDriverPayouts(db.pool,new Date(now))]);
    expect(r.reduce((n,x)=>n+x.created,0)).toBe(1);
    expect((await db.pool.query("SELECT count(*)::int n FROM payouts WHERE manual_driver")).rows[0].n).toBe(1);
  });
  it('new earnings after a cancel are batched with the released ones, nothing is double counted',async()=>{
    const p=await batch(); // 90000-10000
    expect((await step(p,'cancel',{reason:'Hold for manual review'})).statusCode).toBe(200);
    await earning(5000,driverId,now+3600000); // earned after the first cutoff
    expect(await runManualDriverPayouts(db.pool,new Date(now+2*86400000))).toEqual({created:1,failed:0});
    const s=(await list()).batches.filter((x:{status:string})=>x.status!=='cancelled');
    expect(s).toHaveLength(1);expect(s[0].net).toBe('85000');
    expect((await db.pool.query("SELECT count(*)::int n FROM payout_lines l JOIN payouts p ON p.id=l.payout_id WHERE p.status<>'cancelled'")).rows[0].n).toBe(3);
    expect((await reconciled()).ok).toBe(true);
  });
});
