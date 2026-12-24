# Stage 8C pre-integration hardening report

21 December 2026 (IST). Isolated local branch stage8c-hardening-review extends stage8c-rehearsal-review (328d827), itself based on anish 6b2a5e0. Finance and push reviews are separate; none of this approves or merges them. No real payment, messaging, user data, hosting or UI screen changes.

## Findings and implemented changes

| ID | Finding / disposition |
|---|---|
| H01 | Some sensitive API responses (including session/auth and commerce responses) had no explicit no-store directive on all paths. Add a default Fastify onSend Cache-Control: no-store hook that also covers error responses. Catalogue already used no-store. This is not an authentication substitute. |
| H02 | Seller bills OpenAPI access text did not start with the device-session marker required by security(). As a result the generated web bridge selected an admin cookie on three owner-scoped seller bill endpoints. Correct contract access label and regenerate web route metadata. No seller bill route/service, cutoff, money logic or schema changed. Regenerate on final combined branch. |
| H03 | Auth resolves device_sessions by refresh_hash, but no dedicated index on that column exists in current migrations. Tested a disposable candidate index; request a reviewed nonunique index migration using next unreserved number on the integrated branch. No migration added here; no production data examined. |
| H04 | Legacy Next.js APIs coexist with Fastify. The old phone-login path creates a legacy session without OTP verification and can assign environment-listed super-admin roles when legacy Supabase is configured. Old admin onboarding bypasses admin check in mock mode; old payment/timeout routes do not implement the reviewed payment/dispatch contract. The new web API bridge itself is development/loopback-only. This is a **public-launch blocker**, not evidence of compromise or a current exposed endpoint. Isolate/remove legacy web endpoints before production; replace with reviewed Fastify integration. No live exploit attempted. |
| H05 | General rate-limit buckets are process-local and reset when the process restarts; TRUST_PROXY=true trusts forwarded headers. Continue pilot with one replica and trusted ingress only; distributed rate limiting/proxy restrictions required for multi-replica or public deployment. Auth expiry/revocation persists in PostgreSQL; OTP/security policies are distinct. |
| H06 | Production lockfile advisory scan flagged web and native driver dependencies (see below). Review with frontend owners; no forced major upgrades. These counts are package findings, not confirmed exploitable vulnerabilities in NijoMart. |
| H07 | No retained encrypted production/shared backup, remote monitoring or hosting. Local backups are rehearsal only; manual health check does not equal continuous alerting. |

## Independently verified evidence (synthetic only)

- On baseline staging (anish 6b2a5e0), preflight passed: 27/27 migration ledger, health, non-root container, synthetic-only runtime, loopback and unpublished DB. Restarted only backend after verifying 0 orders/shops/payouts and 4 synthetic users. Health returned after 1.9 s; counts unchanged and DB left running. Staging is not the hardening branch.
- First new suite run exposed H02 (three seller bill operations incorrectly marked admin-bearer). After correction, all 6 new tests passed:
  - 140 documented bearer-protected operations rejected anonymous calls with HTTP 401 and no-store. This covers documented Fastify paths; it does not validate all ownership semantics, signed gateway callbacks, or old web API routes.
  - 59 documented admin-bearer operations rejected an ordinary device session with HTTP 403.
  - App recreation and fresh pool preserved active vs revoked sessions. Closing only the expendable app pool gave health HTTP 503 with generic response; fresh app recovered HTTP 200. No actual network/phone outage simulated by this test.
  - Three owner-statement APIs report DeviceBearer metadata.
  - 5,001 synthetic device session rows: PostgreSQL session-hash lookup switched Seq Scan (0.645 ms) to Index Scan (0.057 ms) in a single measurement after scratch-only candidate index.
  - Bounded in-process benchmark: 100 requests, concurrency 10, mixed /auth/me and /catalogue/categories, real PostgreSQL, warm settings, all 100 HTTP 200, identities correct. p50 12.1 ms, p95 29.6 ms, max 33.8 ms, ~550 requests/s on this laptop. **Not** an HTTP/network benchmark, sustained load, high-cardinality catalogue or production capacity prediction. The full suite rerun may produce different timings.
