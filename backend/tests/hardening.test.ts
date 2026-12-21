import { performance } from 'node:perf_hooks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { operations, security } from '../openapi/operations.js';
import { buildApp } from '../src/app.js';
import { createPool } from '../src/db/pool.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';

const pepper = 'synthetic-hardening-auth-pepper-not-a-secret';
const otpPepper = 'synthetic-hardening-otp-pepper-not-a-secret';
const fakeId = 'bcd12345-1234-4234-8234-abcdef123456';
const urlOf = (path: string) => path.replace(/\{[^}]+\}/g, fakeId);
const methodOf = (method: string) => method.toUpperCase() as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const protectedOps = operations.filter(o => security(o.access).some(r => 'DeviceBearer' in r || 'AdminBearer' in r));
const adminOps = protectedOps.filter(o => security(o.access).some(r => 'AdminBearer' in r));

async function session(db: ScratchDatabase, n: number) {
  const user = (await db.pool.query<{id:string}>(
    'INSERT INTO users(phone,phone_verified_at) VALUES ($1,now()) RETURNING id',
    ['+91900099' + String(n).padStart(4,'0')],
  )).rows[0]!;
  const token = generateOpaqueToken();
  await db.pool.query(
    'INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at) VALUES ($1,$2,$3,now()+interval \'1 day\')',
    [user.id,hmacSha256Hex(pepper,'device-'+n),hmacSha256Hex(pepper,token)],
  );
  return { userId:user.id, headers:{authorization:'Bearer '+token} };
}

