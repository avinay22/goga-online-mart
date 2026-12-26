-- Forgotten-password cases, proved over WhatsApp and checked by an administrator. Only digests are stored.
CREATE TABLE account_recovery_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  scope text NOT NULL CHECK (scope IN ('customer','seller','driver')),
  phone text NOT NULL,
  code_hash text NOT NULL,
  credential_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','authorized','used','rejected','closed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  verified_by uuid REFERENCES users(id),
  authorized_by uuid REFERENCES users(id),
  token_hash text UNIQUE,
  token_expires_at timestamptz,
  finished_at timestamptz,
  CHECK (scope='customer' OR status NOT IN ('authorized','used') OR authorized_by <> verified_by)
);
CREATE INDEX account_recovery_cases_user ON account_recovery_cases (user_id, scope, created_at DESC);
ALTER TABLE account_recovery_cases ENABLE ROW LEVEL SECURITY;
