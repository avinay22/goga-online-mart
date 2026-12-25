# NijoMart V1 — manual onboarding, role sign-in and account recovery

**Revision 2, 24 December 2026.** Code base: `onboarding-recovery-design` at `0d24aae` (includes Checkpoint 1). This document does not itself authorize provider calls, credential dispatch, UI changes, money-rule changes or a merge. Owners: Anish (backend/driver/admin), Avinay (seller), Bishnu (customer). Endpoints and migrations not marked as built are proposed contracts. Where section 0 and later text differ, section 0 wins.

## 0. Decisions and phasing

### 0.1 Decisions confirmed on 24 December

| Topic | Decision |
|---|---|
| Customer password | 8+ characters with upper, lower, digit and special; no own phone number; bundled blocklist. Four-digit PIN for trusted devices. |
| Unverified customers | May place prepaid orders; phone confirmed later by WhatsApp (admin matches sender and code). |
| Roles | Sellers and drivers may order as customers on the same user. Only an admin attaches roles. Registering as a customer never grants a professional role; a customer session never opens seller, driver or admin routes. |
| Enrollment at launch | Manual. Documents are handed over and kept off the system; the system records only who verified them and when. Verification takes 1-2 days. |
| First sign-in | One-time activation link or code by WhatsApp or email, never a password or PIN. The person sets both. |
| Sign-in identity | Seller: admin-assigned private login ID. Driver: phone. Separate professional passwords per role. Sellers are owner-only in V1. |
| Approving admins | Anish and Avinay (each needs an operations or super account). |
| Dual review | Role grants, operator password resets and number release. Not ordinary customer resets of verified accounts. |
| Emergency | One audited super-admin path. |
| Expiry | Activation 48 h; recovery challenge 24 h; reset token 30 min; phone dispute window 72 h. |
| Recovery channel | WhatsApp is primary; email reset is optional. |

### 0.2 Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Password policy and account-wide guessing guard | Built (`0d24aae`) |
| 1 | Scoped sessions (migration 44) | Built (Checkpoint 3) |
| 1 | Operator onboarding, activation, revoke, seller ID login (migrations 43, 45) | Built (Checkpoint 4) |
| 2 | WhatsApp recovery (section 5.2) | Later |
| 3 | Email reset, phone disputes and number release (5.3), multi-shop selection (3.2), durable counters | Later |

Until Phase 2 there is no forgotten-password reset. Reissuing an activation must never be used to reset an already activated credential. Until Phase 3 each seller has one shop.

Migration 44 is built before 43, so 44 must not depend on 43, and 43 must apply cleanly to a database that already has 44.

## 1. Confirmed decisions and boundaries

- V1 sellers and drivers are manually enrolled. They provide phone, email and documents off-system; staff review in 1–2 days. In-system KYC record is only the scope/subject, "documents verified", reviewer user ID, timestamp and decision/version. No Aadhaar, PAN, driving-licence numbers, document scans, photos, storage URLs, expiry dates copied from documents, free-text document contents or external document references. Never paste these into notes, audit JSON, tickets, logs or chat. Offline review/retention/access procedure needs team approval. Operational shop location, vehicle type, existing payment destination and other necessary non-document business fields have their own authorization and retention rules; no new identity-document fields proposed.
- SMS is off; no SMS OTP, paid MSG91/DLT integration, COD, rewards or modified delivery OTP. Prepaid unverified **customer** registration continues as previously approved. Phone re-entry is not proof of ownership. Manual onboarding verifies professional eligibility and separately proves contact control.
- Admin sends the assigned login ID and an expiring invitation through the official WhatsApp Business account or approved Brevo email. No staff member creates, sees, asks for or sends a password/PIN. Manual WhatsApp involves a human, not an automated provider. Email path needs verified sending identity and verified recipient/control; seeing an email typed on a form is not email verification.
- Seller login ID belongs to the person/user, not shop; one owner with two shops uses one login. Admin-attached authorization is distinct from authenticating a role. Customer registration/password/PIN never creates/opens seller, driver or admin access. Eligible seller/driver users can order as customers via separate customer credentials/audience on the same stable user ID. Admin authentication remains separate password + TOTP and unchanged.
- The recommendations below retain existing order, eligibility, dispatch, payout, claim and settlement logic. Role recovery cannot move an order or transfer money. Do not enable any privileged live flow until reviewed rollout gates pass.

### Current baseline (verified on the base commit)

Migration 42 adds customer_auth_accounts/devices/phone_verifications. Users.phone is unique; device_sessions has UNIQUE(user_id,device_id_hash), so current upserts can collide across roles. Customer-auth devices identify customer-only sessions; legacy auth middleware otherwise derives seller/driver roles from shop/profile existence. Multiple seller handlers use a customer guard, ShopService selects a single membership and disallows second application, and product services have implicit shop selection. Seller statements, finance and shop permissions must remain owner/membership-scoped. Driver register is an authenticated OTP-era enrollment path; driver passwords/PINs are stored on users and old PIN login accepts phone + declared device ID + PIN. The simulation-only verification route accepts images and is unsuitable for live manual onboarding. Legacy Next routes have a production refusal guard; keep it. Do not let new APIs reactivate them.

Checkpoint 1 is built on top of this baseline (section 4); 387/387 backend tests passed on it.

