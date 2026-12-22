import type { Pool } from 'pg';
import { onlineSql } from '../routes/availability.js';
import type { DriverPushSender } from './expo-push.js';

// trip_offers is the source of truth. Poll committed offers; never call Expo
// in a dispatch/order transaction. Reuse the existing online/session checks.
const live = `
 SELECT f.id AS offer_id, p.registration_id, p.token,
        LEAST(f.expires_at,t.round_until) AS expires_at
 FROM trip_offers f JOIN trips t ON t.id=f.trip_id
 JOIN driver_profiles d ON d.user_id=f.driver_id
 JOIN users u ON u.id=d.user_id
 JOIN driver_locations_current l ON l.driver_id=d.user_id
 JOIN device_sessions ds ON ds.id=l.session_id
 JOIN driver_push_devices p ON p.session_id=ds.id AND p.session_hash=ds.refresh_hash
 CROSS JOIN (SELECT $1::timestamptz AS stop, $1::timestamptz -
   (SELECT value::text::integer FROM settings WHERE key='dispatch.location_max_age_seconds')
   * interval '1 second' AS oldest) bounds
 WHERE f.status='offered' AND f.offered_at<=stop AND f.expires_at>stop
 AND t.status='offered' AND t.driver_id IS NULL AND t.escalated_at IS NULL
 AND t.offer_round=f.round AND t.round_until>stop
 AND ${onlineSql}
 AND NOT EXISTS (SELECT FROM trips busy WHERE busy.driver_id=d.user_id
                 AND busy.status IN ('assigned','in_progress'))
`;
interface Claim {
  offer_id: string;
  registration_id: string;
  claim_id: string;
  attempts: number;
}
interface ReceiptClaim extends Claim { ticket_id: string }

// Low-volume pilot worker: at most 10 sends and 10 receipts per cycle.
// Claims are fenced by a random ID and recover after the lease expires.
// Provider delivery is best effort: timeout/crash retries may duplicate a
// generic wakeup, but cannot affect offer deadlines or grant authorization.
export class DriverOfferPushWorker {
  constructor(private readonly pool: Pool, private readonly sender: DriverPushSender,
    private readonly clock: () => number = Date.now) {}

  async runOnce(): Promise<void> {
    const now = new Date(this.clock());
    // A session row can be reused after login, so also check the token hash.
    await this.pool.query(`
      DELETE FROM driver_push_devices p USING device_sessions ds, users u
      WHERE p.session_id=ds.id AND ds.user_id=u.id
        AND (ds.revoked_at IS NOT NULL OR ds.expires_at<=$1
          OR ds.refresh_hash<>p.session_hash OR NOT u.is_active OR u.deleted_at IS NOT NULL
          OR NOT EXISTS (SELECT 1 FROM driver_profiles d WHERE d.user_id=u.id AND d.status<>'removed'))
    `, [now]);
    // At most one wakeup per offer id (rounds have different offer ids).
    await this.pool.query(`
      WITH live AS (${live})
      INSERT INTO driver_offer_pushes(offer_id,registration_id,queued_at,run_after)
      SELECT l.offer_id,l.registration_id,$1,$1 FROM live l
      WHERE NOT EXISTS (SELECT FROM driver_offer_pushes q WHERE q.offer_id=l.offer_id)
      ORDER BY l.expires_at,l.offer_id LIMIT 100
      ON CONFLICT (offer_id) DO NOTHING
    `, [now]);
    // A canceled, seen, offline, revoked, rotated or expired offer is no longer
    // actionable. Don't steal a live sending lease from another worker.
    await this.pool.query(`
      WITH live AS (${live})
      UPDATE driver_offer_pushes q SET state='expired',claim_id=NULL
      WHERE q.state IN ('queued','sending') AND q.run_after<=$1
      AND NOT EXISTS (SELECT FROM live l WHERE l.offer_id=q.offer_id
                        AND l.registration_id=q.registration_id)
    `, [now]);
    await this.pool.query(`
      UPDATE driver_offer_pushes SET state='failed',claim_id=NULL
      WHERE state IN ('queued','sending') AND attempts>=3 AND run_after<=$1
    `, [now]);

    const { rows: sends } = await this.pool.query<Claim>(`
      WITH live AS (${live}), ready AS (
        SELECT q.offer_id FROM driver_offer_pushes q JOIN live l
          ON l.offer_id=q.offer_id AND l.registration_id=q.registration_id
        WHERE q.state IN ('queued','sending') AND q.run_after<=$1 AND q.attempts<3
        ORDER BY l.expires_at,q.offer_id LIMIT 10 FOR UPDATE OF q SKIP LOCKED
      )
      UPDATE driver_offer_pushes q SET state='sending',claim_id=gen_random_uuid(),
        attempts=q.attempts+1,run_after=$1::timestamptz+interval '30 seconds'
      FROM ready WHERE q.offer_id=ready.offer_id
      RETURNING q.offer_id,q.registration_id,q.claim_id,q.attempts
    `, [now]);

    // Receipts are evidence of handoff to FCM/APNs, NOT delivery to a device.
    await this.pool.query(`
      UPDATE driver_offer_pushes SET state='receipt_unknown',claim_id=NULL
      WHERE state='ticketed' AND sent_at<=$1::timestamptz-interval '24 hours' AND run_after<=$1
    `, [now]);
    const { rows: receipts } = await this.pool.query<ReceiptClaim>(`
      WITH ready AS (
        SELECT offer_id FROM driver_offer_pushes WHERE state='ticketed'
        AND run_after<=$1 AND sent_at>$1::timestamptz-interval '24 hours'
        ORDER BY run_after,offer_id LIMIT 10 FOR UPDATE SKIP LOCKED
      )
      UPDATE driver_offer_pushes q SET claim_id=gen_random_uuid(),
        run_after=$1::timestamptz+interval '60 seconds'
      FROM ready WHERE q.offer_id=ready.offer_id
      RETURNING q.offer_id,q.registration_id,q.claim_id,q.attempts,q.ticket_id
    `, [now]);
    const outcomes = await Promise.allSettled([
      ...sends.map(claim => this.send(claim)),
      ...receipts.map(claim => this.readReceipt(claim)),
    ]);
    if (outcomes.some(r => r.status === 'rejected')) {
      // The failed claim remains leased and will be retried. Do not log token
      // material or database error details that might contain it.
      throw new Error('Push worker operation failed');
    }
  }

