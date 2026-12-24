# Gogamukh pilot operations runbook (V1, draft for team review)

Prepared 21 December 2026. Scope: local synthetic rehearsal and future pilot procedures. This is not launch approval, a tax policy, or permission to send money. Follow the reviewed release policy, the existing audited workflows, and current provider/compliance requirements. If the implemented behavior disagrees with a proposed rule, stop and obtain Anish's decision.

## Ownership and escalation

| Area | Primary coordinator | Backup / reviewer |
|---|---|---|
| Incident command, backend, driver and admin | Anish | Designate an operations backup before pilot |
| Seller onboarding, seller follow-up and dashboard | Avinay | Anish |
| Customer application, order journey and customer communication | Bishnu | Anish |
| Accounting, tax, reconciliation and financial evidence | CA-preparing teammate | Avinay (coordinate together); qualified professional for final compliance |
| Money movement and release changes | Assigned authorised finance/admin roles | Anish review and approved procedure |

Before pilot, record real contact numbers and coverage hours in a private team channel, not Git. Do not make shared super-admin accounts. Keep role permissions and fresh-verification checks intact. No customer banking credentials, OTPs, addresses or identity documents in team chat.

## Incident priorities

- P0: possible data exposure, unauthorised money movement, unsafe delivery situation, widespread payment/order corruption. Stop the affected workflow, alert Anish immediately, preserve evidence and escalate to the appropriate authorised party. Do not announce a fixed resolution time until reviewed.
- P1: customer paid but no order confirmation, dispatch stalled, active delivery stranded, seller unavailable, repeated gateway errors, backend outage. Assign operations owner immediately; communicate a safe next update.
- P2: isolated client display, search, notification or non-blocking issue. Record evidence and assign the relevant owner.

Every incident record: internal incident ID, time in IST, impacted role, redacted order/shop/trip IDs (only in the restricted issue tracker), observed status, last known correct action, assigned owner, action/reason/audit reference, next update, resolution, and evidence of recovery. Never log secrets, raw OTPs, bank numbers, personal records or full provider payloads.

## Operating procedures

| Scenario | First response | Verification before closure |
|---|---|---|
| Order/payment confirmation lost | Check order and authenticated payment status. Use the existing retry/reconciliation workflow; never create another charge simply because a response was lost. Do not trust screenshots as payment confirmation. | One verified payment, one order, correct reserve and order state. |
| Seller rejects, times out or is not ready | Use the seller/admin order-status workflow. Confirm accepted/ready deadlines from the reviewed rules; do not advance a shop's state directly in SQL. | Correct shop/order status, inventory release, refund/penalty evidence as applicable. |
| No driver accepts | Verify offer rounds and eligibility, then use audited admin assignment only after escalation. | Exactly one valid assignee; existing trip not orphaned. |
| Driver reports emergency | Customer safety and driver safety first. Use problem-report/admin emergency actions, not unauthorised cancel/release/transfer. Collected goods must not be stranded. | Reviewed decision, audit reason, trip/customer follow-up and earnings disposition. |
| Customer unavailable/refused | Use the verified arrival/wait/evidence workflow and authorised operations review. Distinguish unavailable/refused from missing/damaged after delivery. Follow reviewed perishable/reattempt rules; do not promise a refund before review. | No duplicate driver credit or refund; customer informed; physical goods disposition documented. |
| Missing or damaged goods | Capture appropriate complaint evidence in authorised workflow. Perishable claims may be considered for genuine missing/damaged reports after admin review, not as automatic failed-delivery refunds. | Approved decision, correct hold/release and refund evidence, separate from delivery failure. |
| Bank/payout dispute | Pause only the affected payout workflow, assign finance review, compare bill/ledger/payment reference and provider/bank evidence. Never alter ledger with manual database updates or duplicate a transfer. | Reviewed reconciliation, verified destination, unique reference, authorised approval. |
| Driver wants to leave | Driver requests admin review; do not automatically offboard without reviewed workflow and safe handling of assigned work. | No new offers when disallowed; existing delivery and balances resolved according to reviewed policy. |
| Backend outage | Preflight scope, confirm health and database status. In synthetic local staging, use documented monitor/restart/recovery steps. For production, incident commander authorises containment and controlled recovery; no blind schema reset. | Health green, no schema drift, replay/idempotency checks, queued work reviewed. |
| Suspected exposure or credential leak | Restrict access, preserve redacted evidence, revoke/rotate affected secrets via authorised channels, assess scope and required notifications with an appropriate professional. Never repost secret values. | New credentials verified, affected sessions invalidated, incident reviewed. |

