// Run with: node --import ./backend/node_modules/tsx/dist/loader.mjs scripts/staging/check-legacy-api-guard.mjs
// Optional: --http http://127.0.0.1:<port> for an isolated local production Next build.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blockLegacyApi } from '../../src/lib/nijomart/legacy-api-guard.ts';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const api=resolve(repo,'src/app/api');
const methods=[];
async function walk(dir) {
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const p=resolve(dir,entry.name);
    if(entry.isDirectory()) {await walk(p);continue;}
    if(entry.name!=='route.ts') continue;
    const path='/api/'+relative(api,dirname(p)).split(sep).join('/');
    if(path.startsWith('/api/nijomart/')) continue; // Modern bridge has its own explicit production configuration gate.
    const source=await readFile(p,'utf8');
    assert.match(source,/import \{ blockLegacyApi \} from "@\/lib\/nijomart\/legacy-api-guard";/,path);
    const all=[...source.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\([^)]*\)\s*\{/g)];
    assert.ok(all.length>0,path+' missing direct legacy handler declaration');
    assert.doesNotMatch(source,/export\s*\{[^}]*\bas\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/s,path+' has unaudited alias export');
    for(const m of all) {
      const body=source.slice(m.index+m[0].length);
      assert.match(body,/^\s*const legacyBlock = blockLegacyApi\(\);\s*if \(legacyBlock\) return legacyBlock;/,m[1]+' '+path);
      methods.push({method:m[1],path});
    }
  }
}
assert.equal(blockLegacyApi('development'),undefined);
for(const mode of ['production','test','']) {
  const res=blockLegacyApi(mode);
  assert.equal(res.status,404);
  assert.match(res.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await res.json(),{error:'Not found'});
}
const previous=process.env.NODE_ENV;
try {
  delete process.env.NODE_ENV;
  assert.equal(blockLegacyApi()?.status,404);
  process.env.NODE_ENV='production';
  assert.equal(blockLegacyApi()?.status,404);
  process.env.NODE_ENV='development';
  assert.equal(blockLegacyApi(),undefined);
} finally {
  if(previous===undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV=previous;
}
await walk(api);
assert.ok(new Set(methods.map(m=>m.path)).size>=13);
console.log('PASS: '+methods.length+' direct legacy handlers in '+new Set(methods.map(m=>m.path)).size+' route files guarded; development passes, production/test/unset fail closed.');
if(process.argv[2]==='--http') {
  const origin=new URL(process.argv[3]);
  assert.equal(origin.protocol,'http:');
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname));
  assert.ok(origin.port && origin.pathname==='/' && !origin.search && !origin.hash && !origin.username && !origin.password);
  for(const {method,path} of [...methods,{method:'GET',path:'/api/nijomart/health'}]) {
    const response=await fetch(origin.origin+path,{
      method,redirect:'manual',signal:AbortSignal.timeout(10000),
      ...(method==='GET'||method==='HEAD'||method==='DELETE'?{}:{headers:{'Content-Type':'application/json'},body:'{}'})
    });
    assert.equal(response.status,404,method+' '+path);
    assert.match(response.headers.get('cache-control')||'',/no-store/,method+' '+path);
    assert.deepEqual(await response.json(),{error:'Not found'},method+' '+path);
  }
  console.log('PASS: '+(methods.length+1)+' loopback production HTTP requests refused before legacy business logic.');
}
