-- Separate manual driver payouts from seller accounts and all simulation data.
ALTER TABLE payout_accounts
  ADD COLUMN driver_manual boolean NOT NULL DEFAULT false,
  ADD COLUMN manual_holder_cipher text,
  ADD COLUMN manual_verified_by uuid REFERENCES users(id),
  ADD COLUMN manual_verification_method text,
  ADD COLUMN manual_verification_ref text,
  ADD CONSTRAINT manual_driver_destination CHECK (
    (NOT driver_manual AND manual_holder_cipher IS NULL AND manual_verified_by IS NULL
      AND manual_verification_method IS NULL AND manual_verification_ref IS NULL)
    OR (driver_manual AND NOT demo_driver AND NOT demo_failed
      AND holder_name='Private driver holder' AND manual_holder_cipher IS NOT NULL AND last4 IS NOT NULL AND manual_holder_cipher LIKE 'manual-v1.%'
      AND ((kind='upi' AND upi_id_cipher IS NOT NULL AND upi_id_cipher LIKE 'manual-v1.%' AND bank_account_cipher IS NULL AND ifsc IS NULL)
        OR (kind='bank' AND bank_account_cipher IS NOT NULL AND bank_account_cipher LIKE 'manual-v1.%' AND upi_id_cipher IS NULL AND ifsc IS NOT NULL))
      AND ((verified_at IS NULL AND manual_verified_by IS NULL AND manual_verification_method IS NULL AND manual_verification_ref IS NULL)
        OR (verified_at IS NOT NULL AND manual_verified_by IS NOT NULL
          AND manual_verification_method IS NOT NULL AND manual_verification_method IN ('bank_evidence','external_test_transfer')
          AND manual_verification_ref IS NOT NULL)))
  );
CREATE UNIQUE INDEX driver_manual_active_destination ON payout_accounts(owner_user_id) WHERE driver_manual AND is_active;
CREATE UNIQUE INDEX driver_manual_verification_ref ON payout_accounts(upper(manual_verification_ref)) WHERE driver_manual AND manual_verification_ref IS NOT NULL;

ALTER TABLE payouts ADD COLUMN manual_driver boolean NOT NULL DEFAULT false,
  ADD COLUMN transfer_started_at timestamptz,
  ADD COLUMN transfer_started_by uuid REFERENCES users(id),
  ADD COLUMN transfer_attempts integer NOT NULL DEFAULT 0 CHECK(transfer_attempts>=0),
  ADD CONSTRAINT manual_driver_payout CHECK (
    (NOT manual_driver AND transfer_started_at IS NULL AND transfer_started_by IS NULL AND transfer_attempts=0)
    OR (manual_driver AND kind='driver' AND NOT simulated AND net_paise>0 AND due_at IS NOT NULL
      AND payout_account_id IS NOT NULL AND status IN ('ready','failed','paid')
      AND ((transfer_started_at IS NULL AND transfer_started_by IS NULL) OR
        (transfer_started_at IS NOT NULL AND transfer_started_by IS NOT NULL AND transfer_attempts>0))
      AND (status<>'failed' OR transfer_started_at IS NULL)
      AND (status<>'paid' OR (transfer_started_at IS NOT NULL AND paid_by IS NOT NULL AND paid_at>=transfer_started_at))
      AND (status='paid' OR (utr_ref IS NULL AND paid_at IS NULL AND paid_by IS NULL)))
  );
-- Same actual transfer must never be recorded for both a seller and a driver.
-- If historical references conflict, this migration deliberately fails rather than hiding them.
CREATE UNIQUE INDEX real_payout_reference_once ON payouts(upper(btrim(utr_ref))) WHERE NOT simulated AND utr_ref IS NOT NULL;
CREATE UNIQUE INDEX driver_manual_cutoff ON payouts(owner_user_id,cutoff_at) WHERE manual_driver;
INSERT INTO ledger_accounts(code,name,type) VALUES
  ('DRIVER_PAYOUT_COST','Driver settlement net compensation','expense'),
  ('DRIVER_PAYOUT_DUE','Driver settlement net liability','liability');
INSERT INTO settings(key,value,description) VALUES ('payout.driver_minimum_paise','80000'::jsonb,'Minimum unpaid driver balance for automatic daily statement preparation (paise)');
