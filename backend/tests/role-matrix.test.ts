import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { document } from '../openapi/document.js';
import { createScratchDatabase, type ScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';
import { createPolyglotUser, issueAudienceSession, type Audience } from './helpers/audience-sessions.js';

const PEPPER = 'fixture-auth-pepper-0123456789';
const UUID = '11111111-1111-4111-8111-111111111111';
const AUDIENCES: Audience[] = ['customer', 'seller', 'driver'];
type Group = Audience | 'shared' | 'exempt';
type Op = { security?: Record<string, unknown>[] };

// Routes that any valid session may call whatever its audience.
const SHARED = new Set(['/auth/me', '/auth/logout', '/account/profile', '/account/sessions', '/account/sessions/{id}']);
// Admin invitation enrolment starts from an ordinary device session by design.
const EXEMPT = new Set(['/admin/auth/enroll', '/admin/auth/activate']);
const groupOf = (path: string): Group | undefined => {
  if (EXEMPT.has(path)) return 'exempt';
  if (SHARED.has(path)) return 'shared';
  if (path.startsWith('/seller')) return 'seller';
  if (path.startsWith('/auth/customer/')) return 'customer';
  if (path.startsWith('/driver')) return 'driver';
  if (['/customer', '/orders', '/quotes', '/delivery'].some((p) => path === p || path.startsWith(p + '/'))) return 'customer';
  return undefined;
};

const ops: { method: string; path: string; scheme: string; group?: Group }[] = [];
for (const [path, item] of Object.entries(document.paths as Record<string, Record<string, Op>>))
  for (const [method, o] of Object.entries(item)) {
    const scheme = Object.keys(o.security?.[0] ?? {})[0] ?? 'public';
    ops.push({ method, path, scheme, group: scheme === 'DeviceBearer' ? groupOf(path) : undefined });
  }

// EXPECTED STATE: before Checkpoint 3 (scoped sessions) the three '... refuse every other audience'
// tests FAIL on purpose: seller and driver sessions are interchangeable and can order as customers.
// After Checkpoint 3 every test here must pass. Only helpers/audience-sessions.ts may change.
//
// Role matrix: every session-protected route must refuse a session of the wrong audience.
// One user holds the customer account, a shop and a driver profile, so only the AUDIENCE of
// the token can explain a refusal.
describe('role matrix (session audience on every route)', () => {
  let db: ScratchDatabase, app: FastifyInstance, adminToken: string;
  const tokens = {} as Record<Audience, string>;
  const now = Date.parse('2026-12-23T10:00:00Z');
  let ipn = 1;
  const call = (o: { method: string; path: string }, token: string, payload: unknown = {}) =>
    app.inject({
      remoteAddress: `10.${(ipn >> 16) & 255}.${(ipn >> 8) & 255}.${ipn++ & 255}`,
      method: o.method.toUpperCase() as 'GET', url: o.path.replace(/\{[^}]+\}/g, UUID),
      headers: { authorization: 'Bearer ' + token },
      ...(o.method === 'get' || o.method === 'delete' ? {} : { payload: payload as object }),
    });

  beforeAll(async () => {
    db = await createScratchDatabase(true);
    // The per-session limit would answer 429 before the audience check is reached, so lift it here.
    await db.pool.query(`INSERT INTO settings(key,value,description) VALUES('rate_limit.max_requests','100000'::jsonb,'role matrix fixture')
      ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`);
    // Not registered with the response-contract checker: this test is about authentication, and
    // routes that need unconfigured providers legitimately answer undocumented 503s.
    app = await buildApp({ pool: db.pool, authTokenPepper: PEPPER, otpPepper: 'fixture-otp-pepper-0123456789',
      corsOrigin: 'http://localhost:3000', nowFn: () => now, logLevel: 'silent' });
    const { userId } = await createPolyglotUser(db.pool, '+919876500101');
    for (const a of AUDIENCES) tokens[a] = await issueAudienceSession(db.pool, PEPPER, userId, a, now);
    const admin = (await db.pool.query("INSERT INTO users(phone) VALUES('+919876500102') RETURNING id")).rows[0].id;
    adminToken = await adminSession(db.pool, PEPPER, admin, now);
  });
  afterAll(async () => { await app?.close(); await db?.cleanup(); });

  it('every session-protected route is classified (a new route must be added to the matrix on purpose)', () => {
    expect(ops.filter((o) => o.scheme === 'DeviceBearer' && !o.group).map((o) => `${o.method} ${o.path}`)).toEqual([]);
  });

  it('control: each audience token is a valid session (shared routes accept all of them)', async () => {
    for (const a of AUDIENCES) {
      const r = await call({ method: 'get', path: '/auth/me' }, tokens[a]);
      expect(r.statusCode, a + ' ' + r.body).toBe(200);
    }
  });

  for (const owner of AUDIENCES) {
    it(`${owner} routes refuse every other audience (401 or 403)`, async () => {
      const bad: string[] = [];
      for (const o of ops.filter((x) => x.group === owner))
        for (const wrong of AUDIENCES.filter((a) => a !== owner)) {
          const r = await call(o, tokens[wrong]);
          if (![401, 403].includes(r.statusCode)) bad.push(`${wrong} token -> ${o.method} ${o.path} = ${r.statusCode}`);
        }
      expect(bad).toEqual([]);
    });

    it(`${owner} token is accepted at the auth layer on its own routes (not 401)`, async () => {
      const rejected: string[] = [];
      for (const o of ops.filter((x) => x.group === owner)) {
        const r = await call(o, tokens[owner]);
        if (r.statusCode === 401) rejected.push(`${o.method} ${o.path}`);
      }
      expect(rejected).toEqual([]);
    });
  }

  it('no audience token reaches an admin route', async () => {
    const bad: string[] = [];
    for (const o of ops.filter((x) => x.scheme === 'AdminBearer'))
      for (const a of AUDIENCES) {
        const r = await call(o, tokens[a]);
        if (![401, 403].includes(r.statusCode)) bad.push(`${a} token -> ${o.method} ${o.path} = ${r.statusCode}`);
      }
    expect(bad).toEqual([]);
  });

  it('an admin token is refused on every audience route', async () => {
    const bad: string[] = [];
    for (const o of ops.filter((x) => x.group && x.group !== 'exempt')) {
      const r = await call(o, adminToken);
      if (![401, 403].includes(r.statusCode)) bad.push(`${o.method} ${o.path} = ${r.statusCode}`);
    }
    expect(bad).toEqual([]);
  });
});
