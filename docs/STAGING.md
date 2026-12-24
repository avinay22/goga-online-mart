# Stage 8B — private staging baseline

This is a local-only infrastructure rehearsal, not a launch configuration. The
API binds to host loopback port 4400; PostgreSQL has no published port. No real
customer data, provider keys, payments or payouts are permitted. The explicit
LOCAL_STAGING_AUTH guard enables a synthetic-only inbox; it never sends real
messages. Keep one backend replica.

## Local rehearsal

Install/start Docker Desktop with Linux containers. If the initial build reports
a registry timeout, check connectivity and retry the same Compose command.
Do not disable certificate checks or use an unverified registry. Create an ignored
`.env.staging` file with independently generated random hex values (32 bytes
each) for STAGING_DB_PASSWORD, STAGING_OTP_PEPPER, STAGING_AUTH_TOKEN_PEPPER
and STAGING_ADMIN_TOTP_KEY. Hex avoids URL encoding issues. Do not reuse local
or production secrets. Optional STAGING_CORS_ORIGIN and STAGING_APP_BASE_URL
default to http://localhost:3000.

Run from repository root:

```sh
docker compose --env-file .env.staging -f compose.staging.yml config --quiet
docker compose --env-file .env.staging -f compose.staging.yml up --build -d
docker compose --env-file .env.staging -f compose.staging.yml ps -a
curl http://127.0.0.1:4400/health
```

Check migration exit status and backend health. On updates, stop the backend
before running migrations; take a backup first. Do not run concurrent deploys.
Use `down` to stop without deleting the volume; never use `down -v` on shared data.

## Backup rehearsal

Use the following commands with the same compose file and env-file flags.
Create the dump inside the database container to avoid binary corruption from
Windows shell redirection:

```sh
docker compose --env-file .env.staging -f compose.staging.yml exec -T db pg_dump -U nijomart -Fc -f /tmp/staging.dump nijomart_staging
 # Copy the dump only to an encrypted backup directory outside this repository.
 # Remove the temporary container copy after verifying the protected backup.
```

Store dumps outside Git in encrypted storage. Restore only into a new disposable
database first, using pg_restore --exit-on-error; compare row counts and run
health and application checks. Never overwrite the shared database as a test.

For a repeatable local Windows rehearsal, run from the repository root:
```powershell
& .\scripts\staging\backup-rehearsal.ps1
```
This stops only the staging backend, restores a temporary dump into a randomly
named database, compares every public table row count and migration checksum,
cleans up its temporary database and dump, and restarts staging. The rehearsal
does not retain a backup. Use a separate encrypted backup with retention for
shared staging.

## Before remote staging

Require reviewed Stream A and B code, private network access, HTTPS, restricted
CORS, firewall, secret storage, tested backup restoration, monitoring and a
verified shutdown procedure. Cashfree sandbox requires separate environment
design because production mode rejects it. Do not weaken that guard. No hosting
purchase or remote deployment is authorized by this baseline.

## Verified local rehearsal (20 December 2026)

Tested backend revision: `d2d53ea2dcfbd1aa373886d276f39ed4bf416088`.
Docker Engine 29.9.2, Compose 5.6.1, PostgreSQL 16.16, Node 22 image.
The staging database was empty of users and orders.

| Check | Result |
| --- | --- |
| Build and Compose configuration | Passed |
| Fresh migrations | 26 applied, 0 skipped |
| Repeat migration | 0 applied, 26 skipped |
| API health | HTTP 200, status ok, db ok |
| Unauthenticated driver, seller and admin endpoints | HTTP 401 |
| Production API docs | HTTP 404 |
| CORS | Allowed origin matched; unapproved origin did not match the returned allow-origin header |
| Network isolation | API bound to 127.0.0.1:4400; no host database port |
| Runtime isolation | Non-root UID 1000, no host environment files or backend source tree in runtime image |
| Payment configuration | Off; original production-mode mock messaging rehearsal (superseded by distinct staging mode below) |
| Backup and restoration | All 65 public table counts and 26 migration records matched; scratch databases removed |
| Graceful idle shutdown and restart | Exit code 0; health recovered |
| Database outage and recovery | HTTP 503 during outage; HTTP 200 after restart |

