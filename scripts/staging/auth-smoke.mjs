import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const slot = process.argv[2] ?? '1';
if (!/^[1-9]$/.test(slot)) throw new Error('Use an unused synthetic slot from 1 to 9');
const phone = '+91900000010' + slot;
const email = 'driver' + slot + '@nijomart.example.invalid';
const base = 'http://127.0.0.1:4400';
const compose = ['compose', '--env-file', '.env.staging', '-f', 'compose.staging.yml'];
const deviceId = 'stage-auth-' + randomBytes(8).toString('hex');
const password = 'Aa!7' + randomBytes(12).toString('hex');
const newPassword = 'Bb!8' + randomBytes(12).toString('hex');

async function api(label, path, body, expected, token) {
  const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) };
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET', headers, ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  if (res.status !== expected) throw new Error(label + ': expected ' + expected + ', got ' + res.status);
  console.log(label + ': HTTP ' + res.status);
  return await res.json();
}
function take(kind, recipient, success = true) {
  const res = spawnSync('docker', [...compose, 'exec', '-T', 'backend', 'node', 'dist/db/staging-inbox-cli.js', kind, recipient], { encoding: 'utf8', timeout: 15000 });
  if (res.error || (success ? res.status !== 0 || !res.stdout.trim() : res.status === 0)) throw new Error('Inbox ' + kind + ' unexpected result');
  console.log('Inbox ' + kind + ': ' + (success ? 'retrieved' : 'second read refused'));
  return res.stdout.trim();
}
async function main() {
  await api('Health', '/health', null, 200);
  await api('Non-allowlisted phone refused', '/auth/otp/request', { phone: '+919000000199', purpose: 'driver_register' }, 403);
  await api('Request driver OTP', '/auth/otp/request', { phone, purpose: 'driver_register' }, 200);
  const code = take('otp', phone);
  take('otp', phone, false);
  const { token: session } = await api('Verify driver OTP', '/auth/otp/verify', { phone, code, purpose: 'driver_register', deviceId }, 200);
  if (!session) throw new Error('Missing session');
  await api('OTP replay refused', '/auth/otp/verify', { phone, code, purpose: 'driver_register', deviceId }, 401);
  await api('Authenticated identity', '/auth/me', null, 200, session);
  await api('Non-allowlisted email refused', '/driver/register', { fullName: 'Synthetic staging driver ' + slot, email: 'no-send@example.invalid', password, vehicleType: 'cycle' }, 403, session);
  await api('Driver registration', '/driver/register', { fullName: 'Synthetic staging driver ' + slot, email, password, vehicleType: 'cycle' }, 200, session);
  const verifyLink = take('verify_email', email);
  take('verify_email', email, false);
  const verification = new URL(verifyLink).searchParams.get('token');
  if (!verification) throw new Error('Missing verify token');
  await api('Verify email', '/driver/email/verify', { token: verification }, 200);
  await api('Email token replay refused', '/driver/email/verify', { token: verification }, 401);
  await api('Password login', '/driver/login', { phone, password, deviceId }, 200);
  await api('Password recovery', '/driver/password/forgot', { email }, 200);
  const resetLink = take('reset_password', email);
  const reset = new URL(resetLink).searchParams.get('token');
  if (!reset) throw new Error('Missing reset token');
  await api('Password reset', '/driver/password/reset', { token: reset, newPassword }, 200);
  await api('Old password refused', '/driver/login', { phone, password, deviceId }, 401);
  await api('New password login', '/driver/login', { phone, password: newPassword, deviceId }, 200);
  console.log('PASS: synthetic auth smoke. Disposable driver slot ' + slot + ' remains in staging; no credentials printed.');
}
main().catch(err => {
  // Do not include request bodies, returned tokens, or transport exceptions.
  console.error('Staging auth smoke failed: ' + (err instanceof Error ? err.message : 'unknown error'));
  process.exitCode = 1;
});
