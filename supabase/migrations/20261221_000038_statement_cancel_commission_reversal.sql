-- Stage 7E: (1) cancel an unstarted driver statement, (2) reverse commission on
-- seller-borne refunds. Money is integer paise.
BEGIN;

-- (1) Cancelled driver statements. A cancelled statement keeps its row for audit,
-- releases its earnings, and is reversed in the ledger by a new journal.
ALTER TABLE payouts
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by uuid REFERENCES users(id),
  ADD COLUMN cancel_reason text;

ALTER TABLE payouts DROP CONSTRAINT manual_driver_payout;
ALTER TABLE payouts ADD CONSTRAINT manual_driver_payout CHECK (
    (NOT manual_driver AND transfer_started_at IS NULL AND transfer_started_by IS NULL AND transfer_attempts=0)
    OR (manual_driver AND kind='driver' AND NOT simulated AND net_paise>0 AND due_at IS NOT NULL
      AND payout_account_id IS NOT NULL AND status IN ('ready','failed','paid','cancelled')
      AND ((transfer_started_at IS NULL AND transfer_started_by IS NULL) OR
        (transfer_started_at IS NOT NULL AND transfer_started_by IS NOT NULL AND transfer_attempts>0))
      AND (status<>'failed' OR transfer_started_at IS NULL)
      AND (status<>'cancelled' OR transfer_started_at IS NULL)
      AND (status<>'paid' OR (transfer_started_at IS NOT NULL AND paid_by IS NOT NULL AND paid_at>=transfer_started_at))
      AND (status='paid' OR (utr_ref IS NULL AND paid_at IS NULL AND paid_by IS NULL)))
  );
ALTER TABLE payouts ADD CONSTRAINT payout_cancel_shape CHECK (
    (manual_driver AND status='cancelled' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
      AND cancel_reason IS NOT NULL AND char_length(cancel_reason) BETWEEN 5 AND 250)
    OR ((NOT manual_driver OR status<>'cancelled') AND cancelled_at IS NULL AND cancelled_by IS NULL AND cancel_reason IS NULL)
  );

-- Preserve the original lines for finance audit while freeing each earning for
-- exactly one future active statement (the existing unique index stays intact).
CREATE TABLE cancelled_driver_payout_lines (
  id uuid PRIMARY KEY,
  payout_id uuid NOT NULL REFERENCES payouts(id),
  earning_id uuid NOT NULL REFERENCES driver_earnings(id),
  amount_paise bigint NOT NULL,
  note text,
  UNIQUE(payout_id,earning_id)
);
ALTER TABLE cancelled_driver_payout_lines ENABLE ROW LEVEL SECURITY;

-- The archive must match the original statement, and no active line or earning
-- may still belong to it. Later batches can legitimately reference the earnings.
CREATE FUNCTION cancelled_driver_statement_ok(batch_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM payouts p
    WHERE p.id=batch_id AND p.manual_driver AND p.status='cancelled'
      AND NOT EXISTS (SELECT 1 FROM payout_lines l WHERE l.payout_id=p.id)
      AND NOT EXISTS (SELECT 1 FROM driver_earnings e WHERE e.payout_id=p.id)
      AND EXISTS (SELECT 1 FROM cancelled_driver_payout_lines l WHERE l.payout_id=p.id)
      AND p.gross_paise=(SELECT coalesce(sum(greatest(l.amount_paise,0)),0) FROM cancelled_driver_payout_lines l WHERE l.payout_id=p.id)
      AND p.deductions_paise=(SELECT coalesce(sum(greatest(-l.amount_paise,0)),0) FROM cancelled_driver_payout_lines l WHERE l.payout_id=p.id)
      AND NOT EXISTS (SELECT 1 FROM cancelled_driver_payout_lines l JOIN driver_earnings e ON e.id=l.earning_id
        WHERE l.payout_id=p.id AND (e.driver_id<>p.owner_user_id OR e.amount_paise<>l.amount_paise
          OR e.created_at>p.cutoff_at OR e.kind IS DISTINCT FROM l.note))
      AND EXISTS (SELECT 1 FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id=t.id
        JOIN ledger_accounts a ON a.id=e.account_id
        WHERE t.ref_type='payout' AND t.ref_id=p.id AND t.kind='driver_manual_cancelled'
          AND t.idempotency_key='driver-cancel:'||p.id::text AND a.code='DRIVER_PAYOUT_DUE'
          AND a.owner_id IS NULL AND e.debit_paise=p.net_paise AND e.credit_paise=0)
      AND NOT EXISTS (SELECT 1 FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id=t.id
        JOIN ledger_accounts a ON a.id=e.account_id
        WHERE t.ref_type='payout' AND t.ref_id=p.id
          AND t.kind IN ('driver_manual_due','driver_accrual_reclassified','driver_manual_cancelled')
        GROUP BY a.code,a.owner_id HAVING sum(e.credit_paise-e.debit_paise)<>0)
      AND NOT EXISTS (SELECT 1 FROM ledger_transactions t WHERE t.ref_type='payout' AND t.ref_id=p.id AND t.kind='driver_manual_paid')
  )
$$;

DROP INDEX driver_offboarding_unpaid_once;
CREATE UNIQUE INDEX driver_offboarding_unpaid_once ON payouts(offboarding_request_id)
  WHERE offboarding_request_id IS NOT NULL AND status NOT IN ('paid','cancelled');

-- (2) What a seller really bears for a refund they are charged for. The customer
-- still gets the full refund; the platform gives back its commission share.
-- NULL means "the full amount" (older refunds and every non-seller refund).
ALTER TABLE refunds ADD COLUMN seller_charge_paise bigint,
  ADD CONSTRAINT refund_seller_charge_range CHECK (
    seller_charge_paise IS NULL OR (bearer='seller' AND seller_charge_paise>=0 AND seller_charge_paise<=amount_paise));

-- Use the immutable item-level commission snapshot, not today's category rate
-- or a blended shop rate. Numeric arithmetic avoids a bigint multiply overflow.
-- A full item refund reverses exactly its originally booked commission.
CREATE FUNCTION seller_claim_charge(refund_value bigint, line_value bigint, booked_commission bigint)
RETURNS bigint LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT CASE WHEN refund_value>=0 AND line_value>0 AND refund_value<=line_value
    AND booked_commission BETWEEN 0 AND line_value
    THEN refund_value-round(refund_value::numeric*booked_commission/line_value)::bigint
    ELSE NULL END
$$;

COMMIT;
