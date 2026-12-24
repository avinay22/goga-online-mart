# Stage 8A review — messaging and private staging

Base: d2d53ea on anish. Scope: auth/message delivery, safety guards, private
Docker staging, scripts, documentation and generated API contract only.
No seller settlement, payout, bill, migration or UI code was changed.
The generated web API schema changed only for the OTP error contract.

## Review of the requested files

| File | Changes |
| --- | --- |
| backend/src/config/env.ts | Added staging runtime mode, msg91 and brevo provider enums, optional trimmed key/template/sender fields, validated OTP variable and default sender name, LOCAL_STAGING_AUTH and ALLOW_MOCK_MESSAGING gate. Production rejects both flags regardless of other settings and requires real SMS and email. Test forbids real delivery. Staging requires explicit flags, exactly the local staging database connection, loopback-only application and CORS origins, mock-only messaging, no proxy, payment off and no external credentials. Real MSG91 requires key and Flow ID; Brevo requires key, sender address and an HTTPS origin. Configuration errors omit secret values. |
| backend/src/server.ts | Imports configuredMessaging, injects its SMS/email senders into buildApp, replaces the obsolete production mock warning with a local synthetic staging warning. Existing payment, seller, refund, dispatch and billing timers are unchanged. |
| backend/src/services/sms.ts | Optional validateRecipient hook on SmsSender; existing console mock delivery remains unchanged. |
| backend/src/services/email.ts | Optional validateRecipient hook on EmailSender; existing console mock delivery remains unchanged. |
| backend/src/services/otp.ts | Validates synthetic recipient before DB access, consumes previous unconsumed challenges of the same phone/purpose within the SMS request transaction, uses the same per-phone advisory transaction lock on verification as issuance. Failed sending rolls back consumption/insertion. Existing configured expiry, attempts, resend/hourly throttles and hash/session behavior remain intact. |
| backend/src/services/driver-auth.ts | Normalizes and checks email recipient before acquiring DB connection, and moves the caller's own existing-profile check before email ownership lookup to remove the verified-address-dependent duplicate registration response. Existing generic registration and password recovery behavior retained. |
| backend/tests/launch-guards.test.ts | Expanded tests for missing NODE_ENV, staging-only overrides, exact DB and loopback constraints, exclusion of real keys/payments/proxy, both real providers and credentials, HTTPS email origin, invalid OTP variable names, no real delivery in test. Explicit production rejection even with otherwise valid staging settings and direct sender factory checks. |

## Other files

- messaging-providers.ts: fixed official HTTPS endpoints, service-generated OTP
  flow, Brevo verification/reset text email, five-second timeout, redirect
  refusal, sanitized transport/provider errors and provider factory.
- staging-inbox.ts and staging-inbox-cli.ts: allowlisted synthetic recipients,
  private tmpfs, atomic latest-message storage and single consumption, expiry
  checks; production refused by configuration, factory, constructor and CLI.
  No HTTP inbox or static OTP bypass. Expired files are unreadable via the
  CLI and removed upon read attempt or replacement; tmpfs is lost on restart.
- Dockerfile.backend, .dockerignore and compose.staging.yml: build/runtime
  split, non-root user, loopback host API, no published DB port, private
  PostgreSQL volume, dedicated staging mode, payment off and healthchecks.
- backend/.env.example: all environment assignments intentionally blank.
- backend/openapi/operations.ts and src/lib/nijomart/schema.ts: document
  OTP request 403 (staging recipient refusal) and 503 (provider unavailable),
  document registration 403; no UI edits.
- tests/messaging-providers.test.ts: mocked successful/error provider requests,
  transport failures, single-use and expiry of inbox, production refusal.
- tests/otp.test.ts and tests/driver-auth.test.ts: added behavioral tests for
  superseded OTPs, failed provider rollback, identical known/unknown OTP
  request/invalid-code responses and duplicate-registration email neutrality.
- scripts/staging/: backup/restore rehearsal, isolated test runner, synthetic
  auth smoke, separate Google demo-key smoke, gated Brevo single-send smoke.
