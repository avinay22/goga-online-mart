import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createScratchDatabase,type ScratchDatabase } from './helpers/db.js';

const secret='ab'.repeat(32); // synthetic test vector, never a deployment credential
const now=Date.parse('2026-12-22T10:00:00Z');
const route='/auth/me';
function signed(ip:string, time=now, method='GET', target=route) {
  const timestamp=String(time);
  return {
    'x-nijomart-client-ip':ip,'x-nijomart-client-ts':timestamp,
    'x-nijomart-client-signature':createHmac('sha256',Buffer.from(secret,'hex'))
      .update(JSON.stringify(['nm-bridge-ip-v1',ip,timestamp,method,target])).digest('hex'),
  };
}
describe('signed visitor IP in the real anonymous rate limiter',()=>{
  let db:ScratchDatabase,app:FastifyInstance;
  beforeAll(async()=>{
    db=await createScratchDatabase(true);
    app=db.registerApp(await buildApp({pool:db.pool,authTokenPepper:'fixture-bridge-auth-0123456789',
      otpPepper:'fixture-bridge-otp-0123456789',corsOrigin:'http://localhost:3000',
      logLevel:'silent',nowFn:()=>now,bridgeIpSecret:secret}));
  });
  afterAll(async()=>{await db?.cleanup()});
  const request=(headers:Record<string,string>,remoteAddress='192.0.2.90')=>
    app.inject({method:'GET',url:route,headers,remoteAddress});
  it('separates two signed visitors behind the same proxy; only the exhausted visitor gets 429',async()=>{
    const a=signed('198.51.100.10'),b=signed('198.51.100.11');
    for(let i=0;i<30;i++) {
      const r=await request(a); expect(r.statusCode).toBe(401);
      expect(r.headers['x-ratelimit-remaining']).toBe(String(29-i));
    }
    expect((await request(a)).statusCode).toBe(429);
    const r=await request(b);
    expect(r.statusCode).toBe(401);expect(r.headers['x-ratelimit-remaining']).toBe('29');
  });
  it('ignores missing, malformed and incorrect signature, forged forwarding headers, and expired or future timestamps',async()=>{
    const source='192.0.2.91';
    const variants:Record<string,string>[]=[
      {'x-nijomart-client-ip':'198.51.100.40','x-forwarded-for':'203.0.113.55'},
      {...signed('198.51.100.41'),'x-nijomart-client-signature':'bad'},
      {...signed('198.51.100.42'),'x-nijomart-client-signature':'00'.repeat(32)},
      signed('198.51.100.43',now-30_001),
      signed('198.51.100.44',now+5_001),
      signed('198.51.100.45',now,'POST'),
      signed('198.51.100.46',now,'GET','/auth/me?tampered=1'),
      {...signed('198.51.100.47'),'x-nijomart-client-ip':'198.51.100.47, 198.51.100.48'},
    ];
    for(let i=0;i<variants.length;i++){
      const r=await request(variants[i]!,source);
      expect(r.statusCode).toBe(401);expect(r.headers['x-ratelimit-remaining']).toBe(String(29-i));
    }
    const valid=await request(signed('198.51.100.42'),source);
    expect(valid.headers['x-ratelimit-remaining']).toBe('29');
  });
  it('canonicalizes IPv6 spelling and IPv4-mapped IPv6 into one bucket',async()=>{
    const a=await request(signed('2001:db8::1')),b=await request(signed('2001:0db8:0:0:0:0:0:1'));
    expect(a.headers['x-ratelimit-remaining']).toBe('29');expect(b.headers['x-ratelimit-remaining']).toBe('28');
    const c=await request(signed('::ffff:198.51.100.70')),d=await request(signed('198.51.100.70'));
    expect(c.headers['x-ratelimit-remaining']).toBe('29');expect(d.headers['x-ratelimit-remaining']).toBe('28');
  });
});