- Backend source+test typecheck and npm run api:check passed after regenerating metadata. Full regression separately running; do not approve or merge until result recorded.
- The baseline already contains scenarios for competing driver acceptance, concurrent release/pickup, duplicate payment webhooks, retry after gateway failure, dispatch failure rollback, ownership, OTP attempts/rate limits and restart/idle DB recovery. Full backend regression should run all, not only selected cases.

## Dependency advisory inventory (read-only npm audit --omit=dev against npm registry)

| Scope | Moderate | High | Critical | Result |
|---|---:|---:|---:|---|
| backend | 0 | 0 | 0 | No reported production package findings at check time |
| web | 1 | 1 | 0 | next 15.5.29 pulls postcss 8.4.31 |
| driver-app | 19 | 3 | 0 | Expo 54.0.38, React Native 0.81.5 and transitive chains; high findings image-size, postcss, tar |

Web lockfile has top-level postcss 8.5.33 but nested next/node_modules/postcss 8.4.31. Registry output links GHSA-qx2v-qp2m-jg93, GHSA-6g55-p6wh-862q, GHSA-fxqj-rqcc-2cmp and GHSA-r28c-9q8g-f849. npm audit proposes next 16.5.3 (major version); do not run npm audit fix --force. First evaluate an officially supported patched Next version or compatible scoped override with dependency owners, then re-audit, build, typecheck and smoke-test all affected UI/API flows. Driver owners must review Expo/React Native supported combinations, update native build tooling in a separate branch, re-audit and exercise a real device. No package versions changed.

## Repository secret checks

Tracked dotenv filenames reviewed: .env.example and backend/.env.example only. High-confidence pattern scan (GitHub token, AWS access ID, Google API key, live Stripe-like key, Brevo-like key, PEM private key) returned no tracked match; only names/paths were inspected and no values printed. Selected real dotenv filenames did not appear in reachable local named branch history by path search. This is a limited pattern/path check, not a professional exhaustive secret scan or a guarantee no secret has ever been committed. Keep .env and .env.staging ignored; before production use independently generated credentials and review provider console access.

## Action list / release gates

1. Claude + Anish approve finance and push branches; integrate only approved patches. Review H01/H02 overlap in app/operations and regenerate API metadata. Rerun all tests on combined exact revision.
2. Discuss and approve candidate auth index in integrated migration inventory; validate before/after with representative volume, backups and schema checksum.
3. Freeze public deployment until legacy auth/checkout/admin paths are disabled and all clients use reviewed strict Fastify APIs. Establish production ingress/TLS and staging isolation. No reliance on middleware alone for session authorization.
4. Resolve or formally assess dependency advisories with frontend team, and add repeatable advisory/policy checks to release process. Test supported client versions.
5. Execute actual Stage 8C four-role scenario register with representative data and bounded load; real phone GPS, disconnect/reconnect, native notifications and Cashfree sandbox remain required. Test real HTTPS/network ingress with safe synthetic fixtures. Do not make live charges.
6. Follow docs/PILOT_OPERATIONS_RUNBOOK.md, confirm staffing and pilot scope, and obtain qualified compliance review for GST/accounting, business registration and provider activation before launch.

## Additional localhost HTTP evidence

On unchanged anish staging, 20 successful loopback HTTP GET requests in groups of four (health and catalogue categories), p50 39.6 ms / p95 140.1 ms / max 192.3 ms. A pre-aborted client request failed locally as expected; an immediate independent health retry succeeded. This was read-only with synthetic data. It did not simulate a physical network outage or an interrupted in-flight checkout; real-device/retry tests remain pending.

## Final local hardening regression and tooling evidence

- Full backend suite on the hardening working tree: 293/293 tests, 33/33 files, exit 0, 627.84 seconds. Includes the 6 new checks and all 287 prior baseline tests. Backend source/test typecheck, root web typecheck and npm run api:check exit 0. This is not the finance+push+hardening combined release.
- scripts/staging/check-secret-footprint.mjs provides a repeatable, read-only limited footprint check; syntax and actual execution passed on anish, stage7-finance-review and stage5l-push-review (no matching tracked secret names/patterns, selected env filenames in reachable local history or missing ignore rules). It scans Git's index, not ignored local configuration, and outputs paths only.
- Legacy production API isolation is a separate user/team decision. No production guard or changes to legacy UI/business logic, package dependencies, payout rules, migrations or live settings have been made in this patch. Do not expose a production web API until the blocker is resolved.
