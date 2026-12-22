// Verify the two scoped toolchain security overrides against actual Expo consumers.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { tmpdir } from "node:os";

const cwd=resolve("driver-app");
for(const dir of [resolve("."),cwd]) if(readdirSync(dir).some(n=>/^\.env(?:\.|$)/i.test(n)&&!/^\.env\.(example|sample|template)$/i.test(n)))
  throw new Error("Use an isolated checkout without actual env files");
const app=JSON.parse(readFileSync(join(cwd,"app.json"),"utf8")).expo;
const fromExpo=createRequire(join(cwd,"node_modules/expo/package.json"));
const fromPlugins=createRequire(fromExpo.resolve("@expo/config-plugins"));
const fromXcode=createRequire(fromPlugins.resolve("xcode"));
const fromSimple=createRequire(fromXcode.resolve("simple-plist"));
const fromFingerprint=createRequire(fromExpo.resolve("@expo/fingerprint"));

function resolvedVersion(req,name){
  let dir=dirname(req.resolve(name));
  while(true){
    const p=join(dir,"package.json");
    if(existsSync(p)){
      const data=JSON.parse(readFileSync(p,"utf8"));
      if(data.name===name) return data.version;
    }
    const parent=dirname(dir);
    if(parent===dir) throw new Error("Cannot resolve version of "+name);
    dir=parent;
  }
}
assert.equal(resolvedVersion(fromSimple,"plist"),"5.1.2");
assert.equal(resolvedVersion(fromFingerprint,"minimatch"),"11.0.21");
const simple=fromXcode("simple-plist");
const plist=fromSimple("plist");
assert.equal(typeof plist.parse,"function");
assert.equal(typeof plist.build,"function");
const dir=mkdtempSync(join(tmpdir(),"nijomart-toolchain-check-"));
try {
  const value={CFBundleName:"NijoMart Driver & <test>",CFBundleIdentifier:app.ios.bundleIdentifier,
    NSLocationWhenInUseUsageDescription:"Synthetic location purpose",nested:{enabled:true,count:42},
    URLTypes:[{CFBundleURLSchemes:["nijomart-synthetic"]}],unicode:"गोगामुख"};
  const xml=join(dir,"Info.plist");
  const binary=join(dir,"Info.binary.plist");
  simple.writeFileSync(xml,value);
  assert.deepEqual(simple.readFileSync(xml),value);
  simple.writeBinaryFileSync(binary,value);
  assert.deepEqual(simple.readFileSync(binary),value);
  assert.deepEqual(plist.parse(plist.build(value)),value);
  console.log("PASS: plist 5.1.2; actual xcode/simple-plist XML and binary round trips.");
  const {createFingerprintAsync,diffFingerprints}=fromExpo("@expo/fingerprint");
  const first=await createFingerprintAsync(cwd,{platforms:["android"]});
  const second=await createFingerprintAsync(cwd,{platforms:["android"]});
  assert.equal(typeof first.hash,"string");
  assert.ok(first.hash.length>0 && first.sources.length>0);
  assert.equal(first.hash,second.hash);
  assert.deepEqual(diffFingerprints(first,second),[]);
  console.log("PASS: Expo fingerprint with minimatch 11.0.21; deterministic Android fingerprint and diff.");
  const allowed=new Set(["path","systemroot","windir","comspec","pathext","temp","tmp","home","userprofile","appdata","localappdata","programdata","lang","lc_all","tz"]);
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.has(k.toLowerCase())));
  Object.assign(env,{CI:"1",EXPO_NO_TELEMETRY:"1"});
  const cli=join(cwd,"node_modules/expo/bin/cli");
  const result=spawnSync(process.execPath,[cli,"config","--type","introspect","--json"],{cwd,env,encoding:"utf8",windowsHide:true,timeout:180000,maxBuffer:16*1024*1024});
  if(result.error||result.status!==0) throw new Error("Expo config introspection failed; inspect local tool logs.");
  const config=JSON.parse(result.stdout);
  assert.equal(config.name,app.name);
  assert.equal(config.android.package,app.android.package);
  assert.equal(config.ios.bundleIdentifier,app.ios.bundleIdentifier);
  console.log("PASS: actual Expo config-plugin introspection; app identity unchanged.");
} finally {rmSync(dir,{recursive:true,force:true});}
