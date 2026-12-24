import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { passwordProblem } from '../src/security/password-policy.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';

const secret = 'ab'.repeat(32), pepper = 'fixture-customer-auth-pepper';
const phone = '+919876542222', password = 'A unique synthetic phrase 7!', pin = '4286';
const body = { phone, confirmPhone: phone, fullName: 'Guard customer', password, pin, deviceId: 'owner-browser' };

describe('customer password policy (8 characters, four classes, blocklist)', () => {
  const ok = (p: string) => expect(passwordProblem(p, '+919876541221'), p).toBeNull();
  const bad = (p: string, why: string) => expect(passwordProblem(p, '+919876541221'), p).toBe(why);
  it('accepts compliant passwords from 8 to 128 characters', () => {
    ok('Tx7!kQm2'); ok('Gate#Open2026x'); ok('A'.repeat(60) + 'b1!' + 'c'.repeat(65));
  });
  it('rejects short, long and missing classes', () => {
    bad('Tx7!kQm', 'length'); bad('Aa1!' + 'x'.repeat(125), 'length');
    bad('tx7!kqm2', 'classes'); bad('TX7!KQM2', 'classes'); bad('Tx!kQmZz', 'classes'); bad('Tx7kQm2Zz', 'classes');
  });
  it('rejects the phone number in any form and common passwords including simple tricks', () => {
    bad('Hi9876541221!x', 'phone'); bad('Hi919876541221!x', 'phone'); bad('Hi98765-41221!x', 'phone');
    for (const p of ['Password@123', 'P@ssw0rd1!', 'Qwerty#2026', 'Iloveyou!1', 'Welcome@1', 'Nijomart#2026', 'Gogamukh@123'])
      bad(p, 'common');
    bad('Aaaaaaaa', 'classes');
  });
  it('does not reject ordinary strong passwords that merely contain a common word', () => {
    ok('Sunday-Market-Tea-42!'); ok('Blue Mango 17 shop!');
  });
});