describe('Stage 8C API security and resilience (isolated PostgreSQL)', () => {
  let db: ScratchDatabase;
  beforeEach(async () => {
    db = await createScratchDatabase(true);
    // Test-only limits permit the finite route sweep; production policy is unchanged.
    await db.pool.query(`INSERT INTO settings(key,value,description)
      VALUES ('rate_limit.max_requests','1000'::jsonb,'synthetic audit'),
             ('rate_limit.unauth_max_requests','1000'::jsonb,'synthetic audit')
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`);
  });
  afterEach(async () => { await db.cleanup(); });

  async function app(pool = db.pool) {
    return db.registerApp(await buildApp({ pool, corsOrigin:'http://localhost:3000',
      otpPepper, authTokenPepper:pepper, logLevel:'silent' }));
  }

  it('rejects anonymous access to every documented bearer-protected operation, without caching', async () => {
    const api = await app();
    expect(protectedOps.length).toBeGreaterThan(70);
    for (const o of protectedOps) {
      const method = methodOf(o.method);
      const res = await api.inject({method,url:urlOf(o.path),
        ...(method === 'GET' || method === 'DELETE' ? {} : {payload:{}})});
      expect.soft(res.statusCode,method+' '+o.path).toBe(401);
      expect.soft(res.headers['cache-control'],method+' '+o.path).toContain('no-store');
    }
    console.log('Anonymous protection checked on '+protectedOps.length+' operations.');
  });

  it('rejects ordinary customer tokens on every documented admin-bearer operation', async () => {
    const api = await app();
    const user = await session(db,1);
    expect(adminOps.length).toBeGreaterThan(15);
    for (const o of adminOps) {
      const method = methodOf(o.method);
      const res=await api.inject({method,url:urlOf(o.path),headers:user.headers,
        ...(method==='GET'||method==='DELETE'?{}:{payload:{}})});
      expect.soft(res.statusCode,method+' '+o.path).toBe(403);
    }
    console.log('Customer-to-admin guard checked on '+adminOps.length+' operations.');
  });

  it('retains valid and revoked sessions across application recreation, and reports DB unavailability safely', async () => {
    const user = await session(db,2);
    const other = await session(db,3);
    const first = await app();
    expect((await first.inject({url:'/auth/me',headers:user.headers})).statusCode).toBe(200);
    expect((await first.inject({method:'POST',url:'/auth/logout',headers:user.headers})).statusCode).toBe(200);
    await first.close();
    const secondPool = db.registerPool(createPool(db.databaseUrl));
    const second = await app(secondPool);
    const revoked = await second.inject({url:'/auth/me',headers:user.headers});
    expect(revoked.statusCode).toBe(401);
    expect(revoked.json()).toEqual({error:'Unauthorized'});
    const active = await second.inject({url:'/auth/me',headers:other.headers});
    expect(active.statusCode).toBe(200);
    expect(active.json().userId).toBe(other.userId);
    expect(active.headers['cache-control']).toContain('no-store');
    // End only this expendable app's pool, not the shared DB or an actual server.
    await secondPool.end();
    const degraded=await second.inject('/health');
    expect(degraded.statusCode).toBe(503);
    expect(degraded.json()).toEqual({status:'degraded',db:'error'});
    await second.close();
    const recovered=await app();
    expect((await recovered.inject('/health')).statusCode).toBe(200);
    expect((await recovered.inject({url:'/auth/me',headers:other.headers})).statusCode).toBe(200);
    expect((await recovered.inject({url:'/auth/me',headers:user.headers})).statusCode).toBe(401);
  });

  it('keeps seller statement routes on the device-bearer contract', () => {
    const statements=operations.filter(o=>o.path.startsWith('/seller/bills'));
    expect(statements.length).toBe(3);
    expect(statements.every(o=>security(o.access).some(r=>'DeviceBearer' in r))).toBe(true);
  });

  it('measures the session hash lookup before and after a candidate index in scratch DB only', async () => {
    const user=await session(db,4);
    await db.pool.query(`INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at)
      SELECT $1,'perf-device-'||i,'perf-refresh-'||i,now()+interval '1 day'
      FROM generate_series(1,5000) i`,[user.userId]);
    await db.pool.query('ANALYZE device_sessions');
    const explain=async()=>{
      const result=await db.pool.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id,user_id,expires_at,revoked_at FROM device_sessions WHERE refresh_hash=$1 LIMIT 1',['perf-refresh-5000']);
      return result.rows[0]['QUERY PLAN'][0];
    };
    const before=await explain();
    await db.pool.query('CREATE INDEX hardening_fixture_refresh_idx ON device_sessions(refresh_hash)');
    await db.pool.query('ANALYZE device_sessions');
    const after=await explain();
    expect(JSON.stringify(after.Plan)).toContain('hardening_fixture_refresh_idx');
    console.log('Session lookup, 5001 synthetic rows: before='+before.Plan.Plans[0]['Node Type']+
      ' '+before['Execution Time']+'ms; candidate='+after.Plan.Plans[0]['Node Type']+
      ' '+after['Execution Time']+'ms. Scratch index only; no migration added.');
  });

  it('handles 100 bounded concurrent in-process requests without errors or cross-session responses', async () => {
    const api=await app();
    const users=await Promise.all(Array.from({length:10},(_,i)=>session(db,10+i)));
    // Warm the settings cache before measuring; both endpoint types hit real PostgreSQL.
    expect((await api.inject({url:'/auth/me',headers:users[0]!.headers})).statusCode).toBe(200);
    const durations:number[]=[];
    const start=performance.now();
    for(let batch=0;batch<10;batch++){
      await Promise.all(users.map(async (user,i)=>{
        const isAuth=(batch+i)%2===0;
        const t=performance.now();
        const res=await api.inject({url:isAuth?'/auth/me':'/catalogue/categories',
          ...(isAuth?{headers:user.headers}:{})});
        durations.push(performance.now()-t);
        expect(res.statusCode).toBe(200);
        if(isAuth) expect(res.json().userId).toBe(user.userId);
        expect(res.headers['cache-control']).toContain('no-store');
      }));
    }
    durations.sort((a,b)=>a-b);
    const total=performance.now()-start;
    console.log('Bounded inject benchmark: n=100 concurrency=10 p50='+durations[49]!.toFixed(1)+
      'ms p95='+durations[94]!.toFixed(1)+'ms max='+durations[99]!.toFixed(1)+
      'ms throughput='+ (100000/total).toFixed(1)+'/s (locally seeded, no HTTP network).');
  });
});
