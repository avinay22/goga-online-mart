// Directly exercise the real Next.js route + actual Fastify signature verifier.
// Synthetic request objects and in-process fetch only; no provider, network or live secrets.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { GET } from '../../src/app/api/nijomart/[...route]/route.ts';
import { verifiedBridgeIp } from '../../backend/src/middleware/bridge-ip.ts';
const origin='https://pilot.example.invalid';
const secret=randomBytes(32).toString('hex');
const api='http://127.0.0.1:4000';
Object.assign(process.env,{NODE_ENV:'production',NIJOMART_WEB_BRIDGE_ENABLED:'true',
 NIJOMART_WEB_ORIGIN:origin,NIJOMART_API_ORIGIN:api,NIJOMART_BRIDGE_IP_SECRET:secret,
 NIJOMART_TRUSTED_IP_HEADER:'cf-connecting-ip'});
const originalFetch=globalThis.fetch;
const seen=[];
globalThis.fetch=async(url,init)=>{
  const target=new URL(url);
  const headers=Object.fromEntries(init.headers);
  seen.push({headers,ip:verifiedBridgeIp({headers,method:init.method,url:target.pathname+target.search},secret,Date.now())});
  return new Response(JSON.stringify({ok:true}),{status:200,headers:{'Content-Type':'application/json'}});
};
const call=(extra={},host=origin,target='/catalogue/categories?probe=1')=>GET(new NextRequest(host+'/api/nijomart'+target,
 {headers:{Host:new URL(host).host,...extra}}),{params:Promise.resolve({route:target.split('?')[0].split('/').filter(Boolean)})});
try{
  // Required production configuration and ingress data fail closed.
  delete process.env.NIJOMART_TRUSTED_IP_HEADER;
  assert.equal((await call({'cf-connecting-ip':'198.51.100.20'})).status,503);
  process.env.NIJOMART_TRUSTED_IP_HEADER='x-forwarded-for';
  assert.equal((await call({'x-forwarded-for':'198.51.100.20'})).status,503);
  process.env.NIJOMART_TRUSTED_IP_HEADER='x-untrusted-customer-value';
  assert.equal((await call({'x-untrusted-customer-value':'198.51.100.20'})).status,503);
  process.env.NIJOMART_TRUSTED_IP_HEADER='cf-connecting-ip';
  assert.equal((await call({'x-forwarded-for':'198.51.100.20'})).status,503);
  assert.equal((await call({'cf-connecting-ip':'198.51.100.20, 203.0.113.2'})).status,503);
  delete process.env.NIJOMART_BRIDGE_IP_SECRET;
  assert.equal((await call({'cf-connecting-ip':'198.51.100.20'})).status,503);
  process.env.NIJOMART_BRIDGE_IP_SECRET='invalid';
  assert.equal((await call({'cf-connecting-ip':'198.51.100.20'})).status,503);
  assert.equal(seen.length,0);
  process.env.NIJOMART_BRIDGE_IP_SECRET=secret;
  assert.equal((await call({'cf-connecting-ip':'198.51.100.20','x-forwarded-for':'203.0.113.8',
   'x-nijomart-client-ip':'203.0.113.9','x-nijomart-client-signature':'forged'})).status,200);
  assert.equal(seen[0].ip,'198.51.100.20');
  assert.equal(seen[0].headers['x-forwarded-for'],undefined);
  assert.equal(seen[0].headers['cf-connecting-ip'],undefined);
  assert.equal((await call({'cf-connecting-ip':'2001:db8::2'})).status,200);
  assert.equal(seen[1].ip,'2001:db8::2');
  process.env.NODE_ENV='development';
  delete process.env.NIJOMART_TRUSTED_IP_HEADER;
  delete process.env.NIJOMART_BRIDGE_IP_SECRET;
  assert.equal((await call({},'http://localhost:3000')).status,200);
  assert.equal(seen[2].headers['x-nijomart-client-ip'],undefined);
  console.log('PASS: trusted header/secret required in production; invalid/missing refused without upstream; signed IP matches actual backend verifier for two visitors; spoofed inbound headers discarded; dev fallback.');
}finally{globalThis.fetch=originalFetch}
