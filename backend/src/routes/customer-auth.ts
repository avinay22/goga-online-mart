import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { createRequireRole } from '../middleware/auth.js';
import { adminGuard } from '../middleware/admin.js';
import type { CustomerAuthService } from '../services/customer-auth.js';
import { normalizedPhoneSchema } from './validation.js';
import { page } from './admin-reviews.js';
const password=z.string().min(1).max(128);
const pin=z.string().regex(/^\d{4}$/);
const deviceId=z.string().trim().min(4).max(128);
export const customerRegisterBody=z.object({
  phone:normalizedPhoneSchema,confirmPhone:normalizedPhoneSchema,fullName:z.string().trim().min(1).max(120),
  password,pin,deviceId,
}).strict();
export const customerLoginBody=z.object({phone:normalizedPhoneSchema,password,deviceId,pin:pin.optional()}).strict();
export const customerPinBody=z.object({deviceToken:z.string().regex(/^[A-Za-z0-9_-]{43}$/),pin}).strict();
export const customerVerifyBody=z.object({senderPhone:normalizedPhoneSchema,code:z.string().regex(/^\d{6}$/)}).strict();
export function registerCustomerAuth(app:FastifyInstance,pool:Pool,pepper:string,clock:()=>number,service:CustomerAuthService) {
  const customer={preHandler:createRequireRole(pool,pepper,['customer'],clock)};
  const read={preHandler:adminGuard(pool,pepper,clock,['support','operations'])};
  const approve={preHandler:adminGuard(pool,pepper,clock,['support','operations'],true)};
  app.post('/auth/customer/register',async(req,reply)=>reply.code(201).send(await service.register(customerRegisterBody.parse(req.body),req.rateLimitIp)));
  app.post('/auth/customer/login',async(req)=>service.login(customerLoginBody.parse(req.body)));
  app.post('/auth/customer/login/pin',async(req)=>service.loginPin(customerPinBody.parse(req.body)));
  app.get('/auth/customer/status',customer,async(req)=>service.status(req.auth!.userId));
  app.post('/auth/customer/phone-verification',customer,async(req)=>service.challenge(req.auth!.userId));
  app.get('/admin/customer-phone-verifications',read,async(req)=>{
    const {limit,offset}=page.parse(req.query);return service.queue(limit,offset);
  });
  app.post('/admin/customer-phone-verifications/:id/approve',approve,async(req)=>{
    const {id}=z.object({id:z.string().uuid()}).parse(req.params);
    const b=customerVerifyBody.parse(req.body);
    return service.approve(req.auth!.userId,id,b.senderPhone,b.code);
  });
}
