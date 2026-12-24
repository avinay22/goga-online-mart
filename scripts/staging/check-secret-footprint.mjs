// Read-only, limited committed-footprint check. Never prints matching secret values.
// Does not inspect ignored local env files or make any network calls.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
function git(args, allowed = [0]) {
  const r = spawnSync('git',['-C',root,...args],{
    encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,
    stdio:['ignore','pipe','pipe'],
  });
  if (r.error || !allowed.includes(r.status)) throw new Error('Git footprint check failed');
  return {status:r.status,out:r.stdout};
}
const paths = output => output.split('\0').filter(Boolean);
const allowedEnv = /(?:^|\/)\.env\.(example|sample|template)$/i;
const sensitiveName = p => (/(?:^|\/)\.env(?:\.|$)/i.test(p) && !allowedEnv.test(p)) || /\.(pem|key|p12|pfx)$/i.test(p);
const pattern = [
  '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----',
  'sk_live_[A-Za-z0-9]{16,}',
  'AKIA[0-9A-Z]{16}',
  'gh[pousr]_[A-Za-z0-9]{30,}',
  'xkeysib-[a-fA-F0-9]{40,}',
  'AIza[0-9A-Za-z_-]{35}',
].join('|');
const typical = ['.env','.env.local','.env.staging','backend/.env','backend/.env.staging','driver-app/.env'];
let bad = false;
function report(label, findings) {
  if (findings.length) {
    bad = true;
    console.log('REVIEW: '+label+' ('+findings.length+' paths)');
    for (const p of findings) console.log(JSON.stringify(p));
  } else console.log('PASS: '+label);
}
try {
  git(['rev-parse','--is-inside-work-tree']);
  report('tracked sensitive filenames',paths(git(['ls-files','-z']).out).filter(sensitiveName));
  report('high-confidence token patterns in index (path names only)',paths(git(['grep','--cached','-I','-l','-z','-E','-e',pattern,'--','.'],[0,1]).out));
  const history = git(['log','--all','--format=','--name-only','--',...typical]).out.trim().split(/\r?\n/).filter(Boolean);
  report('selected real env filenames in reachable local history', [...new Set(history)]);
  report('expected local env paths not ignored',typical.filter(p=>git(['check-ignore','--quiet','--',p],[0,1]).status!==0));
  console.log('Limited pattern/path scan only; not proof of zero secrets. Review every finding privately.');
  process.exitCode = bad ? 1 : 0;
} catch {
  console.error('Footprint scan could not complete; inspect local git state without printing secrets.');
  process.exitCode=1;
}
