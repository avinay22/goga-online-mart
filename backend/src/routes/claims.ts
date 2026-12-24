import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { createRequireRole } from '../middleware/auth.js';
import { adminGuard } from '../middleware/admin.js';
import { HttpError } from '../errors.js';
import { claimBody, decryptEvidence, listClaims, submitClaim } from '../services/claims.js';
const params=z.object({id:z.string().uuid()});
export function registerClaims(app:FastifyInstance,pool:Pool,pepper:string,clock:()=>number) {
  const customer={preHandler:createRequireRole(pool,pepper,['customer'],clock)};
  const staff={preHandler:adminGuard(pool,pepper,clock,['support','operations'])};
  app.get('/customer/orders/:id/claims',customer,req=>listClaims(pool,req.auth!.userId,params.parse(req.params).id,clock()));
  app.post('/customer/orders/:id/claims',customer,async(req,reply)=>{
    const claim=await submitClaim(pool,pepper,req.auth!.userId,params.parse(req.params).id,claimBody.parse(req.body),clock);
    return reply.code(201).send(claim);
  });
  app.get('/admin/issues/:id/evidence',staff,async(req,reply)=>{
    const {id}=params.parse(req.params);
    const row=(await pool.query('SELECT evidence_cipher FROM issue_reports WHERE id=$1 AND claim_kind IS NOT NULL',[id])).rows[0];
    if(!row) throw new HttpError(404,'Evidence unavailable');
    const image=decryptEvidence(row.evidence_cipher,pepper,id);
    await pool.query("INSERT INTO audit_logs(actor_id,entity_type,entity_id,action) VALUES($1,'issue_report',$2,'admin.claim_evidence_view')",[req.auth!.userId,id]);
    return reply.header('Cache-Control','private, no-store').send({image});
  });
}
