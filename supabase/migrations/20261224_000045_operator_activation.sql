-- Checkpoint 4: one-time activation codes and seller credentials. Only digests and Argon2id hashes.
-- Driver credentials stay on users.password_hash, which the existing driver sign-in already reads.
CREATE TABLE operator_activations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES operator_applications(id),
  code_hash text NOT NULL UNIQUE,
  issued_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX operator_activations_one_live ON operator_activations (application_id)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE TABLE seller_credentials (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  password_hash text NOT NULL CHECK (password_hash LIKE '$argon2id$%')
);

CREATE TABLE seller_auth_devices (
  session_id uuid PRIMARY KEY REFERENCES device_sessions(id) ON DELETE CASCADE,
  device_key_hash text UNIQUE,
  pin_hash text CHECK (pin_hash IS NULL OR pin_hash LIKE '$argon2id$%'),
  pin_failures integer NOT NULL DEFAULT 0 CHECK (pin_failures >= 0),
  CHECK ((device_key_hash IS NULL) = (pin_hash IS NULL))
);

ALTER TABLE operator_activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_auth_devices ENABLE ROW LEVEL SECURITY;
