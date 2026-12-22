-- Stage 5L: delivery-offer wakeups are independent of dispatch and payments.
-- These server-only tables have RLS enabled; no client-side policies.
CREATE TABLE driver_push_devices (
  session_id uuid PRIMARY KEY REFERENCES device_sessions(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  session_hash text NOT NULL,
  token text NOT NULL UNIQUE CHECK (length(token) BETWEEN 20 AND 160),
  registered_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE driver_push_devices ENABLE ROW LEVEL SECURITY;

CREATE TABLE driver_offer_pushes (
  offer_id uuid PRIMARY KEY REFERENCES trip_offers(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN
    ('queued','sending','ticketed','handed_off','failed','expired','receipt_unknown')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  claim_id uuid,
  run_after timestamptz NOT NULL,
  queued_at timestamptz NOT NULL,
  ticket_id text,
  sent_at timestamptz,
  CHECK ((ticket_id IS NULL) = (sent_at IS NULL))
);
ALTER TABLE driver_offer_pushes ENABLE ROW LEVEL SECURITY;
CREATE INDEX driver_offer_pushes_work_idx ON driver_offer_pushes (state, run_after)
  WHERE state IN ('queued','sending','ticketed');
CREATE INDEX trip_offers_live_push_idx ON trip_offers(expires_at) WHERE status='offered';
