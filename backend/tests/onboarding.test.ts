import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { normalizeActivationCode, newActivationCode } from '../src/services/onboarding.js';
import { DisabledSmsSender } from '../src/services/sms.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';

const PEPPER = 'fixture-auth-pepper-0123456789';
const PASSWORD = 'A unique synthetic phrase 7!', PIN = '4286';
const BASE = '/admin/onboarding/applications';
const shop = { name: 'Matrix Shop', addressText: 'Market road, Gogamukh', lat: 27.4, lng: 94.3 };

describe('operator onboarding (Checkpoint 4)', () => {
  let db: ScratchDatabase, app: FastifyInstance, now: number, anish: string, avinay: string, anishId: string, ip: number;
  let mail: { to: string; link: string }[];
  beforeEach(async () => {
    db = await createScratchDatabase(true); now = Date.parse('2026-12-24T10:00:00Z'); ip = 1; mail = [];
    app = db.registerApp(await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
      corsOrigin: 'http://localhost:3000', logLevel: 'silent', nowFn: () => now,
      emailSender: { sendEmail: async (to: string, _purpose: string, link: string) => { mail.push({ to, link }); } } }));
    const admin = async (phone: string) => {
      const id = (await db.pool.query('INSERT INTO users(phone) VALUES($1) RETURNING id', [phone])).rows[0].id as string;
      return { id, token: await adminSession(db.pool, PEPPER, id, now) };
    };
    const a = await admin('+919800000001'), b = await admin('+919800000002');
    anish = a.token; anishId = a.id; avinay = b.token;
  });
  afterEach(async () => { await db?.cleanup(); });

  const send = (method: 'GET' | 'POST', url: string, payload?: object, token?: string) =>
    app.inject({ method, url, ...(payload ? { payload } : {}), remoteAddress: `10.40.${(ip >> 8) & 255}.${ip++ & 255}`,
      headers: token ? { authorization: 'Bearer ' + token } : {} });
  const post = (url: string, payload: object = {}, token?: string) => send('POST', url, payload, token);
  const one = async (sql: string, values: unknown[] = []) => (await db.pool.query(sql, values)).rows[0];
  /** A non-super admin holding exactly the given permission. */
  const staff = async (phone: string, role: string) => {
    const id = (await one('INSERT INTO users(phone) VALUES($1) RETURNING id', [phone])).id as string;
    const token = await adminSession(db.pool, PEPPER, id, now);
    await db.pool.query('UPDATE admin_accounts SET is_super=false WHERE user_id=$1', [id]);
    await db.pool.query('INSERT INTO admin_permissions(user_id,admin_role) VALUES($1,$2)', [id, role]);
    return { id, token };
  };
  const sellerBody = (phone = '+919811111111', loginId = 'np4k7q2m') => ({ role: 'seller', phone, fullName: 'New Seller', loginId, shop });
  const driverBody = { role: 'driver', phone: '+919822222222', fullName: 'New Driver', email: 'driver@example.test', vehicleType: 'bike' };
  async function approved(body: object) {
    const created = await post(BASE, body, anish);
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().id as string;
    expect((await post(`${BASE}/${id}/verify`, { version: 1, documentsVerified: true, phoneVerified: true }, anish)).statusCode).toBe(200);
    const res = await post(`${BASE}/${id}/approve`, { version: 2 }, avinay);
    expect(res.statusCode, res.body).toBe(200);
    return { id, userId: res.json().userId as string };
  }
  const issue = async (id: string) => (await post(`${BASE}/${id}/activation`, { version: 3 }, avinay)).json().code as string;
  const activate = (code: string, extra: object = {}) =>
    post('/auth/operator/activate', { code, password: PASSWORD, pin: PIN, deviceId: 'their-phone', ...extra });
  async function activeSeller() {
    const a = await approved(sellerBody());
    const res = await activate(await issue(a.id));
    expect(res.statusCode, res.body).toBe(200);
    return { ...a, session: res.json() as { token: string; deviceToken: string } };
  }
  const get = (url: string, token: string) => send('GET', url, undefined, token);
  const login = (extra: object = {}) => post('/auth/seller/login', { loginId: 'np4k7q2m', password: PASSWORD, deviceId: 'laptop', ...extra });

  it('generates grouped codes and forgives unambiguous typing mistakes', () => {
    expect(newActivationCode()).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(normalizeActivationCode(' oi1l-abcd ')).toBe('0111ABCD');
  });

  it('allows only operations or super admins with a fresh sign-in', async () => {
    const support = await staff('+919800000010', 'support'), finance = await staff('+919800000011', 'finance');
    const ops = await staff('+919800000012', 'operations');
    for (const who of [support.token, finance.token]) expect((await post(BASE, sellerBody(), who)).statusCode).toBe(403);
    expect((await post(BASE, sellerBody())).statusCode).toBe(401);
    now += 6 * 60_000; // past the five-minute fresh window
    expect((await post(BASE, sellerBody(), ops.token)).statusCode).toBe(403);
    expect((await get(BASE, ops.token)).statusCode).toBe(200);
  });

  it('onboards a seller end to end: shop pending, login ID, own password, trusted-device PIN', async () => {
    const s = await activeSeller();
    expect((await one('SELECT onboarding_status FROM shops WHERE seller_user_id=$1', [s.userId])).onboarding_status).toBe('pending_verification');
    expect((await get('/seller/shop', s.session.token)).statusCode).toBe(200);
    expect((await get('/customer/orders', s.session.token)).statusCode).toBe(403);
    const signedIn = await login({ pin: '1357' });
    expect(signedIn.statusCode, signedIn.body).toBe(200);
    const quick = await post('/auth/seller/login/pin', { loginId: 'np4k7q2m', pin: '1357', deviceToken: signedIn.json().deviceToken });
    expect(quick.statusCode, quick.body).toBe(200);
    // The old device secret is spent.
    expect((await post('/auth/seller/login/pin', { loginId: 'np4k7q2m', pin: '1357', deviceToken: signedIn.json().deviceToken })).statusCode).toBe(401);
    expect((await login({ password: 'Wrong password 1!' })).json()).toEqual((await login({ loginId: 'nobody123' })).json());
    const list = (await get(BASE, anish)).json().applications[0];
    expect(list).toMatchObject({ status: 'activated', noticePending: true });
    expect((await post(`${BASE}/${s.id}/notice-sent`, {}, anish)).statusCode).toBe(200);
    expect((await get(BASE, anish)).json().applications[0].noticePending).toBe(false);
  });

  it('locks a trusted-device PIN after five wrong tries', async () => {
    const s = await activeSeller();
    const tryPin = (pin: string) => post('/auth/seller/login/pin', { loginId: 'np4k7q2m', pin, deviceToken: s.session.deviceToken });
    for (let i = 0; i < 5; i++) expect((await tryPin('0001')).statusCode).toBe(401);
    expect((await tryPin(PIN)).statusCode).toBe(401);
  });

  it('onboards a driver who can then use the existing phone and PIN sign-in', async () => {
    const a = await approved(driverBody);
    const res = await activate(await issue(a.id));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ role: 'driver', deviceToken: null });
    expect((await one('SELECT status FROM driver_profiles WHERE user_id=$1', [a.userId])).status).toBe('pending');
    const password = await post('/driver/login', { phone: driverBody.phone, password: PASSWORD, deviceId: 'their-phone' });
    expect(password.statusCode, password.body).toBe(200);
    const quick = await post('/driver/login/pin', { phone: driverBody.phone, pin: PIN, deviceId: 'their-phone' });
    expect(quick.statusCode, quick.body).toBe(200);
  });

  it('emails the driver a check, then lets an admin approve from documents seen in person', async () => {
    const a = await approved(driverBody);
    const session = (await activate(await issue(a.id))).json().token as string;
    expect(mail.map((m) => m.to)).toEqual([driverBody.email]);
    const body = { documentsChecked: true, vehicleNumber: 'AS22AB1234', validUntil: '2027-01-31', reason: 'Licence and ID seen in person' };
    const approve = (extra: object = {}) => post(`/admin/onboarding/drivers/${a.userId}/approve`, { ...body, ...extra }, anish);
    expect((await approve()).statusCode).toBe(409); // email not verified yet
    expect((await post('/driver/email/resend', {}, session)).statusCode).toBe(200);
    expect(mail).toHaveLength(2);
    expect((await post('/driver/email/resend', {}, session)).statusCode).toBe(200);
    expect((await post('/driver/email/resend', {}, session)).statusCode).toBe(200);
    expect(mail).toHaveLength(3); // at most three an hour
    const token = mail[2]!.link.split('token=').pop()!;
    expect((await post('/driver/email/verify', { token })).statusCode).toBe(200);
    expect((await approve({ validUntil: '2026-12-01' })).statusCode).toBe(400);
    expect((await approve({ validUntil: undefined })).statusCode).toBe(400);
    const support = await staff('+919800000010', 'support');
    expect((await post(`/admin/onboarding/drivers/${a.userId}/approve`, body, support.token)).statusCode).toBe(403);
    const done = await approve();
    expect(done.statusCode, done.body).toBe(200);
    expect((await get(BASE, anish)).json().applications[0])
      .toMatchObject({ vehicleType: 'bike', driverStatus: 'approved', documentsValidUntil: '2027-01-31' });
    const online = () => app.inject({ method: 'PUT', url: '/driver/availability', headers: { authorization: 'Bearer ' + session },
      payload: { lat: 27.4, lng: 94.3, accuracyM: 10, capturedAt: new Date(now).toISOString(), mocked: false } });
    const first = await online();
    expect(first.statusCode, first.body).toBe(200);
    // After the recorded expiry (and with a session that is still valid) the driver cannot go online.
    await db.pool.query("UPDATE driver_manual_checks SET valid_until='2026-12-23'");
    expect((await online()).statusCode).toBeGreaterThanOrEqual(400);
  });

  it('can onboard a revoked driver again even after they used the password reset email', async () => {
    const a = await approved(driverBody);
    await activate(await issue(a.id));
    await post('/driver/email/verify', { token: mail[0]!.link.split('token=').pop()! });
    const grant = (await get(BASE, anish)).json().applications[0].grantVersion as number;
    expect((await post(`/admin/operators/${a.userId}/revoke`, { role: 'driver', version: grant, reason: 'Stopped driving' }, anish)).statusCode).toBe(200);
    await post('/driver/password/forgot', { email: driverBody.email });
    const reset = await post('/driver/password/reset', { token: mail.at(-1)!.link.split('token=').pop()!, newPassword: PASSWORD });
    expect(reset.statusCode, reset.body).toBe(200);
    // The new password must not restore access, and must not block a fresh application either.
    const signedIn = await post('/driver/login', { phone: driverBody.phone, password: PASSWORD, deviceId: 'their-phone' });
    if (signedIn.statusCode === 200) expect((await get('/driver/availability', signedIn.json().token)).statusCode).toBe(401);
    await approved(driverBody);
  });

  it('refuses customer registration over an onboarded operator phone', async () => {
    await approved(sellerBody());
    const res = await post('/auth/customer/register', { phone: '+919811111111', confirmPhone: '+919811111111',
      fullName: 'Someone', password: PASSWORD, pin: PIN, deviceId: 'x-phone' });
    expect(res.statusCode).toBe(409);
  });

  it('refuses self-onboarding and a single admin doing both steps, except the audited emergency path', async () => {
    expect((await post(BASE, sellerBody('+919800000001'), anish)).statusCode).toBe(403);
    const id = (await post(BASE, sellerBody(), anish)).json().id;
    await post(`${BASE}/${id}/verify`, { version: 1, documentsVerified: true, phoneVerified: true }, anish);
    expect((await post(`${BASE}/${id}/approve`, { version: 2 }, anish)).statusCode).toBe(403);
    const ops = await staff('+919800000012', 'operations');
    expect((await post(`${BASE}/${id}/approve`, { version: 2, emergencyReason: 'Second admin is away' }, ops.token)).statusCode).toBe(403);
    const forced = await post(`${BASE}/${id}/approve`, { version: 2, emergencyReason: 'Second admin is away' }, anish);
    expect(forced.statusCode, forced.body).toBe(200);
    expect((await one("SELECT actor_id FROM audit_logs WHERE action='onboarding.approve_emergency'")).actor_id).toBe(anishId);
  });

  it('uses a code once, expires it, cancels the old one on reissue and keeps it after a weak password', async () => {
    const a = await approved(sellerBody());
    const first = await issue(a.id), second = await issue(a.id);
    expect((await activate(first)).statusCode).toBe(401);
    expect((await activate(second, { password: 'short' })).statusCode).toBe(400);
    expect((await activate(second.toLowerCase().replace(/-/g, ' '))).statusCode).toBe(200);
    expect((await activate(second)).statusCode).toBe(401);
    const b = await approved(sellerBody('+919811111112', 'np9zz8yy'));
    const late = await issue(b.id);
    now += 48 * 3_600_000 + 1;
    expect((await activate(late)).statusCode).toBe(401);
  });

  it('lets exactly one of two simultaneous activations or approvals win', async () => {
    const a = await approved(sellerBody());
    const code = await issue(a.id);
    const results = await Promise.all([activate(code), activate(code, { deviceId: 'other-phone' })]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 401]);
    const id = (await post(BASE, driverBody, anish)).json().id;
    await post(`${BASE}/${id}/verify`, { version: 1, documentsVerified: true, phoneVerified: true }, anish);
    const ops = await staff('+919800000012', 'operations');
    const both = await Promise.all([avinay, ops.token].map((t) => post(`${BASE}/${id}/approve`, { version: 2 }, t)));
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await post(BASE, sellerBody('+919811111113', 'np4k7q2m'), anish)).statusCode).toBe(201);
  });

  it('cancels an approved application and its code', async () => {
    const a = await approved(sellerBody());
    const code = await issue(a.id);
    expect((await post(`${BASE}/${a.id}/cancel`, { version: 3, reason: 'Applicant asked to stop' }, anish)).statusCode).toBe(200);
    expect((await activate(code)).statusCode).toBe(401);
    expect((await db.pool.query('SELECT 1 FROM operator_role_grants')).rowCount).toBe(0);
  });

  it('revoking a role ends its sessions and sign-in and leaves the customer login alone', async () => {
    const s = await activeSeller();
    const customer = await post('/auth/customer/register', { phone: '+919833333333', confirmPhone: '+919833333333',
      fullName: 'Buyer', password: PASSWORD, pin: PIN, deviceId: 'buyer-phone' });
    const revoke = (userId: string, version: number) =>
      post(`/admin/operators/${userId}/revoke`, { role: 'seller', version, reason: 'Stopped selling' }, anish);
    expect((await revoke(anishId, 0)).statusCode).toBe(403);
    expect((await revoke(s.userId, 1)).statusCode).toBe(409);
    const grant = (await get(BASE, anish)).json().applications[0].grantVersion as number;
    const done = await revoke(s.userId, grant);
    expect(done.statusCode, done.body).toBe(200);
    expect((await get('/seller/shop', s.session.token)).statusCode).toBe(401);
    expect((await login()).statusCode).toBe(401);
    expect((await post('/auth/seller/login/pin', { loginId: 'np4k7q2m', pin: PIN, deviceToken: s.session.deviceToken })).statusCode).toBe(401);
    expect((await one('SELECT is_open FROM shops WHERE seller_user_id=$1', [s.userId])).is_open).toBe(false);
    expect((await get('/auth/me', customer.json().token)).statusCode).toBe(200);
    // Coming back needs a new application with two admins and a new code.
    const again = await approved(sellerBody());
    expect((await get('/seller/shop', s.session.token)).statusCode).toBe(401);
    expect((await activate(await issue(again.id))).statusCode).toBe(200);
    expect((await login()).statusCode).toBe(200);
  });

  it('closes phone-code sign-up and self-enrolment when SMS is off', async () => {
    const off = db.registerApp(await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
      corsOrigin: 'http://localhost:3000', logLevel: 'silent', nowFn: () => now, smsSender: new DisabledSmsSender() }));
    for (const url of ['/auth/otp/request', '/auth/otp/verify', '/seller/apply', '/driver/register'])
      expect((await off.inject({ method: 'POST', url, payload: {} })).statusCode, url).toBe(403);
  });
});
