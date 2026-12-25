import type { FastifyInstance } from 'fastify';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';
import { DriverOfferPushWorker } from '../src/services/driver-offer-push.js';
import type { DriverPushSender } from '../src/services/expo-push.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';

const pepper = 'test-auth-pepper-0123456789abcdef';
const token = (n:number) => 'ExpoPushToken[synthetic_device_token_'+n+']';
type Driver = { id:string; sessionId:string; bearer:string };
describe('Driver offer push worker (real PostgreSQL, fake provider)', () => {
  let db: ScratchDatabase, app: FastifyInstance, now: number, seq: number;
  beforeEach(async () => {
    db = await createScratchDatabase();
    now = Date.now(); seq = 0;
    app = db.registerApp(await buildApp({pool:db.pool,corsOrigin:'http://localhost:3000',
      logLevel:'silent',authTokenPepper:pepper,otpPepper:'test-otp-pepper-0123456789abcdef',
      nowFn:()=>now}));
  });
  afterEach(async () => { if(db) await db.cleanup(); });

  async function user(status:'approved'|'pending'|'customer'='approved', verified=true, password=true):Promise<Driver> {
    seq++;
    const id=(await db.pool.query('INSERT INTO users(phone,email,email_verified_at) VALUES($1,$2,$3) RETURNING id',
      ['+919000005'+String(seq).padStart(3,'0'),'push'+seq+'@example.invalid',verified?new Date(now):null])).rows[0].id;
    if(status!=='customer') await db.pool.query("INSERT INTO driver_profiles(user_id,vehicle_type,bag_capacity_units,status) VALUES($1,'bike',3,$2)",[id,status]);
    const bearer=generateOpaqueToken();
    const sessionId=(await db.pool.query(`
      INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at,password_login_at,audience)
      VALUES($1,$2,$3,$4,$5,'driver') RETURNING id
    `,[id,randomUUID(),hmacSha256Hex(pepper,bearer),new Date(now+3600_000),password?new Date(now):null])).rows[0].id;
    return { id,sessionId,bearer };
  }
  async function register(d:Driver,pushToken:string) {
    return app.inject({method:'PUT',url:'/driver/push-token',
      headers:{authorization:'Bearer '+d.bearer},payload:{token:pushToken}});
  }
  async function online(d:Driver,instant=now) {
    await db.pool.query(`
      INSERT INTO driver_locations_current(driver_id,session_id,lat,lng,is_online,is_mock,updated_at)
      VALUES($1,$2,27,94,true,false,$3)
      ON CONFLICT (driver_id) DO UPDATE SET session_id=excluded.session_id,is_online=true,updated_at=excluded.updated_at
    `,[d.id,d.sessionId,new Date(instant)]);
  }
  async function offer(d:Driver,opts:{expires?:number;round?:number;tripRound?:number;status?:string}={}) {
    const end=opts.expires??now+120_000;
    const trip=(await db.pool.query(`
      INSERT INTO trips(kind,status,bag_units_total,offer_round,round_until)
      VALUES('on_demand','offered',1,$1,$2) RETURNING id
    `,[opts.tripRound??1,new Date(end)])).rows[0].id;
    return (await db.pool.query(`
      INSERT INTO trip_offers(trip_id,driver_id,round,offered_at,expires_at,status)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id
    `,[trip,d.id,opts.round??1,new Date(now-1000),new Date(end),opts.status??'offered'])).rows[0].id as string;
  }
  const fake = () => ({
    send:vi.fn<DriverPushSender['send']>().mockResolvedValue({kind:'ticket',ticket:'ticket-1'}),
    receipt:vi.fn<DriverPushSender['receipt']>().mockResolvedValue('handed_off'),
  });
  async function state(offerId:string) {
    return (await db.pool.query('SELECT state,attempts FROM driver_offer_pushes WHERE offer_id=$1',[offerId])).rows[0];
  }

  it('expires queued pushes and removes all driver registrations on approved closure without revoking customer sessions',async()=>{
    const d=await user(), other=await user();
    expect((await register(d,token(1))).statusCode).toBe(200);
    expect((await register(other,token(2))).statusCode).toBe(200);
    const secondBearer=generateOpaqueToken();
    const secondSession=(await db.pool.query(
      "INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at,password_login_at,audience) VALUES($1,$2,$3,$4,$5,'driver') RETURNING id",
      [d.id,randomUUID(),hmacSha256Hex(pepper,secondBearer),new Date(now+3600_000),new Date(now)]
    )).rows[0].id;
    const second={id:d.id,sessionId:secondSession,bearer:secondBearer};
    expect((await register(second,token(3))).statusCode).toBe(200);
    await online(d);
    const id=await offer(d);
    const provider=fake(); provider.send.mockResolvedValue({kind:'retry'});
    const worker=new DriverOfferPushWorker(db.pool,provider,()=>now);
    await worker.runOnce();
    expect(await state(id)).toEqual({state:'queued',attempts:1});
    const request=await app.inject({method:'POST',url:'/driver/offboarding',headers:{authorization:'Bearer '+d.bearer},payload:{reason:'Fixture driver requests closure'}});
    expect(request.statusCode,request.body).toBe(200);
    expect((await register(d,token(4))).statusCode).toBe(409);
    const adminId=(await db.pool.query("INSERT INTO users(phone) VALUES('+919000005900') RETURNING id")).rows[0].id;
    const auth={authorization:'Bearer '+await adminSession(db.pool,pepper,adminId,now)};
    const root='/admin/driver-offboarding/'+request.json().id;
    const approved=await app.inject({method:'POST',url:root+'/decision',headers:auth,payload:{action:'approve',reason:'Fixture operational clearance'}});
    expect(approved.statusCode,approved.body).toBe(200);
    const closed=await app.inject({method:'POST',url:root+'/close',headers:auth,payload:{expectedNet:'0',reason:'Fixture zero balance reconciled'}});
    expect(closed.statusCode,closed.body).toBe(200);
    expect((await db.pool.query('SELECT session_id FROM driver_push_devices')).rows).toEqual([{session_id:other.sessionId}]);
    expect((await register(d,token(4))).statusCode).toBe(403);
    for(const bearer of [d.bearer,secondBearer]) {
      const me=await app.inject({url:'/auth/me',headers:{authorization:'Bearer '+bearer}});
      expect(me.statusCode,me.body).toBe(200);
      expect(me.json().userId).toBe(d.id);
    }
    now+=4000; await worker.runOnce();
    expect(await state(id)).toEqual({state:'expired',attempts:1});
    expect(provider.send).toHaveBeenCalledTimes(1);
    expect((await db.pool.query('SELECT status FROM driver_profiles WHERE user_id=$1',[d.id])).rows[0].status).toBe('removed');
  });

  it('requires approved, verified password sessions, validates tokens and does not return them',async()=>{
    expect((await app.inject({method:'PUT',url:'/driver/push-token',payload:{token:token(1)}})).statusCode).toBe(401);
    expect((await register(await user('customer'),token(1))).statusCode).toBe(403);
    expect((await register(await user('pending'),token(1))).statusCode).toBe(403);
    expect((await register(await user('approved',false),token(1))).statusCode).toBe(403);
    expect((await register(await user('approved',true,false),token(1))).statusCode).toBe(403);
    const d=await user();
    expect((await register(d,'not a token')).statusCode).toBe(400);
    const res=await register(d,token(1));
    expect(res.statusCode,res.body).toBe(200);
    expect(res.json()).toEqual({registered:true});
    const first=(await db.pool.query('SELECT registration_id FROM driver_push_devices')).rows[0].registration_id;
    expect((await register(d,token(1))).statusCode).toBe(200);
    expect((await db.pool.query('SELECT registration_id FROM driver_push_devices')).rows[0].registration_id).toBe(first);
    const other=await user();
    const del=await app.inject({method:'DELETE',url:'/driver/push-token',headers:{authorization:'Bearer '+other.bearer}});
    expect(del.json()).toEqual({registered:false});
    expect((await db.pool.query('SELECT session_id FROM driver_push_devices')).rows).toEqual([{session_id:d.sessionId}]);
    // Actual opt-out removes only the current session.
    expect((await app.inject({method:'DELETE',url:'/driver/push-token',headers:{authorization:'Bearer '+d.bearer}})).statusCode).toBe(200);
    expect((await db.pool.query('SELECT 1 FROM driver_push_devices')).rowCount).toBe(0);
    const rls=await db.pool.query("SELECT relrowsecurity FROM pg_class WHERE relname IN ('driver_offer_pushes','driver_push_devices')");
    expect(rls.rows).toEqual([{relrowsecurity:true},{relrowsecurity:true}]);
  });

  it('sends only one wakeup per live unseen offer even with concurrent workers, never changes dispatch',async()=>{
    const good=await user(), offline=await user(), stale=await user(), noToken=await user();
    for(const [d,n] of [[good,1],[offline,2],[stale,3]] as const) expect((await register(d,token(n))).statusCode).toBe(200);
    await online(good); await online(stale,now-3600_000); await online(noToken);
    const live=await offer(good), expired=await offer(good,{expires:now-1}), seen=await offer(good,{status:'seen'}),
      oldRound=await offer(good,{tripRound:2}), offlineOffer=await offer(offline), staleOffer=await offer(stale), unregistered=await offer(noToken);
    const before=(await db.pool.query('SELECT id,status,expires_at FROM trip_offers ORDER BY id')).rows;
    const provider=fake();
    const worker=new DriverOfferPushWorker(db.pool,provider,()=>now);
    await Promise.all([worker.runOnce(),new DriverOfferPushWorker(db.pool,provider,()=>now).runOnce()]);
    await worker.runOnce();
    expect(provider.send.mock.calls).toEqual([[token(1),new Date(now+120_000)]]);
    expect(await state(live)).toEqual({state:'ticketed',attempts:1});
    for(const id of [expired,seen,oldRound,offlineOffer,staleOffer,unregistered]) expect(await state(id)).toBeUndefined();
    expect((await db.pool.query('SELECT id,status,expires_at FROM trip_offers ORDER BY id')).rows).toEqual(before);
    now+=15*60_000;
    await worker.runOnce();
    expect(provider.receipt).toHaveBeenCalledWith('ticket-1');
    expect(await state(live)).toEqual({state:'handed_off',attempts:1});
  });

  it('retries transient failures within the offer window, stops on expiry and caps attempts',async()=>{
    const d=await user(); await register(d,token(1)); await online(d);
    const expires=await offer(d,{expires:now+2000}), live=await offer(d);
    const provider=fake(); provider.send.mockResolvedValue({kind:'retry'});
    const worker=new DriverOfferPushWorker(db.pool,provider,()=>now);
    await worker.runOnce();
    expect(provider.send).toHaveBeenCalledTimes(2);
    now+=4000; await online(d); await worker.runOnce();
    expect(await state(expires)).toEqual({state:'expired',attempts:1});
    expect(await state(live)).toEqual({state:'queued',attempts:2});
    now+=8000; await online(d); await worker.runOnce();
    expect(await state(live)).toEqual({state:'failed',attempts:3});
    await worker.runOnce(); expect(provider.send).toHaveBeenCalledTimes(4);
  });

  it('drops a queued offer after logout or token rotation, never sends to an old account',async()=>{
    const old=await user(), next=await user();
    await register(old,token(1)); await online(old);
    const first=await offer(old);
    const provider=fake(); provider.send.mockResolvedValue({kind:'retry'});
    const worker=new DriverOfferPushWorker(db.pool,provider,()=>now);
    await worker.runOnce();
    expect(await state(first)).toEqual({state:'queued',attempts:1});
    // An account change on the same installation rebinds its token.
    expect((await register(next,token(1))).statusCode).toBe(200);
    await online(next); now+=4000; await online(old); await online(next);
    await worker.runOnce();
    expect(await state(first)).toEqual({state:'expired',attempts:1});
    expect(provider.send).toHaveBeenCalledTimes(1);
    const second=await offer(next); await worker.runOnce();
    expect(await state(second)).toEqual({state:'queued',attempts:1});
    await app.inject({method:'POST',url:'/auth/logout',headers:{authorization:'Bearer '+next.bearer}});
    now+=4000; await worker.runOnce();
    expect(await state(second)).toEqual({state:'expired',attempts:1});
    expect(provider.send).toHaveBeenCalledTimes(2);
    expect((await db.pool.query('SELECT 1 FROM driver_push_devices')).rowCount).toBe(0);
  });

  it('removes invalid registrations without deleting a newer device version on delayed receipts',async()=>{
    const old=await user(), other=await user();
    await register(old,token(1)); await online(old);
    await register(other,token(2)); await online(other);
    const first=await offer(old), second=await offer(other);
    const provider=fake();
    provider.send.mockImplementation(async t=>t===token(1)?{kind:'ticket',ticket:'ticket-old'}:{kind:'invalid'});
    provider.receipt.mockResolvedValue('invalid');
    const worker=new DriverOfferPushWorker(db.pool,provider,()=>now);
    await worker.runOnce();
    expect(await state(first)).toEqual({state:'ticketed',attempts:1});
    expect(await state(second)).toEqual({state:'failed',attempts:1});
    expect((await db.pool.query('SELECT session_id FROM driver_push_devices')).rows).toEqual([{session_id:old.sessionId}]);
    await register(old,token(3));
    now+=15*60_000; await worker.runOnce();
    expect(await state(first)).toEqual({state:'failed',attempts:1});
    expect((await db.pool.query('SELECT token FROM driver_push_devices')).rows).toEqual([{token:token(3)}]);
  });

  it('recovers an expired send lease, and checks a pending receipt again without sending a second push',async()=>{
    const d=await user(); await register(d,token(1)); await online(d);
    const id=await offer(d);
    await db.pool.query(`
      INSERT INTO driver_offer_pushes(offer_id,registration_id,state,attempts,claim_id,run_after,queued_at)
      SELECT $1,registration_id,'sending',1,gen_random_uuid(),$2,$2 FROM driver_push_devices
    `,[id,new Date(now-1)]);
    const provider=fake(); provider.receipt.mockResolvedValueOnce('pending');
    const worker=new DriverOfferPushWorker(db.pool,provider,()=>now);
    await worker.runOnce();
    expect(await state(id)).toEqual({state:'ticketed',attempts:2});
    now+=15*60_000; await worker.runOnce();
    expect(await state(id)).toEqual({state:'ticketed',attempts:2});
    now+=5*60_000; await worker.runOnce();
    expect(await state(id)).toEqual({state:'handed_off',attempts:2});
    expect(provider.send).toHaveBeenCalledTimes(1);
    expect(provider.receipt).toHaveBeenCalledTimes(2);
  });
});
