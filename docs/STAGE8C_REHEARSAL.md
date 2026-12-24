# Stage 8C — pilot rehearsal and evidence register

Prepared 21 December 2026 (IST). Read-only planning/tooling branch; no application code, UI,
settlement rule, production configuration or schema changes. Do not merge review branches
without Anish's approval. This is not launch authorization.

## Baseline and evidence

| Scope | Revision | Verified result |
|---|---|---|
| Main development checkout | anish 6b2a5e0614e570e9a652f77c434251f0d144e476 | Clean; unchanged remote, no merge |
| Finance review | 11eccbcfeca1be4dc11559234fc9205233e17513 | 314/314 backend tests, types and API check previously passed; Claude independently reproduced 314/314 but financial review remains unfinished |
| Push review | d084edf6a0dfb07eb1a76470035c0a3fb2d25d7a | Prior push and monitoring checks; no merged-branch result |
| Local Docker staging | anish 6b2a5e0 build, 127.0.0.1:4400 | Updated from 26 to 27 migrations; migration 32 seller payment reference index confirmed, all checksums match. Backup restored to disposable DB; all 65 table counts and prior 26 migration records matched; temporary dump removed after checks passed. |
| Synthetic staging auth | same anish build | Unused slot 4: allowlist, OTP request/read-once/verification/replay refusal, email verification/replay refusal, password login/reset/old-password refusal passed. Four synthetic accounts, no real provider traffic. |
| Local staging operations | same run | Docker API and DB healthy, database not published, payment provider off, no provider credentials, mock overrides refused in production; health monitor passed. |

The baseline is **not the combined release**. It does not contain migrations 33–37 or 40.
Staging health is not proof of a real purchase, refund, bank receipt or native push delivery.
Retain the pinned branch hashes in all evidence. Recheck if any revision changes.

## Safe setup and automated rehearsals

1. Keep `anish`, `stage7-finance-review` and `stage5l-push-review` separate until independent review is complete.
2. Use a clean review worktree without real .env files and already-installed backend dev dependencies.
   The runner reads only TEST_DATABASE_URL from a separately supplied ignored local test env.
   It refuses non-loopback/non-test URLs, creates a random scratch namespace, blanks inherited
   provider credentials via a minimal environment, and refuses real env files in the test worktree.
   It does not touch Docker staging or the real development DB.
3. Run from this tooling branch (adjust paths only; no secrets in commands):
   ```powershell
   node scripts/staging/rehearse.mjs '<finance-review-worktree>' '<main-backend-.env>' core
   node scripts/staging/rehearse.mjs '<finance-review-worktree>' '<main-backend-.env>' finance
   node scripts/staging/rehearse.mjs '<push-review-worktree>' '<main-backend-.env>' push
   ```
   The core rehearsal is four authenticated roles and mock checkout; finance adds a real HTTP handler
   synthetic delivery-to-ledger/partial-hold/settlement and offboarding stale-offer scenario.
   Push uses synthetic Expo/provider and dispatch tests, not actual phone notification delivery.
4. After approved integration, create a new clean disposable worktree at the reviewed commit.
   Run the runner in full mode, backend typecheck, npm run api:check, web typecheck, and native
   driver typecheck if available. Do not infer combined compatibility from separate passing suites.
5. Back up the local synthetic Docker volume and verify a restore to a disposable database before
   deployment. Stop backend before migration; run the migration service then start the backend.
   Run the approved preflight and monitor scripts; ensure the ledger has all expected migrations
   and checksums, no foreign provider keys, no published DB port. Never use down -v to clean staging.
   Keep staging loopback-only. The existing Docker config disables payments; do not try to force
   checkout or enable demo payment bypass in production/staging. A separately approved sandbox
   test configuration is needed for Cashfree callbacks and real-device access.

## Stage 8C scenarios

Status meaning: **API** = automated synthetic backend evidence exists (rerun combined); **STG** =
local Docker synthetic rehearsal (not UI); **PENDING** = requires further integration, device or
provider evidence. No individual row is an entire end-to-end launch pass.

