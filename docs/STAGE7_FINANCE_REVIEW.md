# Stage 7 finance review (isolated branch)

Base: `anish` at `6b2a5e0` (Claude's Stage 7A-4). Work here is for review before merging. No live money, provider credentials, UI edits or development/staging DB migrations.

## 7A – seller partial dispute hold

Anish's approved rule: payable entitlement ₹1,000, attributable open claim ₹200 => gross billable ₹800, held ₹200. Unknown or conflicting attribution/amount conservatively holds the affected remaining balance. An item-scoped claim with no explicit amount reserves its item total (capped at remaining seller entitlement). Rejected claims release the held balance; approved seller-borne claims reserve it until a corresponding refund can be identified; pending seller-borne refunds remain reserved. Completed attributable seller refunds are deductions exactly once. Unallocated seller refunds/claims require review. Net <= 0 creates no bill and consumes no lines; deductions and offset amounts roll forward. Existing issued gross amounts, including failed/cancelled bills, reduce remaining entitlement, so a failure never silently reissues money.

- Preview and bill generation share the same calculation, in paise; bill generation locks each seller and parent orders and allows one bill per seller/cutoff.
- Migration 20261221_000033 keeps previous history and global uniqueness for refund/driver references; shop order references are unique per bill so a later bill can release only remaining gross. Reconciliation and payment recording check gross allocation, per-bill totals, ownership, and refund references. The reconciliation backlog check is a *current review signal*, not a reconstruction of historical disputes.
- Existing configured settlement schedule and two-hour claim window are unchanged (Tuesday 19:00 IST and Friday 13:00 IST by default). The preview returns remaining amounts and exposes billableAmount, waitingAmount, heldAmount and partially_held; a partially held order appears in both bucket counts. Seller dashboard owners must account for that when implementing the UI.
- A fully refunded order must not generate new positive gross earnings; an issued partial gross can only be offset against an attributable completed refund. A nonpositive bill is not generated; finance may need to review accumulated debt before pilot.
- The current schema has no explicit claim-to-refund foreign key; exact amount, scope, chronological ordering and uniqueness are required to substitute a refund for an approved claim reserve. Ambiguous matches retain conservative holds. A proper customer claim endpoint, audited amount/attribution validation, and explicit refund linkage are separate prerequisites for a real end-to-end claim test. Current tests seed the structured claim fields; they do not demonstrate that a customer can submit one through the current API.
- Before real payout operation, also validate concurrent refund/claim processing, large-history query performance, and real destination verification with the pilot data.

## 7B – simulated driver payout guard

- Existing driver cutoff and due policy (default 21:00 and 23:00 IST) remain unchanged. Unverified driver earnings remain visible, but mock batch preparation and pay refuse missing, inactive, failed, future-dated or unverified fictional destinations. Payment rechecks the currently active destination; changing accounts requires verification again.
- GET /admin/driver-settlements includes destinationVerified and payable for pending earnings and batches. Payable means only simulation eligibility, not real transfer readiness. Mock-only and non-production guards remain unchanged. No real bank account is accepted by the simulator. No provider transfer is made.
- Real destination/KYC verification, provider or audited manual payment process, and evidence/reconciliation are still separate launch gates. Do not enable real money movement until those are implemented and reviewed.

## Review checklist

- Real PostgreSQL regression tests include partial dispute release, refund deduction/retry, unknown holds, overlapping bill runs, over-allocation prevention and unverified/replaced simulated driver destination.
- Run full backend suite, backend typecheck, API sync check, web typecheck and diff check before considering integration. Apply the additive migration to a review database first, after backup. Keep Stage 5L/8B review worktree and `anish` isolated until approval.

## Verification results

- Full backend PostgreSQL/unit suite: 292/292 tests, 32/32 files passed on isolated scratch databases.
- Backend typecheck, OpenAPI sync and api:check, web typecheck, staged diff check: passed.
- No env changes, credentials or UI components staged. No real payment made.
