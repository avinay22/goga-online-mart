# Stage 8C launch safety review — migration 41, legacy web isolation and dependency remediation

21 December 2026 (IST). Local review branch stage8c-launch-safety-review is based on stage8c-hardening-review 7720cba, not the finance or push review branches. The remote anish revision was 6b2a5e0, finance 11eccbc and push d084edf at the start. Remote main has newer team commits; no merges, pushes or application of local review migrations to the shared staging DB are authorized by this change.

## Session lookup index

New migration: `20261221_000041_device_session_refresh_hash_index.sql`.

- Table: `public.device_sessions`; nonunique B-tree index `device_sessions_refresh_hash_idx` on `refresh_hash`.
- No changes to rows, constraints, session generation, authorization, expiry, or revocation. Only query plan/storage changes.
- Fetched remote refs and checked migration filenames. Finance reserves 33–37, push 40; 41 was unoccupied at check time. Recheck inventory on integration and do not change existing migration files/checksums.
- PostgreSQL migration runner applies it transactionally. Use a reviewed maintenance window with a backup because ordinary CREATE INDEX can block writes to the table. It is intentionally not CREATE INDEX CONCURRENTLY inside the existing transaction runner.
- Focused scratch run: 10/10 tests passed. Migration suite checks the 28-file inventory, fresh schema, repeated migration application, and an upgrade from a database with existing session rows. Session row contents identical before/after; migration 41 alone applied on upgrade. Hardening test seeded 5,001 device sessions and PostgreSQL used the migrated index (single lookup 0.045 ms). Previous audit's separate candidate comparison was 0.645 ms scan versus 0.057 ms indexed. These measurements are synthetic and not a production performance guarantee.

## Legacy API guard

Every direct legacy Next API handler (25 handlers across 13 route files) starts with the same guard before performing request parsing, legacy authentication, DB access, mock behavior, order/payment operation or webhook verification. The helper returns generic HTTP 404 and Cache-Control private,no-store unless NODE_ENV is explicitly development. This is route-level protection, not a middleware-only check.

It affects the old phone login, seller auth/dashboard/inventory/orders/products, administration onboarding, legacy catalogue, orders, timeout endpoint, payment verification and Razorpay webhook. No legacy business logic, user-facing screen or settlement code changed. The reviewed Fastify backend is unchanged. The modern Next bridge is independently local-development-only. **The production web app is not yet functional against live Fastify**; the guard intentionally fails closed until the team implements and reviews the production bridge/client integration.

Run from repo root (requires installed backend dev dependencies):

```powershell
node --import ./backend/node_modules/tsx/dist/loader.mjs scripts/staging/check-legacy-api-guard.mjs
node scripts/staging/check-legacy-api-production.mjs
```

First checks helper behavior (development permitted; production/test/unset rejected) and verifies guard is first statement in every discovered direct legacy handler. Second builds an isolated Next production server with no real env files/provider secrets, binds only 127.0.0.1 on a temporary port, checks every legacy HTTP method and the modern development-only bridge, then shuts down. Do not point the check at a shared or live server.

## Dependency approach

Do not use npm audit fix --force. npm overrides are scoped to explicitly selected packages. See npm package.json overrides docs and Expo SDK compatibility guidance. Existing SDK 54 and RN 0.81.5 remain pinned; no screens or application behavior changed. Web package.json/lockfile candidate specifically updates Next's old nested PostCSS (from 8.4.31 to 8.5.33) without changing Next 15.5.29. Targeted npm update also updated top-level dev PostCSS within existing major. Driver candidate tests a same-minor Metro 0.83.3 → 0.83.8 family, which removes old image-size, and PostCSS 8.5.33. A trial scoped tar 8.0.2 override produced a zero-high audit but failed the actual streaming extraction API used by SDK 54's Expo CLI (TypeError: extract needs input or file). That incompatible override and proposed Node >=22 requirement were removed; no forced major or SDK downgrade. Keep SDK-compatible tar for now, with the remaining high-severity tooling advisory as a release blocker requiring coordinated SDK/CLI migration and real-device verification. The retained candidate must pass lock/audit, typecheck, Expo compatibility and JS export checks; do not treat a successful bundle as native device or release verification. SDK-pinned transitive findings that cannot be safely resolved remain a review gate.

## Integration gates

- Review with Claude and team; reconcile team main, finance, push, hardening, and launch-safety changes. Regenerate OpenAPI and verify full combined migration inventory/typechecks/tests.
- Apply the reviewed schema update on synthetic staging only after approval; preserve the existing migration checksum ledger and backup first.
- Before public deployment replace the legacy API/client integration and test a restricted production ingress, session protections and real providers; safe local development is not proof of a safe live release.
- Native driver smoke test, real GPS, Expo notifications, actual Cashfree sandbox and compliance signoff remain to be done.

## Final validation results (isolated laptop worktree)

- Full backend suite: 294/294 tests, 33/33 test files passed. Backend typecheck and API sync check passed.
- Focused migration and hardening checks: 10/10. Migrated session index used by PostgreSQL on synthetic data.
- Legacy handler static checks: 25/25. Real Next production build succeeded; 26/26 HTTP requests (including modern development-only bridge) returned generic 404 with no-store. Web typecheck passed.
- Fresh npm audit --omit=dev counts (package findings): backend 0; web 2 -> 0; driver 22 -> 19 (19 moderate and 3 high -> 18 moderate and 1 high; no critical). The remaining high is the Expo toolchain tar dependency. It is not waived; SDK/toolchain review and compatible upgrade remain release gates.
- Driver typecheck passed. Actual Metro/PostCSS installed versions checked; removed image-size confirmed. Compatible tar file and streamed extraction smoke passed. Expo install --check reported dependencies up to date in offline mode (Expo warns that offline validation is unreliable). Android JS export passed: 583 modules bundled, 1.8 MB Hermes bundle. Not a physical-device or native build test; online dependency compatibility and native verification remain pending.
- No actual staging DB changes, UI edits, settlement changes, real payment/provider traffic, or new subscriptions. This branch is local only pending team review.
