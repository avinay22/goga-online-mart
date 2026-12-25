BEGIN;
-- Customer-only credentials. Existing driver credentials and OTP users are unchanged.
CREATE TABLE customer_auth_accounts (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash text NOT NULL CHECK (password_hash LIKE '$argon2id$%'),
  failed_logins integer NOT NULL DEFAULT 0 CHECK (failed_logins >= 0),
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE customer_auth_devices (
  session_id uuid PRIMARY KEY REFERENCES device_sessions(id) ON DELETE CASCADE,
  device_key_hash text UNIQUE,
  pin_hash text CHECK (pin_hash IS NULL OR pin_hash LIKE '$argon2id$%'),
  pin_failures integer NOT NULL DEFAULT 0 CHECK (pin_failures >= 0),
  CHECK ((device_key_hash IS NULL) = (pin_hash IS NULL))
);
CREATE TABLE customer_phone_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES customer_auth_accounts(user_id) ON DELETE CASCADE,
  phone text NOT NULL,
  code_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  closed_at timestamptz,
  approved_by uuid REFERENCES users(id),
  CHECK (approved_by IS NULL OR closed_at IS NOT NULL)
);
CREATE INDEX customer_phone_verifications_user_idx ON customer_phone_verifications(user_id,created_at DESC);
CREATE UNIQUE INDEX customer_phone_verifications_open_idx ON customer_phone_verifications(user_id) WHERE closed_at IS NULL;
ALTER TABLE customer_auth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_auth_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_phone_verifications ENABLE ROW LEVEL SECURITY;
COMMIT;
