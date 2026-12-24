# Stage 8C combined integration review

Candidate: `stage8c-combined-integration-review`. Base: `anish` at `6b2a5e0614e570e9a652f77c434251f0d144e476`. Main is not a target. No force push, rewriting, production deployment, operational database migration or actual provider transfer is part of this review.

## Included work

| Workstream | Reviewed tip |
| --- | --- |
| Stage 7E finance corrections (includes Stage 7 finance review) | 0228bab |
| Driver offer push/staging monitoring | d084edf |
| Launch safety | 712b122 |
| Production web bridge | 57097ac |
| Driver SDK upgrade | 1980595 |

Merge history: 732d23a (push), 4d99ace (bridge/launch safety), 82fbca8 (SDK). All five tips are ancestors. Original review branches are not rewritten. Conflicts in shared environment/server, migration and seller-order test files preserve both branches' behavior with the stricter race test retained.

## Integration-specific corrections

- Driver push-token registration takes the driver profile lock and refuses registration during open offboarding. OpenAPI documents the 409 response.
- Closing offboarding removes that driver's push registrations on every associated device session. Shared customer sessions are retained; authorization still checks driver state.
- Push-worker cleanup also removes registrations when the driver profile is absent or removed. A generic notification already dispatched or in flight cannot be recalled; offer eligibility remains authoritative.
- New end-to-end backend test covers two devices, a separate driver, a queued retry, blocked registration during offboarding, closure, cleanup and preserved customer sessions.
- Migration tests cover fresh install and upgrades from the existing anish schema, finance-only schema, and combined schema without index migration 41. Verify 68 public domain tables, all 36 migration files, preserved sessions and repeat application.
- Production bridge smoke tests cover separated admin/device cookies, wrong-cookie rejection and correct bearer forwarding for seller, payout, offboarding and push routes.

## Migration additions relative to anish

1. 20261220_000040_driver_offer_push.sql
2. 20261221_000033_seller_partial_hold.sql
3. 20261221_000034_structured_customer_claims.sql
4. 20261221_000035_manual_driver_payouts.sql
5. 20261221_000036_v1_financial_ledger.sql
6. 20261221_000037_driver_offboarding.sql
7. 20261221_000038_statement_cancel_commission_reversal.sql
8. 20261221_000039_recovery_financial_allocation.sql
9. 20261221_000041_device_session_refresh_hash_index.sql

Ordering follows the existing filename sorter; 40 sorts before 33. The existing migration files and all nine included migration files are unchanged from their reviewed source branches.

## Verification evidence

- Isolated local test database only; no live provider messages or payouts. Dependencies match the reviewed lockfiles.
- Combined focused suite: 23/23 passed, including migration upgrades, offboarding/push, authorization, DB resilience, index/session checks and OpenAPI.
- Backend, web and driver typechecks, generated OpenAPI check: passed.
- Production Next build: passed. Legacy-route refusal: 26 HTTP requests. Configured bridge: 41 smoke-test HTTP requests, using a synthetic loopback upstream.
- Expo SDK peer check, driver typecheck, plist and fingerprint checks, and Android JavaScript bundle export passed. Not a native APK/device test.
- Initial full backend regression: 347/349 passed; pool cleanup and seller statement preview timed out with competing builds. No assertion failures. A clean full rerun without competing builds was required and passed.
- Fresh audit: zero production-runtime vulnerability findings in web/backend/driver; full driver audit also zero. Full web audit flags critical cross-spawn and low minimatch in development dependencies. Full backend audit flags critical Vitest/Tinypool and moderate @vitest/mocker in development dependencies. These findings are new since earlier branch checks; no assumption of full audit clearance. The Vitest fix entails a major upgrade. Owner chose the faster approach on 2026-12-22: defer development-only remediation to a separate review task; merge only after full regression passes.
- Regression rerun: both previously timed-out suites passed (6/6, 58.68s) without competing builds or altered timeouts. Full rerun passed: 349/349 tests in 39/39 files, exit code 0, 874.80 seconds. Backend/web/driver typechecks and API sync also passed on the rerun.

## Remaining pilot gates

Actual native device GPS/push/Android verification; real integrated web/Fastify browser workflows with completed role UIs; Cashfree sandbox verification; separate claim-evidence encryption key management; CA and Avinay GST/refund/retry review; local staging backup and migration rehearsal for deployment; MSG91/DLT and hosting deferred by owner. Real payments and transfers remain disabled for integration tests. Negative driver balance closure is not an automated recovery/write-off path. A tiny team may defer mandatory two-finance-user approval, but verification and payment actions must remain individually auditable.

Do not treat this branch as production launch approval. Do not merge to main here.