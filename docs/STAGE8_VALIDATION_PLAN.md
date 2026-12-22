# Stage 8B–8C shared staging review plan (no deployment authorization)

This runbook is a proposal, not a launch approval. The private local Docker
baseline in `docs/STAGING.md` stays unchanged until the financial and messaging
streams are reviewed and the owner chooses a hosting approach. Do not reuse
production data or secrets, expose a mock inbox to the internet, or weaken
production launch guards.

## Entry gates

- User and Claude review Stage 8A (Brevo/MSG91/synthetic authentication guards)
  and Stage 7 finance. Resolve migrations/API generation on a single reviewed
  branch, re-run the full suite, typecheck, API check and migration/restore test.
- Decide between dedicated private cloud staging and continuing laptop-only
  rehearsal. No purchase or public DNS/ingress is authorized here.
- Cashfree sandbox belongs to Claude's stream; provider sandbox use is never
  a justification to run with production mock-sender overrides. The current
  local staging mode enforces loopback origins, exact isolated DB and no real
  credentials. A shared runtime design must be separately reviewed before
  any remote staging, even on private networking.
- Keep MSG91 deferred while DLT is incomplete. Use synthetic authentication
  only inside the approved, isolated test environment. Brevo sender lab test
  succeeded; real account verification through a proper HTTPS domain is pending.
- Driver Expo push provider stays OFF until native permission, credentials and
  controlled real-device tests are approved. See `docs/DRIVER_PUSH.md`.

## Deployment sequence, after approval

1. Select one nonproduction host; use reviewed pinned Node and PostgreSQL
   image digests, a dedicated database/volume and a single backend replica.
   Separate the deployment identity and secrets from developer credentials.
2. Restrict host administration and application access to Anish, Avinay and
   Bishnu via authenticated private access, with least privilege and revocable
   access. Do not expose PostgreSQL or staging inbox/CLI to the public network.
   Keep TLS/HTTPS, origin allowlist, correct proxy trust, and no wildcard CORS
   with credentialed requests. The local mock configuration is not public-ready.
3. Supply secrets from restricted host secret storage, not tracked env files.
   Use dedicated synthetic user/driver/shop fixtures and no real orders/PII.
   Confirm environment guards, non-root runtime, health endpoint and network
   isolation before opening any shared access.
4. Create a protected backup before migration, apply the versioned migration
   job once, start the app, run health and API smoke, then record commit/image
   digest and migration ledger. Never start a newer app on an older schema.
5. For rollback: stop the newer app; decide whether schema is backward
   compatible; restore a tested encrypted backup into a fresh DB if required,
   verify and switch explicitly. Never delete the staging data volume during a
   rollback rehearsal. No destructive migration recovery without owner review.

## E2E acceptance matrix (Stage 8C)

All scenarios use synthetic accounts in the approved test environment; failed
or unavailable integrations are explicit blockers, not silently replaced in
production. Existing API integration tests are evidence, not a replacement for
a shared client/device workflow.

| Flow | Acceptance evidence | Owner/dependency |
|---|---|---|
| Customer signup + session | OTP expiry, attempt/resend limit, registered/unknown responses, logout, invalid token | ChatGPT/Stage 8A; native/web UX later |
| Driver registration | Phone proof, password, email verification, approval/document checks, signed-in device | ChatGPT; no auth-policy redesign yet |
| Customer catalogue/cart/quote | Open shops only, weight, pricing, availability, stale quote rejection | Bishnu + backend |
| Checkout | Sandbox capture, idempotency, signed callback, timeout/retry, no live money | Claude/Cashfree sandbox |
| Seller order | New order visibility, accept/reject/prep time/ready, staff/role access, per-shop failed order | Avinay + backend |
| Dispatch | Three nearest, 2-minute exclusive + 2-minute open, one acceptance winner, admin escalation, stale/offline GPS refusal | ChatGPT; real current GPS/device needed |
| Driver push | Registration, foreground/background, token rotation, expired offer, unavailable provider fallback, receipt semantics | ChatGPT backend + native app/client setup |
| Pickup/arrival/dropoff | Correct permissions, stale location rejected, in-app delivery OTP single-use and expiry; no SMS delivery OTP | ChatGPT + driver testing |
| Exceptions | Driver problem, emergency release, shop wait, unavailable customer, perishable/nonperishable recovery; preserve audited rules | ChatGPT + Claude money impact |
| Settlement/payment | Seller schedule, dispute-only hold, bill/reference uniqueness, verified destination, no duplicate payout/refund, audit | Claude |
| Cross-role security | Other user's order, other seller's stock, wrong driver offer and wrong admin role all denied | ChatGPT + team |
| Resilience | Restart, DB unavailable/recovery, repeated requests, concurrent drivers and scheduler, no real provider calls in synthetic mode | ChatGPT + Claude for financial retries |

