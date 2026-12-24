import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { createRequireAuth, createRequireApprovedDriver } from '../middleware/auth.js';
import { transaction, verifyDriver } from '../services/dispatch.js';
import { expoPushTokenPattern } from '../services/expo-push.js';
import { noOpenOffboarding } from './driver-offboarding.js';

export const pushTokenBody = z.object({
  token: z.string().max(160).regex(expoPushTokenPattern, 'Invalid Expo push token'),
}).strict();

export function registerDriverPush(app: FastifyInstance, pool: Pool, pepper: string, clock: () => number) {
  const approved = createRequireApprovedDriver(pool, pepper, clock);
  const authenticated = createRequireAuth(pool, pepper, clock);

  app.put('/driver/push-token', { preHandler: approved }, async (req) => {
    const { token } = pushTokenBody.parse(req.body);
    const auth = req.auth!;
    try {
      await transaction(pool, async (c) => {
        // Password-authenticated current session, verified email and approved active driver.
        // Serialize against logout, password recovery and token rotation.
        await verifyDriver(c, auth, clock);
        if (!(await c.query('SELECT 1 WHERE '+noOpenOffboarding('$1::uuid'), [auth.userId])).rowCount)
          throw new HttpError(409, 'Driver offboarding is in progress');
        // One physical installation may change users. Rebind, without exposing its old owner.
        await c.query('DELETE FROM driver_push_devices WHERE token=$1 AND session_id<>$2',
          [token, auth.sessionId]);
        await c.query(`
          INSERT INTO driver_push_devices(session_id,session_hash,token,registered_at)
          VALUES($1,$2,$3,$4)
          ON CONFLICT(session_id) DO UPDATE SET
            registration_id=CASE WHEN driver_push_devices.token=excluded.token
              AND driver_push_devices.session_hash=excluded.session_hash
              THEN driver_push_devices.registration_id ELSE gen_random_uuid() END,
            session_hash=excluded.session_hash, token=excluded.token,
            registered_at=excluded.registered_at
        `, [auth.sessionId, auth.tokenHash, token, new Date(clock())]);
      });
    } catch (err) {
      if (err instanceof HttpError) throw err;
      // PostgreSQL unique-violation details can include the raw token: don't log/rethrow them.
      if ((err as {code?: string})?.code === '23505') throw new HttpError(409, 'Retry device registration');
      throw new HttpError(503, 'Push registration unavailable');
    }
    return { registered: true as const };
  });

  // Opt-out is allowed even if a valid session no longer has driver approval.
  app.delete('/driver/push-token', { preHandler: authenticated }, async (req) => {
    try {
      const auth = req.auth!;
      await pool.query('DELETE FROM driver_push_devices WHERE session_id=$1 AND session_hash=$2',
        [auth.sessionId, auth.tokenHash]);
    } catch {
      throw new HttpError(503, 'Push registration unavailable');
    }
    return { registered: false as const };
  });
}
