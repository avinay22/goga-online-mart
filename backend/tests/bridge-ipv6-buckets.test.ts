import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { clientRateLimitBucket } from '../src/middleware/bridge-ip.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';

const secret='cd'.repeat(32);
const now=Date.parse('2026-12-23T10:00:00Z');
const route='/auth/me';
function signed(ip:string) {
  const timestamp=String(now);
  return {'x-nijomart-client-ip':ip,'x-nijomart-client-ts':timestamp,
    'x-nijomart-client-signature':createHmac('sha256',Buffer.from(secret,'hex'))
      .update(JSON.stringify(['nm-bridge-ip-v1',ip,timestamp,'GET',route])).digest('hex')};
}
describe('IPv6 prefix rate limits',()=>{
  let db:ScratchDatabase,app:FastifyInstance;
  beforeAll(async()=>{
    db=await createScratchDatabase(true);
    app=db.registerApp(await buildApp({pool:db.pool,authTokenPepper:'fixture-bridge-auth-0123456789',
      otpPepper:'fixture-bridge-otp-0123456789',corsOrigin:'http://localhost:3000',
      logLevel:'silent',nowFn:()=>now,bridgeIpSecret:secret}));
  });
  afterAll(async()=>{await db?.cleanup()});
  it('buckets all signed visitors in the same /64, without combining different prefixes',async()=>{
    for(let i=1;i<=30;i++){
      const response=await app.inject({url:route,headers:signed('2001:db8:1:2::'+i.toString(16)),remoteAddress:'192.0.2.90'});
      expect(response.statusCode).toBe(401);
      expect(response.headers['x-ratelimit-remaining']).toBe(String(30-i));
    }
    expect((await app.inject({url:route,headers:signed('2001:db8:1:2:ffff::1')})).statusCode).toBe(429);
    expect((await app.inject({url:route,headers:signed('2001:db8:1:3::1')})).headers['x-ratelimit-remaining']).toBe('29');
  });
  it('buckets direct IPv6 too; bad signatures cannot select another prefix',async()=>{
    const a=await app.inject({url:route,remoteAddress:'2001:db8:5:6::1'});
    const b=await app.inject({url:route,remoteAddress:'2001:db8:5:6:abcd::2',
      headers:{...signed('2001:db8:7:8::1'),'x-nijomart-client-signature':'00'.repeat(32)}});
    const c=await app.inject({url:route,remoteAddress:'2001:db8:5:7::1'});
    expect([a,b,c].map(r=>r.headers['x-ratelimit-remaining'])).toEqual(['29','28','29']);
  });
  it('keeps mapped IPv4 equivalent to IPv4 and expands compressed prefixes',()=>{
    expect(clientRateLimitBucket('::ffff:192.0.2.1')).toBe('192.0.2.1');
    expect(clientRateLimitBucket('2001:db8::ab')).toBe('2001:db8:0:0::/64');
    expect(clientRateLimitBucket('2001:db8:0:0:ffff:0:0:1')).toBe('2001:db8:0:0::/64');
    expect(clientRateLimitBucket('fe80::1%3')).toBe('fe80:0:0:0::/64');
  });
});
