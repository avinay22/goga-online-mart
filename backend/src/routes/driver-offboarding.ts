import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { adminGuard } from '../middleware/admin.js';
import { createRequireAuth } from '../middleware/auth.js';
import { auditedChange, page } from './admin-reviews.js';

const reason = z.string().trim().min(5).max(500);
export const offboardingRequest = z.object({reason}).strict();
export const offboardingDecision = z.object({action:z.enum(['approve','reject']),reason}).strict();
export const offboardingParams = z.object({id:z.string().uuid()});
type DB = Pool | PoolClient;
const conflict = (message:string):never => {throw new HttpError(409,message);};
export const noOpenOffboarding = (driver:string) =>
  `NOT EXISTS(SELECT 1 FROM driver_offboarding_requests offboard WHERE offboard.driver_id=${driver} AND offboard.status IN ('requested','approved'))`;

async function lockProfile(c:PoolClient,driverId:string) {
  const profile=(await c.query('SELECT status FROM driver_profiles WHERE user_id=$1 FOR UPDATE',[driverId])).rows[0];
  if (!profile) throw new HttpError(404,'Driver profile not found');
  return profile;
}
// All state transitions and final payouts use the profile lock first.
export async function lockOffboarding(c:PoolClient,id:string,owner?:string) {
  const lookup=(await c.query('SELECT driver_id FROM driver_offboarding_requests WHERE id=$1 AND ($2::uuid IS NULL OR driver_id=$2)',[id,owner??null])).rows[0];
  if (!lookup) throw new HttpError(404,'Offboarding request not found');
  await lockProfile(c,lookup.driver_id);
  return (await c.query('SELECT * FROM driver_offboarding_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
}
export async function offboardingBalance(c:DB,uid:string) {
  return (await c.query(`SELECT
    (SELECT count(*)::int FROM trips WHERE driver_id=$1 AND status IN ('assigned','in_progress')) AS "activeTrips",
    (SELECT count(*)::int FROM driver_problem_reports WHERE driver_id=$1 AND status='open') AS "openProblems",
    (SELECT count(*)::int FROM driver_penalties WHERE driver_id=$1 AND status IN ('proposed','explained')) AS "openPenalties",
    (SELECT count(*)::int FROM delivery_returns r JOIN delivery_attempts a ON a.id=r.attempt_id WHERE a.driver_id=$1 AND r.state='pending') AS "pendingReturns",
    (SELECT count(*)::int FROM payouts WHERE owner_user_id=$1 AND kind='driver' AND NOT manual_driver) AS legacy,
    (SELECT count(*)::int FROM payouts WHERE owner_user_id=$1 AND manual_driver AND status NOT IN ('paid','cancelled')) AS "unpaidBatches",
    (SELECT count(*)::int FROM driver_earnings WHERE driver_id=$1 AND payout_id IS NULL) AS "unbatchedCount",
    (SELECT coalesce(sum(amount_paise),0)::text FROM driver_earnings WHERE driver_id=$1 AND payout_id IS NULL) AS "unbatchedNet"`,[uid])).rows[0];
}
export function requireOperationalClearance(balance:any) {
  if(balance.activeTrips || balance.openProblems || balance.openPenalties || balance.pendingReturns)
    conflict('Resolve active trips, driver reports, penalties and pending returns first.');
}
export function requireSettledBatches(balance:any) {
  requireOperationalClearance(balance);
  if(balance.legacy || balance.unpaidBatches)
    conflict('Reconcile existing or legacy driver statements first.');
}
const columns=`id,driver_id AS "driverId",status,request_reason AS "requestReason",requested_at AS "requestedAt",
  decided_at AS "decidedAt",decided_by AS "decidedBy",decision_reason AS "decisionReason",
  closed_at AS "closedAt",closed_by AS "closedBy",close_reason AS "closeReason"`;

export function registerDriverOffboarding(app:FastifyInstance,pool:Pool,pepper:string,clock:()=>number) {
  const driver={preHandler:createRequireAuth(pool,pepper,clock)};
  const read={preHandler:adminGuard(pool,pepper,clock,['operations','finance'])};
  const ops={preHandler:adminGuard(pool,pepper,clock,['operations'],true)};
  app.get('/driver/offboarding',driver,async(req,reply)=>{
    const uid=req.auth!.userId;
    const profile=(await pool.query('SELECT status FROM driver_profiles WHERE user_id=$1',[uid])).rows[0];
    if(!profile) throw new HttpError(404,'Driver profile not found');
    const latest=(await pool.query('SELECT '+columns+' FROM driver_offboarding_requests WHERE driver_id=$1 ORDER BY requested_at DESC,id DESC LIMIT 1',[uid])).rows[0]??null;
    const statements=(await pool.query(`SELECT id,status::text,net_paise::text AS net,utr_ref AS reference,paid_at AS "paidAt",
      offboarding_request_id AS "offboardingRequestId" FROM payouts WHERE owner_user_id=$1 AND manual_driver AND status<>'cancelled'
      ORDER BY cutoff_at DESC,id LIMIT 25`,[uid])).rows;
    return reply.header('Cache-Control','no-store').send({profileStatus:profile.status,latest,balance:await offboardingBalance(pool,uid),statements});
  });
  app.post('/driver/offboarding',driver,async req=>{
    const uid=req.auth!.userId,b=offboardingRequest.parse(req.body),id=randomUUID(),now=new Date(clock());
    return auditedChange(pool,uid,'driver_offboarding',id,'driver.offboarding_request',async c=>{
      const d=await lockProfile(c,uid);
      if(d.status==='removed') conflict('Driver profile already closed.');
      if(!(await c.query('SELECT 1 WHERE '+noOpenOffboarding('$1'),[uid])).rowCount) conflict('An offboarding request is already open.');
      await c.query('INSERT INTO driver_offboarding_requests(id,driver_id,request_reason,requested_at) VALUES($1,$2,$3,$4)',[id,uid,b.reason,now]);
      // Keep live-trip tracking; an idle driver is offline immediately.
      await c.query(`DELETE FROM driver_locations_current WHERE driver_id=$1 AND NOT EXISTS
        (SELECT 1 FROM trips WHERE driver_id=$1 AND status IN ('assigned','in_progress'))`,[uid]);
      return {status:'requested',reason:b.reason};
    });
  });
  app.post('/driver/offboarding/:id/withdraw',driver,async req=>{
    const uid=req.auth!.userId,{id}=offboardingParams.parse(req.params),b=offboardingRequest.parse(req.body);
    return auditedChange(pool,uid,'driver_offboarding',id,'driver.offboarding_withdraw',async c=>{
      const r=await lockOffboarding(c,id,uid);
      if(r.status!=='requested') conflict('Only an awaiting-review request can be withdrawn.');
      await c.query("UPDATE driver_offboarding_requests SET status='withdrawn',decided_at=$2,decided_by=$3,decision_reason=$4 WHERE id=$1",[id,new Date(clock()),uid,b.reason]);
      return {status:'withdrawn',reason:b.reason};
    });
  });
  app.get('/admin/driver-offboarding',read,async(req,reply)=>{
    const {limit,offset}=page.parse(req.query);
    const rows=(await pool.query('SELECT '+columns+" FROM driver_offboarding_requests ORDER BY (status IN ('requested','approved')) DESC,requested_at DESC,id LIMIT $1 OFFSET $2",[limit,offset])).rows;
    const result=await Promise.all(rows.map(async r=>({...r,balance:await offboardingBalance(pool,r.driverId)})));
    return reply.header('Cache-Control','no-store').send(result);
  });
  app.post('/admin/driver-offboarding/:id/decision',ops,async req=>{
    const actor=req.auth!.userId,{id}=offboardingParams.parse(req.params),b=offboardingDecision.parse(req.body);
    return auditedChange(pool,actor,'driver_offboarding',id,'admin.offboarding_'+b.action,async c=>{
      const r=await lockOffboarding(c,id);
      if(r.status!=='requested') conflict('Request already reviewed.');
      if(b.action==='approve') requireOperationalClearance(await offboardingBalance(c,r.driver_id));
      const status=b.action==='approve'?'approved':'rejected';
      await c.query('UPDATE driver_offboarding_requests SET status=$2,decided_at=$3,decided_by=$4,decision_reason=$5 WHERE id=$1',[id,status,new Date(clock()),actor,b.reason]);
      // A rejection does not automatically resume work.
      await c.query(`DELETE FROM driver_locations_current WHERE driver_id=$1 AND NOT EXISTS
        (SELECT 1 FROM trips WHERE driver_id=$1 AND status IN ('assigned','in_progress'))`,[r.driver_id]);
      return {status,reason:b.reason};
    });
  });
}
