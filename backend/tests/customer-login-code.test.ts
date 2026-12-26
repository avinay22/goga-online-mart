import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';

const PEPPER = 'fixture-auth-pepper-0123456789', PASSWORD = 'A unique synthetic phrase 7!';
let db: ScratchDatabase, app: FastifyInstance, now: number, admin: string, ip = 1;
beforeEach(async () => {
  db = await createScratchDatabase(true); now = Date.parse('2026-12-26T10:00:00Z');
  app = db.registerApp(await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
    corsOrigin: 'http://localhost:3000', logLevel: 'silent', nowFn: () => now }));
  admin = await adminSession(db.pool, PEPPER, await user('+919800000001'), now);
});
afterEach(async () => { await db?.cleanup(); });
const user = async (phone: string) => (await db.pool.query('INSERT INTO users(phone) VALUES($1) RETURNING id', [phone])).rows[0].id as string;
const post = (url: string, payload: object, token?: string) => app.inject({ method: 'POST', url, payload,
  remoteAddress: `10.49.0.${ip++ & 255}`, headers: token ? { authorization: 'Bearer ' + token } : {} });
const issue = (phone: string) => post('/admin/customer-logins', { phone, requestedFromThisNumber: true }, admin);
const activate = (code: string, password = PASSWORD) =>
  post('/auth/customer/activate', { code, password, pin: '4286', deviceId: 'their-phone' });
async function worker(phone: string) {
  const id = await user(phone);
  await db.pool.query("INSERT INTO operator_role_grants(user_id,role,status) VALUES($1,'driver','active')", [id]);
  return id;
}

it('gives a driver a customer-only login once, and never overwrites it', async () => {
  const id = await worker('+919811111111');
  const first = (await issue('+919811111111')).json().code as string;
  const code = (await issue('+919811111111')).json().code as string;
  expect((await activate(first)).statusCode).toBe(401); // replaced
  expect((await activate(code, 'weak')).statusCode).toBe(400); // code not used up
  const res = await activate(code);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json().user.phoneVerified).toBe(true);
  expect((await db.pool.query('SELECT audience FROM device_sessions WHERE user_id=$1', [id])).rows).toEqual([{ audience: 'customer' }]);
  expect((await activate(code)).statusCode).toBe(401);
  expect((await issue('+919811111111')).statusCode).toBe(409);
  expect((await post('/auth/customer/login', { phone: '+919811111111', password: PASSWORD, deviceId: 'their-phone' })).statusCode).toBe(200);
});

it('refuses other numbers, expired codes and revoked roles', async () => {
  await user('+919822222222');
  expect((await issue('+919822222222')).statusCode).toBe(404);
  const id = await worker('+919833333333');
  const code = (await issue('+919833333333')).json().code as string;
  await db.pool.query("UPDATE operator_role_grants SET status='revoked' WHERE user_id=$1", [id]);
  expect((await activate(code)).statusCode).toBe(401);
  await db.pool.query("UPDATE operator_role_grants SET status='active' WHERE user_id=$1", [id]);
  now += 48 * 3_600_000;
  expect((await activate(code)).statusCode).toBe(401);
});
