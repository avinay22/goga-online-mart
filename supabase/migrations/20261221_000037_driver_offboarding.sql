-- Driver account closure is an audited request, not an account deletion.
CREATE TABLE driver_offboarding_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES driver_profiles(user_id),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','withdrawn','closed')),
  request_reason text NOT NULL CHECK (char_length(request_reason) BETWEEN 5 AND 500),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id),
  decision_reason text CHECK (decision_reason IS NULL OR char_length(decision_reason) BETWEEN 5 AND 500),
  closed_at timestamptz,
  closed_by uuid REFERENCES users(id),
  close_reason text CHECK (close_reason IS NULL OR char_length(close_reason) BETWEEN 5 AND 500),
  UNIQUE(id,driver_id),
  CHECK ((status='requested') = (decided_at IS NULL)),
  CHECK ((decided_at IS NULL AND decided_by IS NULL AND decision_reason IS NULL) OR
    (decided_at>=requested_at AND decided_by IS NOT NULL AND decision_reason IS NOT NULL)),
  CHECK ((status='closed' AND closed_at IS NOT NULL AND closed_at>=decided_at AND closed_by IS NOT NULL AND close_reason IS NOT NULL)
    OR (status<>'closed' AND closed_at IS NULL AND closed_by IS NULL AND close_reason IS NULL))
);
CREATE UNIQUE INDEX driver_offboarding_open_once ON driver_offboarding_requests(driver_id)
  WHERE status IN ('requested','approved');
CREATE INDEX driver_offboarding_queue ON driver_offboarding_requests(status,requested_at);
ALTER TABLE driver_offboarding_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE payouts ADD COLUMN offboarding_request_id uuid,
  ADD CONSTRAINT payout_offboarding_owner FOREIGN KEY(offboarding_request_id,owner_user_id)
    REFERENCES driver_offboarding_requests(id,driver_id),
  ADD CONSTRAINT payout_offboarding_manual CHECK(offboarding_request_id IS NULL OR manual_driver);
CREATE UNIQUE INDEX driver_offboarding_unpaid_once ON payouts(offboarding_request_id)
  WHERE offboarding_request_id IS NOT NULL AND status<>'paid';
