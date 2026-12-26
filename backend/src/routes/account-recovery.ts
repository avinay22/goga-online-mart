import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { adminGuard } from '../middleware/admin.js';
import type { AccountRecoveryService } from '../services/account-recovery.js';
import { page } from './admin-reviews.js';
import { normalizedPhoneSchema } from './validation.js';

const id = z.object({ id: z.string().uuid() });
export const recoveryRequestBody = z.object({ phone: normalizedPhoneSchema, scope: z.enum(['customer', 'seller', 'driver']) }).strict();
export const recoveryVerifyBody = z.object({ senderPhone: normalizedPhoneSchema, code: z.string().trim().min(16).max(40) }).strict();
export const recoveryRejectBody = z.object({ reason: z.string().trim().min(5).max(500) }).strict();
export const recoveryResetBody = z.object({
  resetToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), newPassword: z.string().min(1).max(128),
}).strict();

export function registerAccountRecovery(app: FastifyInstance, pool: Pool, pepper: string, clock: () => number,
  service: AccountRecoveryService) {
  const read = { preHandler: adminGuard(pool, pepper, clock, ['support', 'operations']) };
  const check = { preHandler: adminGuard(pool, pepper, clock, ['support', 'operations'], true) };
  const approve = { preHandler: adminGuard(pool, pepper, clock, ['operations'], true) };
  const base = '/admin/recovery/cases';

  app.post('/auth/recovery/request', async (req, reply) => {
    const b = recoveryRequestBody.parse(req.body);
    reply.header('cache-control', 'no-store');
    return service.request(b.phone, b.scope, req.ip);
  });
  app.post('/auth/recovery/reset', async (req) => {
    const b = recoveryResetBody.parse(req.body);
    return service.reset(b.resetToken, b.newPassword, req.ip);
  });
  app.get(base, read, async (req) => {
    const { limit, offset } = page.parse(req.query);
    return service.queue(limit, offset);
  });
  app.post(base + '/:id/verify', check, async (req) => {
    const b = recoveryVerifyBody.parse(req.body);
    return service.verify(req.auth!.userId, id.parse(req.params).id, b.senderPhone, b.code);
  });
  app.post(base + '/:id/authorize', approve, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    return service.authorize(req.auth!.userId, id.parse(req.params).id);
  });
  app.post(base + '/:id/reject', check, async (req) =>
    service.reject(req.auth!.userId, id.parse(req.params).id, recoveryRejectBody.parse(req.body).reason));
}
