-- Checkpoint 4: admin-run seller/driver onboarding. No document data is stored.
CREATE TABLE operator_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('seller','driver')),
  phone text NOT NULL,
  full_name text NOT NULL,
  email text,
  details jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','verified','approved','activated','rejected','cancelled')),
  version integer NOT NULL DEFAULT 1,
  user_id uuid REFERENCES users(id),
  created_by uuid NOT NULL REFERENCES users(id),
  verified_by uuid REFERENCES users(id),
  verified_at timestamptz,
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  emergency_reason text,
  close_reason text,
  activated_at timestamptz,
  notice_sent_at timestamptz,
  created_at timestamptz NOT NULL,
  -- Two different administrators, unless a written emergency reason is recorded.
  CHECK (approved_by IS NULL OR approved_by <> verified_by OR emergency_reason IS NOT NULL)
);
CREATE UNIQUE INDEX operator_applications_one_open ON operator_applications (phone, role)
  WHERE status IN ('pending','verified','approved');

CREATE TABLE operator_role_grants (
  user_id uuid NOT NULL REFERENCES users(id),
  role text NOT NULL CHECK (role IN ('seller','driver')),
  status text NOT NULL CHECK (status IN ('pending_activation','active','revoked')),
  version integer NOT NULL DEFAULT 1,
  application_id uuid REFERENCES operator_applications(id),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(id),
  revoke_reason text,
  PRIMARY KEY (user_id, role)
);

CREATE TABLE seller_login_ids (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  login_id text NOT NULL UNIQUE
    CHECK (login_id ~ '^[a-z]([a-z0-9]|[._-][a-z0-9])*$' AND length(login_id) BETWEEN 5 AND 24)
);

ALTER TABLE operator_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE operator_role_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_login_ids ENABLE ROW LEVEL SECURITY;
