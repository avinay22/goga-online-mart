import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { adminGuard } from '../middleware/admin.js';
import type { OnboardingService } from '../services/onboarding.js';
import { page } from './admin-reviews.js';
import { applicationSchema } from './shops.js';
import { normalizedPhoneSchema } from './validation.js';

const id = z.object({ id: z.string().uuid() });
const version = z.number().int().min(1);
const reason = z.string().trim().min(5).max(500);
const deviceId = z.string().trim().min(4).max(128);
const password = z.string().min(1).max(128);
const pin = z.string().regex(/^\d{4}$/);
const deviceToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const loginIdSchema = z.string().trim().toLowerCase()
  .regex(/^[a-z]([a-z0-9]|[._-][a-z0-9])*$/).min(5).max(24);

export const applicationCreateBody = z.object({
  role: z.enum(['seller', 'driver']), phone: normalizedPhoneSchema, fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254).optional(), shop: applicationSchema.strict().optional(),
  loginId: loginIdSchema.optional(), vehicleType: z.enum(['tum_tum', 'bike', 'scooty', 'cycle']).optional(),
}).strict();
export const verifyBody = z.object({ version, documentsVerified: z.literal(true), phoneVerified: z.literal(true) }).strict();
export const approveBody = z.object({ version, emergencyReason: reason.optional() }).strict();
export const versionBody = z.object({ version }).strict();
export const closeBody = z.object({ version, reason }).strict();
export const revokeBody = z.object({ role: z.enum(['seller', 'driver']), version: z.number().int().min(0), reason }).strict();
export const driverApprovalBody = z.object({
  documentsChecked: z.literal(true), vehicleNumber: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{5,16}$/).optional(),
  validUntil: z.string().date().optional(), reason,
}).strict();
export const activateBody = z.object({ code: z.string().trim().min(16).max(40), password, pin, deviceId }).strict();
export const sellerLoginBody = z.object({ loginId: loginIdSchema, password, deviceId, pin: pin.optional(), deviceToken: deviceToken.optional() }).strict();
export const sellerPinBody = z.object({ loginId: loginIdSchema, pin, deviceToken }).strict();

export function registerOnboarding(app: FastifyInstance, pool: Pool, pepper: string, clock: () => number, service: OnboardingService,
  sendDriverEmailCheck: (userId: string) => Promise<void>) {
  // Operations or super admin, with a fresh sign-in for every change.
  const read = { preHandler: adminGuard(pool, pepper, clock, ['operations']) };
  const write = { preHandler: adminGuard(pool, pepper, clock, ['operations'], true) };
  const actor = (req: FastifyRequest) => ({ userId: req.auth!.userId, isSuper: req.auth!.admin!.roles.includes('super') });
  const target = (req: FastifyRequest) => id.parse(req.params).id;
  const base = '/admin/onboarding/applications';

  app.post(base, write, async (req, reply) => reply.code(201).send(await service.create(actor(req), applicationCreateBody.parse(req.body))));
  app.get(base, read, async (req) => {
    const { limit, offset } = page.parse(req.query);
    return service.list(limit, offset);
  });
  app.post(base + '/:id/verify', write, async (req) => service.verify(actor(req), target(req), verifyBody.parse(req.body).version));
  app.post(base + '/:id/approve', write, async (req) => {
    const b = approveBody.parse(req.body);
    return service.approve(actor(req), target(req), b.version, b.emergencyReason);
  });
  app.post(base + '/:id/activation', write, async (req) => service.issueActivation(actor(req), target(req), versionBody.parse(req.body).version));
  for (const [path, status] of [['reject', 'rejected'], ['cancel', 'cancelled']] as const)
    app.post(base + '/:id/' + path, write, async (req) => {
      const b = closeBody.parse(req.body);
      return service.close(actor(req), target(req), b.version, status, b.reason);
    });
  app.post(base + '/:id/notice-sent', write, async (req) => service.noticeSent(actor(req), target(req)));
  app.post('/admin/operators/:id/revoke', write, async (req) => {
    const b = revokeBody.parse(req.body);
    return service.revoke(actor(req), target(req), b.role, b.version, b.reason);
  });

  app.post('/admin/onboarding/drivers/:id/approve', write, async (req) =>
    service.approveDriver(actor(req), target(req), driverApprovalBody.parse(req.body)));

  app.post('/auth/operator/activate', async (req) => {
    const result = await service.activate(activateBody.parse(req.body), req.rateLimitIp);
    // Sent after the activation has committed; a mail failure never undoes it (the driver can resend).
    if (result.role === 'driver') await sendDriverEmailCheck(result.user.id).catch((error: unknown) =>
      req.log.error({ error: error instanceof Error ? error.message : 'unknown' }, 'Driver verification email delivery failed'));
    return result;
  });
  app.post('/auth/seller/login', async (req) => service.login(sellerLoginBody.parse(req.body), req.rateLimitIp));
  app.post('/auth/seller/login/pin', async (req) => service.loginPin(sellerPinBody.parse(req.body), req.rateLimitIp));
}
