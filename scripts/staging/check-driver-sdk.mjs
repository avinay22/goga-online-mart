// Run at repo root after installing the driver's locked dependencies.
// Does not build/sign an APK, contact a live backend, or use provider secrets.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
const cwd=resolve("driver-app");
if(!existsSync(join(cwd,"package.json"))) throw new Error("Run from repository root");
for(const dir of [resolve("."),cwd]) if(readdirSync(dir).some(n=>/^\.env(?:\.|$)/i.test(n)&&!/^\.env\.(example|sample|template)$/i.test(n)))
  throw new Error("Use an isolated checkout without actual env files");
const cli=join(cwd,"node_modules/expo/bin/cli");
const version=JSON.parse(readFileSync(join(cwd,"node_modules/expo/package.json"),"utf8")).version;
const allowed=new Set(["path","systemroot","windir","comspec","pathext","temp","tmp","home","userprofile","appdata","localappdata","programdata","lang","lc_all","tz"]);
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.has(k.toLowerCase())));
Object.assign(env,{CI:"1",EXPO_NO_TELEMETRY:"1"});
function run(args,timeout=180000,extra={}){
  const result=spawnSync(process.execPath,args,{cwd,env:{...env,...extra},stdio:"inherit",windowsHide:true,timeout});
  if(result.error||result.status!==0) throw new Error(args.join(" ")+" failed");
}
const out=mkdtempSync(join(tmpdir(),"nijomart-sdk-check-"));
try{
  console.log("Checking Expo SDK "+version);
  run([join(cwd,"node_modules/typescript/bin/tsc"),"--noEmit"]);
  run([cli,"install","--check"]);
  run([cli,"export","--platform","android","--output-dir",join(out,"bundle")],300000,{NODE_ENV:"production"});
  if(!existsSync(join(out,"bundle","metadata.json"))) throw new Error("No Android bundle metadata");
  console.log("PASS: Expo "+version+" online dependency check, driver typecheck and Android JS bundle; native APK/device verification not performed.");
}finally{rmSync(out,{recursive:true,force:true});}
