# Provider activation checklist

Local Docker staging is synthetic-only. It must never read the provider lab
file or deliver real SMS/email. Keep PAYMENT_PROVIDER=off in this Compose
environment. Users and OTPs in local staging are disposable.

## First: Google Routes demo key (no billing)

1. Visit https://developers.google.com/maps/demo-key and sign in with a
   personal Google account. Request a Maps Demo Key, without adding billing.
2. From the repository root, run `notepad .env.provider-lab`. Fill in
   GOOGLE_ROUTES_API_KEY only; save and close. This is ignored by Git.
3. Run `node --import ./backend/node_modules/tsx/dist/loader.mjs scripts/staging/google-routes-smoke.mjs`
   from the repository root. This makes exactly one computeRoutes request using
   fixed synthetic/public test coordinates, never customer data. A fallback
   distance is a failed integration test, not a success.
4. Leave the key unused by the staging backend. A production project later
   needs approved billing/quotas, monitoring and API/application restrictions.

Verified on 20 December 2026: one real demo-key computeRoutes request
returned 2377 metres, source maps, without fallback. Staging remains isolated.

## Brevo (free plan)

Create a free account at https://www.brevo.com/. Verify the account and a
sender you control. In account settings, find Senders, Domains & Dedicated IPs
and SMTP & API. Generate an API key for the isolated lab, and enter
BREVO_API_KEY and BREVO_SENDER_EMAIL in .env.provider-lab. For production,
own a NijoMart sending domain, verify/authenticate it with the DNS records
Brevo requests (DKIM/DMARC as applicable), review quotas, and use a reviewed
HTTPS APP_BASE_URL where the email verification and password reset screens
are actually deployed. The adapter is not a guarantee of inbox delivery.
Do not enable real mail in Docker staging or send a message without agreeing
on a test recipient. Review email delivery/recovery monitoring before launch.

When authorized by the account owner, the isolated smoke script sends only
one synthetic verification message to the configured sender's own inbox.
The dummy link intentionally uses example.invalid, with no real token.
Run once after the owner approves:
node --import ./backend/node_modules/tsx/dist/loader.mjs scripts/staging/brevo-smoke.mjs --send-one-test-to-sender
Provider acceptance does not prove inbox delivery. Check the inbox manually.

## MSG91 (India)

Create a free account at https://msg91.com/in/ and check pricing and
eligibility with support before paying. No account, DLT registration, header,
or template approval has been completed by this code change.

### India DLT registration, operator approval and MSG91 mapping

1. Choose an operator's DLT portal, e.g. Airtel
   (https://www.airtel.in/business/commercial-communication/home) or Vi
   (https://www.vilpower.in/). Register the actual NijoMart legal entity as
   Principal Entity (PE). Follow the operator's current document checklist:
   legal/registration and identity evidence, business address, authorization
   for the representative and any brand proof it requests. Confirm documents
   and fees with the operator before submitting. Do not invent company details.
   Save the approved PE/Entity ID securely.
2. On the DLT portal initiate a Principal Entity–Telemarketer (PE–TM) chain.
   Use the current MSG91 telemarketer identifiers from its official guide:
   https://msg91.com/en/help/dlt-registration-in-india/pe-tm-chain-binding-on-dlt.
   Wait for MSG91's acceptance and confirm the final chain on the portal.
   Verify active status before attempting OTP traffic.
3. In Header/Sender ID registration, propose a brand-matching six-letter
   header (e.g. NIJOMT, only a candidate). Check availability and supply
   brand/organization proof if requested. Select the appropriate service
   category with the operator; do not classify a marketplace login OTP as
   a banking transaction. Record the approved header and ID.
4. Register the OTP content template under the approved header/category.
   Proposed content: "NijoMart verification code is {#var#}. Do not share
   this code with anyone." Use the operator's variable syntax, exact
   approved wording and approved brand/header. Wait for approval and keep
   the DLT Content Template ID. Do not change punctuation or add marketing
   text without approval.
5. In MSG91, add/map the approved sender header and PE ID for India.
   See https://msg91.com/en/help/dlt-registration-in-india/map-your-dlt-entity-pe-id-with-dlt-approved-header-sender-id.
   Create/map the SMS Flow to the approved DLT content template ID, header,
   category and PE ID, with the exact OTP variable name (default VAR1, or
   the actual name selected in MSG91). The MSG91 Flow ID is distinct from
   the DLT operator's content template ID.
6. Confirm the chain, header, content template and Flow are active;
   confirm SMS Flow pricing (the separate OTP product price is indicative).
   Generate a scoped authentication key as available. Store MSG91_AUTH_KEY,
   MSG91_TEMPLATE_ID (MSG91 Flow ID) and MSG91_OTP_VARIABLE only in the
   ignored local provider lab or approved secret manager. Do not paste keys
   into chat or commit them.
7. Only after owner approval, test a single delivery to the owner's consented
   number, verify the approved content and delivery status, and review the
   limits and failure behavior before enabling real OTP delivery. The backend
   generates and verifies the code; MSG91 is delivery-only.

Provider references checked 20 December 2026:
- https://msg91.com/en/help/dlt-registration-in-india/step-by-step-guide-to-implement-dlt-in-sms
- https://msg91.com/help/dlt-registration-in-india/dlt-process
- https://msg91.com/en/help/dlt-registration-in-india/pe-tm-chain-binding-on-dlt
- https://msg91.com/en/help/dlt-registration-in-india/dlt-faqs

Do not purchase credits, register a paid DLT service, or activate the sender
until the owner approves. Provider and operator requirements can change.

## Cashfree (sandbox only, finance stream)

Create an account via https://merchant.cashfree.com/ and use Test/Sandbox
mode. In Payment Gateway developer settings obtain test App ID and Secret
Key. Put them into CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET in the
ignored lab file. Do not activate live payment, add bank/payout credentials,
or expose a public webhook on the laptop. The finance stream must review
sandbox checkout/refund/webhook state and a separate integration environment
before keys are used. No changes to settlement implementation were made here.

## Secret handling

The lab file is deliberately not loaded by the API or Compose. It must be
Git-ignored, excluded from Docker context, and never copied into a handoff,
logs, screenshots or chat. Do not activate a provider merely because its key
is present. Keep test and production credentials distinct.
