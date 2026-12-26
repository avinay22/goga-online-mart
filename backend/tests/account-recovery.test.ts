import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashCredential, verifyCredential } from '../src/services/credentials.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';

const PEPPER = 'fixture-auth-pepper-0123456789';
const OLD = 'Old synthetic phrase 7!', NEW = 'New synthetic phrase 8!';

describe('WhatsApp password recovery', () => {
  let db: ScratchDatabase, app: FastifyInstance, now: number, ip: number;
  let first: { id: string; token: string }, second: { id: string; token: string };
  beforeEach(async () => {
    db = await createScratchDatabase(true); now = Date.parse('2026-12-26T10:00:00Z'); ip = 1;
    app = db.registerApp(await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
      corsOrigin: 'http://localhost:3000', logLevel: 'silent', nowFn: () => now }));
    const admin = async (phone: string) => {
      const id = await user(phone);
      return { id, token: await adminSession(db.pool, PEPPER, id, now) };
    };
    first = await admin('+919800000001'); second = await admin('+919800000002');
  });
  afterEach(async () => { await db?.cleanup(); });

  const one = async (sql: string, values: unknown[] = []) => (await db.pool.query(sql, values)).rows[0];
  const user = async (phone: string) => (await one('INSERT INTO users(phone,phone_verified_at) VALUES($1,now()) RETURNING id', [phone])).id as string;
  const post = (url: string, payload: object = {}, token?: string) =>
    app.inject({ method: 'POST', url, payload, remoteAddress: `10.48.0.${ip++ & 255}`,
      headers: token ? { authorization: 'Bearer ' + token } : {} });
  const session = (userId: string, audience: string) => db.pool.query(`INSERT INTO device_sessions
    (user_id,device_id_hash,refresh_hash,last_seen_at,expires_at,audience)
    VALUES($1,$2,$3,now(),now()+interval '1 day',$4)`, [userId, audience + userId, audience + 'r' + userId, audience]);
  const liveSessions = async (userId: string) => (await db.pool.query(
    'SELECT audience FROM device_sessions WHERE user_id=$1 AND revoked_at IS NULL ORDER BY audience', [userId])).rows.map((r) => r.audience);
  async function customer(phone = '+919833333333') {
    const id = await user(phone);
    await db.pool.query('INSERT INTO customer_auth_accounts(user_id,password_hash) VALUES($1,$2)', [id, await hashCredential(OLD)]);
    return { id, phone };
  }
  async function seller(phone = '+919844444444') {
    const id = await user(phone);
    await db.pool.query('INSERT INTO seller_credentials(user_id,password_hash) VALUES($1,$2)', [id, await hashCredential(OLD)]);
    await db.pool.query("INSERT INTO operator_role_grants(user_id,role,status) VALUES($1,'seller','active')", [id]);
    return { id, phone };
  }
  const request = async (phone: string, scope: string) => {
    const res = await post('/auth/recovery/request', { phone, scope });
    expect(res.statusCode, res.body).toBe(200);
    return res.json().code as string;
  };
  const caseOf = async (userId: string) => (await one(
    'SELECT id FROM account_recovery_cases WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1', [userId])).id as string;
  const url = (id: string, action: string) => `/admin/recovery/cases/${id}/${action}`;
  const passwordOf = async (table: string, id: string) => (await one(`SELECT password_hash FROM ${table} WHERE user_id=$1`, [id])).password_hash as string;

  it('answers unknown and unverified numbers like real ones but stores no case', async () => {
    const real = await customer();
    const unverified = await customer('+919833333334');
    await db.pool.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [unverified.id]);
    for (const phone of [real.phone, unverified.phone, '+919855555555']) {
      const res = await post('/auth/recovery/request', { phone, scope: 'customer' });
      expect(Object.keys(res.json()).sort()).toEqual(['code', 'expiresAt']);
    }
    expect((await one('SELECT count(*)::int AS n FROM account_recovery_cases')).n).toBe(1);
    await request(real.phone, 'customer'); await request(real.phone, 'customer');
    expect((await post('/auth/recovery/request', { phone: real.phone, scope: 'customer' })).statusCode).toBe(429);
  });

  it('resets a customer password once, ending only customer sessions', async () => {
    const c = await customer();
    await session(c.id, 'customer'); await session(c.id, 'driver');
    const code = await request(c.phone, 'customer'), id = await caseOf(c.id);
    expect((await post(url(id, 'authorize'), {}, first.token)).statusCode).toBe(409);
    expect((await post(url(id, 'verify'), { senderPhone: c.phone, code }, first.token)).statusCode).toBe(200);
    const auth = await post(url(id, 'authorize'), {}, first.token);
    expect(auth.statusCode, auth.body).toBe(200);
    const resetToken = auth.json().resetToken as string;
    expect((await post('/auth/recovery/reset', { resetToken, newPassword: 'weak' })).statusCode).toBe(400);
    const done = await post('/auth/recovery/reset', { resetToken, newPassword: NEW });
    expect(done.statusCode, done.body).toBe(200);
    expect(await verifyCredential(await passwordOf('customer_auth_accounts', c.id), NEW)).toBe(true);
    expect(await liveSessions(c.id)).toEqual(['driver']);
    expect((await post('/auth/recovery/reset', { resetToken, newPassword: NEW })).statusCode).toBe(400);
  });

  it('needs a second administrator for a seller and expires the reset code', async () => {
    const s = await seller();
    const code = await request(s.phone, 'seller'), id = await caseOf(s.id);
    await post(url(id, 'verify'), { senderPhone: s.phone, code }, first.token);
    expect((await post(url(id, 'authorize'), {}, first.token)).statusCode).toBe(403);
    const resetToken = (await post(url(id, 'authorize'), {}, second.token)).json().resetToken as string;
    now += 30 * 60_000;
    expect((await post('/auth/recovery/reset', { resetToken, newPassword: NEW })).statusCode).toBe(400);
    expect(await verifyCredential(await passwordOf('seller_credentials', s.id), OLD)).toBe(true);
  });

  it('closes a case after five wrong codes', async () => {
    const c = await customer();
    const code = await request(c.phone, 'customer'), id = await caseOf(c.id);
    for (let i = 0; i < 5; i++)
      expect((await post(url(id, 'verify'), { senderPhone: '+919866666666', code }, first.token)).statusCode).toBe(409);
    expect((await post(url(id, 'verify'), { senderPhone: c.phone, code }, first.token)).statusCode).toBe(409);
    expect((await one('SELECT status,attempts FROM account_recovery_cases WHERE id=$1', [id]))).toEqual({ status: 'closed', attempts: 5 });
  });

  it('voids a case when the role is revoked', async () => {
    const s = await seller();
    const code = await request(s.phone, 'seller'), id = await caseOf(s.id);
    await post(url(id, 'verify'), { senderPhone: s.phone, code }, first.token);
    const resetToken = (await post(url(id, 'authorize'), {}, second.token)).json().resetToken as string;
    await db.pool.query("UPDATE operator_role_grants SET status='revoked' WHERE user_id=$1", [s.id]);
    expect((await post('/auth/recovery/reset', { resetToken, newPassword: NEW })).statusCode).toBe(400);
  });

  it('resets a driver password, clears the PIN and refuses the administrator own account', async () => {
    const phone = '+919877777777', id = await user(phone);
    await db.pool.query('UPDATE users SET password_hash=$2,pin_hash=$2 WHERE id=$1', [id, await hashCredential(OLD)]);
    await db.pool.query("INSERT INTO operator_role_grants(user_id,role,status) VALUES($1,'driver','active')", [id]);
    await session(id, 'driver'); await session(id, 'customer');
    const code = await request(phone, 'driver'), caseId = await caseOf(id);
    await post(url(caseId, 'verify'), { senderPhone: phone, code }, first.token);
    const resetToken = (await post(url(caseId, 'authorize'), {}, second.token)).json().resetToken as string;
    expect((await post('/auth/recovery/reset', { resetToken, newPassword: NEW })).statusCode).toBe(200);
    const row = await one('SELECT password_hash,pin_hash FROM users WHERE id=$1', [id]);
    expect(row.pin_hash).toBeNull();
    expect(await verifyCredential(row.password_hash, NEW)).toBe(true);
    expect(await liveSessions(id)).toEqual(['customer']);

    await db.pool.query('INSERT INTO customer_auth_accounts(user_id,password_hash) VALUES($1,$2)', [first.id, await hashCredential(OLD)]);
    const own = await request('+919800000001', 'customer'), ownId = await caseOf(first.id);
    expect((await post(url(ownId, 'verify'), { senderPhone: '+919800000001', code: own }, first.token)).statusCode).toBe(403);
  });
});