## 2. Staff onboarding and activation

### 2.1 Create/review an application

Proposed endpoint | Actor | Inputs and outcome
---|---|---
POST /admin/onboarding/applications | operations or super, fresh admin MFA session | Strict fields: requested role seller/driver, normalized +91 phone, fullName, contact email, role-specific operational profile/shop proposal. Idempotency key. Returns opaque application ID + pending state; never returns an existing account's history or secret.
GET /admin/onboarding/applications | operations/super | Paged limited queue; show only review-needed fields to authorized reviewer, no raw tokens or document metadata.
POST /admin/onboarding/applications/{id}/verify | operations or super, fresh | Version and affirmative offline verification decision, reviewer and server time; separate actual channel-control check. No document payload, identifier, upload or free-text KYC evidence. Rejection reason is a fixed allowlisted category, not document detail.
POST /admin/onboarding/applications/{id}/approve | operations or super, fresh | Version and evidence of successful channel proof; attach pending role to resolved user under transaction; assign login ID if seller and no existing ID. Create pending shop membership/driver profile. No operational rights until all existing approval gates plus activation satisfied.
POST /admin/onboarding/applications/{id}/activation | operations or super, fresh | Issue/reissue invitation for approved role and user; one active invitation per role; reissue cancels old. Manual WhatsApp token shown once; verified email option sends link without showing token. The endpoint never returns any password or PIN.
POST /admin/onboarding/applications/{id}/cancel | operations or super, fresh | Cancel pending grant/invitation, audit reason category; revoke only provisional scope.

Use existing `adminGuard(...,['operations'],true)` convention (super override), separate admin bearer with fresh step-up via POST /admin/auth/reauthenticate (current five-minute freshness), role check and authorization server-side per request/record. Do not grant support or finance the ability to enroll operators; finance keeps payout-specific privileges. Role grants need two distinct admins: the one who records verification cannot approve the same application. The approving admins are Anish and Avinay. One super-admin emergency path may skip the second review only with a written reason and its own audit action; it never lets an admin grant a role to their own user. Admin cannot approve their own user or grant admin role. POSTs validate strict allowlists, actor, version and state; no generic "set role" or arbitrary user patch. Concurrent approvals serialize on canonical phone/application/user; unique constraints/idempotency prevent duplicates. Record audit events for create, verification, approve/reject, invitation issued/reissued/revoked, successful/failed delivery metadata, activation success, identity conflict and role grant/revocation. Store IDs, actor, role, state/version, reason category and times; HMAC pseudonym for anonymous identifier if necessary. No raw code/link, password, PIN, device secret/full phone/email, documents or provider payload in audit.

### 2.2 State and invitation

`pending_review -> documents_verified + contact_control_verified -> approved_pending_activation -> activated`. Reject/expire/cancel never enables login; paused/suspended/offboarded roles remain blocked under existing policy. The reviewer reads actual WhatsApp sender number and an independently generated case challenge (not typed sender or screenshot alone); another approver binds result to application. Email channel uses proof link to proposed address; phone ownership still independently verified for the operator, including when email used for activation. Staff who issue visible invites cannot use grant power to silently assume the recipient's identity; audit and second-person confirmation are recommended controls. The token itself is a bearer secret, so manual delivery is an explicit human trust boundary.

- One invitation is one secret in two forms: a tap-to-open link, and the same 16-character code typed by hand, shown as `XXXX-XXXX-XXXX-XXXX`. It expires after 48 hours; reissue generates a NEW code and cancels the old one. Generate with a CSPRNG from a 32-symbol alphabet without I, L, O, U (80 bits). On input ignore case, spaces and hyphens, and read O as 0 and I/L as 1. HMAC-SHA256 with separately managed secret and purpose/domain, store digest only, linked application/user, normalized contact snapshot, intended role, credential version, issued/expiry and consumed/revoked timestamps. Never use numeric or predictable codes. Activation also has per-source rate limits and the capped hashing slots. The link carries the code in the URL fragment. Never use a password or four-digit MPIN as invitation.
- Manual: display secret once in protected admin response/no-store; copy into official private WhatsApp conversation with verified recipient, no group messages. Email: approved HTTPS origin, no open redirect, token delivered only to verified email. Prefer fragment/client POST or equivalent exchange to prevent token in access/referrer logs; strip token from URL/history immediately, no third-party scripts on reset pages, Referrer-Policy no-referrer and no-store. Don't consume on GET or email scanner; explicit POST. Redact request bodies/headers, response logging, analytics/provider templates.
- Proposed POST /auth/operator/activate {token,newPassword,pin,deviceId}; token context chooses one preapproved role; no caller-supplied role or user ID. Set own password and PIN and issue first scoped session/device secret only after proof of contact (manual case challenge already confirmed or independently verified recipient as above). Separate customer credentials unaffected. Validate policy before expensive hash, bounded two concurrent credential-writing slots, then transactional lock/recheck invitation/version/expiry/role/current binding, write hashes, consume exactly once, grant eligible role, audit. Failed/expired token returns generic error and does not consume valid invitation on policy error. Parallel activation exactly one winner. Resend limits and confirmation don't disclose existence.
- Existing user role attached does not overwrite fullName/verified email/phone/credentials from untrusted input. For a second shop for a verified existing active seller, use fresh admin approval and attach membership only; no reset and no new ID. Notify user and review shop approval separately. If new seller/driver already has an operator credential for that role, do not re-activate unless an approved recovery is requested.

