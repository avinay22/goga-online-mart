// Run after check-legacy-api-production.mjs has built Next. Only synthetic loopback traffic.
// An HTTPS canonical Host/Origin is simulated; the actual TLS ingress must be tested at deployment.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer, request } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

const root=resolve(".");
if(!existsSync(".next/BUILD_ID")) throw new Error("Build Next with the isolated legacy production check first");
if(readdirSync(root).some(n=>/^\.env(?:\.|$)/i.test(n)&&!/^\.env\.(example|sample|template)$/i.test(n)))
  throw new Error("Use a clean checkout without real env files");
const allowed=new Set(["path","systemroot","windir","comspec","pathext","temp","tmp","home","userprofile","appdata","localappdata","programdata","lang","lc_all","tz"]);
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.has(k.toLowerCase())));
Object.assign(env,{NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
  NIJOMART_TRUSTED_IP_HEADER:"cf-connecting-ip",NIJOMART_BRIDGE_IP_SECRET:randomBytes(32).toString("hex")});
const origin="https://pilot.example.invalid";
const host=new URL(origin).host;
const device="synthetic-device-session-ABC123";
const admin="synthetic-admin-session-DEF456";
const expiresAt=new Date(Date.now()+3600000).toISOString();
const seen=[];
const fixture=createServer(async(req,res)=>{
  const chunks=[];
  for await(const c of req) chunks.push(c);
  seen.push({path:req.url,method:req.method,headers:req.headers,body:Buffer.concat(chunks).toString()});
  const path=new URL(req.url,"http://127.0.0.1");
  res.setHeader("Content-Type","application/json");
  res.setHeader("Set-Cookie","untrusted=must-not-forward; Path=/");
  if(path.searchParams.has("redirect")) {res.writeHead(302,{Location:"https://never-visit.example.invalid"});res.end();return;}
  if(path.searchParams.has("broken")) {res.end("<html>not JSON</html>");return;}
  if(path.searchParams.has("failure")) {res.writeHead(500);res.end(JSON.stringify({error:"synthetic internal detail"}));return;}
  if(path.searchParams.has("rate")) {res.writeHead(429,{"Retry-After":"15","X-RateLimit-Remaining":"0"});res.end(JSON.stringify({error:"Too many requests"}));return;}
  if(path.pathname==="/auth/otp/verify" || path.pathname==="/admin/auth/login" || path.pathname==="/admin/auth/reauthenticate"){
    res.end(JSON.stringify({token:path.pathname.startsWith("/admin")?admin:device,expiresAt,roles:["customer"]}));return;
  }
  if(path.pathname==="/auth/logout" || path.pathname==="/admin/auth/logout"){
    res.writeHead(path.pathname.startsWith("/admin")?401:200);
    res.end(JSON.stringify({revoked:true}));return;
  }
  res.end(JSON.stringify({ok:true}));
});
await new Promise(ok=>fixture.listen(0,"127.0.0.1",ok));
const upstream="http://127.0.0.1:"+fixture.address().port;

