-- A failed return resolution is retried a limited number of times, then waits for operations.
ALTER TABLE delivery_attempts
  ADD COLUMN resolve_failures integer NOT NULL DEFAULT 0 CHECK (resolve_failures >= 0),
  ADD COLUMN resolve_next_at timestamptz,
  ADD COLUMN resolve_stopped_at timestamptz,
  ADD COLUMN resolve_error text;
