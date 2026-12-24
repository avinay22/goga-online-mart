# Production web API bridge — review candidate

22 December 2026. Branch stage8c-production-bridge-review, based on stage8c-launch-safety-review (712b122). No frontend screens, finance services, backend auth rules, or database migrations are changed. This is not an approval to deploy.

## Architecture

Customer, seller and admin Next clients use the existing generated same-origin /api/nijomart client. Next's route handler validates the request against the generated verb/path/auth allowlist and sends only the appropriate browser cookie's bearer token to Fastify. Fastify remains authoritative for authentication, roles, ownership, business state and payments. Native driver app continues using Fastify directly; payment webhooks use the signed Fastify endpoint directly, not this bridge. The legacy direct Next routes remain production-denied.

## Runtime settings (server only)

Keep NIJOMART_WEB_BRIDGE_ENABLED=false (or unset) until the reviewed release and ingress are ready. For a future reviewed deployment, set exactly:

- NIJOMART_WEB_BRIDGE_ENABLED=true
- NIJOMART_WEB_ORIGIN=https://<actual-public-host> (exact canonical HTTPS origin, not a wildcard; no path, credentials or query).
- NIJOMART_API_ORIGIN=http://127.0.0.1:<actual-backend-port> if processes are on the same trusted host, or https://<trusted-private-backend-host> if separated. Only loopback HTTP or HTTPS allowed; never use the web origin as upstream. Do not add provider secrets to Next or NEXT_PUBLIC_*.

- NIJOMART_TRUSTED_IP_HEADER and NIJOMART_BRIDGE_IP_SECRET are required when enabling the production bridge. See [trusted visitor IP setup](BRIDGE_VISITOR_IP.md) for ingress requirements and matching Fastify secret.

The configuration is read at runtime; production requests with absent/invalid settings are denied. Local development remains loopback-only. Production cookies use __Secure-nm_device and __Secure-nm_admin, HttpOnly, Secure, SameSite=Strict, no Domain attribute, scoped to /api/nijomart; expiry comes from Fastify. Login assertions remove the bearer token from the JSON reply; only cookies hold it. Logout removes the corresponding cookie on authoritative revoke or 401. No new refresh endpoint is invented: when a session expires, the frontend must clear local private state and use the existing sign-in flow. Revisit refresh/session architecture only with backend review.

For non-GET, the request Origin must exactly equal the configured public origin; mismatched GET origins/cross-site Fetch Metadata are also rejected. Host must match the canonical host; only the explicitly selected, ingress-overwritten visitor IP header may be used to create a signed assertion. Incoming forwarded and signed assertion headers are never forwarded verbatim. Only generated methods/paths and known auth classes are accepted, never an open proxy. JSON request bodies and upstream responses are bounded; redirects rejected; errors generic on transport/upstream 5xx; no-store on all replies. Only explicit response retry/rate-limit headers and the order-create idempotency key are carried through; no arbitrary upstream cookies or user-supplied Authorization forwarded.

## Ingress and abuse-prevention deployment gates

- Terminate valid HTTPS at controlled ingress, preserve the canonical Host, reject wrong hosts, enforce request size/time limits, strip untrusted forwarded headers, and only expose necessary paths. Next's internal HTTP port must not be directly public. Apply per-client ingress limits to public catalogue and auth routes; use restrictive CORS and verify web/native/signed webhook routes independently.
- Fastify uses the authenticated session or a valid signed visitor IP (otherwise direct socket IP). The bridge must refuse requests without trusted ingress identity in production. Keep TRUST_PROXY=false, configure both server-only secrets, and prove ingress overwrites the selected header and denies direct access before the pilot. Apply edge limits without removing backend limits. See [trusted visitor IP setup](BRIDGE_VISITOR_IP.md).
- Review the combined generated route list after finance/push/frontend integration. Every added route must be deliberately classified; signed webhooks stay excluded. Validate 401/403/409/429/502 behavior in each UI before accepting real orders.
- Ensure real sender and payment launch guards remain active, no test/provider secrets in the web environment, no staging inbox in production, and confirmed backup, monitoring, rollback and HTTPS certificate validation. A browser behind actual TLS must demonstrate cookie security, cross-site rejection and real logout before any live traffic.
- Frontends may integrate against their existing local bridge now; their final screens and combined Stage 8C rehearsal remain pending. Production is off by default.

## Reproduce (isolated checkout, installed dependencies, no real .env files)

```powershell
npm run typecheck
npm run api:check
node scripts/staging/check-legacy-api-production.mjs
node scripts/staging/check-production-bridge.mjs
```

The first HTTP script builds and starts actual Next production on loopback, with no bridge enable flag, and verifies legacy routes and the modern bridge deny. The second uses that build, temporary Next servers, a synthetic loopback HTTP upstream, and a simulated canonical HTTPS Host/Origin. No live upstream, real credentials, real payments, database or UI interactions. It is not an actual TLS, native device or combined Fastify end-to-end test. Full integrated regression is deliberately deferred.

## Verified results (22 December 2026 IST)

- Web typecheck and generated API sync check passed. Actual Next 15.5.29 production build passed.
- 25 direct legacy handlers checked statically; 26/26 HTTP denials in the disabled production build (including modern bridge).
- 27/27 enabled/misconfigured production HTTP checks passed using a synthetic upstream: canonical host/origin policy, legacy payment webhook omission, route/method allowlist, unauthenticated and cross-site rejection, JSON/media and body limits, separate secure cookies, bearer header isolation, idempotency forwarding, rate-limit status, generic upstream failures and logout behavior. No live TLS ingress or real Fastify/provider/database tested by this script.