## Shift start / shift end checklist (proposed)

Before accepting live orders: approved release hash, migration checksums and health; provider status and callback health; reviewed fee/settings version; shops actually open and inventory ready; enough approved drivers with current availability; responsible operations and finance contact; communication plan; backup verified. Do not enable pilot if any launch blocker remains.

During shift: monitor stuck orders, waiting drivers, delayed payment/refund state, support queue, assignment escalation and suspicious repeated failures. Record and review any manual action.

End of shift: verify no unexplained open delivery or payment, review unresolved support and claims, reconcile against gateway and payouts, retain approved accounting evidence, review incidents and hand off ownership. Bill cutoffs and payout rules remain the reviewed financial code; do not infer them from this runbook.

## Release/rollback safety

Use docs/STAGING.md and docs/STAGE8C_REHEARSAL.md. For local checks, run the reviewed preflight/monitor utilities when available and preserve the exact release SHA. Keep local staging on loopback, no published database port, mock/staging inbox only in the allowed environment. Never expose laptop ports or use production data for rehearsals.

For future live deployment: signed-off release and separate environment, restricted CORS/network, HTTPS, real provider credentials in a secret store, no mock production senders, monitored backups and restore, health checks and alarms, and a tested rollback plan. A rollback must consider forward-only schema compatibility; never revert by deleting data. Escalate rather than restoring over the live database without a reviewed recovery plan.

## Frontend team API handoff

Use the reviewed branch's exact generated API contract; do not infer request/response fields from this document. See docs/API_REFERENCE.md and backend/OPENAPI.md. npm run api:check is a required sync gate. Generate on the final integrated branch via npm run api:sync. Staging is loopback-only; teammates should use their own local instance rather than tunnelling this laptop.

| Role | Entry points / key workflow |
|---|---|
| Bishnu (customer) | Public catalogue, authenticated quotes, order creation (stable idempotency key), payment status, orders, addresses and customer support. Delivery code remains customer-only in app. Rewards are deferred for V1. |
| Avinay (seller) | Seller application, products/stock, orders, ready transitions, support and statements. Seller bills use the **device session**, not an admin token; only owner-scoped records may be read. Do not show names/addresses from statements. |
| Anish (driver) | Driver password/PIN sign-in, verification, availability/GPS, work/offers, trip check-in/pickup/delivery, problems, history and earnings. Never log/store delivery proof insecurely. |
| Anish (admin) | Separate admin session; least-privilege operations/finance/support actions; fresh verification for sensitive functions. Admin credentials must not be shared across client roles. |

Client checklist: distinguish HTTP 401 (sign in), 403 (role or verification), 404 (missing or not owned), 409 (stale/current-state conflict), 429 (respect Retry-After), 503 (service unavailable). On lost responses or retries, read authoritative state, preserve the order idempotency key and never blindly retry financial or delivery completion actions. Clear private local state on logout, account switch or token expiry. Do not cache private API responses.

## Approval gates

Before real customers or funds: financial branch review and reconciliation, reviewed full regression and integrated 25-case rehearsal; real device and payment sandbox verification; operational ownership and team training; provider, hosting and compliance approvals. MSG91/DLT, business registration, cloud hosting and V1 reward exclusion remain separate decisions. Pilot capacity and support hours require a team decision. No new costs are authorised by this document.
