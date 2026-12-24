// Builds and tests a synthetic, loopback-only production Next server. No credentials copied.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { once } from 'node:events';

const root=resolve('.');
if(!existsSync(resolve(root,'src/app/api'))) throw new Error('Run from repository root');
if(readdirSync(root).some(n=>/^\.env(?:\.|$)/i.test(n)&&!/^\.env\.(example|sample|template)$/i.test(n))) {
  throw new Error('Use a clean isolated checkout with no actual env files');
}
const env={};
const allowed=new Set(['path','systemroot','windir','comspec','pathext','temp','tmp','home','userprofile','appdata','localappdata','programdata','lang','lc_all','tz']);
for(const [key,value] of Object.entries(process.env)) if(allowed.has(key.toLowerCase())&&value!==undefined) env[key]=value;
Object.assign(env,{NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1'});
const cli=resolve(root,'node_modules/next/dist/bin/next');
const build=spawnSync(process.execPath,[cli,'build'],{cwd:root,env,stdio:'inherit',windowsHide:true,timeout:10*60*1000});
if(build.error||build.status!==0) throw new Error('Synthetic production build failed');
const reservation=createServer();
reservation.listen(0,'127.0.0.1');
await once(reservation,'listening');
const port=reservation.address().port;
await new Promise((ok,err)=>reservation.close(e=>e?err(e):ok()));
const server=spawn(process.execPath,[cli,'start','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env,stdio:'inherit',windowsHide:true});
let serverError=false;
server.on('error',()=>{serverError=true;});
const exit=once(server,'exit').catch(()=>[]);
try {
  const url='http://127.0.0.1:'+port;
  let ready=false;
  for(let i=0;i<45;i++){
    if(serverError||server.exitCode!==null) break;
    try{
      const res=await fetch(url+'/api/nijomart/health',{redirect:'manual',signal:AbortSignal.timeout(1500)});
      if(res.status===404){ready=true;break;}
    }catch{}
    await sleep(1000);
  }
  if(!ready) throw new Error('Isolated Next server did not become ready');
  const test=spawnSync(process.execPath,['--import','./backend/node_modules/tsx/dist/loader.mjs','scripts/staging/check-legacy-api-guard.mjs','--http',url],{cwd:root,env,stdio:'inherit',windowsHide:true,timeout:180000});
  if(test.error||test.status!==0) throw new Error('Legacy production HTTP guard check failed');
} finally {
  if(server.exitCode===null) server.kill();
  await Promise.race([exit,sleep(5000)]);
  if(server.exitCode===null&&server.signalCode===null) throw new Error('Isolated server shutdown not confirmed');
}
