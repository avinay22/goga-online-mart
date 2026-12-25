-- Manual enrolment: an administrator records that driver documents were checked off the system.
-- No document, image or document number is stored. valid_until is the earliest expiry seen.
CREATE TABLE driver_manual_checks (
  driver_id uuid PRIMARY KEY REFERENCES users(id),
  checked_by uuid NOT NULL REFERENCES users(id),
  checked_at timestamptz NOT NULL,
  valid_until date,
  CHECK (checked_by <> driver_id)
);
ALTER TABLE driver_manual_checks ENABLE ROW LEVEL SECURITY;