| ID | Scenario / expected result | Owner(s) | Current basis |
|---|---|---|---|
| C01 | Synthetic registration/OTP/login, expired/replayed code, attempt/rate limits, registration-neutral response; cannot read inbox in production | Anish, Bishnu | STG/API |
| C02 | Customer catalogue: closed/unapproved shops, unavailable inventory, cross-account data denied | Bishnu, Avinay | API; client pending |
| C03 | Multi-shop checkout: quote, actual service fee/commission, stale price and stock rejection, same idempotency key not double-charged | Bishnu, Anish | API; client/sandbox pending |
| C04 | Scheduled/on-demand: correct slot/arrival deadlines; hot food single shop, no scheduling; oversize requires review | All | API; client pending |
| C05 | Seller accepts, prep estimate, ready; owner versus staff access and no cross-shop access | Avinay | API; client pending |
| C06 | Seller partial rejection: only affected item refunded, remaining seller continues; last failure outstanding balance reconciles | Avinay, Anish | API; sandbox pending |
| C07 | Gateway failed/lost/duplicate callbacks: signed event, no phantom capture/double refund; unknown state reconciles | Anish | API fixtures; actual Cashfree sandbox pending |
| C08 | Driver approval, verified email and docs; suspended/unauthorized/stale location excluded | Anish | API; real device pending |
| C09 | Two-minute nearest offer then two-minute open round, escalation; concurrent acceptance one winner | Anish | API; native push pending |
| C10 | Native push token registration, foreground/background alert, disabled/invalid token and provider retry fail closed; offer expires, no stale acceptance | Anish | Separate push tests; native phone pending |
| C11 | Shop arrival wait, pickup ready only; problem report/verified emergency release, no orphaned collected goods | Anish, Avinay | API; client pending |
| C12 | Delivery OTP handover, wrong/expired/replayed code rejected; duplicate handover cannot credit twice | Anish, Bishnu | API; real device pending |
| C13 | Customer unavailable/refusal, audited closure, goods return/reconciliation, perishables not eligible for retry; one allowed non-perishable paid retry | All | API; operational rehearsal pending |
| C14 | Genuine missing/damaged perishable claim can be reviewed; claim scope, evidence, admin approval, responsible-party funding | Finance lead, Anish | Finance API; client pending |
| C15 | ₹1,000 eligible seller net with ₹200 open dispute: ₹800 billable and ₹200 held; subsequent release/deduction once | Finance lead, Avinay | Finance API; combined pending |
| C16 | Seller IST cutoff +2h claims, bill preview matches generation and overdue flag; verified payment reference unique | Finance lead, Avinay | Finance API; bank process pending |
| C17 | Driver earns once, ordinary ₹800 threshold, verified destination, no duplicate transfer; failed/retry/bank reference audit | Finance lead, Anish | Finance API; real transfer deliberately disabled |
| C18 | Offboarding request: no new jobs, existing delivery finishes; ops/finance approval, final below ₹800, profile closure preserves history | Anish, Finance lead | Finance API; suspended destination path pending |
| C19 | Offboarding plus queued push: stale offers cannot be accepted or notified as fresh after withdrawal from dispatch | Anish | PENDING combined integration check |
| C20 | Finance ledger balance and traceability: capture/refund/hold/commission/tax/driver/seller liability and confirmed payout; no internal report claims bank proof | Finance lead, Anish | Finance API; GST/accounting and external reconciliation pending |
| C21 | Admin role isolation, fresh verification for sensitive writes, audit and masking; unauthorized user denied | All | API; client pending |
| C22 | Network disconnect/resume, repeated click, expired session, GPS stale, retry, server outage recovery | All | API/test fixtures; native/client rehearsal pending |
| C23 | Capacity, race and preview: single trip, preview at most two scheduled (live batching off), heavy load blocked, no hot-food grouping | Anish | API; combined regression pending |
| C24 | Restore backup, cold start, migration replay and rollback plan with populated synthetic data, monitoring and failure recovery | Anish | STG infrastructure; populated rehearsal pending |
| C25 | Finance/compliance acceptance: signed-off GST and invoice matrix, provider fees, settlement model, required registrations and licences | Finance lead + Avinay | PENDING; no live commercial launch before professional/founder approval |

