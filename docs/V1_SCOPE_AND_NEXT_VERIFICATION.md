# V1 scope and V2 reward decisions — 21 December 2026

## V1 scope

Anish explicitly deferred the complete customer rewards feature and rewards section to V2. Do not add the customer rewards UI, earning, discounting, redemption, notifications or the corresponding live reward accounting for the V1 pilot. Existing dormant schema and read-only API remain for compatibility. The unfinished reward prototype was removed; no reward migration, API changes or production setting was applied or committed. No rewards are automatically earned or redeemed by V1 checkout.

Driver offboarding: a driver submits an administrative closure/offboarding request, and admin reviews the account, open deliveries, disputes and outstanding settlements before approving operational deactivation. This is an account workflow, not a restriction on the driver's ability to stop working. No earned balance is forfeited; Finance/admin must decide and record any final manual settlement below ₹800. This decision does not yet implement a dedicated offboarding request API or authorize an actual transfer. Existing driver support and administrative status review are available; detailed offboarding and final-settlement workflow needs approval/implementation before a live pilot.

## Saved V2 reward decisions

- One reward per seven qualifying delivered orders, counted separately by scheduled/window and on-demand mode.
- Minimum order value ₹150 to count and redeem. A successful reward-funded eligible order also counts toward the next reward.
- Maximum two unlocks per customer per rolling 30 days, across both modes. Stop counting additional deliveries while the allowance is exhausted; do not retroactively count orders placed/delivered during the blocked interval. Preserve already-earned progress.
- Expires ten days from unlock. Existing plan: reminders on days seven and nine. No stacking; checkout reserves one reward, successful delivery consumes it, cancellation releases it subject to expiry.
- Value caps: ₹40 for scheduled, ₹80 for on-demand, configurable. Platform fee still charged; driver earning calculated on full delivery fee before discount. Tax treatment of a discounted delivery remains an accountant-review prerequisite; no V1 tax change.
- Failed deliveries and fully refunded orders do not earn credit. If an already-counted order is fully refunded later, remove the credit; revoke an unused reward if needed, or reduce future progress if already redeemed. A used reward is not automatically restored after a full refund.
- Two verified customer-unavailable failures suspend rewards; automatic restoration after 30 days from suspension. Fresh verified incidents after restoration start a new count. Implement and test only in V2.
- Verified-phone eligibility, seller/driver conflicts and multi-account/device/address flags remain in the V2 design. Do not automatically penalize shared family devices or addresses without review.

## Remaining V1 gates

- Finance review of end-to-end ledger allocation: existing capture/refund entries use ORDER_HOLD, but completed-order allocations to seller payable, GST payable, platform fee, commission and delivery margin are not yet posted as a complete financial ledger. Seller paid status/reference reconciliation is not a balanced cash posting. Driver manual-payout postings are scoped to their own settlement ledger. Do not claim full accounting reconciliation or authorize live bank transfers until these issues are addressed and independently reviewed.
- The manual driver payout feature is guarded by PAYMENT_PROVIDER=off and is disallowed in staging; the integrated test therefore switches between test apps. Before the pilot, review how to allow a real collection/refund gateway alongside manual payout recordkeeping without permitting mock or automatic bank payouts. Do not simply remove the guard.
- Real Cashfree sandbox workflow, provider-ready messaging, shared worktree review/merge and complete staging regression remain separate from synthetic backend tests.
- Native driver phone checks, actual provider/bank reconciliation and production launch decision remain pending.

## Synthetic V1 integration verification

`backend/tests/seller-orders.test.ts` contains a single cross-role rehearsal using real HTTP handlers and a disposable PostgreSQL database: mock checkout -> seller accepts and prepares -> driver assignment and collection -> customer-only delivery OTP -> completed delivery -> missing item claim -> partial seller bill matching preview -> synthetic seller payment (idempotent) -> approved refund -> seller reconciliation -> verified synthetic driver payout at the INR 800 threshold -> driver dashboard and manual payout reconciliation. The opening driver credit is test-only. It also checks reference reuse rejection and balanced recorded postings. It never initiates a bank transfer, uses real payout credentials or contacts a live provider.

## Proposed next work (review before implementation)

1. Design the completed-order accounting posting from immutable order, shop, delivery and capture amounts. No new fee rates or tax treatment are implied. Confirm accounting classification with Finance/accountant, including the meaning of gateway clearing and GST payable.
2. Define compensating postings for approved item claims, cancelled shops, failed delivery/reattempts, adjustments, seller payments and driver payments. Reconcile signed liabilities to unpaid balances without double-counting the existing driver manual settlement postings or prepared seller bill lines.
3. Prove exact integer-paise equality, idempotency and transaction atomicity for multi-seller orders and individual refunds. Check reconciliation independently against customer captures/refunds, seller/driver payable balances and external records. Keep historical backfill isolated and reviewed; do not rewrite paid statements or infer money movement from mock data.
4. Implement and test driver offboarding request/administrative decision with unsettled balances, active trips, access and audit history. Preserve the right to stop accepting jobs and never erase accrued earnings. Define the final-balance exception workflow before live money movement.
5. Run full regression and static checks after reviewed branches are integrated, then do the staged four-role pilot rehearsal. No V1 reward feature is part of this path.
## Regression notes

The first full run after adding the rehearsal completed with 304 passed / 305 total. The new integrated rehearsal passed, but the existing competing-driver-acceptance test intermittently read a missing offer after the other driver had already accepted. The test now reads both offers and asserts they exist before racing the two POST requests, preserving the required 200/409 results and lost-race/cancellation checks. No runtime dispatch code changed. A fresh full run is required before committing this test-only patch.
Both the corrected acceptance-race test and the cross-role rehearsal passed on three successive disposable-database runs. Backend and test typecheck, API contract check, and web typecheck passed after the correction. The repeat full regression was started as Shellway job job_mxwspocz970f8e; verify its actual exit code and final counts before committing. Remove the temporary .finance-review-test-runner.mjs after the job ends; never stage it. No push, merge or production migration was performed.

Repeat full regression completed successfully: 305/305 tests, 34/34 files, exit 0. No runtime changes were made in this verification patch.
