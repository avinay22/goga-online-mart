-- Stage 7A-2: seller bills. A bill is a payouts row (kind='seller') whose payout_lines hold every
-- order and deduction exactly once (UNIQUE(ref_type, ref_id)). Created once per seller per cut-off.
ALTER TABLE payouts ADD COLUMN review_note text;
CREATE UNIQUE INDEX seller_bill_cutoff ON payouts (owner_user_id, cutoff_at) WHERE kind = 'seller';
-- Bills are only ever created for a positive amount with a payment deadline. NOT VALID spares old rows.
ALTER TABLE payouts ADD CONSTRAINT seller_bill_shape
  CHECK (kind <> 'seller' OR (due_at IS NOT NULL AND net_paise > 0)) NOT VALID;
-- Remembers that every seller was processed for a cut-off, so the scheduler does the work once.
CREATE TABLE seller_bill_runs (
  cutoff_at    timestamptz PRIMARY KEY,
  completed_at timestamptz NOT NULL,
  bills        integer NOT NULL CHECK (bills >= 0)
);
ALTER TABLE seller_bill_runs ENABLE ROW LEVEL SECURITY;
