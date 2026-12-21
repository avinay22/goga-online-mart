# Stage 7B review — manual driver payout pilot

**Review branch:** stage7-finance-review. Do not merge or apply migration 35 to the shared/laptop staging database before review. This work does not send money, register a beneficiary with a provider, or initiate a test transfer.

## Agreed policy (21 December 2026)

- The driver receives the existing configured earnings; the delivery pricing and earning percentages are unchanged.
- Minimum unpaid **net** balance: ₹800 (80,000 paise). Positive credits minus existing approved deductions/adjustments; below-threshold and negative balances carry forward. No driver payout request is needed. Earnings after the cutoff carry into the next cycle.
- Existing IST schedule remains: close 21:00, intended payment by 23:00. When enabled, a scheduler checks once per minute and automatically **prepares a statement**, not a transfer, once the current closed cutoff has reached the threshold. At most one outstanding statement per driver; subsequent credits are retained. If the destination is unavailable or a legacy/simulation batch exists, do not automatically prepare. A verified destination submitted later can be caught up at the most recent closed cutoff.
- The threshold is a super-admin-editable, audited setting (`payout.driver_minimum_paise`). An already frozen statement is not recalculated when the threshold changes.
- Finance manually checks account ownership and external bank evidence. A future beneficiary-verification or Cashfree Payouts integration requires separate review and actual fee research. The backend's local calculation is not a billable payout API call; external banks or UPI services may have their own fees.

## Security and setup — keep disabled until reviewed

CLI/runtime defaults to disabled. The feature deliberately requires an explicitly enabled flag, a dedicated 32-byte hex AES-256-GCM key, and `PAYMENT_PROVIDER=off`. It cannot run with synthetic local staging or an active mock/sandbox payment gateway. This fail-closed restriction must be reviewed when production payment-provider wiring is developed. Existing production SMS/email guardrails are unchanged.

Only after a separate review, on an approved environment, create a random encryption key securely locally and store it in the environment secret store. Never paste or commit it; back up the key securely separately from the DB. Loss of the key makes stored destinations unreadable. Do not use actual personal or banking details in developer tests. There is no key rotation workflow in this patch.

Driver destination details are encrypted at rest (holder, bank number or UPI identifier), with authenticated encryption and field/record binding. Only masked last characters and status are shown in ordinary APIs. Fresh Finance/Super Admin verification is required to retrieve full details; every access is audited and response cache is disabled. Never include sensitive account details in audit reasons. No automated ownership check is implied: Finance must review independent trusted evidence. IFSC is a public bank branch routing code, stored as such. Account replacements are initially unverified; a pending transfer blocks replacement/revocation, and a prepared statement retains its pinned destination until explicitly rebound.

## Finance operating procedure

1. Verify the driver's approved destination outside NijoMart, then record evidence reference and ownership confirmation in the fresh Finance decision endpoint. No automatic ₹1 transfer is made.
2. Inspect the generated statement and net amount from the daily scheduler (or run the catch-up endpoint, which is audited).
3. Check statement lines through the existing admin payout detail and reserve the exact statement/destination with `begin`. `transfer_pending` means **unknown until independent evidence**, never permission for a second transfer.
4. If a later approved real pilot uses an external bank payment, Finance must independently confirm that account, amount and transfer before recording a unique external reference and transfer timestamp through `pay`. Do not record payment before it is confirmed.
5. If the bank outcome is uncertain, leave it pending and compare it with the bank statement. Only a confirmed absence of transfer using evidence may mark it failed. Rebind/reverify as appropriate before retrying. Repeating the exact successful payment record is idempotent; a changed reference/amount/destination is rejected.
6. Check internal reconciliation: amounts, owner, line-to-earning assignment, cutoff, ledger postings, pinned destination and legacy/simulation history. Transfer-pending entries require manual bank review even if structural checks pass. This is internal consistency, not independent verification against bank statements.

No historical simulation is converted to real money. A driver with any legacy non-manual payout history is blocked until a separately reviewed migration/reconciliation. Do not make a simulated payment to a driver with a real-manual statement. A real reference is unique across sellers and drivers, case-insensitively; migration intentionally refuses to proceed if conflicting historical references exist. Before deploying, run a read-only historical-reference check and reconcile any conflicts.

This branch only makes the necessary seller-side account filtering change to keep explicitly driver-only destinations out of seller bill discovery and payment. No seller financial formula or payout timing is changed.

## API contract

- Driver: `GET /driver/payout-destination`, `PUT /driver/payout-destination`.
- Finance: `GET /admin/driver-payout-destinations`, `GET /admin/driver-payout-destinations/{id}/details`, `POST /admin/driver-payout-destinations/{id}/decision`.
- Finance: `GET /admin/driver-payouts`, `POST /admin/driver-payouts/run`, `POST /admin/driver-payouts/{id}/decision`, `GET /admin/driver-payouts/reconciliation`.
- Existing driver earnings display can now return confirmed manual payout references. Web routes and types generated from OpenAPI only; no UI edits.

## Developer verification

Tests use separate scratch databases and synthetic destinations/refs. No actual transfers, sandbox transfers, provider calls or customer data were used by these tests. Before accepting the branch, run the full backend test suite, backend and web typechecks, and `npm run api:check`. Review the migration and provider guard with Claude before enabling the feature.

## Remaining launch decisions

- A driver who leaves with a positive balance below ₹800 needs an agreed final-settlement exception and audited process. No automatic forfeiture or zeroing is implemented.
- The manual driver ledger posts the net settlement cost/liability when a statement is prepared, and clears it against BANK only when Finance records a confirmed transfer. Unbatched earnings remain tracked separately in driver_earnings; this is not a complete accrual-accounting or bank-statement reconciliation system.
- Historical bank evidence and actual bank transfer fees must be independently checked before a real pilot. The branch is not an authorization to make a transfer.

## Verification results (21 December 2026)

- Full backend regression: 304/304 tests, 34/34 files passed on isolated PostgreSQL scratch databases.
- Targeted manual payouts, migrations and launch guards: 30/30 passed.
- Backend and web typechecks, OpenAPI generation and `npm run api:check`: passed.
- Tests exercised the exact ₹800 boundary, post-cutoff carry-forward, concurrent preparation/reservation, encrypted/masked destinations, fresh-admin access and audit, destination replacement/reverification, bank reference reuse across seller/driver records, tampered earnings, legacy/simulation exclusion, retry and idempotent payment-recording. All provider references and banking details in tests are synthetic.
