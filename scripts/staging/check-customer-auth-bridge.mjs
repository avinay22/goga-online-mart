// Synthetic, in-process bridge exercise. No live backend, browser, real cookies or provider calls.
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from '../../src/app/api/nijomart/[...route]/route.ts';

const origin='https://pilot.example.invalid';
const key='A'.repeat(43), rotated='B'.repeat(43);
const bearer='synthetic-session-0123456789';
const expiresAt=new Date(Date.now()+60_000).toISOString();
process.env.NODE_ENV='production';
process.env.NIJOMART_WEB_BRIDGE_ENABLED='true';
process.env.NIJOMART_WEB_ORIGIN=origin;
process.env.NIJOMART_API_ORIGIN='http://127.0.0.1:4000';
process.env.NIJOMART_BRIDGE_IP_SECRET='ab'.repeat(32); // synthetic fixture
process.env.NIJOMART_TRUSTED_IP_HEADER='cf-connecting-ip';
let calls=[];
let nextTrust=key;
const realFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
  calls.push({url,options});
  const data=url.endsWith('/auth/logout')?{revoked:true}:{token:bearer,expiresAt,deviceToken:nextTrust,user:{phoneVerified:false}};
  return new Response(JSON.stringify(data),{status:url.endsWith('/register')?201:200,headers:{'Content-Type':'application/json'}});
};
async function call(path,body,cookie='',requestOrigin=origin){
  const req=new NextRequest(origin+'/api/nijomart'+path,{method:'POST',
    headers:{Host:new URL(origin).host,Origin:requestOrigin,'Content-Type':'application/json',Cookie:cookie,'cf-connecting-ip':'198.51.100.10'},
    body:JSON.stringify(body)});
  return POST(req,{params:Promise.resolve({route:path.split('/').filter(Boolean)})});
}
const trustName='__Secure-nm_customer_trust',deviceName='__Secure-nm_device';
try {
  let r=await call('/auth/customer/register',{});
  assert.equal(r.status,201);
  assert.equal((await r.json()).token,undefined);
  assert.equal(r.cookies.get(trustName).value,key);assert.equal(r.cookies.get(deviceName).value,bearer);
  assert.equal(r.cookies.get(trustName).httpOnly,true);assert.equal(r.cookies.get(trustName).secure,true);
  assert.equal(r.cookies.get(trustName).sameSite,'strict');
  let count=calls.length;
  r=await call('/auth/customer/login/pin',{pin:'4286'});
  assert.equal(r.status,401);assert.equal(calls.length,count);
  r=await call('/auth/customer/login/pin',{pin:'4286',deviceToken:'forged'},trustName+'='+key);
  assert.equal(r.status,400);assert.equal(calls.length,count);
  nextTrust=rotated;
  r=await call('/auth/customer/login/pin',{pin:'4286'},trustName+'='+key);
  assert.equal(r.status,200);assert.equal(calls.length,count+1);
  const sent=JSON.parse(calls.at(-1).options.body);assert.deepEqual(sent,{pin:'4286',deviceToken:key});
  const result=await r.json();assert.equal(result.deviceToken,undefined);assert.equal(result.token,undefined);
  assert.equal(r.cookies.get(trustName).value,rotated);
  r=await call('/auth/customer/login/pin',{pin:'4286'},trustName+'='+rotated,'https://other.example.invalid');
  assert.equal(r.status,403);assert.equal(calls.length,count+1);
  nextTrust=null;
  r=await call('/auth/customer/login',{},trustName+'='+rotated);
  assert.equal(r.status,200);assert.equal(r.cookies.get(trustName).maxAge,0);
  r=await call('/auth/logout',{},deviceName+'='+bearer+'; '+trustName+'='+rotated);
  assert.equal(r.status,200);assert.equal(r.cookies.get(trustName).maxAge,0);assert.equal(r.cookies.get(deviceName).maxAge,0);
  console.log('PASS: customer bridge register, no raw credentials, HttpOnly secure device cookie, PIN injection and rotation, cross-origin rejection, password login and logout cleanup.');
} finally { globalThis.fetch=realFetch; }
