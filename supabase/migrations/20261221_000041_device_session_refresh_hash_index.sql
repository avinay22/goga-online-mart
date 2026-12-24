-- Stage 8C: accelerate the device-session hash lookup on authenticated requests.
-- Nonunique by design: preserve existing session semantics and data.
-- The migration runner wraps this in a transaction; apply during a maintenance window.
CREATE INDEX device_sessions_refresh_hash_idx ON public.device_sessions (refresh_hash);