### 2.3 Role revoke

`POST /admin/operators/{id}/revoke` with `{role, version, reason}`; fresh operations or super; `{id}` is the user ID. In one transaction: mark that role grant revoked, disable that role's credential, revoke that audience's sessions and device secrets, cancel pending invitations and write an audit row. Other roles and the customer login are untouched. Order, ledger and payout records are never changed. Proposed: one admin is enough, because this only removes access; an admin cannot revoke their own role; a driver with an active delivery is refused until operations has reassigned or closed it. Restoring the role is a new application with dual review.

### 2.4 "Account activated" notice

After the activation transaction commits, send the person a notice with the role, time (IST) and how to report it if it was not them. No code, link, password, PIN or login ID. By email where the address is verified; otherwise it appears in the admin queue for manual WhatsApp sending. A failed notice never undoes activation.

## 3. Login identity and authorization

### 3.1 Seller handle and role sessions

Proposed normalized ASCII login ID of 5–24 chars, lowercase, pattern [a-z][a-z0-9._-]* with no leading/trailing separators or repeated separators; DB unique lower-case normalized value, reservations for admin/support/nijomart and lookalikes; prefer random non-personal words/digits. No phone, email, name, Aadhaar/PAN/licence, shop name or identifying address. Admin assigns/validates under unique constraint; handles private to recipient, not public seller listing/search. Never use login ID as secret. One per person, stable across shops; if changed, old handle retired and cannot be reused without reviewed policy; notify verified contacts and revoke affected sessions. Use neutral public login errors including invalid/unknown/disabled ID. Drivers keep the normalized phone as their login identifier.

Proposed `POST /auth/seller/login` {loginId,password,deviceId, optional PIN setup and existing device proof}; new device MUST use password. `POST /auth/seller/login/pin` {loginId,pin,deviceToken}; require scoped, unrevoked trusted secret plus matching login ID and four-digit PIN. Browser bridge supplies secret from role-specific HttpOnly Secure SameSite Strict cookie, not browser JS/body; no raw tokens in browser responses/localStorage. Native app uses OS protected storage. PIN verified using existing Argon2id + keyed device-context approach, five wrong attempts disable that device PIN until password authentication/setup; never global PIN lockout. Rotate session + device secret atomically on PIN use; replay/expired/revoked token fails. Unknown/mismatched device secret gets generic 401. Use existing session expiry policy unless team approves different staff idle/absolute lifetimes; password reauthentication for sensitive profile/payout changes, no weakening existing financial guards. Device ID is not device proof. No sign-in via ID + PIN alone.

Credential scopes customer/seller/driver remain separate hashes and sessions linked to the same user; a person with both seller and driver roles has a separate password for each. Explicit session audience customer/seller/driver plus role grant/profile status checked on every endpoint, never infer privileged role from existence of a shop/profile or URL alone; admin bearer remains distinct. Customer-only credential cannot establish or refresh professional session, even if caller has verified role or uses same phone/device ID. Seller-only session cannot access driver/admin; driver-only cannot access seller/admin. To order, use dedicated customer login. Composite session/device uniqueness includes scope; revocations scoped to credential/audience unless identity-wide incident. Guard every handler and validate requested resource membership/owner status in SQL at mutation time. Browser cookies segregate audiences; no cross-panel cookie or fallback to legacy auth. All auth responses and rate decisions use verified signed visitor IP /64 bucket; do not trust forwarded client headers. Role activation/authorization is independent of approval state; suspended/pending/offboarded drivers cannot accept orders, and unapproved shops cannot open/receive orders, even with active operator credential. Preserve existing access to role-specific support/offboarding statements where approved; no automatic session blocking that strands active deliveries; coordinate operations.

### 3.2 More than one shop (Phase 3)

Use stable user membership `shop_members` (owner/manager/staff as already permitted); add proposed GET /seller/shops to list only the actor's permitted shops. Select explicit shop UUID for list/create/settings/preview/fines/bills/returns; resource-ID operations join membership and validate selected shop against resource. Never choose arbitrary first membership on multi-shop account; absent context with multiple eligible shops returns prompt/select-shop conflict (not access to some shop). Existing single-shop behavior may remain via unambiguous compatibility path until clients ready. Shop switching is selection, not new sign-in or grant. Staff/manager scope stays as currently agreed, owner-only financial statements and payout reference access remain. Do not create shared team passwords. Review shop schema/legacy unique constraints and all services before implementing second shop. Test two shops plus unrelated third. No change to commission, bill cutoff, deductions or settlement calculations.

## 4. Password policy and account-wide guessing guard (built in Checkpoint 1)

- Password: 8-128 characters with upper, lower, digit and special; not containing the account's phone number; not in the bundled blocklist (`backend/src/security/`). Applied when a password is set.
- Wrong passwords from unknown devices are counted per HMAC of the phone; unknown numbers behave the same. After 20 failures in an hour, one check per 30 s (429 with Retry-After). After 100 in 24 h, unknown-device password sign-in is refused until the window passes or an admin clears it. One audit row per phone hash per IST day.
- A known device (earlier successful sign-in plus the saved device secret) is exempt. Trusted-device PIN login is never affected.
- `POST /admin/auth-throttle/clear` with `{identifier, reason}`: fresh operations or super, audited.

