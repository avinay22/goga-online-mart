-- Checkpoint 3: every device session belongs to exactly one audience.
-- The migration runner wraps this in a transaction.
ALTER TABLE device_sessions
  ADD COLUMN audience text NOT NULL DEFAULT 'customer'
  CONSTRAINT device_sessions_audience_check CHECK (audience IN ('customer','seller','driver'));

-- Only driver password sign-in ever set password_login_at.
UPDATE device_sessions SET audience='driver' WHERE password_login_at IS NOT NULL;

-- An old OTP session of someone with a shop or driver profile is ambiguous. Authority is not
-- guessed from memberships: revoke it, and the person signs in again.
UPDATE device_sessions ds SET revoked_at=now()
WHERE ds.revoked_at IS NULL AND ds.password_login_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM customer_auth_devices cd WHERE cd.session_id=ds.id)
  AND (EXISTS (SELECT 1 FROM shops s WHERE s.seller_user_id=ds.user_id)
    OR EXISTS (SELECT 1 FROM shop_members m WHERE m.user_id=ds.user_id)
    OR EXISTS (SELECT 1 FROM driver_profiles d WHERE d.user_id=ds.user_id));

-- The same phone or browser may now hold one session per audience.
ALTER TABLE device_sessions DROP CONSTRAINT device_sessions_user_id_device_id_hash_key;
ALTER TABLE device_sessions
  ADD CONSTRAINT device_sessions_user_audience_device_key UNIQUE (user_id, audience, device_id_hash);