For each run record: ID, commit, environment, time IST, actor role, synthetic order ID,
expected versus actual, HTTP/result state, financial amounts in paise, pass/fail/blocker,
evidence (no OTP/password/token/personal details), owner, rerun date. One failure must not
be erased by changing test expectations. Do not expose customer identity, banking details or logs
to the team. Report security or money defects as release blockers.

## Manual rehearsal when combined build is approved

- Anish: run backend, staging preflight, admin and driver; Bishnu: customer browser; Avinay: seller browser.
  On laptop-only staging use separate browser profiles/sessions on the same laptop or separate local
  isolated fixtures. Do not open port 4400 to the internet or promise remote access. No paid hosting.
- Create synthetic customer, two different shop owners/staff and drivers, and separate operations/finance
  roles, then execute a success order, partial rejection, failed-delivery loop and approved-claim flow.
  Use synthetic catalogues and non-real addresses/accounts; record inventory before/after.
- Native Android: existing phone storage blocker remains. Use an eligible device with enough storage;
  explicitly approve any Expo setup and secure LAN/development access separately. Test real GPS,
  background/online/offline transitions, push receipt and reconnection. Browser testing is not proof.
- Cashfree sandbox: separate setup, approved credentials in ignored local config, exact sandbox merchant
  order/refund/callback evidence, reconcile gateway and ledger. No real money or payments.
- Finance lead + Avinay: review financial examples, sign off policy and compliance questions with an
  appropriate professional; no tax configuration or commercial rules changed by this runbook.

## Release gates and stop conditions

1. Claude's financial review complete; policy discrepancies resolved (including suspended-driver payout
   destination verification). Combine approved work only after Anish approves.
2. Review overlapping files: app/server/env config, launch guards, migration inventory, OpenAPI and generated
   clients, seller-orders tests. Verify the combined inventory of 33–37 and 40 without renumbering existing
   migrations; ensure queued push eligibility respects offboarding.
3. Combined full suite and API/types passing on exact release candidate, successful staging backup and
   migration validation, correct synthetic multi-role rehearsal with documented evidence.
4. Real-device and sandbox tests, data isolation and provider configuration, finance/compliance and
   operational approvals. MSG91/DLT, hosting and rewards remain deferred; no weakening production guards.
5. Only then progress into Stage 8D–8F pilot readiness. Do not accept real customers, real funds or purchases
   without separate approval. If any gate fails, stop release, assign a fix and rerun relevant evidence.

## Pre-integration execution record (21 December 2026)

| Scope | Evidence | Result |
|---|---|---|
| Local staging on anish 6b2a5e0 | Migration 32 applied; exact migration checksum inventory 27/27; health/preflight/monitor passed; temporary dump restored to a disposable database and all 65 public table row counts plus old migration inventory matched | PASS |
| Local staging auth smoke | New disposable slot 4: allowlist refusal, one-time OTP/email inbox reads, verification and replay refusal, identity, driver registration, password login/reset, old password refusal | PASS |
| Core on finance 11eccbc | Four distinct authenticated role accounts complete one delivery; 1 selected test | 1/1 PASS |
| Finance on finance 11eccbc | Claim hold, statement, driver settlement, stale offer acceptance while offboarding; 2 selected tests | 2/2 PASS |
| Push on push d084edf | Fake provider, delivery worker and Expo adapter tests (including retries, token rotation and lease recovery) | 18/18 PASS |
| Runner safety | Syntax check; remote URL and local non-test database name refused before any test connection | PASS |

The temporary backup and its disposable restore database were removed after verification; no durable new backup is claimed. Staging contains synthetic fixtures only (including slot 4). Rehearsals ran on separate clean review checkouts and distinct scratch namespaces with provider credentials withheld. These 21 selected tests are not a combined full regression or a release approval. All combined-branch, real-device and sandbox checks remain pending.
