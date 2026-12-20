# Structured customer claims — Stage 7 finance review

This addition builds on local commit `6645fab` on `stage7-finance-review`. Backend only. No shared staging migration or real transfer was run, and no UI is changed.

## Customer workflow

1. GET /customer/orders/{id}/claims returns the owner's order item IDs, eligibility, current claims and linked refund status. The existing customer order list is unchanged. Only a delivered, completed and paid/partially refunded order is eligible. The report window is the existing `claims.report_window_hours` (default **2 hours after delivery**, exclusive end).
2. POST /customer/orders/{id}/claims accepts an item ID, missing_item/damaged kind, quantity, description, and a canonical base64 JPEG (at most 150 KB decoded). The server computes paise from the purchased unit price and quantity, bounds the amount by the line and already reserved item refunds, and accepts only one structured claim per item line. The client cannot set bearer, arbitrary refund amount, status or seller. No delivery/platform fee refund is included in this item claim. Anish confirmed genuine missing/damaged **perishable** claims are eligible after admin review; the separate failed-delivery/non-perishable reattempt rule and catalogue restrictions are unchanged.
3. Evidence is AES-256-GCM encrypted with a domain-specific key derived from the existing auth pepper, with per-image random IV and authenticated claim ID. JPEG framing/size are checked, not authenticity or full image decoding. No raw public URL is returned; authorized Support/Operations/Super Admin reads via GET /admin/issues/{id}/evidence, with audit log and no-store. The customer claim listing and admin issue listing never expose the evidence ciphertext or path. Evidence retention, key rotation/re-encryption and image decoding/sanitization for a future UI must be reviewed before a live pilot.
4. An open claim reserves its calculated amount from that seller's remaining settlement. Parent order locks serialize submissions/decisions with billing and payment processing. Unknown legacy issue/refund attribution remains conservative.

## Admin and refund workflow

GET /admin/issues retains legacy list access and adds claim kind/quantity, amount, approved quantity, decision deadline, overdue flag and linked refund data. Default decision SLA is 24 hours (claims.decision_hours), a late case stays visible and reviewable rather than auto-approved.

POST /admin/issues/{id}/decision continues requiring freshly verified Super Admin. Legacy driver/operational reports are decision-only. For a structured claim:

- Rejection releases the hold; creates no refund. A claim can be approved for fewer units than reported (approvedQuantity) but never more or an arbitrary amount. No reopening/second claim on the same line in this version.
- Approval validates the item scope, remaining item value, and the unique primary captured order payment and its reserved balance, then atomically records the decision, one uniquely linked refund and one balanced refund-reservation ledger transaction. Refund is queued with no gateway call in the decision handler.
- Seller responsibility creates a seller-borne refund. Platform responsibility is platform-borne. Driver responsibility is not automatically deducted from earnings or implicitly funded: until a driver-liability policy is confirmed, a fresh Super Admin must explicitly set platformFundsDriverFault:true to queue a platform-funded refund while recording driver fault. Otherwise approval is refused. Driver earnings remain unchanged. This is a deliberately manual interim option; it is not an agreed automatic funding policy.
- The existing refund sweep can submit an explicitly linked, scope/amount/bearer-matched approved missing/damaged claim through the configured provider, using its refund request key. Without an approved linked claim, missing/damaged rows are not submitted by this path. Provider pending/failure leaves the approved claim visible. The existing fresh Finance/Super Admin provider-status-checked retry route remains applicable. Confirmed completion marks the claim resolved and posts the existing refund-paid ledger entry in the same transaction. Repeated processing cannot create a second ledger payment or bill deduction.
- Statement calculation now uses the explicit claim/refund link rather than an amount-only guess for structured claims; legacy matching is retained. Confirmed seller-borne refund is deducted once. A complete platform-funded structured refund does not erase a delivered seller's entitlement merely because the customer payment is fully refunded. Historic non-structured fully-refunded order behavior is retained.
- The ledger uses the existing ORDER_HOLD -> CUSTOMER_REFUND_PAYABLE -> GATEWAY_CLEARING posting model; full platform cost accounting, commission reversals (if policy changes), real driver payment verification and reconciliation are still separate finance review gates. No real provider operation was executed in this review.

## Migration and contract

Additive migration 20261221_000034_structured_customer_claims.sql keeps old issue/refund rows intact. It adds claim attributes, encrypted photo and deadline; enforces one structured claim per order item and a unique refund FK to issue report. Previous migrations are unchanged. Apply only after backup/review and after migration 33.

OpenAPI and generated client updated. No UI components changed. New tests use separate PostgreSQL scratch DBs, mock provider, synthetic evidence and auth fixtures. They test real customer/admin HTTP routes, item bounds, cross-user denial, one claim per line, decision races, partial holds and release, perishable eligibility, explicit driver-platform funding, captured-payment eligibility, pending/failure/retry, same-refund idempotency, ledger postings and full platform-funded seller entitlement.

Remaining: finance review of real provider sandbox claims, explicit driver liability policy, evidence retention/key handling, client-side evidence upload/display, end-to-end staging test. No production enablement is implied.

## Verification results

- Full backend test suite: 297/297 tests passed, 33/33 files (unique local scratch databases).
- Backend typecheck, OpenAPI sync, npm run api:check, web typecheck and staged diff check: passed.
- Five new claim tests including explicit driver-platform funding confirmation; no real transfer.
