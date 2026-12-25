import type { Pool } from 'pg';
import { generateOpaqueToken, hmacSha256Hex } from '../../src/services/crypto.js';

export type Audience = 'customer' | 'seller' | 'driver';

/**
 * ADAPTER: the only file that knows how an audience-scoped session is stored.
 * Sessions carry an explicit device_sessions.audience (migration 44).
 */
export async function createPolyglotUser(pool: Pool, phone: string): Promise<{ userId: string; shopId: string }> {
  // One user who genuinely holds EVERY role, so a refusal can only come from the session audience.
  const userId = (await pool.query("INSERT INTO users(phone,full_name) VALUES($1,'Role Matrix') RETURNING id", [phone])).rows[0].id as string;
  await pool.query("INSERT INTO customer_auth_accounts(user_id,password_hash) VALUES($1,'$argon2id$fixture')", [userId]);
  const shopId = (await pool.query(
    `INSERT INTO shops(seller_user_id,name,address_text,lat,lng,is_open,onboarding_status)
     VALUES($1,'Matrix Shop','Test',26.17,94.28,true,'approved') RETURNING id`, [userId])).rows[0].id as string;
  await pool.query("INSERT INTO shop_members(shop_id,user_id,member_role) VALUES($1,$2,'owner') ON CONFLICT DO NOTHING", [shopId, userId]);
  await pool.query("INSERT INTO driver_profiles(user_id,vehicle_type,bag_capacity_units,status) VALUES($1,'bike',3,'approved')", [userId]);
  return { userId, shopId };
}

export async function issueAudienceSession(pool: Pool, pepper: string, userId: string, audience: Audience, nowMs: number): Promise<string> {
  const token = generateOpaqueToken();
  const id = (await pool.query(
    `INSERT INTO device_sessions(user_id,device_id_hash,refresh_hash,password_login_at,expires_at,audience)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [userId, 'matrix-' + audience, hmacSha256Hex(pepper, token), new Date(nowMs), new Date(nowMs + 86_400_000), audience])).rows[0].id as string;
  if (audience === 'customer') await pool.query('INSERT INTO customer_auth_devices(session_id) VALUES($1)', [id]);
  return token;
}
