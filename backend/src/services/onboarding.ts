import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { noOpenOffboarding } from '../routes/driver-offboarding.js';
import { ForbiddenError, HttpError, RateLimitError, UnauthorizedError } from '../errors.js';
import { passwordProblem, PASSWORD_MESSAGE } from '../security/password-policy.js';
import { generateOpaqueToken, hmacSha256Hex } from './crypto.js';
import { hashCredential, validatePin, verifyCredential, verifyDummyCredential } from './credentials.js';
import { transaction } from './dispatch.js';
import { GuessGuard } from './guess-guard.js';
import type { SettingsService } from './settings.js';
import { ShopService, type ShopApplication } from './shops.js';

export type OperatorRole = 'seller' | 'driver';
export type ApplicationDetails = { shop?: ShopApplication; loginId?: string; vehicleType?: string };
export interface NewApplication extends ApplicationDetails {
  role: OperatorRole; phone: string; fullName: string; email?: string | undefined;
}
export interface Actor { userId: string; isSuper: boolean }
interface Application {
  id: string; role: OperatorRole; phone: string; full_name: string; email: string | null;
  details: ApplicationDetails; status: string; version: number; user_id: string | null; verified_by: string | null;
}

const ACTIVATION_MS = 48 * 3_600_000, PIN_FAILURES = 5;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const RESERVED = /adm[i1]n|supp[o0]rt|n[i1]j[o0]mart|0ff[i1]c|off[i1]c/;
const badCode = () => new UnauthorizedError('Invalid or expired activation code');
const badLogin = () => new UnauthorizedError('Invalid seller credentials');
const conflict = (message: string) => new HttpError(409, message);

/** 16 characters of a 32-symbol alphabet (80 random bits), shown in groups of four. */
export function newActivationCode(): string {
  const chars = [...crypto.randomBytes(16)].map((b) => ALPHABET[b & 31]!).join('');
  return chars.match(/.{4}/g)!.join('-');
}
/** Typing mistakes that cannot be ambiguous are forgiven: case, spaces, hyphens, O, I and L. */
export function normalizeActivationCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

export class OnboardingService {
  private readonly guess: GuessGuard;
  private readonly attempts = new Map<string, { count: number; until: number }>();
  private slots = 0;
  constructor(private readonly pool: Pool, private readonly settings: SettingsService,
    private readonly pepper: string, private readonly clock: () => number) {
    this.guess = new GuessGuard(clock);
  }
  private now() { return new Date(this.clock()); }
  private digest(purpose: string, value: string) { return hmacSha256Hex(this.pepper, purpose + ':' + value); }
  private async slot<T>(work: () => Promise<T>): Promise<T> {
    if (this.slots >= 2) throw new RateLimitError(1);
    this.slots++;
    try { return await work(); } finally { this.slots--; }
  }
  private rate(key: string) {
    const now = this.clock(), digest = this.digest('operator-rate', key);
    let b = this.attempts.get(digest);
    if (!b || b.until <= now) {
      if (this.attempts.size >= 10_000) {
        for (const [k, v] of this.attempts) if (v.until <= now) this.attempts.delete(k);
        if (this.attempts.size >= 10_000) throw new RateLimitError(60);
      }
      b = { count: 0, until: now + 10 * 60_000 };
      this.attempts.set(digest, b);
    }
    if (b.count >= 20) throw new RateLimitError(Math.ceil((b.until - now) / 1000));
    b.count++;
  }
  private audit(c: PoolClient, actor: string | null, id: string, action: string, data: object) {
    return c.query('INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,after_data) VALUES($1,$2,$3,$4,$5)',
      [actor, 'operator_onboarding', id, action, data]);
  }

