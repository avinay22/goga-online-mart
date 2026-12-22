// Stage 8C: run existing synthetic backend tests in a clean review worktree.
// Reads ONLY TEST_DATABASE_URL from a separately supplied ignored test env.
// Does not deploy, migrate a persistent DB, call a payment gateway, or copy provider keys.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';

const suites = {
  core: ['tests/seller-orders.test.ts', '-t', 'rehearses a single delivery with four separate authenticated accounts'],
  finance: ['tests/seller-orders.test.ts', '-t', 'rehearses V1 delivery, claim hold, seller statement and driver settlement together|stops stale offer acceptance when offboarding'],
  push: ['tests/driver-offer-push.test.ts', 'tests/expo-push.test.ts'],
  full: [],
};
function fail(message) { throw new Error(message); }
function runGit(root, args) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true });
  if (r.error || r.status !== 0) fail('Cannot verify clean Git checkout');
  return r.stdout.trim();
}
function localScratchUrl(raw) {
  let u;
  try { u = new URL(raw ?? ''); } catch { fail('Missing or invalid local test database URL'); }
  if (!['postgres:', 'postgresql:'].includes(u.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
    || !/^\/[A-Za-z0-9_]+_test$/.test(u.pathname)
    || u.search || u.hash) fail('Refusing non-local or non-test database URL');
  // The test helper can fall back to resetting its base DB. A fresh unpredictable
  // base name prevents that fallback from ever targeting the existing test DB.
  u.pathname = '/nijorehearse_' + randomBytes(8).toString('hex') + '_test';
  return u.href;
}
function main() {
  const [checkout, envFile, mode] = process.argv.slice(2);
  if (!checkout || !envFile || !Object.hasOwn(suites, mode) || process.argv.length !== 5) {
    fail('Usage: node rehearse.mjs <clean-review-checkout> <local-test-env-file> <core|finance|push|full>');
  }
  const root = resolve(checkout), backend = join(root, 'backend');
  if (!existsSync(join(backend, 'package.json'))) fail('Backend checkout not found');
  if (runGit(root, ['status', '--porcelain', '--untracked-files=all'])) fail('Checkout has changed or untracked files; use a clean review checkout');
  const commit = runGit(root, ['rev-parse', 'HEAD']);
  if (!/^[a-f0-9]{40}$/.test(commit)) fail('Unexpected checkout revision');
  // Prevent dotenv/Vite from loading real configuration from the target checkout.
  for (const dir of [root, backend]) {
    if (readdirSync(dir).some(n => /^\.env(?:\.|$)/i.test(n) && !/^\.env\.(example|sample|template)$/i.test(n))) {
      fail('Review checkout contains environment files. Use a separate checkout with no real env files.');
    }
  }
  const requireBackend = createRequire(join(backend, 'package.json'));
  const config = requireBackend('dotenv').parse(readFileSync(resolve(envFile)));
  const url = localScratchUrl(config.TEST_DATABASE_URL);
  const cli = join(backend, 'node_modules', 'vitest', 'vitest.mjs');
  if (!existsSync(cli)) fail('Install backend dev dependencies in the review checkout first');
  for (const f of suites[mode].filter(x => x.startsWith('tests/'))) {
    if (!existsSync(join(backend, f))) fail('Selected suite is not present on this revision');
  }
  const temp = mkdtempSync(join(tmpdir(), 'nijomart-rehearsal-'));
  try {
    const emptyEnv = join(temp, 'empty.env');
    writeFileSync(emptyEnv, '', { mode: 0o600 });
    const env = {};
    // Platform runtime variables only, no inherited database/provider tokens.
    const allowed = new Set(['path','systemroot','windir','comspec','pathext','temp','tmp','home','userprofile','appdata','localappdata','programdata','lang','lc_all','tz']);
    for (const [key, value] of Object.entries(process.env)) {
      if (allowed.has(key.toLowerCase()) && value !== undefined) env[key] = value;
    }
    Object.assign(env, {
      NODE_ENV: 'test', DATABASE_URL: url, TEST_DATABASE_URL: url,
      DOTENV_CONFIG_PATH: emptyEnv, SMS_PROVIDER: 'mock', EMAIL_PROVIDER: 'mock',
      PAYMENT_PROVIDER: 'off', PUSH_PROVIDER: 'off', ALLOW_MOCK_MESSAGING: 'false',
      LOCAL_STAGING_AUTH: 'false',
    });
    console.log('Stage 8C synthetic rehearsal: ' + mode + ' @ ' + commit);
    console.log('Unique local scratch namespace; no provider credentials forwarded.');
    const r = spawnSync(process.execPath, [cli, 'run', ...suites[mode]], {
      cwd: backend, env, stdio: 'inherit', windowsHide: true, timeout: 25 * 60 * 1000,
    });
    if (r.error || r.status !== 0) fail('Synthetic rehearsal did not pass; inspect test assertions');
    console.log('PASS: selected rehearsal (not a live-provider or integrated release approval)');
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
try { main(); } catch (err) {
  // Do not print raw exception objects, env values, URL or credentials.
  const msg = err instanceof Error ? err.message : '';
  const safe = /^(Usage:|Cannot verify|Missing or invalid|Refusing |Backend checkout|Checkout has changed|Unexpected checkout|Review checkout|Install backend|Selected suite|Synthetic rehearsal)/.test(msg);
  console.error(safe ? msg : 'Rehearsal could not start; inspect local configuration without sharing secrets.');
  process.exitCode = 1;
}
