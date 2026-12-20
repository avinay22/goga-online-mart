import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const backend = resolve('backend');
const requireBackend = createRequire(resolve(backend, 'package.json'));
const config = requireBackend('dotenv').parse(requireBackend('node:fs').readFileSync(resolve(backend, '.env')));
const url = new URL(config.TEST_DATABASE_URL ?? '');
if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    || !url.pathname.endsWith('_test') || url.search || url.hash) {
  throw new Error('Refusing non-local or unsafe database test URL');
}
url.pathname = '/astra_auth_' + randomBytes(6).toString('hex') + '_test';
const env = { ...process.env, ...config, NODE_ENV: 'test', DATABASE_URL: url.href, TEST_DATABASE_URL: url.href,
  SMS_PROVIDER: 'mock', EMAIL_PROVIDER: 'mock', ALLOW_MOCK_MESSAGING: 'false', LOCAL_STAGING_AUTH: 'false' };
console.log('Running full suite with unique local scratch database namespace.');
const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], {
  cwd: backend, env, stdio: 'inherit', shell: process.platform === 'win32',
});
process.exitCode = result.status ?? 1;
