# Stage 7E finance corrections — review only

Base: `stage7-finance-review` at `11eccbcfeca1be4dc11559234fc9205233e17513`.
Claude's supplied patch was verified byte-for-byte against the attached diff and applied on a separate branch. No changes to UI screens, real providers, existing migrations 1–37, or `anish`. Do not enable live transfers based on internal checks.

## Rules

- For a structured seller-borne missing/damaged claim, customer refund = full approved item amount. Seller charge = refund minus proportional **original item** commission (half-up, integer paise). Full-line refund gives back exactly the stored line commission; do not use an averaged shop rate or the current category rate. Open claim reserve and approved refund deduction share the same SQL function. Legacy refunds with null seller_charge retain their recorded amount. Existing one-claim-per-item rule is unchanged.
- The platform-funded claim path and approved genuine perishable missing/damaged claims remain separate from failed-delivery recovery.
- Driver statements can be cancelled only before transfer starts, or after a verified no-transfer failure. They cannot be paid or retried after cancellation. The original lines are archived in RLS-protected storage, their active association is released, and an exact reversing journal is posted. Reconciliation checks the archive and journals; cancelled details remain available to Finance. Cancelled same-cutoff statements cannot be recreated until the next normal cutoff. Final settlement still uses an explicitly approved offboarding request; no automatic offboarding or live money transfer.
- Only approved, active, non-deleted drivers get automatically prepared ordinary statements, with the existing configurable ₹800 minimum. Inactive drivers have their earnings retained for manual review; approved final settlement can be below the ordinary minimum. Negative outstanding balances still **block closure** and require a separately audited recovery or write-off decision; no automatic deduction or new write-off endpoint is enabled. No new driver penalty policy was invented.
- Verify terminal recovery with the already supported customer-unavailable/refusal evidence path. Apply the original capture, exact retry capture (if any), original item snapshots, confirmed returns, recorded rejected-shop refunds and actual ledger hold. Success of a paid reattempt pays the original seller goods exactly once, including the retained perishables, and records both delivery attempts' earned compensation. Terminal failed delivery refunds only confirmed returned non-perishables and books a seller payable plus original commission for the non-refunded perishables. The original shop/order status and checkout totals stay unchanged; no fake 'delivered' state. Wait until terminal verified resolution and the existing seller settlement hold window. No seller financial allocation is fabricated from uncertain records. Orders with mismatching capture/proof/returns remain visible as reconciliation exceptions, and are not made eligible for recovery billing.
- Reattempt fee is tracked separately as **gross** operational fee income, with driver compensation posted as a cost. The existing booked GST amount is preserved; no new tax rate or invoice rules are assumed. `taxReviewRequired=true` and `externalBankReconciled=false` remain explicit. CA/Avinay must review tax treatment and retained-perishable invoices before pilot. Driver/platform-fault recoveries outside the existing verified customer-failure path require an explicit operations/finance workflow; do not fabricate proof or automatically debit a driver.
- Claim eligibility on successful retries excludes perishables explicitly recorded as retained/not redelivered. Ordinary genuinely missing/damaged delivered items remain claimable.

## Migrations

- `20261221_000038_statement_cancel_commission_reversal.sql`: payouts cancellation metadata/checks, offboarding unpaid unique index, refunds.seller_charge_paise, RLS-enabled cancelled_driver_payout_lines archive and validation functions.
- `20261221_000039_recovery_financial_allocation.sql`: orders.recovery_settled_at/recovery_fee_paise; shop_orders.recovery_seller_payable_paise/recovery_commission_paise; separate REATTEMPT_FEE_INCOME ledger account. No data backfill. Existing failed/retry orders without valid posted allocations are flagged for manual review.

## Contract changes

- Manual driver payout decision adds cancel action/status; admin lists include cancellation reason and reconciliation exposes cancelledMismatches.
- Financial report includes cancelledStatementMismatches, unallocatedRecoveryOrders and reattemptFeeIncome. deliveryContribution includes the latter minus driver compensation; this is not net profit.
- Seller preview adds eligibleAt and basis; deliveredAt may be null for an explicitly verified retained-perishable settlement. Seller statement detail explains the recovery basis. The preview and writer share the same plan.
- Finance payout details use the archived lines for cancelled statements. IFSC normalized to uppercase after trimming. Scheduled driver statement failure logs use a driver ID and safe error code (not raw database error messages or bank data).

## Integration gates

1. Review this branch and the full regression results. Leave `anish`, main, and existing remote review branch tips intact.
2. Integrate in a separate review branch; migration numbers 38–39 follow finance 33–37, push has migration 40, session index has 41. Lexical timestamp order of migration 40 predates 33–39; check replay order and all migration tests instead of assuming filename number order.
3. Reconcile cancellation evidence, test push token cleanup and offboarding once push is integrated. Do not revoke a shared customer login by deleting all sessions. Add a distinct production claim-evidence key with a version/rotation plan before live use (not in this change); do not place secrets in Git.
4. Do not run real bank, gateway, or seller payments until combined validation and explicit approval. Keep the ₹0 laptop-only rehearsal; all automated tests use synthetic accounts and mock payments.
