# Stage 5L — driver offer push (backend review)

## Scope and safety
This is an optional wakeup channel for the existing dispatch offers, not a new
dispatch decision or a delivery confirmation mechanism. The API and the client's
existing polling remain authoritative. No UI, driver dispatch eligibility,
2-minute nearest / 2-minute all-driver windows, money, payouts, bills,
authentication-policy changes or delivery OTP changes are included.

- Register the current native Expo installation using
  `PUT /driver/push-token` with JSON `{"token":"ExpoPushToken[synthetic_example_token]"}`.
  Use the approved driver's authenticated password/PIN device session.
  Only the current session and verified active approved driver may register.
  The token is never returned.
- `DELETE /driver/push-token` opts out the current session; call it before
  logout if possible. Session revocation, expiry and refresh-hash rotation
  also prevent future sends, even without an opt-out call.
- Registration is idempotent. When an installation changes accounts the token
  is rebound; a new version prevents a late provider receipt from deleting a
  replacement registration.
- The worker polls committed, unseen live offers and the driver’s current valid
  online GPS device. It deduplicates per offer ID (rounds are distinct), claims
  work with fenced leases, rechecks status immediately before sending, and
  never extends the existing offer deadline. No provider request is performed
  inside a dispatch transaction.
- Payload is a generic wakeup and event type; there are no order IDs, addresses,
  names, phone numbers, OTPs or earnings. When the app opens it must fetch
  current offers with its authenticated session, not trust a push payload.
- Retry transient send failures at most three attempts total while the offer
  remains valid. Receipt checks start after 15 minutes, retry missing receipts
  after 5 minutes, and end at 24 hours. Invalid device responses remove only
  the exact registration version. An accepted ticket and a successful FCM/APNs
  handoff receipt are not proof that the driver saw the notification.
- The provider is OFF by default. Synthetic staging and tests refuse external
  push configuration and actual access tokens. Tests inject a fake sender.
  The local isolated staging inbox remains unavailable in production.
- PostgreSQL tables are server-only (RLS enabled, no client policies).
  Expo tokens must be protected as credentials: no logs, dumps in Git,
  analytics or public API responses. Shared/production database and backups
  require encryption at rest and restricted operator access. The worker
  removes stale session registrations; terminal per-offer records are retained
  for pilot troubleshooting and need a retention policy before scale.

Delivery is best effort. A transport timeout or worker crash after provider
acceptance may cause a duplicate generic notification; a cancellation/session
change concurrently with an in-flight send may result in a late alert.
Expiry and authenticated offer refresh are the safeguards, not an assertion
of exactly-once device delivery. A driver who has no fresh foreground GPS
cannot be made dispatch-eligible by push.

## Configuration (later, on a separately approved real-device test environment)

1. Create or select an Expo account/project for the existing driver app
   (`in.nijomart.driver`). Keep project ownership with NijoMart.
2. Configure the native Android Firebase/FCM v1 credentials, and APNs credentials
   only if iOS is required. Use separate nonproduction credentials/project
   for testing. The mobile contributor will install and configure
   `expo-notifications`, request permission, set an Android notification
   channel, obtain the Expo push token associated with the project ID, and
   register/revoke it via the above API. This will require a native development
   build, not the current browser-based test. No mobile code is changed here.
3. Enable enhanced push security on the Expo project. Create a dedicated
   least-privilege Expo access token; store it server-side in ignored local
   configuration or a deployment secret manager, never in chat or source.
4. In the approved environment only, set `PUSH_PROVIDER=expo` and
   `EXPO_PUSH_ACCESS_TOKEN` from that secret store. Do not use this for the
   existing isolated local staging runtime. Leave the provider off everywhere
   else. Stop/restart the backend to activate configuration changes.
5. Apply the reviewed additive migration with the usual migration process;
   take and test an appropriate backup before a shared deployment. Confirm
   `api:check`, typecheck and full regression run on the integrated branch.
6. Test one real device on a consented synthetic offer: foreground, background,
   disabled permissions, token rotation, logout, invalid tokens, expired offer,
   multiple competing drivers and provider outage. Confirm opening the alert
   requires the app to refetch and verify the offer. Inspect ticket/receipt
   status, not raw device tokens; stop the provider after the test.
7. Document and monitor queue backlog, failed and unknown receipts, send
   attempt rate, invalid-token cleanup and latency. Load-test before increasing
   the bounded pilot poller or enabling multiple backend replicas.

## Not shipped in this stream

Manual assignment/assignment-status alerts are not included: an escalated
admin assignment is not a new trip offer. Keep the existing app polling
authoritative; a separate reviewed event can notify an assigned driver later.

Customer and seller clients are currently web-based; Expo device tokens are
for the native driver app. Browser Web Push/VAPID needs a separate approved
client/service-worker and role-scoped subscription design (including actual
seller membership checks). Those notification event types, native client
integration, real FCM/APNs credentials, actual phone delivery, monitoring
alerts and shared staging deployment are NOT completed by this backend patch.

Official references (reviewed 20 December 2026):
- https://docs.expo.dev/push-notifications/push-notifications-setup/
- https://docs.expo.dev/push-notifications/sending-notifications/
- https://docs.expo.dev/push-notifications/faq/

## Review validation on base 45eaffe

- Backend typecheck and npm run api:check passed.
- Focused suite: 25/25 across four files (18 new push tests).
- Separate Node 22 Docker image build passed; a network-disabled probe
  confirmed non-root runtime, included migration, no local env/source,
  external staging credential refusal and production mock refusal.
- First full run: 301/302. An existing competing-acceptance test read an
  offer and posted acceptance in the same async mapping, allowing the
  first POST to remove the second offer before its GET finished. The
  test now explicitly captures both offers before racing the POSTs; all
  original one-winner / 409 / cancellation assertions remain.
- Corrected targeted race test passed; final full backend run: 302/302 in
  34 files, exit 0 (446.34 s). The existing Windows test-runner shell
  deprecation warning remains. No real push or payment traffic was sent.

Review integration must regenerate the API contract and reconcile the
explicit migration inventory with any newer Claude changes, then rerun all
validation before deployment. Migration 40 was chosen to avoid the ongoing
finance migration range. This isolated change has not updated anish or staging.
