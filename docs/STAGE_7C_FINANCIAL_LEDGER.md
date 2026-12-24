# Stage 7C — V1 operational financial ledger (review branch)

## Scope and invariants

The new ledger records existing NijoMart business events in exact integer paise. It is append-only, balanced, and atomic with the source transaction. Replays can only reuse an identical journal. No fee rates, GST formula, reward policy, payout schedule, minimum INR 800, provider guard, or seller partial dispute-hold rule is changed. No real bank transfer is initiated by any new code. No production migration or historical backfill was performed.

- **Completed first-attempt delivery:** a matching captured payment and exact order hold are required. Use the booked order and delivered-shop snapshots, not the current pricing settings. Allocate to each seller's own payable account, booked commission, booked platform fee, gross delivery-fee income (the stored delivery fee already includes any extra pickup fee), and booked GST. A fully reserved/refunded rejected shop is excluded. No new GST treatment is inferred.
- **Delivery earnings:** accrue each successful or verified failed delivery attempt as compensation cost and per-driver liability, including earnings below the payout minimum. Reclassify accrued earnings when an existing manual batch is prepared; offset the existing batch cost posting to avoid recognizing compensation twice. The existing due/paid payout journals, verified destinations, minimum, external transfer confirmation and reference uniqueness remain intact.
- **Customer claims:** after a supported order allocation, seller-funded claims debit the seller's liability and platform-funded claims debit claim expense; both credit the refund liability. Driver-attributed claims still require explicit platform funding under the existing policy. Provider completion uses the existing refund-paid posting. Legacy/unallocated orders keep their prior refund-reservation behavior and are flagged.
- **Seller paid confirmation:** record a balanced debit to the specific seller payable and credit to the bank account when Finance records a confirmed external payment. Repeated confirmation does not add another journal. This records a claimed bank event; it does not verify a bank statement.
- **Finance read-only report:** GET /admin/reports/financial-reconciliation is restricted to existing Finance/Super Admin authorization; returns exact signed paise strings and independent counts for capture/refund mismatches, order allocation, claims, seller liability and payments, driver accrual and batch journals, unclassified adjustments, empty/unbalanced transactions and terminal/negative holds. `internalOk` is an internal check only; `externalBankReconciled` remains false and `taxReviewRequired` true, even if internal checks pass. Delivery contribution is gross booked delivery fee less recorded driver compensation (not gross profit or a bank balance).

## Launch gates that remain open

1. Historical captures/orders and existing payout history are not backfilled. Unsupported or inconsistent completed orders remain in order hold and are reported; do not create synthetic cash or apply retroactive tax assumptions.
2. Reattempt fees, retained balances after customer refusal/unavailability/disposal, and rewards/discounts are not classified as ordinary completed-order income. Failed-attempt driver compensation is still accrued. Need Finance/accountant review of retained fees and GST, and product decision on seller entitlement for disposed perishable goods on cancelled orders. Existing seller-bill logic only bills completed delivered shop orders; no rule for cancelled shops was invented.
3. Gateway disbursement/deposit reconciliation, payment gateway fees and actual bank statement import/matching still require independently verified external records. The BANK ledger shows only recorded entries, not actual cash available. No fees are guessed from a provider estimate.
4. Manual driver payouts remain deliberately guarded to PAYMENT_PROVIDER=off/non-staging. Safely combining real Cashfree collection with manual bank recording is a separate integration and review step; do not just remove the existing guard.
5. Driver offboarding request/approval and final settlement exception below INR 800 remain pending. Account closure must preserve outstanding earned balances and the ability to stop accepting jobs.
6. No live-money launch or merge until independent review and all applicable gates are resolved. No V1 customer rewards.

## Verification

- Baseline `b333f87`: 305/305 tests, all prior static checks green.
- Added five focused PostgreSQL ledger tests and extended the existing cross-role checkout/delivery/refund/settlement rehearsal: 6/6 targeted tests passed. Covers two sellers with one rejected shop, exact allocation, duplicate prevention, conflicting replays and balanced-but-wrong journals, missing capture, retry review flag, and platform claim cost. The cross-role test also verifies accrued driver cost, seller payment, claim and refund balances, and batch cost reclassification.
- The integrated rehearsal has a **synthetic** opening driver adjustment to reach INR 800; the new report correctly flags that unclassified adjustment instead of pretending the synthetic balance has a real financial history.
- Full suite must pass again before this work is committed or pushed. No actual keys or credentials in changes, no UI screen changes (only generated API contracts).
- Migration 20261221_000036_v1_financial_ledger.sql adds three global chart-of-account rows; owner-scoped payable accounts are created on posting. Prior migrations remain unchanged.

## Stage 7D handoff sketch (not implemented here)

Use a dedicated offboarding request and audited admin decision, rather than deleting a shared user or immediately setting driver status to removed. Requesting closure excludes the driver from new offers; already assigned trips retain proof/pickup/delivery and emergency support access until safely resolved. The dispatcher and offer-acceptance path must recheck this under the driver profile lock (availability/GPS updates must not reopen dispatch eligibility). Admin reviews active trips, open driver issues, available balances and unresolved transfers; Finance separately approves an audited final below-threshold payout exception using the existing verified destination, exact amount, reference and transfer reservation controls. Preserve history and access to final statements; never erase earnings or prevent a driver from stopping work. Reapplication and account-wide data deletion are separate flows.

## Final local checks
Full regression: 310/310 tests, 35/35 test files (exit 0), after all runtime, test and API contract changes. Backend and test typecheck, npm run api:check, and web typecheck all passed. No primary database migration, live transfer, push, or merge. The retained-perishable seller-payment decision is pending; the exception is reported and not silently allocated.
