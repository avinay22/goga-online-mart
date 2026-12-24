import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { document } from '../openapi/document.js';
import { generateOpaqueToken, hmacSha256Hex } from '../src/services/crypto.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';
const PEPPER = 'fixture-auth-pepper-0123456789';
const UUID = '11111111-1111-4111-8111-111111111111';
type Op = { security?: Record<string, unknown>[] };
// Authentication and robustness sweep over every documented route. Each request uses a
// different source address so the anonymous rate limit cannot hide a missing auth check.
describe('route sweep (auth gaps and unhandled 5xx)', () => {
  let db: ScratchDatabase, app: FastifyInstance, adminToken: string, custToken: string;
  const now = Date.parse('2026-12-22T10:00:00Z');
  const ops: { method: string; path: string; scheme: string }[] = [];
  for (const [path, item] of Object.entries(document.paths as Record<string, Record<string, Op>>))
    for (const [method, o] of Object.entries(item))
      ops.push({ method, path, scheme: Object.keys(o.security?.[0] ?? {})[0] ?? 'public' });
  beforeAll(async () => {
    db = await createScratchDatabase(true);
    app = db.registerApp(await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
      corsOrigin: 'http://localhost:3000', nowFn: () => now, logLevel: 'silent' }));
    const a = (await db.pool.query("INSERT INTO users(phone) VALUES('+919876500091') RETURNING id")).rows[0].id;
    adminToken = await adminSession(db.pool, PEPPER, a, now);
    const u = (await db.pool.query("INSERT INTO users(phone,full_name) VALUES('+919876500092','Fixture') RETURNING id")).rows[0].id;
    custToken = generateOpaqueToken();
    await db.pool.query("INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,password_login_at,expires_at) VALUES($1,'fx',$2,$3,$4)",
      [u, hmacSha256Hex(PEPPER, custToken), new Date(now), new Date(now + 86400000)]);
  });
  afterAll(async () => { await db?.cleanup(); });
  const url = (p: string, v = UUID) => p.replace(/\{[^}]+\}/g, v);
  let ipn = 1;
  const call = (o: { method: string; path: string }, token?: string, payload: unknown = {}, v = UUID) =>
    app.inject({ remoteAddress: `10.${(ipn >> 16) & 255}.${(ipn >> 8) & 255}.${ipn++ & 255}`, method: o.method.toUpperCase() as 'GET', url: url(o.path, v),
      headers: token ? { authorization: 'Bearer ' + token } : {}, ...(o.method === 'get' || o.method === 'delete' ? {} : { payload: payload as object }) });
  it('every protected route refuses anonymous callers', async () => {
    const bad: string[] = [];
    for (const o of ops.filter((x) => x.scheme === 'DeviceBearer' || x.scheme === 'AdminBearer')) {
      const r = await call(o); if (![401, 403].includes(r.statusCode)) bad.push(`${o.method} ${o.path} -> ${r.statusCode}`);
    }
    expect(bad).toEqual([]);
  });
  it('a customer session never reaches an admin route', async () => {
    const bad: string[] = [];
    for (const o of ops.filter((x) => x.scheme === 'AdminBearer')) {
      const r = await call(o, custToken); if (![401, 403].includes(r.statusCode)) bad.push(`${o.method} ${o.path} -> ${r.statusCode}`);
    }
    expect(bad).toEqual([]);
  });
  it('an admin token is not accepted as a device session', async () => {
    const bad: string[] = [];
    for (const o of ops.filter((x) => x.scheme === 'DeviceBearer')) {
      const r = await call(o, adminToken); if (![401, 403].includes(r.statusCode)) bad.push(`${o.method} ${o.path} -> ${r.statusCode}`);
    }
    expect(bad).toEqual([]);
  });
  for (const [label, payload, id] of [['empty object', {}, UUID], ['hostile values', { __proto__: { x: 1 }, a: 'x'.repeat(5000), n: -1e30, arr: [[[]]] }, 'not-a-uuid'],
    ['null body fields', { id: null, amount: null, reason: null }, UUID]] as const) {
    it(`no route answers 5xx for ${label} (customer and admin sessions)`, async () => {
      const bad: string[] = [];
      for (const o of ops.filter((x) => x.scheme !== 'GatewaySignature')) {
        const token = o.scheme === 'AdminBearer' ? adminToken : o.scheme === 'DeviceBearer' ? custToken : undefined;
        const r = await call(o, token, payload, id); if (r.statusCode >= 500) bad.push(`${o.method} ${o.path} -> ${r.statusCode} ${r.body.slice(0, 120)}`);
      }
      expect(bad).toEqual([]);
    }, 120000);
  }
});