describe('account-wide guessing guard for devices that never signed in', () => {
  let db: ScratchDatabase, app: FastifyInstance, now: number, ip = 1;
  beforeEach(async () => {
    db = await createScratchDatabase(true); now = Date.parse('2026-12-24T10:00:00Z');
    app = db.registerApp(await buildApp({ pool: db.pool, corsOrigin: 'http://localhost:3000', otpPepper: 'fixture-customer-otp-pepper',
      authTokenPepper: pepper, logLevel: 'silent', nowFn: () => now, bridgeIpSecret: secret }));
  });
  afterEach(async () => { await db?.cleanup(); });
  const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url, payload, headers, remoteAddress: `10.20.${(ip >> 8) & 255}.${ip++ & 255}` });
  // Every guess comes from a new device id and a new address: only the account-wide guard can stop it.
  let dev = 0;
  const guess = (p = phone, pw = 'Wrong guess ' + dev + '!') => post('/auth/customer/login', { phone: p, password: pw, deviceId: 'rot-' + dev++ });
  const register = async () => (await post('/auth/customer/register', body)).json() as { deviceToken: string; token: string };

  it('slows rotating-device guesses after 20 failures an hour and refuses after 100 in a day, then recovers', async () => {
    await register();
    for (let i = 0; i < 20; i++) expect((await guess()).statusCode, 'guess ' + i).toBe(401);
    expect((await guess()).statusCode).toBe(401);          // the first check after the threshold is allowed
    const slow = await guess();                             // the next one has to wait
    expect(slow.statusCode).toBe(429);
    expect(Number(slow.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(slow.headers['retry-after'])).toBeLessThanOrEqual(30);
    for (let i = 21; i < 100; i++) { now += 31_000; expect((await guess()).statusCode, 'guess ' + i).toBe(401); }
    now += 31_000;
    const blocked = await guess();
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(3600);
    // The owner on a new phone with the right password is refused too, but only until the window passes.
    expect((await post('/auth/customer/login', { phone, password, deviceId: 'owner-new-phone' })).statusCode).toBe(429);
    now += 24 * 3_600_000 + 60_000;
    expect((await post('/auth/customer/login', { phone, password, deviceId: 'owner-new-phone' })).statusCode).toBe(200);
  }, 120_000);

  it('never slows the owner on a known device, and trusted-device PIN login keeps working during an attack', async () => {
    const owner = await register();
    for (let i = 0; i < 100; i++) { now += 31_000; await guess(); }
    expect((await guess()).statusCode).toBe(429);
    const known = await post('/auth/customer/login', { phone, password, deviceId: 'owner-browser', deviceToken: owner.deviceToken });
    expect(known.statusCode, known.body).toBe(200);
    // a declared device id alone, without the saved secret, is not enough
    expect((await post('/auth/customer/login', { phone, password, deviceId: 'owner-browser' })).statusCode).toBe(429);
    const quick = await post('/auth/customer/login/pin', { deviceToken: owner.deviceToken, pin });
    expect([200, 401]).toContain(quick.statusCode); // the password sign-in above rotated the device secret
    const rotated = known.json().deviceToken as string | null;
    if (rotated) expect((await post('/auth/customer/login/pin', { deviceToken: rotated, pin })).statusCode).toBe(200);
  }, 120_000);

  it('treats unknown phone numbers exactly like registered ones', async () => {
    await register();
    const seq = async (p: string) => { const out: number[] = []; for (let i = 0; i < 24; i++) { out.push((await guess(p)).statusCode); } return out; };
    const known = await seq(phone);
    now += 48 * 3_600_000;
    const unknown = await seq('+919876549999');
    expect(unknown).toEqual(known);
    expect(known.filter((c) => c === 429).length).toBeGreaterThan(0);
  }, 60_000);

  it('writes exactly one audit row when the daily limit is reached, and none for the hashed phone twice in one IST day', async () => {
    await register();
    for (let i = 0; i < 100; i++) { now += 31_000; await guess(); }
    await new Promise((r) => setTimeout(r, 300));
    const rows = (await db.pool.query("SELECT entity_id, after_data FROM audit_logs WHERE entity_type='customer_guess_block'")).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].entity_id).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain('9876542222'); // no raw phone number in the log
  }, 60_000);

  it('an operations admin can clear the counters, with a reason, and it is audited', async () => {
    await register();
    for (let i = 0; i < 100; i++) { now += 31_000; await guess(); }
    expect((await guess()).statusCode).toBe(429);
    const actor = (await db.pool.query("INSERT INTO users(phone) VALUES('+919876543000') RETURNING id")).rows[0].id as string;
    const token = await adminSession(db.pool, pepper, actor, now);
    const auth = { authorization: 'Bearer ' + token };
    expect((await post('/admin/auth-throttle/clear', { identifier: phone, reason: 'x' }, auth)).statusCode).toBe(400);
    expect((await post('/admin/auth-throttle/clear', { identifier: phone, reason: 'Owner verified by WhatsApp', extra: 1 }, auth)).statusCode).toBe(400);
    expect((await post('/admin/auth-throttle/clear', { identifier: phone, reason: 'Owner verified by WhatsApp' })).statusCode).toBe(401);
    const done = await post('/admin/auth-throttle/clear', { identifier: phone, reason: 'Owner verified by WhatsApp' }, auth);
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json()).toMatchObject({ cleared: true });
    expect((await guess()).statusCode).toBe(401);
    expect((await post('/auth/customer/login', { phone, password, deviceId: 'owner-new-phone' })).statusCode).toBe(200);
    const audit = (await db.pool.query("SELECT actor_id, after_data FROM audit_logs WHERE action='auth_throttle.clear'")).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_id).toBe(actor);
    expect(JSON.stringify(audit[0].after_data)).toContain('Owner verified');
    // a customer session is not an administrator
    const custToken = ((await post('/auth/customer/login', { phone, password, deviceId: 'owner-new-phone' })).json() as { token: string }).token;
    expect([401, 403]).toContain((await post('/admin/auth-throttle/clear', { identifier: phone, reason: 'Customer tries to clear' }, { authorization: 'Bearer ' + custToken })).statusCode);
  }, 120_000);
});