Known gaps:

1. Thresholds are defaults in code, not database settings as first specified.
2. Since Checkpoint 3 a revoked session is no longer a known device. An expired one still is.
3. Counters are in memory and reset on restart. Single replica only; durable counters are Phase 3.
4. Seller and driver sign-in must reuse the same guard when built.

### 4.1 Scoped sessions as built (Checkpoint 3)

- `device_sessions.audience` is customer, seller or driver; unique per user, audience and device.
- `/seller/*` needs seller, `/driver/*` needs driver, every other guarded route needs customer. `/auth/me`, `/auth/logout`, `/account/profile`, `/account/sessions` and the two admin enrolment routes accept any audience.
- OTP sign-in gives customer unless it asks for seller; `driver_register` gives driver. This stays until operator onboarding replaces OTP sign-in.
- Upgrade: driver password sessions become driver; old OTP sessions of people with a shop or driver profile are revoked.
- Driver password reset still revokes all of that user's sessions; scoping it belongs to Phase 2.
- The web still has one device cookie, so signing in to another panel replaces the previous sign-in in that browser. Separate cookies are a frontend task.

### 4.2 Operator onboarding as built (Checkpoint 4)

- Admin routes under `/admin/onboarding/applications` and `POST /admin/operators/{id}/revoke`: operations or super, fresh sign-in for changes.
- Public routes: `/auth/operator/activate`, `/auth/seller/login`, `/auth/seller/login/pin`.
- Driver credentials stay in `users.password_hash`/`pin_hash`, so phone sign-in is unchanged. Seller credentials are new tables.
- With SMS off, OTP routes, `/seller/apply` and `/driver/register` are refused.
- Activating a driver sends the email check; `POST /driver/email/resend` sends it again (three an hour).
- `POST /admin/onboarding/drivers/{id}/approve` approves an activated driver from documents checked off the system (migration 46). One fresh operations or super admin, because the role grant already had two. After the recorded expiry the driver receives no new work.

Not built yet:

1. Email delivery of codes and the page behind a tap-to-open link. Codes are sent by hand.
2. Admin screens or CLI.
3. Changing a login ID, adding a customer login, forgotten-password reset.

## 5. Account matching, recovery and adding customer login

Use canonical phone lock + current user ID, verified flags, role grants and contact snapshots; no auto-merge, no transfer of PII/orders or ledger. Phone uniqueness alone does not prove same person. Staff sees only minimum case data. Treat verified phone and device recovery independently from eligibility checks (documents are not account secrets).

### 5.1 Admin attaches role when number exists

- No user: create one pending user, contact challenge, application; attach role on approval and scoped credentials on activation. Store normalized email separately from verified status. Do not create a seeded reusable password.
- Verified customer: confirm actual existing user's control (recent customer password or verified recovery channel plus matching WhatsApp sender and independently reviewed eligibility); notify existing verified contact, link new approved role to SAME user ID, never change customer password/PIN, invalidate stale privileged/OTP invitations and sessions only in newly affected scope. Existing customer sessions remain customer-only. Existing seller/driver user: attach additional role through same reviewed process, no duplicate user, no automatic privilege promotion; one seller handle across shops.
- Unverified occupied phone: stop onboarding; open ownership dispute. No automatic move of existing order history or grant to prior squatter. A verified owner can prove account control through independent evidence where available; financial/verified cases escalate below. Do not delete or rename a financially linked user to create an account. Check prior customer account and other role/admin links, case/phone locking and race with registration. If not conclusive, do not grant professional role.

### 5.2 Verified account forgot password (main WhatsApp path)

