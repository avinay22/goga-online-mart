# Gogamukh V1 pilot charter — discussion draft

22 December 2026. Companion to docs/PILOT_OPERATIONS_RUNBOOK.md, which contains the role handoff, incident response, and shift procedures. All numerical targets below are proposals for team review, not configured restrictions or launch authorization. Current agreed budget is ₹0 hosting while rehearsing on laptops only. A real pilot requires separate approved funding, compliant providers, a reviewed deployable release and team availability.

## Objective and boundaries

Validate the actual customer-to-seller-to-driver-to-admin lifecycle, reliability and unit economics in one small agreed service area of Gogamukh before expanding. Do not promise publicly available service, accept real orders, or move real funds during laptop rehearsal. Do not expose anyone's laptop or database to the Internet.

V1 does not include rewards; confirm exclusion in final frontend and backend/config release. Use reviewed delivery pricing, seller commissions, delivery and failure rules. In-app OTP is for delivery; the future SMS/login redesign is deferred. MSG91/DLT is still a separate dependency to resolve for actual signup/login; Brevo and Google Routes had individual test successes, but final domains, production credentials, quotas and real sandbox/production payment tests still require signoff. No choice of legal entity, seller tax treatment or payment process is finalized by this draft.

## Stages and conditions

| Phase | Proposed participants and scope | Exit evidence |
|---|---|---|
| A — laptop rehearsal | Team-owned synthetic accounts, mock payments, no SMS or public hosting. Record the exact test branch SHA/config. | All reviewed combined workflows pass; network/restart/retry and permission tests; documented defects. |
| B — controlled field dry run | Proposed 3–5 representative shops, 2–3 drivers, 20–30 invited testers (team to agree). Exercise pickup/delivery routing with simulated orders; never disclose personal data in a shared spreadsheet. | Actual devices, GPS, push notification, support escalation, and real-world travel/packing constraints validated. If external testing needs hosting, obtain budget and access approval first. |
| C — closed live pilot | Same small invited group, approved coverage and operating hours. Proposed initial short shift with one assigned dispatcher and finance reviewer. Scale only with verified capacity and explicit launch approval. | 7 operating days proposed; daily reconciliation, incident review, metrics and consented feedback. |
| D — limited public availability | Expand shop/driver capacity and service area intentionally, only after pilot signoff. | Stable reliability and margins, manageable workloads, completed compliance reviews. |

No dates or recruitment numbers committed yet. Do not use a successful synthetic order as evidence that real payments, real login OTP, native device or actual settlement are ready.

## Required readiness evidence and owners

| Area | Coordinator (suggested) | Evidence needed before live |
|---|---|---|
| Release and infrastructure | Anish | Combined reviewed branches, pinned SHA, migration checksum and backups, all regressions, HTTPS and production API, actual ingress/rate-limit/role tests, incident/rollback drill. |
| Customer journey | Bishnu | Catalogue, quote, idempotent checkout, payment status, order tracking, in-app code, support/complaint, error/offline behavior. |
| Seller onboarding | Avinay | Shop list, eligibility/identity/license checks as applicable, catalogue/stock/weights, acceptance and ready steps, commission and payout rules understood, statement parity and owner restriction. |
| Drivers | Anish | Identity/vehicle eligibility review, approved payout destination, device and foreground/background behavior, coverage and emergency drills. Actual Android compatibility checked. |
| Finance/compliance | CA-preparing teammate + Avinay | Qualified professional review as needed of registration, GST/TDS/TCS/invoicing, agreements, customer disclosures, payment flow and retention. Confirm seller dispute-hold interpretation and settlement timing jointly with Anish/Claude; reconcile preview/bills and approved driver payout threshold ₹800 against reviewed code before live. No unverified destination or unauthorized payment. |
| Provider/operations | Anish/team | Brevo sending identity, auth SMS/DLT, Cashfree sandbox and production approval, route provider quotas, access recovery, availability monitoring, named support/contact backup. |

## Field operating decisions to settle together

1. Draw the exact service boundary and permitted delivery routes; test address/GPS accuracy. Confirm shift hours in IST, driver roster/vehicle types, weather/traffic constraints, supported item categories, bag capacities and heavy order exception process. Use agreed rules and configuration; do not invent new delivery fees.
2. Identify 3–5 representative pilot shops (suggestion): grocery, food or other categories appropriate for readiness, inventory and packing validation. No unverified shop listings or private seller details in Git.
3. Choose customer invitation process, support contact and escalation owner; communicate service area, hours and transparent charges. Record informed feedback without collecting unnecessary data.
4. Agree a capacity rule before each shift based on verified driver availability, eligibility, vehicle capacity, active assignments and shop readiness. Do not hardcode a new order cap without review. Start with a deliberately small workload.
5. Decide operational backup contacts; establish who can pause orders/dispatch, who reviews missing/damaged complaints, who validates payment and payout records. Use audited admin workflows, not direct database edits.
6. Set day-end handoff and evidence storage. Do not put screenshots of bank details, delivery codes, home addresses, KYC or payment credentials in Git or public chat.

## Proposed daily evidence template (synthetic during rehearsal)

Date (IST): ___  Release SHA: ___  Environment: ___  Shift: ___  Coordinator: ___

| Measure | Calculation / evidence |
|---|---|
| Placed orders | Count distinct accepted order IDs; separate synthetic and live. |
| Delivery completion | Delivered / placed, with cancelled/refunded/open counts separated; identify reason codes. |
| Delivery time | Median and 90th percentile from order accepted to delivered; report sample size and exclude incomplete timings explicitly. |
| Seller readiness | Count ready on time / accepted shops; wait-time median and reasons. |
| Driver utilisation | Active delivery minutes / actually available minutes, with per-shift denominator and driver earnings. |
| Money reconciliation | Gateway-confirmed receipts, order/refund ledger, seller liabilities, driver liabilities, transfers, unique references; reviewed equality, not screenshots. |
| Contribution per delivered order | Reviewed platform commission + retained delivery/service revenue minus payment processing, actual driver compensation attributable to platform, platform-funded adjustments/refunds, variable messaging/routing/support cost. Avoid subtracting driver share twice if already netted in retained delivery revenue. Separate taxes and fixed overhead per accountant's treatment. |
| Incidents and feedback | Counts by P0/P1/P2, verified complaint reason, resolution time, recurring issue, next action owner. |

Proposed review criteria for discussion: zero unresolved payment/settlement mismatches, zero unauthorized money movement or serious data/security incidents, no unexplained missing orders or duplicate deliveries, and accountable response to all open incidents. Calibrate delivery completion/time, acceptable complaint rate and margin goals from rehearsal measurements and team approval; do not make up launch pass marks. If any critical blocker occurs, stop accepting affected live workflows, preserve evidence and escalate under the operations runbook.

## Costs and go/no-go

No purchases today. Before moving beyond laptop-only rehearsal, obtain agreed cost estimates for domain/hosting/backup monitoring, provider and payment setup, relevant registrations/professional review, actual driver operational costs and support. Record owner, quote date, one-time vs recurring vs usage-based cost, expected pilot volume and approval. Separate mock testing from real transactions and production accounts. No secret keys in the team-facing tracker.

Go/no-go requires recorded decisions from Anish, Avinay, Bishnu and finance/compliance reviewer, exact release, operational owner/backup, resolved launch blockers, approved budget and a plan to pause safely. Until then: internal rehearsal only.