- docs/STAGING.md and docs/PROVIDER_SETUP.md: local operator runbook, test
  evidence, secret handling, provider setup and India DLT/PE-TM steps.

## Authentication test inventory

All are part of the full Vitest backend suite, using real PostgreSQL except
pure provider and environment guard tests.

| Test file / case | Expected assertions |
| --- | --- |
| otp.test.ts: rejects expired OTP after 5 minutes | HTTP 401, generic Unauthorized |
| otp.test.ts: locks out OTP challenge after 5 wrong tries even if the 6th try has the right code | Five 401s and the correct sixth code also 401 |
| otp.test.ts: enforces 30-second resend limit and max 3 requests per number per hour | 429 on early resend and fourth request; hourly reset permits next request |
| otp.test.ts: normalizes phone formats | Same account and shared per-number limit |
| otp.test.ts: returns identical OTP request and invalid-code responses for registered and unknown phones | Same 200 response body for signup/new_device/driver_register; same 401 body for wrong codes |
| otp.test.ts: invalidates superseded OTPs | Prior code consumed when replacement issued; neither code works after successful latest verification |
| otp.test.ts: rolls back a failed SMS delivery | Generic 503, previous challenge remains active, failed request does not consume quota |
| driver-auth.test.ts: logs in pending drivers, uses generic credentials errors | Unknown phone and known incorrect password same status/body; inactive/deleted generic |
| driver-auth.test.ts: locks password login by phone across IPs | Configured lock duration and release |
| driver-auth.test.ts: keeps forgot-password responses generic, caps reset emails | Same 200 response known/unknown/capped; only capped number of reset emails actually queued |
| driver-auth.test.ts: does not expose another email registration to a caller with an existing driver profile | Same 409 for known and unknown address, no email sent |
| driver-auth.test.ts: displaces unverified email holder but preserves a verified holder | Generic 200 for verified collision and successful registration; verified holder preserved |
| roles-ratelimit.test.ts | Per-user session-token/IP rate limit and proxy guard |
| launch-guards.test.ts and messaging-providers.test.ts | Production denies mocks/inbox; staged recipient refusal, single-use, expiry, sanitized provider errors |

Scope qualification: tests compare response status/body for these auth
paths; they are not a proof against every timing or authenticated-state side
channel or distributed rate-limit behavior. Existing registration email
delivery failure handling returns generic 200 after DB commit; monitor and
review retries/recovery before launch. Real provider delivery has not been
tested (Google demo-key route smoke is separate). Brevo/MSG91 remain disabled;
Cashfree integration and settlement/payout work belong to Claude.

## Production isolation checks

Verified compiled backend using exact staging configuration with
NODE_ENV=production: startup validation refuses it, and inbox CLI exits 1.
With NODE_ENV=staging, payment off, private UID 1000 tmpfs mode 0700,
no external credential variables, and host loopback port 4400 only.
Local synthetic auth smoke slot 2 passed; two disposable driver accounts
remain from slots 1 and 2, no actual deliverable recipients.

Secret review: only .env.example has tracked environment assignments and
all are empty. The local .env.staging, .env.provider-lab and backend/.env
are ignored. Staged files scanned against known local credential values
without displaying them, as well as common API-key/private-key patterns.
This check is scoped to this commit and is not a historical secret audit.

## Final validation before commit (20 December 2026)

- Full backend regression: 281/281 passed across 31 test files, 466.01 s, exit 0.
- Backend typecheck (source and test projects): exit 0.
- npm run api:check: exit 0; generated routes/types match.
- Docker rebuild and slot 2 smoke: exit 0.
- Compiled production rejection and inbox CLI refusal: passed.
- Known-local-secret comparison and credential pattern scan: passed.
- Git diff whitespace check: passed.

Node emitted a deprecation warning for the isolated test runner's Windows shell invocation. The command arguments are hardcoded, not user-supplied. The suite completed successfully.