Proposed POST /auth/recovery/request {identifier,scope,channel} public returns identical generic 202 and opaque case/challenge for existing/unknown, no account details. Challenge random, sufficiently long, 24h for manual review, hash only, bound to case, normalized sender, intended account/role, expiry and current credential/contact version; replacement cancels prior. Person sends `NIJO RECOVER <case/code>` from registered number to official WhatsApp Business contact. Staff matches sender **as shown by actual WhatsApp service** and exact code against case (never screenshots alone, SMS, bank detail or order ID alone), verify current role/phone verified and independent prior-account evidence where suspicious/recycled phone or privileged roles. Do not allow public recovery of unverified phone by possession alone; use dispute process.
- Proposed GET /admin/recovery/cases (support/operations/super read limited by assignment), POST /admin/recovery/cases/{id}/verify (fresh support/operations/super, exact sender + code, case version); POST /admin/recovery/cases/{id}/authorize-reset (fresh operations/super, distinct authorized approver for professional accounts/identity conflict). Do not combine verification and approval into a single broad user edit. For ordinary customer recommend reviewer + fresh authorizer where staffing permits; unresolved dispute never auto-approved. Staff cannot choose new password. Consume challenge once, authorize a **separate** 32-byte single-use reset token bound to case/user/scope/contact and credential version with a 30-minute use window after authorization; delivered privately via same proven WhatsApp channel (one-time reveal) or verified email. Notify prior verified contacts of request/approval/reset, generic notice with dispute route, no secrets. Code sent by requester is proof, not reset token.
- POST /auth/recovery/reset {token,newPassword} checks scope server-side, policy, hash budget, expires/revoked/version; CAS/lock to consume once and replace hash. Clear affected PIN and all scoped session/device secrets, revoke related reset/activation/email-change tokens, rotate credential version; require fresh password sign-in/new PIN enrollment rather than automatic login. Never reset unrelated role credential or admin TOTP; for compromised phone or identity-wide event suspend privileged access/revoke all customer/seller/driver sessions with reviewed staff decision; do not disrupt active trip without operations plan. Audit actions including reset success and session revocation counts; notify verified contacts after commit. No stored plaintext or token in logs/emails.
- Optional verified-email enrollment (existing contact alone insufficient), proposed POST /auth/recovery/email/enroll after recent scoped password reauth and POST /auth/recovery/email/verify with expiring token. Verify mailbox and notify old channel before change; case review/cooldown for suspicious change. Neutral public email reset request sends only to enrolled verified email; same token policy/consume/revocation. Email proves control of mailbox, not phone or prior account ownership; shared/recycled mailboxes and changed addresses reviewed. Do not send reset token to an email entered in a forgot form unless matched to verified on-file contact. Existing driver verified email retained only after verified proof and no conflicting holder; don't clear another user's unverified email/password as legacy driver service can.
- Proposed controls: 3 recovery begins/identifier/hour and 10/source/hour, one open challenge/scope, five wrong code matches then invalidate; 3 token issues/scope/day, one active reset token, bounded map and dummy work/matched response latency for missing IDs, per-IP/token/admin limits, least privilege case queue, generic responses, no token in logs. Thresholds configurable/review; do not use recovery request to lock known sessions or invalidate credential. New challenge on public request must not repeatedly invalidate an authorized reset; require proof before replacing authorized tokens. Notifications send after commit/outbox idempotently; messaging failures do not grant access, retry bounded, allow manual channel after review.

### 5.3 Squatted/reassigned phone

Follow [CUSTOMER_ACCOUNT_RECOVERY_PLAN.md](CUSTOMER_ACCOUNT_RECOVERY_PLAN.md), superseding no-automatic-reset rule only with separate approved case process. Proposed POST /auth/phone-disputes (neutral request with claimant phone and case challenge), admin queue and fresh verify/adjudicate endpoints POST /admin/phone-disputes/{id}/verify and /decision, operations/super with distinct approvers; support intake read-only as appropriate. Case independent of account authentication. Real matching WhatsApp sender challenge/expiry, notify prior verified contact privately, give reviewed waiting period (72h, longer for financial cases), check immutable role/order/payment/refund/claims/ledger/payout links and verify evidence. Claimant never sees prior data.
- Empty unverified provisional account only: if no role/admin link, verified channel or financial history, independently adjudicated release under transaction; revoke all original credentials/sessions/challenges, deactivate old user, detach old phone via a reviewed nullable/active binding model (users.phone currently NOT NULL UNIQUE; no fake replacement phone). New user ID and new signup invitation, never reuse old user or copy orders. Reserve released phone for proven claimant for short reviewed window to avoid re-squatting; approval expires, no automatic claim from mere code.
- Verified, disputed, or any financial history: escalate to senior operations and finance for evidence and obligations, never auto-release/delete or hand over access, preserve original user ID, order/payment/refund/payout/audit rights and role links. No change until manual resolution and a reviewed account-contact detachment mechanism. If future detachment approved, keep historical relationships keyed by user ID, direct independent recovery for old user, do not mutate ledger data. Notify both parties separately without data leak. A proof of current number possession is not evidence of prior identity or financial entitlement.
- Case expiry/duplicate/abuse: generic public response, source and identifier quotas, separate private case proof, one open dispute per phone, audit actor/action and reason category, no lock/revocation solely on request; revoke upon adjudication only. Finance read only financial risk facts (not IDs/docs/credentials) with no authority to reset; no endpoint to transfer accounts.

### 5.4 Add a customer login for an existing seller or driver

This uses the activation mechanism of section 2.2 with purpose `customer_login`: same code format, link, expiry, one-time use and "account activated" notice. The worker asks; a fresh operations or super admin confirms the request came from the verified phone and issues it for the existing user. `POST /auth/operator/activate` redeems it; the token, not the caller, selects the customer audience. It creates only customer credentials and never changes professional credentials or roles. If a customer login already exists, nothing is overwritten. Proposed: one admin is enough, as no professional role is granted.

## 6. Existing endpoint impact inventory and new contracts

The following are **proposed future changes**; they are not implemented. Exact paths below were inspected at base. All plural resource IDs use existing UUID scope checks. Keep financial/admin settlement and driver operational business behavior unchanged; auth middleware affects all protected routes, so re-run full route sweep.

