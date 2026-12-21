// Synthetic dependency compatibility checks. Run from repo root after installing driver dependencies.
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root=resolve('.');
const driver=resolve(root,'driver-app');
const lock=JSON.parse(await readFile(join(driver,'package-lock.json'),'utf8')).packages;
const from=(name)=>createRequire(join(driver,'node_modules',name,'package.json'));
const metroNames=['metro','metro-babel-transformer','metro-cache','metro-cache-key','metro-config','metro-core','metro-file-map','metro-minify-terser','metro-resolver','metro-runtime','metro-source-map','metro-symbolicate','metro-transform-plugins','metro-transform-worker'];
for(const name of metroNames) {
  const matched=Object.entries(lock).filter(([k])=>k.endsWith('/node_modules/'+name)||k==='node_modules/'+name);
  assert.ok(matched.length>0,name+' missing');
  assert.ok(matched.every(([,v])=>v.version==='0.83.8'),name+' has an unreviewed version');
}
assert.ok(!Object.keys(lock).some(k=>k.endsWith('/image-size')||k==='node_modules/image-size'),'Legacy image-size remains in the dependency tree');
const metroRequire=from('@expo/metro-config');
assert.equal(metroRequire('postcss/package.json').version,'8.5.33');
const cliRequire=from('@expo/cli');
// Tar 8 breaks SDK 54's Expo CLI streaming API; keep compatible 7.x until a coordinated SDK upgrade.
assert.match(cliRequire('tar/package.json').version,/^7\./);
const tar=cliRequire('tar');
assert.equal(typeof tar.extract,'function');
assert.equal(typeof tar.create,'function');
const temp=await mkdtemp(join(tmpdir(),'nijomart-driver-deps-'));
const env={};
const allowed=new Set(['path','systemroot','windir','comspec','pathext','temp','tmp','home','userprofile','appdata','localappdata','programdata','lang','lc_all','tz']);
for(const [key,value] of Object.entries(process.env)) if(allowed.has(key.toLowerCase())&&value!==undefined) env[key]=value;
Object.assign(env,{EXPO_NO_TELEMETRY:'1',EXPO_OFFLINE:'1',CI:'1',NODE_ENV:'production'});
try {
  const source=join(temp,'source'),fileOut=join(temp,'file-out'),streamOut=join(temp,'stream-out');
  await Promise.all([source,fileOut,streamOut].map(p=>mkdir(p)));
  await writeFile(join(source,'fixture.txt'),'synthetic fixture');
  const archive=join(temp,'fixture.tar');
  await tar.create({cwd:source,file:archive},['fixture.txt']);
  // Verify the two archive extraction patterns used by Expo CLI.
  await tar.extract({file:archive,cwd:fileOut});
  await pipeline(createReadStream(archive),tar.extract({cwd:streamOut,filter:()=>true,onentry:()=>{}}));
  assert.equal(await readFile(join(fileOut,'fixture.txt'),'utf8'),'synthetic fixture');
  assert.equal(await readFile(join(streamOut,'fixture.txt'),'utf8'),'synthetic fixture');
  console.log('PASS: Expo CLI compatible tar file and streaming extraction; Metro patch family and PostCSS resolved. Tar advisory remains a release gate.');
  const expo=join(driver,'node_modules/expo/bin/cli');
  function run(args,timeout=180000) {
    const r=spawnSync(process.execPath,[expo,...args],{cwd:driver,env,stdio:'inherit',windowsHide:true,timeout});
    if(r.error||r.status!==0) throw new Error('Expo check failed: '+args.join(' '));
  }
  run(['install','--check']);
  run(['export','--platform','android','--max-workers','2','--output-dir',join(temp,'bundle')],360000);
  console.log('PASS: Expo dependency check and Android JS export (not a physical-device or native build test).');
} finally {
  await rm(temp,{recursive:true,force:true});
}