The base image download initially failed with Docker Hub connectivity errors;
the same official image digest was retrieved using the Google Cloud Docker Hub
cache. No registry security configuration was weakened.

The original infrastructure checks did not cover real SMS/email, authenticated client/device flows,
live provider callbacks, multi-replica job concurrency, or in-flight shutdown.
Before shared staging, pin reviewed image digests, use protected secret storage,
limit and monitor logs, schedule encrypted backups with retention and test
restore against a representative populated database. Separate approved sandbox
integration and remote HTTPS/private-access configuration are still required.

### Stop or resume local staging (no data loss)

```powershell
docker compose --env-file .env.staging -f compose.staging.yml stop
docker compose --env-file .env.staging -f compose.staging.yml up -d
```

Use `up --build -d` for a fresh build after a reviewed code update and backup.
Do not delete the staging volume.

## Synthetic authentication rehearsal (20 December 2026)

This local-only configuration requires NODE_ENV=staging, mock SMS and email,
explicit LOCAL_STAGING_AUTH and ALLOW_MOCK_MESSAGING, isolated staging database,
loopback app/CORS origins, payment off, and no external credentials. The
Docker backend inbox uses a private tmpfs owned by UID 1000, permissions 0700.
Production (NODE_ENV=production) rejects both override flags unconditionally,
even with the exact staging database and origins. The staging CLI and sender
factory also refuse production. Keep the Docker publishing rule loopback-only;
environment validation does not replace the host firewall or network isolation.
Only synthetic phone slots +919000000101 through +919000000109 and corresponding
driver1 through driver9 at nijomart.example.invalid are permitted. They are
not real delivery destinations. Values are not emitted in application logs
or HTTP responses. The Docker operator can read each latest message once;
inbox retrieval is limited to 5 minutes (OTP) or 15 minutes (email), and backend
token expiry and single-use checks still apply.

Run the repeatable API smoke test from the repository root using an unused slot:
```powershell
node scripts/staging/auth-smoke.mjs 2
```

It leaves one disposable synthetic driver in the staging database. Do not
reuse a slot unless you have cleaned up its test data through a reviewed
staging-only procedure. The smoke script never prints codes or passwords.
An authorized operator can retrieve a synthetic message directly with
`docker compose --env-file .env.staging -f compose.staging.yml exec -T backend node dist/db/staging-inbox-cli.js otp +919000000101`.
Never capture this command's output in logs or chat. Substitute verify_email
or reset_password and the corresponding synthetic email to retrieve a link.

Verified slot 1: health, recipient allowlist refusals, OTP request and
verification, OTP replay refusal, authenticated identity, driver registration,
email verification and replay refusal, login, password reset, old password
refusal and new password login all passed. The backend and database remained
healthy and the migration job exited upon completion. No real provider traffic
was sent. This verifies API authentication, not customer/driver UI or approval
flows. See docs/PROVIDER_SETUP.md for separately gated integration checks.

Full regression after messaging changes: 275 tests across 31 files passed on isolated local PostgreSQL scratch databases (401 seconds). Backend typecheck and API contract sync/check passed. Google demo-key standalone route test passed; staging did not load that key.

Rebuilt with distinct NODE_ENV=staging: slot 2 auth smoke passed. Production-mode env validation and CLI refused the exact staging configuration. Slot 1 and 2 disposable drivers remain; no external providers configured. See docs/STAGE8A_REVIEW.md for review scope and test inventory.

Final Stage 8A regression after strict production isolation, OTP replacement and registration-neutrality changes: 281/281 tests across 31 files passed (466.01 seconds). Final backend typecheck and API check passed.
