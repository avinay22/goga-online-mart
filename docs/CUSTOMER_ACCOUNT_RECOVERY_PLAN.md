# Customer identity recovery plan (proposal, not implemented)

V1 allows unverified customers to place prepaid orders, not COD. Re-entering a number prevents typos but does not prove ownership. Payment does not prove phone ownership. The authenticated WhatsApp verification flow does not resolve occupied-number disputes. Password recovery and number disputes must be resolved before a public pilot.

## Password recovery
1. Optional verified email enrollment through Brevo, with recent password reauthentication. Send a short-lived single-use random token; store only a token hash. Notify previously verified contacts when changed.
2. A neutral recovery request response (including unknown accounts), similar timing, and source/account rate limits. Send only to the enrolled verified email. Proposed 15-minute high-entropy token, tied to the intended account and reset purpose; consume atomically and invalidate replaced tokens. No password/MPIN in email or logs.
3. On confirmed reset, hash new password with Argon2id, revoke all existing customer sessions and trusted PIN credentials, notify verified contact, and require fresh sign-in and PIN enrollment. No automatic sign-in or elevated roles.
4. No verified recovery channel: audited manual support with fresh admin authentication and independent evidence of prior account control. Never reset just because someone knows or currently owns the phone, paid an order, or shows a screenshot. Never ask for a password, PIN or device secret. If evidence is insufficient, do not grant access.

## Squatted numbers
1. Provide an independent support case (no existing-account session needed). Staff issues a fresh expiring single-use challenge linked to case and number; verify the actual matching WhatsApp sender returning it, not screenshots or typed phone numbers. Rate-limit cases.
2. Check whether existing account is verified, has orders, payments, refunds, claims, role links or independently verified recovery contact. Notify any prior verified contact and allow a review period. Number control alone does not prove ownership of the previous account, especially for recycled numbers. Keep existing identity and order/payment data private.
3. For empty unverified provisional accounts, reviewed support decision can revoke credentials, close challenges, deactivate the original account and release the number for a NEW distinct customer ID. For any financial activity or verified identity, escalate; preserve previous user ID, orders, ledger and refund rights. Do not transfer or merge accounts. Detachment/release requires a reviewed transactional design with unique phone constraints and a separate recovery path for the original user. Never invent replacement phones, delete ledger history, or automatically release verified accounts.
4. Staff action requires fresh authentication, recorded reason/evidence and audit history; revoke old customer sessions and trusted devices after adjudication. Do not grant seller/driver/admin privileges. Define escalation, retention and review period with the team.

## Rollout gate
Recommendation for Anish and team to approve. No recovery/reclaim endpoints or phone reassignment is enabled. No messages sent or additional migrations added. The current users.phone uniqueness constraint prohibits simply replacing ownership. Review schema, identity retention, finance and audit invariants before implementation.
