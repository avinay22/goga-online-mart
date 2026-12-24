import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';
import { createScratchDatabase } from './helpers/db.js';

const PEPPER = 'fixture-auth-pepper-0123456789';
const MIGRATIONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../supabase/migrations');
// The upgrade starts from a populated database without the audience column or anything after it.
const MIGRATION = '20261224_000044_session_audience.sql';
const LATER = ['20261224_000043_onboarding_and_role_grants.sql', MIGRATION, '20261224_000045_operator_activation.sql'];

describe('scoped sessions (migration 44)', () => {
  it('upgrades a populated database without guessing authority from memberships', async () => {
    const db = await createScratchDatabase(false);
    const older = await fs.mkdtemp(path.join(os.tmpdir(), 'nijo-audience-'));
    try {
      for (const file of await fs.readdir(MIGRATIONS))
        if (file.endsWith('.sql') && !LATER.includes(file)) await fs.copyFile(path.join(MIGRATIONS, file), path.join(older, file));
      await runMigrations(db.pool, older);
      const user = async (phone: string) => (await db.pool.query('INSERT INTO users(phone) VALUES($1) RETURNING id', [phone])).rows[0].id as string;
      const session = async (uid: string, password: boolean) => (await db.pool.query(
        `INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at,password_login_at)
         VALUES($1,'d',$2,now()+interval '1 day',$3) RETURNING id`, [uid, generateOpaqueToken(), password ? new Date() : null])).rows[0].id as string;
      const buyer = await user('+919900000001'), seller = await user('+919900000002'),
        driver = await user('+919900000003'), worker = await user('+919900000004');
      await db.pool.query(`INSERT INTO shops(seller_user_id,name,address_text,lat,lng) VALUES($1,'S','A',0,0),($2,'T','B',0,0)`, [seller, worker]);
      await db.pool.query("INSERT INTO driver_profiles(user_id,vehicle_type,bag_capacity_units,status) VALUES($1,'bike',3,'approved')", [driver]);
      const ids = { buyer: await session(buyer, false), seller: await session(seller, false),
        driver: await session(driver, true), worker: await session(worker, false) };
      // A seller who signed in with the customer password keeps that customer session.
      await db.pool.query('INSERT INTO customer_auth_devices(session_id) VALUES($1)', [ids.worker]);

      expect((await runMigrations(db.pool, MIGRATIONS)).applied).toEqual(LATER);
      const row = async (id: string) => (await db.pool.query('SELECT audience, revoked_at IS NOT NULL AS revoked FROM device_sessions WHERE id=$1', [id])).rows[0];
      expect(await row(ids.buyer)).toEqual({ audience: 'customer', revoked: false });
      expect(await row(ids.seller)).toEqual({ audience: 'customer', revoked: true });
      expect(await row(ids.driver)).toEqual({ audience: 'driver', revoked: false });
      expect(await row(ids.worker)).toEqual({ audience: 'customer', revoked: false });
      await expect(db.pool.query("UPDATE device_sessions SET audience='admin' WHERE id=$1", [ids.buyer])).rejects.toThrow();
    } finally {
      await fs.rm(older, { recursive: true, force: true });
      await db.cleanup();
    }
  });

  it('keeps one session per audience on a shared device and scopes session management to it', async () => {
    const db = await createScratchDatabase(true);
    const app = await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
      corsOrigin: 'http://localhost:3000', logLevel: 'silent' });
    try {
      const uid = (await db.pool.query("INSERT INTO users(phone) VALUES('+919900000011') RETURNING id")).rows[0].id;
      const open = async (audience: string, device: string) => {
        const token = generateOpaqueToken();
        const id = (await db.pool.query(
          `INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,expires_at,audience)
           VALUES($1,$2,$3,now()+interval '1 day',$4) RETURNING id`, [uid, device, hmacSha256Hex(PEPPER, token), audience])).rows[0].id as string;
        return { id, headers: { authorization: 'Bearer ' + token } };
      };
      const customer = await open('customer', 'shared-phone');
      const seller = await open('seller', 'shared-phone');
      const laptop = await open('seller', 'laptop');
      const listed = (await app.inject({ url: '/account/sessions', headers: seller.headers })).json() as { id: string }[];
      expect(listed.map((s) => s.id).sort()).toEqual([seller.id, laptop.id].sort());
      expect((await app.inject({ method: 'DELETE', url: '/account/sessions/' + customer.id, headers: seller.headers })).statusCode).toBe(404);
      expect((await app.inject({ method: 'DELETE', url: '/account/sessions/' + laptop.id, headers: seller.headers })).statusCode).toBe(200);
      expect((await app.inject({ url: '/auth/me', headers: customer.headers })).statusCode).toBe(200);
    } finally {
      await app.close();
      await db.cleanup();
    }
  });

  it('gives an OTP sign-in only the audience it asked for, defaulting to customer', async () => {
    const db = await createScratchDatabase(true);
    let code = '';
    const app = await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
      corsOrigin: 'http://localhost:3000', logLevel: 'silent',
      smsSender: { sendOtp: async (_phone: string, sent: string) => { code = sent; } } });
    try {
      let n = 0;
      const signIn = async (phone: string, extra: object) => {
        await app.inject({ method: 'POST', url: '/auth/otp/request', payload: { phone, ...('purpose' in extra ? { purpose: (extra as { purpose: string }).purpose } : {}) } });
        const res = await app.inject({ method: 'POST', url: '/auth/otp/verify', payload: { phone, code, deviceId: 'device-' + n++, ...extra } });
        if (res.statusCode !== 200) return res.statusCode;
        return (await db.pool.query('SELECT audience FROM device_sessions WHERE refresh_hash=$1',
          [hmacSha256Hex(PEPPER, res.json().token)])).rows[0].audience as string;
      };
      expect(await signIn('+919900000021', {})).toBe('customer');
      expect(await signIn('+919900000022', { audience: 'seller' })).toBe('seller');
      expect(await signIn('+919900000023', { purpose: 'driver_register' })).toBe('driver');
      expect(await signIn('+919900000024', { audience: 'driver' })).toBe(400);
    } finally {
      await app.close();
      await db.cleanup();
    }
  });

  it('stops exempting a revoked device from the account-wide guessing guard', async () => {
    const db = await createScratchDatabase(true);
    let now = Date.parse('2026-12-24T10:00:00Z'), ip = 1;
    const app = await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
      corsOrigin: 'http://localhost:3000', logLevel: 'silent', nowFn: () => now });
    try {
      const phone = '+919900000031', password = 'A unique synthetic phrase 7!';
      const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, remoteAddress: `10.30.0.${ip++ % 250}` });
      const owner = (await post('/auth/customer/register', { phone, confirmPhone: phone, fullName: 'Owner', password, pin: '4286', deviceId: 'owner-phone' })).json();
      await db.pool.query('UPDATE device_sessions SET revoked_at=$1', [new Date(now)]);
      for (let i = 0; i < 100; i++) { now += 31_000; await post('/auth/customer/login', { phone, password: 'Wrong guess 1!', deviceId: 'rot-' + i }); }
      const res = await post('/auth/customer/login', { phone, password, deviceId: 'owner-phone', deviceToken: owner.deviceToken });
      expect(res.statusCode).toBe(429);
    } finally {
      await app.close();
      await db.cleanup();
    }
  }, 120_000);
});