async function freePort(){
  const s=createServer(); await new Promise(ok=>s.listen(0,"127.0.0.1",ok));
  const p=s.address().port; await new Promise(ok=>s.close(ok));return p;
}
let port;
let tests=0;
async function call(path, {method="GET",headers={},body,requestHost=host}={}){
  return new Promise((resolve,reject)=>{
    const req=request({hostname:"127.0.0.1",port,path:"/api/nijomart"+path,method,
      headers:{Host:requestHost,"CF-Connecting-IP":"198.51.100.20",...(method==="GET"?{}:{Origin:origin}),...headers,
        ...(body===undefined?{}:{"Content-Length":Buffer.byteLength(body)})}},res=>{
      const data=[];res.on("data",c=>data.push(c));res.on("end",()=>{
        try {resolve({status:res.statusCode,headers:res.headers,json:JSON.parse(Buffer.concat(data).toString())});}catch(e){reject(e);}
      });
    });
    req.setTimeout(10000,()=>req.destroy(new Error("Timed out")));req.on("error",reject);
    req.end(body);
  });
}
async function expect(path, options, status, forwarded, check){
  const before=seen.length;
  const r=await call(path,options);
  assert.equal(r.status,status,path);
  assert.match(r.headers["cache-control"]||"",/no-store/,path);
  assert.equal(seen.length-before,forwarded?1:0,path+" upstream call count");
  if(check) check(r,seen.at(-1));
  tests++;
}
const json={"Content-Type":"application/json"};
const cookies="__Secure-nm_device="+device+"; __Secure-nm_admin="+admin;
async function withServer(extra,run,readyStatus){
  port=await freePort();
  const cli=resolve(root,"node_modules/next/dist/bin/next");
  const child=spawn(process.execPath,[cli,"start","--hostname","127.0.0.1","--port",String(port)],
    {cwd:root,env:{...env,...extra},stdio:"inherit",windowsHide:true});
  let failed=false;child.on("error",()=>{failed=true;});
  const exited=once(child,"exit").catch(()=>[]);
  try {
    let ready=false;
    for(let i=0;i<45;i++){
      if(failed||child.exitCode!==null) break;
      try{if((await call("/health")).status===readyStatus){ready=true;break;}}catch{}
      await sleep(500);
    }
    assert.ok(ready,"Next server did not start in expected mode");
    await run();
  } finally {
    if(child.exitCode===null) child.kill();
    await Promise.race([exited,sleep(5000)]);
    assert.ok(child.exitCode!==null||child.signalCode!==null,"Next shutdown not confirmed");
  }
}
try {
  await withServer({NIJOMART_WEB_BRIDGE_ENABLED:"true",NIJOMART_WEB_ORIGIN:"http://pilot.example.invalid",NIJOMART_API_ORIGIN:upstream},async()=>{
    await expect("/health",{},404,false);
  },404);
  await withServer({NIJOMART_WEB_BRIDGE_ENABLED:"true",NIJOMART_WEB_ORIGIN:origin,NIJOMART_API_ORIGIN:"http://not-loopback.example.invalid"},async()=>{
    await expect("/health",{},404,false);
  },404);
  await withServer({NIJOMART_WEB_BRIDGE_ENABLED:"true",NIJOMART_WEB_ORIGIN:origin,NIJOMART_API_ORIGIN:upstream},async()=>{
    await expect("/health",{},200,true,(r)=>assert.equal(r.headers["set-cookie"],undefined));
    await expect("/health",{requestHost:"spoof.example.invalid",headers:{"X-Forwarded-Host":host}},404,false);
    await expect("/health",{headers:{Origin:"https://other.example.invalid"}},403,false);
    await expect("/health",{headers:{"Sec-Fetch-Site":"cross-site"}},403,false);
    await expect("/webhooks/payments",{method:"POST",headers:json,body:"{}"},404,false);
    await expect("/health",{method:"POST",headers:json,body:"{}"},404,false);
    await expect("/auth/me",{headers:{Authorization:"Bearer forged"}},401,false);
    await expect("/auth/otp/verify",{method:"POST",headers:{...json,Origin:"null"},body:"{}"},403,false);
    await expect("/auth/otp/verify",{method:"POST",headers:{...json,Origin:""},body:"{}"},403,false);
    await expect("/auth/otp/verify",{method:"POST",headers:{"Content-Type":"text/plain"},body:"{}"},415,false);
    await expect("/auth/otp/verify",{method:"POST",headers:json,body:"{"},400,false);
    await expect("/auth/otp/verify",{method:"POST",headers:json,body:JSON.stringify("x".repeat(1024*1024))},413,false);
    await expect("/auth/otp/verify",{method:"POST",headers:{...json,Authorization:"Bearer forged",Cookie:cookies,"X-Forwarded-For":"1.2.3.4"},body:"{}"},200,true,(r,u)=>{
      assert.equal(r.json.token,undefined);assert.equal(u.headers.authorization,undefined);assert.equal(u.headers.cookie,undefined);assert.equal(u.headers["x-forwarded-for"],undefined);
      const sc=r.headers["set-cookie"].join(";");assert.match(sc,/__Secure-nm_device=synthetic-device-session-ABC123/);assert.match(sc,/HttpOnly/i);assert.match(sc,/Secure/i);assert.match(sc,/SameSite=Strict/i);assert.match(sc,/Path=\/api\/nijomart/i);assert.doesNotMatch(sc,/untrusted=/);
    });
    await expect("/admin/auth/login",{method:"POST",headers:json,body:"{}"},200,true,(r)=>{assert.equal(r.json.token,undefined);assert.match(r.headers["set-cookie"].join(";"),/__Secure-nm_admin=/);});
    await expect("/admin/auth/reauthenticate",{method:"POST",headers:{...json,Cookie:cookies},body:"{}"},200,true,(r,u)=>{assert.equal(u.headers.authorization,"Bearer "+admin);assert.equal(r.json.token,undefined);});
    await expect("/auth/me",{headers:{Cookie:cookies,Authorization:"Bearer spoof"}},200,true,(_r,u)=>assert.equal(u.headers.authorization,"Bearer "+device));
    await expect("/admin/auth/me",{headers:{Cookie:cookies}},200,true,(_r,u)=>assert.equal(u.headers.authorization,"Bearer "+admin));
    await expect("/admin/auth/me",{headers:{Cookie:"__Secure-nm_device="+device}},401,false);
    // Combined contract: finance, driver and seller routes must retain their
    // distinct cookie classes. Synthetic upstream only, no actual money movement.
    const rowId="a6489a7d-f855-4a2f-8552-98fd347b7341";
    const adminOnly="__Secure-nm_admin="+admin, deviceOnly="__Secure-nm_device="+device;
    for(const path of ["/seller/bills/next","/seller/bills/"+rowId,"/driver/offboarding"]){
      await expect(path,{headers:{Cookie:adminOnly}},401,false);
      await expect(path,{headers:{Cookie:cookies}},200,true,(_r,u)=>assert.equal(u.headers.authorization,"Bearer "+device));
    }
    await expect("/admin/driver-payouts/reconciliation",{headers:{Cookie:deviceOnly}},401,false);
    await expect("/admin/driver-payouts/reconciliation",{headers:{Cookie:cookies}},200,true,(_r,u)=>assert.equal(u.headers.authorization,"Bearer "+admin));
    for(const path of ["/admin/driver-payouts/"+rowId+"/decision","/admin/driver-offboarding/"+rowId+"/close"]){
      await expect(path,{method:"POST",headers:{...json,Cookie:deviceOnly},body:"{}"},401,false);
      await expect(path,{method:"POST",headers:{...json,Cookie:cookies},body:"{}"},200,true,(_r,u)=>assert.equal(u.headers.authorization,"Bearer "+admin));
    }
    await expect("/driver/push-token",{method:"PUT",headers:{...json,Cookie:adminOnly},body:"{}"},401,false);
    await expect("/driver/push-token",{method:"PUT",headers:{...json,Cookie:cookies},body:"{}"},200,true,(_r,u)=>assert.equal(u.headers.authorization,"Bearer "+device));
    await expect("/orders",{method:"POST",headers:{...json,Cookie:cookies,"Idempotency-Key":"pilot-synthetic-order"},body:"{}"},200,true,(_r,u)=>assert.equal(u.headers["idempotency-key"],"pilot-synthetic-order"));
    await expect("/health?rate=1",{},429,true,r=>{assert.equal(r.headers["retry-after"],"15");assert.equal(r.headers["x-ratelimit-remaining"],"0");});
    for(const q of ["redirect","broken","failure"]) await expect("/health?"+q+"=1",{},502,true,r=>assert.equal(r.json.error,"Service temporarily unavailable"));
    await expect("/auth/logout",{method:"POST",headers:{Cookie:cookies}},200,true,r=>{assert.match(r.headers["set-cookie"].join(";"),/__Secure-nm_device=;/);assert.match(r.headers["set-cookie"].join(";"),/Max-Age=0/i);});
    await expect("/admin/auth/logout",{method:"POST",headers:{Cookie:cookies}},401,true,r=>assert.match(r.headers["set-cookie"].join(";"),/__Secure-nm_admin=;/));
  },200);
  console.log("PASS: "+tests+" configured production bridge HTTP checks; synthetic upstream only.");
} finally {await new Promise(ok=>fixture.close(ok));}