Record expected/actual responses, sanitized IDs, environment commit, device
type, time and repro steps for each failure. Run against the reviewed merged
branch. No pilot launch until all mandatory cases are signed off.

## Proposed monitoring and recovery checklist

Keep health checks private where practical and never put raw tokens, OTPs,
addresses, phone numbers, payment payloads or provider keys in logs.
- Health: API + DB, check every minute; investigate consecutive failures.
- Resource usage: disk, CPU, memory, DB connections, container restart count,
  migration job exit code and background job errors.
- Application: request latency/error rate by route, dispatch backlog and
  oldest unhandled offer, stale GPS rates, failed auth/rate limits as aggregate
  counts, provider errors. Push: queue counts by state, due work age,
  expired/failed/unknown receipt rates and invalid-device cleanup. Receipts
  are provider handoff, not handset delivery. Finance alert thresholds are
  agreed with Claude; no automated financial intervention.
- Backup: encrypted database backups outside the host, restricted access,
  proposed daily with 7 daily and 4 weekly copies (review budget/storage).
  Test restoration into an isolated DB before deployment, then periodically.
  Monitor both backup age and restoration result, not just job success.
- Incident response: stop provider sends if misconfigured; preserve audit
  evidence and revoke affected credentials. Isolate external ingress on
  suspected exposure, notify owner and restore only reviewed state. Conduct
  one shutdown/recovery rehearsal before team access.

## Repeatable read-only local preflight

Run `& .\scripts\staging\preflight.ps1` from the repository root with the
existing ignored `.env.staging` and running local staging. It returns nonzero
on unsafe binding, unhealthy service, bad runtime guards, or migration drift.
It does not attempt to fix anything and prints only check results and
migration filenames. It is a preflight, not proof of the deployed image
revision or a replacement for backup/review approval.

Rehearsal against Anish's existing primary checkout at `45eaffe`: health,
loopback port, private DB, non-root runtime, production refusal and no external
keys all passed. The script correctly returned nonzero because the staging
ledger still had 26 of the 27 migrations, missing
`20261219_000032_seller_payment_reference.sql`. No deployment or migration was
attempted.

The actual private server, TLS/access credentials, alerting destination,
retention/storage budget, provider sandbox configuration, native-device and
cross-role UI tests remain pending. This plan deliberately makes no changes
to existing UI, payment or settlement logic.

## Laptop-only monitoring rehearsal (20 December 2026)

Owner decision: keep this stage on the laptop with a ₹0 hosting budget. Do not
open remote access, purchase a VPS, activate real providers or deploy the
unreviewed integration branch. Shared staging is deferred, not complete.

After starting the existing private local staging stack, run from the repository
root:

```powershell
node scripts/staging/monitor.mjs
````

This one-shot check confirms the expected Compose project/service IDs, loopback
API binding, unpublished DB, successful migration job, health endpoint and
container health, and reports aggregate resource usage and restart counts. No
raw container logs, env values, customer records, inbox messages or secrets are
printed. A nonzero exit indicates a health, query or resource-threshold failure;
inspect the local Docker state before taking any action. The provisional snapshot
thresholds are memory 95%, DB volume 90% and DB client connections 90%. CPU and
restart counts are informational: a single snapshot cannot establish a trend.
For full migration-inventory checks, run preflight.ps1 separately; the monitor
does not compare migration checksums or verify the app revision.

Validated against the existing laptop-only stack: API + database health,
loopback/private bindings, successful migration job, zero backend and DB restart
counts, and all resource thresholds passed. No deployment, migration, real
provider call or service restart was made. The review branch can run the monitor
against the primary checkout via its path argument. The local monitoring snapshot
is not scheduled, does not send alerts, and is not a substitute for production
monitoring. Retained encrypted off-host backups, tested recovery of representative
populated data, alerting and shared/private access remain deployment gates. The
existing disposable backup-restore rehearsal is retained for local testing.