  private async send(claim: Claim) {
    // Revalidate immediately before the network call: never authorize a trip
    // from a notification and never include addresses, money or order IDs.
    const now = new Date(this.clock());
    const { rows: [row] } = await this.pool.query<{token: string; expires_at: Date}>(`
      WITH live AS (${live})
      SELECT l.token,l.expires_at FROM live l JOIN driver_offer_pushes q
        ON l.offer_id=q.offer_id AND l.registration_id=q.registration_id
      WHERE q.offer_id=$2 AND q.claim_id=$3 AND q.state='sending'
        AND q.run_after>$1
    `, [now, claim.offer_id, claim.claim_id]);
    if (!row) return this.finish(claim, 'expired');
    const result = await this.sender.send(row.token, row.expires_at)
      .catch(() => ({ kind: 'retry' as const }));
    if (result.kind === 'ticket') {
      const sent = new Date(this.clock());
      await this.pool.query(`
        UPDATE driver_offer_pushes SET state='ticketed',ticket_id=$3,sent_at=$4,
          run_after=$4::timestamptz+interval '15 minutes',claim_id=NULL
        WHERE offer_id=$1 AND claim_id=$2
      `, [claim.offer_id,claim.claim_id,result.ticket,sent]);
    } else if (result.kind === 'retry' && claim.attempts < 3) {
      await this.pool.query(`
        UPDATE driver_offer_pushes SET state='queued',run_after=$3,claim_id=NULL
        WHERE offer_id=$1 AND claim_id=$2
      `, [claim.offer_id,claim.claim_id,new Date(this.clock()+2**claim.attempts*1000)]);
    } else {
      await this.finish(claim, 'failed', result.kind === 'invalid');
    }
  }

  private async readReceipt(claim: ReceiptClaim) {
    const result = await this.sender.receipt(claim.ticket_id).catch(() => 'pending' as const);
    if (result === 'pending') {
      await this.pool.query(`
        UPDATE driver_offer_pushes SET run_after=$3,claim_id=NULL
        WHERE offer_id=$1 AND claim_id=$2
      `, [claim.offer_id,claim.claim_id,new Date(this.clock()+5*60_000)]);
    } else {
      await this.finish(claim, result === 'handed_off' ? 'handed_off' : 'failed', result === 'invalid');
    }
  }

  private async finish(claim: Claim, state: 'failed' | 'expired' | 'handed_off', invalid = false) {
    // Invalidate only the exact registration version that was sent to, not
    // a different account/device or a newer registration after rotation.
    await this.pool.query(`
      WITH finished AS (
        UPDATE driver_offer_pushes SET state=$3,claim_id=NULL
        WHERE offer_id=$1 AND claim_id=$2 RETURNING registration_id
      )
      DELETE FROM driver_push_devices p USING finished f
      WHERE $4::boolean AND p.registration_id=f.registration_id
    `, [claim.offer_id,claim.claim_id,state,invalid]);
  }
}
