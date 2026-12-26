-- One-time codes that give an existing seller or driver a separate customer sign-in. Only digests are stored.
CREATE TABLE customer_login_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  code_hash text NOT NULL UNIQUE,
  issued_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  CHECK (issued_by <> user_id)
);
CREATE UNIQUE INDEX customer_login_codes_one_live ON customer_login_codes (user_id)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;
ALTER TABLE customer_login_codes ENABLE ROW LEVEL SECURITY;