Existing Fastify endpoint(s) | Required change
---|---
POST /auth/otp/request, POST /auth/otp/verify | With SMS_PROVIDER=off fail closed; remove enrollment tokens/OTP path to operator authority; keep nonproduction legacy rehearsal behind explicit isolation only, never issue production OTP session or accept stale OTP to promote. In-app delivery code belongs to delivery endpoint and unaffected.
POST /auth/customer/register | Existing phone conflict remains non-overwriting; add safe existing-worker add-login/support guidance and serialization with admin attach/dispute. New password policy, no sample number or automatic role.
POST /auth/customer/login, POST /auth/customer/login/pin | New policy only for setup/change, aggregate unknown-device backoff and exact customer audience. Existing PIN request contract/role-specific secret.
GET /auth/customer/status, POST /auth/customer/phone-verification, GET /admin/customer-phone-verifications, POST /admin/customer-phone-verifications/{id}/approve | Preserve ordinary customer phone confirmation, strengthen case binding and audit; verification approval does NOT reset credentials or grant role. Separate recovery/ownership routes.
POST /auth/logout, GET /auth/me | Report current session audience/authorized role only, revoke current session + corresponding device secret on logout policy (no cross-role session confusion), never union all grants into allowed roles.
GET /account/sessions, DELETE /account/sessions/{id} | Filter to caller's audience; revoke scoped device token as well; other scope not targetable. Account profile contact updates require reviewed verified contact process.
POST /seller/apply | Disable public/OTP/customer self-enrollment in V1 (stable refusal; admin applies). Admin review/activation replaces it.
GET /seller/shop, PATCH /seller/shop | Require authorized seller scope + selected active membership, no arbitrary first-shop for multiple; preserve owner/manager restrictions.
GET /admin/shops, POST /admin/shops/{id}/approve, /reject, /reopen | Keep existing shop ops/admin approval controls; integrate with onboarding prerequisite, fresh admin for approval/rejection and no auto-activation or authority via shop approval. Reopen does not bypass identity/role or pause.
GET /seller/categories; GET/POST /seller/products; POST /seller/products/preview-price; GET/PATCH /seller/products/{id}; PUT /seller/products/{id}/stock; GET /seller/products/{id}/stock-history | Explicit seller scope plus membership/shop context; preserve inventory/owner permissions and prices.
GET /seller/orders; POST /seller/orders/{id}/accept, /ready, /reject, /cancel, /explain; GET /seller/fines | Enforce seller scope/membership and selected shop; no change in order transitions, penalties or allowed actor restrictions.
GET /seller/returns; POST /seller/attempts/{id}/return | Enforce seller scope and actual shop/attempt membership without changing returns/ledger.
GET /seller/bills; GET /seller/bills/next; GET /seller/bills/{id} | Seller session plus owner-only scope and correct shop; keep calculation, hold, paid status/reference rules.
POST /driver/register | Disable OTP-based self-registration for V1; admin application creates pending profile; no password or document payload in admin create.
POST /driver/email/verify | Replace or adapt token consumption as verified email enrollment/activation with purpose/scope and contact binding; never create a role.
POST /driver/login | Keep phone/password unless team approves driver handle; use separate driver credential and shared new password/failure protection, successful driver password session.
POST /driver/pin/set, POST /driver/login/pin | Replace old users.pin_hash and declared-ID-only PIN trust with per-device PIN + secret, fresh password setup, scoped token rotation and existing attempt limit.
POST /driver/password/forgot, POST /driver/password/reset | Delegate to neutral role-scoped recovery workflow (WhatsApp primary, verified email optional); old tokens cannot bypass version/approval. Deprecate legacy paths after clients migrate.
GET/PUT /driver/verification; GET /admin/driver-reviews; GET /admin/driver-documents/{id}; POST /admin/driver-reviews/{id}/decision | Existing simulation-only document route must remain blocked live. GET status/queue and decision adapt to manual attestation with step-up/role authority. PUT packet and document GET remain refused in production; no document blob/store/access route live. Keep existing eligibility/suspend/reactivate/offboarding guards.
GET /driver/dashboard | Return operational eligibility and reviewed attestation summary only, no document rows or numbers; preserve money and profile behavior.
All other protected /driver/*, /seller/*, /customer/*, /account/* and order/quote routes | Re-use scope-aware authorization middleware, retain exact existing action contract + role/resource guards; test direct API access independent of Next route path. Administrative finance, callbacks and delivery code are business-logic unchanged. Explicitly audit every route using requireCustomer/requireAuth or legacy password_login_at rather than scope.

New routes outlined above plus proposed GET /seller/shops, POST /auth/seller/login, /login/pin and /pin/set (recent seller password), shared operator activation, scoped email recovery, add-customer-login and phone disputes; API shape to be finalized only after design approval. No admin self-grant endpoint exists; the throttle clear endpoint is in section 4. Existing Next legacy /api/auth/phone, /api/seller/auth, /api/admin/onboarding/drivers remain blocked outside development, including legacy shop-username auth; replace frontend integration through allowlisted /api/nijomart bridge and update generated OpenAPI contracts/clients. No UI changes now. Future browser bridge must use separate cookies/role routing, HMAC-signed trusted visitor IP, CSRF/origin checks and token redaction. Keep admin login/finance route guards separate; do not treat hidden UI as authorization.

## 7. Data model proposal and migration reservations

Numbers are tentative **43 and up** (42 already used). Coordinate with Claude and current migration inventory before assigning final filenames; no SQL file created now. Existing migrations/gateway/ledger tables untouched. RLS on new credential/case tables; backend restricted DB role, parameterized queries and no broad client read.

Migration | Proposed schema and invariants
---|---
43_onboarding_and_role_grants | operator_onboarding_cases: user FK nullable until resolved, proposed role, canonical contact snapshot with restricted access, version/status, timestamps; operator_document_attestations: case/user/role, verified_by FK, verified_at, boolean/status/version only; operator_role_grants: UNIQUE(user_id,role), status/version/approved_by/approved_at, revoke timestamp and referral case; seller_login_ids: user unique and normalized handle unique, retirement history/constraints. Keep shops/shop_members/driver_profiles as authoritative resource/eligibility links; an approved grant never alone authorizes a shop or active driver. No document payload/number field.
44_scoped_credentials_and_sessions | operator_role_credentials UNIQUE(user_id,role) Argon2id password hash + version; customer_auth_accounts retained; device_sessions explicit audience column, UNIQUE(user_id,scope,device_id_hash) and refresh hash index retained; scoped trusted-device hashes/PIN hashes, failures, expiry/rotation, last successful password proof; no raw secret. Backfill explicit customer sessions from customer_auth_devices and known driver status, but revoke ambiguous old OTP/operator sessions before cutover; do not infer authority from memberships. No copying customer credential to operator. Existing driver users.password_hash/pin_hash deprecated after activation and rollback window; migration never weakens/re-enables them. Rollback safety: refuse pre-cutover unsafe API, preserve existing customer and ledger data, restore only reviewed protected backup.
45_activation_and_recovery_cases | purpose-separated credential_tokens (digest unique, user/role/case/contact/credential versions, expires, consumed/revoked; partial unique active per scope/purpose), recovery_cases (type/status, proof hash/expiry/attempts, reviewer/approver, times), verified_recovery_contacts (email/phone proof timestamps/version, purpose, no document fields), idempotency/outbox status for channel delivery and notifications. Token digests only, no recoverable plaintext in outbox; for email send token once at issuance or regenerate on a reviewed resend, do not persist raw link in jobs. Case references and redacted audit in existing audit_logs. Clean expired token material per retention.
46_identity_release_and_shop_scope | Separate reviewed migration for phone identity release: current users.phone NOT NULL UNIQUE; choose nullable detached phone with constrained uniqueness for active binding, or dedicated phone_bindings table with unique active verified/claimed number, lifecycle/history and reservation; preserve users.id all FK and inactive history, no fabricated placeholder numbers. Case transaction acquires binding lock, revokes scoped credentials/sessions and old challenges before detaching, reassign to NEW user on proven claim; no automatic migration of existing financial owner. Review all direct users.phone reads/non-null DTO assumptions, unique index, SMS off paths, profile/order notification snapshots. Also review any legacy single-shop unique/implicit constraints and shop context, preserve ownership links; split into separate migration if required. Do not implement disputed financial detachment until approved.
47_auth_policy_settings (only if required by existing settings infrastructure) | Seed versioned auth settings and reviewed safe defaults, including unknown-device thresholds and invitation/recovery policy; use existing audit_logs for alert and decisions (no new audit table). Password-list provenance file/checksum; not DB data. Keep counter state bounded; durable/shared limits separate migration/architecture decision if necessary. No new migration for password rule/aggregate counters and audit if existing settings supports settings seeds without migration, choose smallest reviewed path.

Check migrations fresh and populated upgrades from 41/42, schema/role constraint tests and retry idempotency, revocation of ambiguous legacy sessions, migrations applied once, PostgreSQL RLS, backup restore and rollback with exact release. Never delete or anonymize real financial history because credentials change. Migration 46 is deliberately design-only and may be separated/deferred until precise dispute plan accepted.

## 8. Abuse review, test plan and gates

Flow | Threats and controls
---|---
Staff onboarding | forged docs/contact, duplicate/parallel grant, staff self-grant, wrong account: off-system reviewer, actual sender proof independent of docs, fresh operations/super, second approver, locked canonical phone + version/idempotency, strict schemas/no documents, immutable audit, contact notifications, case caps.
Activation | interception, copied tokens and replay, guessed token, URL/log leak, staff misuse: 256-bit random digest, expiry/one-time transactional consume, recipient proof, approval separation, no-store/redaction/HTTPS, reissue revokes prior, per-token/source rate + hash budget, admin learns no password/PIN.
Password/PIN | account enumeration, rotating device/IP guesses, fake ID/role escalation, lockout abuse, brute-force PIN, replay: shared neutral failures and masked identifiers, per pair/IP and future aggregate settings, dummy credential checks, verified-device proof proposal, independent PIN + secret and attempt cap, atomic rotate, scoped authorization. No guarantee against volumetric DoS; private staging/live ingress rate + memory budgets and saturation tests.
Recovery | account/phone/email enumeration, reset poisoning, duplicate token reuse, abusive requests locking owner, insider: neutral response/timing, typed email never used as recovery destination, actual sender/code and prior proof as needed, case/actor limits, purpose/version/expiry, fresh and distinct approver, no reset until proof, notifications, scoped revocation/independent PIN. Admin disputes escalated; no account content disclosed.
Squatting/recycling | fraudulent number claim, stealing previous payments, race to reclaim, insider release: independently challenged sender, existing account/financial review, no auto transfer, recorded decision, approval separation, reserve/release transaction + old credential revocation, new ID only, preserve obligations; no automatic release of verified/financial account.
Add customer / multi-role | role escalation, session collision, stale tokens, other shop/order leakage: prior verified role + recent password, dedicated invitation/purpose, separate hashes and audience, one user ID, no overwrite, explicit SQL membership, notify/audit, revoke only changed scope. Admin/payout/delivery auth unaffected.

Required automated and manual evidence:
1. New test files for password policy and aggregate throttle (section 4); signed visitor and /64 tests, no account-enumeration differences beyond acknowledged immediate-registration conflict. Real Argon2 correlation/cap and memory/load tests; 60/100 rotating source/device, unknown numbers, exact one audit alert, clock advance, concurrency, known-device proof and trusted PIN during attack.
2. Onboarding RBAC: unauth/customer/driver/seller/finance/support forbidden create/approve; fresh ops/super authorized; stale admin, self-grant, same reviewer, missing docs attestation/channel proof, duplicate invite/role/phone, email conflict, no doc fields logged/stored. Synthetic cases only. Concurrent approve and activate/cancel/reissue; only one role grant. Approved new device uses own password; code expiry/reuse, wrong/missing PIN/token/ID and activation under revoked role denied.
3. Role separation: same phone and same device in independent scopes, role attaches to verified existing customer without privilege elevation of old session; session audience/secret collision regression, customer registration cannot hit seller/driver, seller cannot hit driver/admin, driver cannot hit seller/admin; verify every relevant action incl staff/owner fine/bill permissions and unrelated shop resource. Multiple shops explicit selection/unambiguous single shop compatibility; customer ordering by same user, no finance changes. Old OTP/legacy Next/document uploads fail closed in production. Admin token path and in-app delivery OTP still work.
4. Recovery: existing/unknown same generic responses and timing distributions; mismatched actual sender/code/expired attempts, code replay/new token/credential-version race, no reset from alone possession of contested number, email verification and no arbitrary recipient, reauth/dual approval, log/referrer/token redaction, notification retry without account takeover, scope-only/all-scope revocation as appropriate, revoked tokens fail all routes, no auto-login.
5. Dispute: empty shell case new user vs verified/paid/claims/other roles escalated; no customer history transfer, claimant privacy, race between applicant/customer and grant/release, financial ledger/money/IDs preserved, audit exactly once, no stale old sessions; add customer login existing staff never changes role or existing password.
6. OpenAPI examples/operation inventory and generated web types, backend and web/driver typecheck, full backend suite on exact integrated SHA (current baseline 387/387; new implementation requires a new count), production build, all route auth/concurrency tests and migration upgrade/restore. Real browser role cookies and trusted IP header behind actual ingress, native Android device PIN/GPS/push/permissions/offline, no provider or live money in local tests.
7. Operational gate: formal design approval Anish + Claude (Avinay/Bishnu review contracts); implement each later checkpoint as a separately reviewed diff. Test real WhatsApp staff matched-sender dry run with synthetic test identities; Brevo sender/domain/link verified safely; invite/recovery staffing and second-admin coverage; privacy/offline documents retention and compliance review with qualified professional; CA and Avinay accounting, Cashfree sandbox callback/refund/payments, role screens integration, auth/RBAC and native device drills. Laptop-only ₹0 staging while budget deferred; no public hosting/mock senders. Separate launch go/no-go, provider activation, infrastructure/backup monitoring and real money approval. No merge authorized by this document.

## 9. Admin screens or CLI needed before real onboarding

None of these screens exist. A small CLI can cover them first.

| Task | Backend |
|---|---|
| Confirm customer phone (WhatsApp) | Built |
| Clear a sign-in throttle | Built |
| List, create, verify, approve, cancel applications | Phase 1 |
| Issue or reissue activation (code shown once) | Phase 1 |
| Add customer login for a worker | Phase 1 (proposed) |
| Revoke a role | Phase 1 |
| Send pending "account activated" notices | Phase 1 |
| Recovery case queue and authorization | Phase 2 |
| Phone dispute queue and decisions | Phase 3 |

The page that opens from the activation link also does not exist; seller and driver owners need to plan it.

## 10. Still open

1. Should "add customer login" be built in Checkpoint 4 or later?
2. Approve the proposed revoke rules (section 2.3).
3. What if Anish or Avinay is the applicant, or one is unavailable: is the emergency path enough, or is a third admin needed?
4. Should guard thresholds move to database settings before the pilot?
5. Document-check access, retention and expiry rules (team and qualified adviser).
6. Official WhatsApp Business number, its owner and backup.

## References / review basis

Repository: [customer V1](CUSTOMER_AUTH_V1.md), [recovery plan](CUSTOMER_ACCOUNT_RECOVERY_PLAN.md), [admin access](../backend/ADMIN_ACCESS.md), [trusted bridge](BRIDGE_VISITOR_IP.md), [pilot plan](GOGAMUKH_PILOT_PLAN.md). External design checks: OWASP [Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) (neutral responses, expiry, one-time secure token); OWASP [Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) (throttling/lockout DoS and reauthentication); NIST [SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html) (blocklist and password guidance; no claim of conformity to NIST because team selected eight characters/composition). These are security recommendations, not legal/compliance certification.