  /** An administrator may never onboard, verify, approve or issue a code for themselves. */
  private async refuseSelf(c: PoolClient, actor: Actor, phone: string) {
    const own = (await c.query<{ phone: string }>('SELECT phone FROM users WHERE id=$1', [actor.userId])).rows[0];
    if (own?.phone === phone) throw new ForbiddenError('You cannot onboard your own account');
  }
  private async locked(c: PoolClient, actor: Actor, id: string, version: number, allowed: string[]) {
    const a = (await c.query<Application>('SELECT * FROM operator_applications WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!a) throw new HttpError(404, 'Application not found');
    if (a.version !== version || !allowed.includes(a.status)) throw conflict('The application changed. Reload and try again.');
    await this.refuseSelf(c, actor, a.phone);
    return a;
  }

  async create(actor: Actor, input: NewApplication) {
    const details: ApplicationDetails = input.role === 'seller'
      ? { ...(input.shop ? { shop: input.shop } : {}), loginId: input.loginId ?? 'np' + crypto.randomBytes(5).toString('hex') }
      : { ...(input.vehicleType ? { vehicleType: input.vehicleType } : {}) };
    if (details.loginId && RESERVED.test(details.loginId)) throw new HttpError(400, 'That login ID is reserved.');
    if (input.role === 'driver' && (!input.vehicleType || !input.email)) throw new HttpError(400, 'A driver needs a vehicle type and an email.');
    return transaction(this.pool, async (c) => {
      await this.refuseSelf(c, actor, input.phone);
      const row = (await c.query<{ id: string }>(
        `INSERT INTO operator_applications(role,phone,full_name,email,details,created_by,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (phone,role) WHERE status IN ('pending','verified','approved')
         DO NOTHING RETURNING id`,
        [input.role, input.phone, input.fullName, input.email?.toLowerCase() ?? null, details, actor.userId, this.now()])).rows[0];
      if (!row) throw conflict('An open application already exists for this phone and role.');
      await this.audit(c, actor.userId, row.id, 'onboarding.create', { role: input.role });
      return { id: row.id, status: 'pending', version: 1 };
    });
  }

  async list(limit: number, offset: number) {
    const rows = (await this.pool.query(
      `SELECT a.id,a.role,a.phone,a.full_name AS "fullName",a.email,a.status,a.version,a.user_id AS "userId",
         g.version AS "grantVersion",a.details->>'loginId' AS "loginId",a.details->>'vehicleType' AS "vehicleType",
         d.status AS "driverStatus",m.valid_until::text AS "documentsValidUntil",
         (a.status='activated' AND a.notice_sent_at IS NULL) AS "noticePending"
       FROM operator_applications a LEFT JOIN operator_role_grants g ON g.user_id=a.user_id AND g.role=a.role
       LEFT JOIN driver_profiles d ON d.user_id=a.user_id AND a.role='driver'
       LEFT JOIN driver_manual_checks m ON m.driver_id=d.user_id
       ORDER BY a.created_at DESC,a.id LIMIT $1 OFFSET $2`, [limit, offset])).rows;
    return { applications: rows };
  }

  /** The documents were checked off the system and the applicant controls the phone. */
  async verify(actor: Actor, id: string, version: number) {
    return transaction(this.pool, async (c) => {
      await this.locked(c, actor, id, version, ['pending']);
      await c.query(`UPDATE operator_applications SET status='verified',version=version+1,verified_by=$2,verified_at=$3 WHERE id=$1`,
        [id, actor.userId, this.now()]);
      await this.audit(c, actor.userId, id, 'onboarding.verify', { documentsVerified: true, phoneVerified: true });
      return { id, status: 'verified', version: version + 1 };
    });
  }

  async approve(actor: Actor, id: string, version: number, emergencyReason: string | undefined) {
    return transaction(this.pool, async (c) => {
      const a = await this.locked(c, actor, id, version, ['verified']);
      const sameAdmin = a.verified_by === actor.userId;
      if (emergencyReason && !actor.isSuper) throw new ForbiddenError('Only a super admin can use the emergency path');
      if (sameAdmin && !emergencyReason) throw new ForbiddenError('A different administrator must approve');
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [a.phone]);
      await c.query('INSERT INTO users(phone,full_name) VALUES($1,$2) ON CONFLICT(phone) DO NOTHING', [a.phone, a.full_name]);
      const user = (await c.query<{ id: string; email: string | null; is_active: boolean; deleted_at: Date | null; password_hash: string | null }>(
        'SELECT id,email,is_active,deleted_at,password_hash FROM users WHERE phone=$1 FOR UPDATE', [a.phone])).rows[0]!;
      if (user.id === actor.userId) throw new ForbiddenError('You cannot approve your own account');
      if (!user.is_active || user.deleted_at) throw conflict('This account cannot be given a role.');
      const grant = (await c.query<{ status: string }>(
        'SELECT status FROM operator_role_grants WHERE user_id=$1 AND role=$2', [user.id, a.role])).rows[0];
      const profile = a.role === 'driver'
        ? (await c.query<{ status: string }>('SELECT status FROM driver_profiles WHERE user_id=$1', [user.id])).rows[0] : undefined;
      // An existing credential is never replaced through onboarding.
      // A revoked driver may have set a password by email since; that gives no access and must not block this.
      if (grant?.status === 'active' || (a.role === 'driver' && user.password_hash && profile && grant?.status !== 'revoked'))
        throw conflict('This person already has a sign-in for that role.');

      if (a.role === 'seller') {
        const login = a.details.loginId!;
        const kept = (await c.query<{ login_id: string }>('SELECT login_id FROM seller_login_ids WHERE user_id=$1', [user.id])).rows[0];
        if (!kept) {
          const added = await c.query('INSERT INTO seller_login_ids(user_id,login_id) VALUES($1,$2) ON CONFLICT(login_id) DO NOTHING', [user.id, login]);
          if (!added.rowCount) throw conflict('That login ID is taken.');
        }
        const shop = await c.query('SELECT 1 FROM shops WHERE seller_user_id=$1', [user.id]);
        if (!shop.rowCount) {
          if (!a.details.shop) throw new HttpError(400, 'A new seller needs shop details.');
          await new ShopService(this.pool).applyIn(c, user.id, a.details.shop);
        }
      } else {
        if (a.email && user.email?.toLowerCase() !== a.email) {
          if (user.email) throw conflict('This account has a different email address.');
          if ((await c.query('SELECT 1 FROM users WHERE lower(email)=$1', [a.email])).rowCount) throw conflict('That email is in use.');
          await c.query('UPDATE users SET email=$2,email_verified_at=NULL WHERE id=$1', [user.id, a.email]);
        }
        if (!profile) {
          await c.query(`INSERT INTO driver_profiles(user_id,vehicle_type,bag_capacity_units,status)
            SELECT $1,vehicle_type,default_bag_units,'pending' FROM vehicle_config WHERE vehicle_type=$2`,
          [user.id, a.details.vehicleType]);
        } else if (profile.status === 'suspended' || profile.status === 'removed') {
          await c.query("UPDATE driver_profiles SET status='pending' WHERE user_id=$1", [user.id]);
        }
      }
      await c.query(`INSERT INTO operator_role_grants(user_id,role,status,application_id) VALUES($1,$2,'pending_activation',$3)
        ON CONFLICT(user_id,role) DO UPDATE SET status='pending_activation',application_id=excluded.application_id,
        version=operator_role_grants.version+1`, [user.id, a.role, id]);
      await c.query(`UPDATE operator_applications SET status='approved',version=version+1,user_id=$2,approved_by=$3,
        approved_at=$4,emergency_reason=$5 WHERE id=$1`, [id, user.id, actor.userId, this.now(), sameAdmin ? emergencyReason : null]);
      await this.audit(c, actor.userId, id, sameAdmin ? 'onboarding.approve_emergency' : 'onboarding.approve',
        { role: a.role, userId: user.id, ...(sameAdmin ? { reason: emergencyReason } : {}) });
      return { id, status: 'approved', version: version + 1, userId: user.id, loginId: a.details.loginId ?? null };
    });
  }

  /** Issues or reissues the one-time code. Only its digest is kept; it is shown once. */
  async issueActivation(actor: Actor, id: string, version: number) {
    const code = newActivationCode(), expiresAt = new Date(this.clock() + ACTIVATION_MS);
    return transaction(this.pool, async (c) => {
      await this.locked(c, actor, id, version, ['approved']);
      await c.query('UPDATE operator_activations SET revoked_at=$2 WHERE application_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL', [id, this.now()]);
      await c.query('INSERT INTO operator_activations(application_id,code_hash,issued_by,created_at,expires_at) VALUES($1,$2,$3,$4,$5)',
        [id, this.digest('operator-activation', normalizeActivationCode(code)), actor.userId, this.now(), expiresAt]);
      await this.audit(c, actor.userId, id, 'onboarding.activation_issued', { expiresAt: expiresAt.toISOString() });
      return { code, expiresAt: expiresAt.toISOString() };
    });
  }

  async close(actor: Actor, id: string, version: number, status: 'rejected' | 'cancelled', reason: string) {
    return transaction(this.pool, async (c) => {
      const a = await this.locked(c, actor, id, version, status === 'rejected' ? ['pending', 'verified'] : ['pending', 'verified', 'approved']);
      await c.query('UPDATE operator_applications SET status=$2,version=version+1,close_reason=$3 WHERE id=$1', [id, status, reason]);
      await c.query('UPDATE operator_activations SET revoked_at=$2 WHERE application_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL', [id, this.now()]);
      if (a.status === 'approved') {
        // A role that had been revoked before goes back to revoked; a brand-new grant is removed.
        await c.query("UPDATE operator_role_grants SET status='revoked' WHERE application_id=$1 AND status='pending_activation' AND revoked_at IS NOT NULL", [id]);
        await c.query("DELETE FROM operator_role_grants WHERE application_id=$1 AND status='pending_activation'", [id]);
      }
      await this.audit(c, actor.userId, id, 'onboarding.' + status, { reason });
      return { id, status, version: version + 1 };
    });
  }

  async noticeSent(actor: Actor, id: string) {
    return transaction(this.pool, async (c) => {
      const done = await c.query("UPDATE operator_applications SET notice_sent_at=$2 WHERE id=$1 AND status='activated' AND notice_sent_at IS NULL", [id, this.now()]);
      if (!done.rowCount) throw conflict('No notice is waiting for this application.');
      await this.audit(c, actor.userId, id, 'onboarding.notice_sent', {});
      return { ok: true as const };
    });
  }

  /** Removing access needs one administrator. Orders, money records and other roles are untouched. */
  async revoke(actor: Actor, userId: string, role: OperatorRole, version: number, reason: string) {
    return transaction(this.pool, async (c) => {
      if (actor.userId === userId) throw new ForbiddenError('You cannot revoke your own role');
      const user = (await c.query<{ phone: string }>('SELECT phone FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
      if (!user) throw new HttpError(404, 'Operator not found');
      await this.refuseSelf(c, actor, user.phone);
      const grant = (await c.query<{ version: number; status: string }>(
        'SELECT version,status FROM operator_role_grants WHERE user_id=$1 AND role=$2 FOR UPDATE', [userId, role])).rows[0];
      const exists = (await c.query(role === 'driver' ? 'SELECT 1 FROM driver_profiles WHERE user_id=$1'
        : 'SELECT 1 FROM shops WHERE seller_user_id=$1', [userId])).rowCount;
      if (!grant && !exists) throw new HttpError(404, 'Operator not found');
      // Operators onboarded before this feature have no grant yet; their version is 0.
      if ((grant?.version ?? 0) !== version || grant?.status === 'revoked') throw conflict('The role changed. Reload and try again.');
      const busy = await c.query(role === 'driver'
        ? "SELECT 1 FROM trips WHERE driver_id=$1 AND status IN ('assigned','in_progress')"
        : `SELECT 1 FROM shop_orders o JOIN shops s ON s.id=o.shop_id WHERE s.seller_user_id=$1
           AND o.status IN ('awaiting_shop','accepted','preparing','ready_for_pickup')`, [userId]);
      if (busy.rowCount) throw conflict('Finish or reassign the active orders first.');
      await c.query(`INSERT INTO operator_role_grants(user_id,role,status,revoked_at,revoked_by,revoke_reason)
        VALUES($1,$2,'revoked',$3,$4,$5) ON CONFLICT(user_id,role) DO UPDATE SET status='revoked',
        version=operator_role_grants.version+1,revoked_at=excluded.revoked_at,revoked_by=excluded.revoked_by,
        revoke_reason=excluded.revoke_reason`, [userId, role, this.now(), actor.userId, reason]);
      await c.query('UPDATE device_sessions SET revoked_at=$3 WHERE user_id=$1 AND audience=$2 AND revoked_at IS NULL', [userId, role, this.now()]);
      if (role === 'seller') {
        await c.query('DELETE FROM seller_auth_devices d USING device_sessions s WHERE s.id=d.session_id AND s.user_id=$1', [userId]);
        await c.query('DELETE FROM seller_credentials WHERE user_id=$1', [userId]);
        await c.query('UPDATE shops SET is_open=false WHERE seller_user_id=$1', [userId]);
      } else {
        await c.query('UPDATE users SET password_hash=NULL,pin_hash=NULL WHERE id=$1', [userId]);
        await c.query("UPDATE driver_profiles SET status='suspended' WHERE user_id=$1 AND status IN ('pending','approved')", [userId]);
      }
      await c.query(`UPDATE operator_activations t SET revoked_at=$3 FROM operator_applications a WHERE a.id=t.application_id
        AND a.user_id=$1 AND a.role=$2 AND t.consumed_at IS NULL AND t.revoked_at IS NULL`, [userId, role, this.now()]);
      await c.query("UPDATE operator_applications SET status='cancelled',version=version+1 WHERE user_id=$1 AND role=$2 AND status='approved'", [userId, role]);
      await this.audit(c, actor.userId, userId, 'onboarding.revoke', { role, reason });
      return { ok: true as const, version: version + 1 };
    });
  }

  /** Final driver approval from documents seen in person, for manually enrolled drivers. */
  async approveDriver(actor: Actor, userId: string, input: { vehicleNumber?: string | undefined; validUntil?: string | undefined; reason: string }) {
    return transaction(this.pool, async (c) => {
      if (actor.userId === userId) throw new ForbiddenError('You cannot approve your own account');
      const d = (await c.query<{ phone: string; status: string; verified: boolean; motor: boolean }>(
        `SELECT u.phone,d.status,u.email_verified_at IS NOT NULL AS verified,v.requires_licence AS motor
         FROM driver_profiles d JOIN users u ON u.id=d.user_id JOIN vehicle_config v ON v.vehicle_type=d.vehicle_type
         WHERE d.user_id=$1 AND u.is_active AND u.deleted_at IS NULL FOR UPDATE OF d,u`, [userId])).rows[0];
      if (!d) throw new HttpError(404, 'Driver not found');
      await this.refuseSelf(c, actor, d.phone);
      // Only drivers who came through onboarding and activated their own sign-in.
      const grant = await c.query("SELECT 1 FROM operator_role_grants WHERE user_id=$1 AND role='driver' AND status='active'", [userId]);
      if (!grant.rowCount) throw conflict('This driver has not activated an onboarded account.');
      // 'approved' is allowed so that a renewed licence can be recorded.
      if (d.status !== 'pending' && d.status !== 'approved') throw conflict('This driver cannot be approved now.');
      if (!d.verified) throw conflict('The driver has not verified their email yet.');
      const free = await c.query('SELECT 1 WHERE ' + noOpenOffboarding('$1::uuid'), [userId]);
      if (!free.rowCount) throw conflict('Resolve the offboarding request first.');
      if ((await c.query("SELECT 1 FROM trips WHERE driver_id=$1 AND status IN ('assigned','in_progress')", [userId])).rowCount)
        throw conflict('Resolve the active trip first.');
      const number = input.vehicleNumber || null;
      if (d.motor ? !number || !input.validUntil : !!number)
        throw new HttpError(400, 'A motor vehicle needs a registration and the earliest document expiry; a cycle has no registration.');
      if (input.validUntil && (await c.query("SELECT 1 WHERE $1::date<timezone('Asia/Kolkata',$2::timestamptz)::date",
        [input.validUntil, this.now()])).rowCount) throw new HttpError(400, 'These documents have expired.');
      await c.query(`INSERT INTO driver_manual_checks(driver_id,checked_by,checked_at,valid_until) VALUES($1,$2,$3,$4)
        ON CONFLICT(driver_id) DO UPDATE SET checked_by=excluded.checked_by,checked_at=excluded.checked_at,valid_until=excluded.valid_until`,
      [userId, actor.userId, this.now(), input.validUntil ?? null]);
      await c.query(`UPDATE driver_profiles SET status='approved',vehicle_number=$2,approved_at=$3,approved_by=$4,
        review_state='verified',review_note=$5,review_version=gen_random_uuid() WHERE user_id=$1`,
      [userId, number, this.now(), actor.userId, input.reason]);
      await this.audit(c, actor.userId, userId, 'onboarding.driver_approved',
        { documentsChecked: true, validUntil: input.validUntil ?? null, reason: input.reason });
      return { ok: true as const };
    });
  }

  private pinPolicy(pin: string) {
    validatePin(pin, 4, 4);
    if (/^(\d{2})\1$/.test(pin)) throw new HttpError(400, 'Choose a less predictable PIN.');
  }
  private sellerPin(deviceHash: string, pin: string) { return this.digest('seller-pin', deviceHash + ':' + pin); }

  private async openSession(c: PoolClient, userId: string, role: OperatorRole, deviceId: string, days: number) {
    const token = generateOpaqueToken(), now = this.now(), expires = new Date(this.clock() + days * 86_400_000);
    // Drivers must hash the device like the existing driver PIN sign-in does.
    const deviceHash = role === 'driver' ? hmacSha256Hex(this.pepper, deviceId) : this.digest('seller-device', deviceId);
    const id = (await c.query<{ id: string }>(
      `INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,last_seen_at,expires_at,password_login_at,audience)
       VALUES($1,$2,$3,$4,$5,$4,$6) ON CONFLICT(user_id,audience,device_id_hash) DO UPDATE SET
       refresh_hash=excluded.refresh_hash,last_seen_at=excluded.last_seen_at,expires_at=excluded.expires_at,
       revoked_at=NULL,password_login_at=excluded.password_login_at,pin_failed_count=0,pin_locked_until=NULL RETURNING id`,
      [userId, deviceHash, hmacSha256Hex(this.pepper, token), now, expires, role])).rows[0]!.id;
    return { id, token, expiresAt: expires.toISOString() };
  }
  private async sellerDevice(c: PoolClient, sessionId: string, deviceId: string, pin: string | undefined) {
    const deviceToken = pin ? generateOpaqueToken() : null;
    await c.query(`INSERT INTO seller_auth_devices(session_id,device_key_hash,pin_hash) VALUES($1,$2,$3)
      ON CONFLICT(session_id) DO UPDATE SET device_key_hash=excluded.device_key_hash,pin_hash=excluded.pin_hash,pin_failures=0`,
    [sessionId, deviceToken ? this.digest('seller-key', deviceToken) : null,
      pin ? await hashCredential(this.sellerPin(this.digest('seller-device', deviceId), pin)) : null]);
    return deviceToken;
  }

  /** The code alone chooses the person and role; the caller cannot name either. */
  async activate(input: { code: string; password: string; pin: string; deviceId: string }, ip: string) {
    this.rate('activate:' + ip);
    const hash = this.digest('operator-activation', normalizeActivationCode(input.code));
    const find = async (c: Pool | PoolClient) => (await c.query<Application & { code_id: string }>(
      `SELECT a.*,t.id AS code_id FROM operator_activations t JOIN operator_applications a ON a.id=t.application_id
       WHERE t.code_hash=$1 AND t.consumed_at IS NULL AND t.revoked_at IS NULL AND t.expires_at>$2 AND a.status='approved'`,
      [hash, this.now()])).rows[0];
    const early = await find(this.pool);
    if (!early) throw badCode();
    // A weak password or PIN is refused without using up the code.
    if (passwordProblem(input.password, early.phone)) throw new HttpError(400, PASSWORD_MESSAGE);
    this.pinPolicy(input.pin);
    const { sessionDays } = await this.settings.getOtpPolicy();
    return this.slot(async () => {
      const passwordHash = await hashCredential(input.password);
      const pinHash = early.role === 'driver' ? await hashCredential(input.pin) : null;
      return transaction(this.pool, async (c) => {
        // Same lock order as the admin actions: application first, then the code.
        await c.query('SELECT 1 FROM operator_applications WHERE id=$1 FOR UPDATE', [early.id]);
        await c.query('SELECT 1 FROM operator_activations WHERE id=$1 FOR UPDATE', [early.code_id]);
        const a = await find(c);
        if (!a) throw badCode();
        const user = (await c.query<{ id: string; phone: string; full_name: string | null }>(
          'SELECT id,phone,full_name FROM users WHERE id=$1 AND is_active AND deleted_at IS NULL FOR UPDATE', [a.user_id])).rows[0];
        if (!user || user.phone !== a.phone) throw badCode();
        if (a.role === 'seller') {
          await c.query(`INSERT INTO seller_credentials(user_id,password_hash) VALUES($1,$2)
            ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash`, [user.id, passwordHash]);
        } else {
          await c.query('UPDATE users SET password_hash=$2,pin_hash=$3,password_set_at=$4,failed_login_count=0,locked_until=NULL WHERE id=$1',
            [user.id, passwordHash, pinHash, this.now()]);
        }
        await c.query('UPDATE operator_activations SET consumed_at=$2 WHERE id=$1', [a.code_id, this.now()]);
        await c.query("UPDATE operator_applications SET status='activated',version=version+1,activated_at=$2 WHERE id=$1", [a.id, this.now()]);
        await c.query("UPDATE operator_role_grants SET status='active',version=version+1 WHERE user_id=$1 AND role=$2", [user.id, a.role]);
        await this.audit(c, null, a.id, 'onboarding.activated', { role: a.role, userId: user.id });
        const session = await this.openSession(c, user.id, a.role, input.deviceId, sessionDays);
        const deviceToken = a.role === 'seller' ? await this.sellerDevice(c, session.id, input.deviceId, input.pin) : null;
        return { role: a.role, token: session.token, expiresAt: session.expiresAt, deviceToken,
          user: { id: user.id, phone: user.phone, fullName: user.full_name } };
      });
    });
  }

  private guessKey(loginId: string) { return this.digest('seller-guess', loginId); }
  /** Used by the administrator throttle clear, which identifies people by phone. */
  async clearGuessLimit(phone: string) {
    const row = (await this.pool.query<{ login_id: string }>(
      'SELECT l.login_id FROM seller_login_ids l JOIN users u ON u.id=l.user_id WHERE u.phone=$1', [phone])).rows[0];
    return row ? this.guess.clear(this.guessKey(row.login_id)) : false;
  }

  private seller(c: Pool | PoolClient, loginId: string) {
    return c.query<{ id: string; phone: string; full_name: string | null; password_hash: string }>(
      `SELECT u.id,u.phone,u.full_name,s.password_hash FROM seller_login_ids l JOIN users u ON u.id=l.user_id
       JOIN seller_credentials s ON s.user_id=u.id JOIN operator_role_grants g ON g.user_id=u.id AND g.role='seller'
       WHERE l.login_id=$1 AND g.status='active' AND u.is_active AND u.deleted_at IS NULL`, [loginId]);
  }

  async login(input: { loginId: string; password: string; deviceId: string; pin?: string | undefined; deviceToken?: string | undefined }, ip: string) {
    this.rate('login:' + ip);
    if (input.pin) this.pinPolicy(input.pin);
    const found = (await this.seller(this.pool, input.loginId)).rows[0];
    const known = found && input.deviceToken ? (await this.pool.query(
      `SELECT 1 FROM device_sessions s JOIN seller_auth_devices d ON d.session_id=s.id
       WHERE s.user_id=$1 AND s.audience='seller' AND s.revoked_at IS NULL AND d.device_key_hash=$2`,
      [found.id, this.digest('seller-key', input.deviceToken)])).rowCount! > 0 : false;
    const key = this.guessKey(input.loginId);
    if (!known) this.guess.check(key);
    const valid = await this.slot(async () => {
      if (!found) { await verifyDummyCredential(input.password); return false; }
      return verifyCredential(found.password_hash, input.password);
    });
    if (!found || !valid) {
      if (!known) this.guess.failure(key);
      throw badLogin();
    }
    const { sessionDays } = await this.settings.getOtpPolicy();
    return transaction(this.pool, async (c) => {
      await c.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [found.id]);
      // Re-read under the lock: a revoke may have happened while the password was checked.
      const current = (await this.seller(c, input.loginId)).rows[0];
      if (!current || current.password_hash !== found.password_hash) throw badLogin();
      const session = await this.openSession(c, current.id, 'seller', input.deviceId, sessionDays);
      const deviceToken = await this.sellerDevice(c, session.id, input.deviceId, input.pin);
      return { token: session.token, expiresAt: session.expiresAt, deviceToken,
        user: { id: current.id, phone: current.phone, fullName: current.full_name } };
    });
  }

  async loginPin(input: { loginId: string; pin: string; deviceToken: string }, ip: string) {
    this.rate('pin:' + ip);
    const result = await transaction(this.pool, async (c) => {
      const d = (await c.query<{ session_id: string; user_id: string; phone: string; full_name: string | null;
        pin_hash: string; pin_failures: number; device_id_hash: string; expires_at: Date }>(
        `SELECT s.id AS session_id,s.user_id,u.phone,u.full_name,d.pin_hash,d.pin_failures,s.device_id_hash,s.expires_at
         FROM seller_auth_devices d JOIN device_sessions s ON s.id=d.session_id JOIN users u ON u.id=s.user_id
         JOIN seller_login_ids l ON l.user_id=u.id JOIN operator_role_grants g ON g.user_id=u.id AND g.role='seller'
         WHERE d.device_key_hash=$1 AND l.login_id=$2 AND g.status='active' AND s.revoked_at IS NULL AND s.expires_at>$3
         AND u.is_active AND u.deleted_at IS NULL FOR UPDATE OF d,s`,
        [this.digest('seller-key', input.deviceToken), input.loginId, this.now()])).rows[0];
      if (!d || d.pin_failures >= PIN_FAILURES) {
        await verifyDummyCredential(input.pin);
        return undefined;
      }
      if (!(await verifyCredential(d.pin_hash, this.sellerPin(d.device_id_hash, input.pin)))) {
        await c.query('UPDATE seller_auth_devices SET pin_failures=pin_failures+1 WHERE session_id=$1', [d.session_id]);
        return undefined; // commit the failure count
      }
      const token = generateOpaqueToken(), deviceToken = generateOpaqueToken();
      await c.query('UPDATE device_sessions SET refresh_hash=$2,last_seen_at=$3 WHERE id=$1',
        [d.session_id, hmacSha256Hex(this.pepper, token), this.now()]);
      await c.query('UPDATE seller_auth_devices SET device_key_hash=$2,pin_failures=0 WHERE session_id=$1',
        [d.session_id, this.digest('seller-key', deviceToken)]);
      return { token, deviceToken, expiresAt: new Date(d.expires_at).toISOString(),
        user: { id: d.user_id, phone: d.phone, fullName: d.full_name } };
    });
    if (!result) throw badLogin();
    return result;
  }
}
