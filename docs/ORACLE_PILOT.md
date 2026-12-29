# NijoMart private deployment decisions

[Hosted web runbook](HOSTED_PILOT.md) · [Local testing](LOCAL_BACKEND.md) · [Admin enrollment](../backend/ADMIN_ACCESS.md)

Use a dedicated NijoMart business tenancy, Oracle Cloud Always Free for the private test, nijomart.in as the intended domain and online checkout only. Keep COD and live transfers unavailable. No account, site, domain or provider activation is created by these files.

## 1. Rehearse before provisioning

Use a clean checkout with Git history, Docker Compose v2, Node 26, Git, tar and OpenSSL. On x86 use Docker Desktop with Linux ARM64 emulation or an ARM64 runner. Run from the repository root.

    npm ci --prefix backend
    npm run api:check
    node scripts/staging/check-sandbox.mjs
    node scripts/staging/pilot-flows.mjs --all
    node scripts/staging/drill-pilot.mjs --arm64

The last command downloads Linux ARM64 variants by digest. It builds the web and API, verifies running architecture, checks PostgreSQL migrations, Caddy client certificates, login and recovery, runs an encrypted local Restic restore and exercises rollback to the previous API on the same schema. The isolated test uses no Oracle account. Repeat on native ARM before inviting users. Preserve the approved commit SHA and test results.

## 2. Create one private host

1. Assign named operators under the business account and enable MFA. Keep recovery material offline. Verify the home region before signup. Mumbai (ap-mumbai-1) and Hyderabad (ap-hyderabad-1) are options subject to capacity. Never switch to paid capacity automatically.
2. Check [Always Free limits](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) and existing tenancy usage. If available, choose one eligible VM.Standard.A1.Flex, Ubuntu 24.04 ARM64, 2 OCPUs, 12 GB memory, 100 GB boot disk. Confirm zero estimated charge, including networking and storage. Avoid resources funded only by trial credits. If capacity is unavailable, keep testing locally.
3. Use a dedicated network and restrict management access to operators. Provide a private VPN path for invited devices. Limit TCP 443 to that path and SSH to operator addresses. Never publish PostgreSQL, the backend or the web container directly. Check both OCI network rules and host access. Allow outbound DNS, time sync and required HTTPS destinations. Do not activate a public checkout or expose a callback port.
4. Verify uname -m reports aarch64, free space and time synchronization. As root in a clean root-owned checkout of a reviewed commit run bash deploy/pilot/install.sh bootstrap. Check Docker Compose version. Follow [the host instructions](HOSTED_PILOT.md) for staging, deployment, timers, backup and rollback. No live traffic until all acceptance checks pass.

## 3. Private DNS and certificates

Register nijomart.in under the business account after price approval. Use pilot.nijomart.in for the payment-disabled pilot. In private DNS map this name to PILOT_BIND, the VPN IPv4 address. Use the same address on the server and tester VPN. Do not enable a TLS-terminating DNS proxy. Use a trusted server certificate issued via DNS validation, or a private CA trusted on every invited device and the VM. Check the exact hostname, full chain and expiry.

Keep fullchain.pem, key.pem and team-ca.pem in /etc/nijomart/tls with restricted access. Issue unique client certificates and a separate probe certificate. Keep signing keys offline. Test that the hostname works with a tester certificate, fails without one, and is unreachable outside the VPN. Rehearse revocation and renewal. Use the actual Brevo sender and the approved WhatsApp contact. First admin verification is manual. Native Expo connectivity needs a separate approved endpoint and phone testing.

## 4. OCI Object Storage and cost monitoring

Create a dedicated private Standard bucket for Restic, with an operator-approved identity scoped to this bucket. Generate an S3 customer secret key for that identity and use the tenancy namespace, not the tenancy display name. Put credentials only in /etc/nijomart/restic.env (root, 0600). See [OCI S3 compatibility](https://docs.oracle.com/en-us/iaas/Content/Object/Tasks/s3compatibleapi.htm) and deploy/pilot/restic.env.example. Replace the example region everywhere. Keep the generated RESTIC_PASSWORD in a separate recovery store.

Initialize the repository once. Run backup and restore-test using the installed host script. Compare the restored data with the expected test records. Verify read, write, listing, locks, pruning and actual costs before scheduling. A local restore does not validate the OCI endpoint. Maintain a separate encrypted copy outside the tenancy and preserve product media independently.

* A 31-day month at 2 OCPUs and 12 GB uses 1,488 OCPU-hours and 8,928 GB-hours. Compare with the published 1,500 and 9,000 monthly allowance across the tenancy. Avoid concurrent A1 servers.
* Review combined boot and block usage against 200 GB. Check the console's current Object Storage tier and API limits. Count old versions, partial uploads, snapshots and restore downloads. Check available RAM for the temporary restore and /run dump. Adjust retention before storage fills.
* Configure [OCI budgets](https://docs.oracle.com/en-us/iaas/Content/Billing/Concepts/budgetsoverview.htm) and alerts to the business account. Budgets are soft alerts evaluated periodically. Check actual usage and forecast daily during the pilot, including non-free resources, outbound traffic and backup requests. Never rely on an alert as a spending cap.
* Check disk, CPU, memory, certificate expiry, service health and backup heartbeats. Review every missed heartbeat. Idle instances may be reclaimed. Keep a verified restore path and do not manufacture load.

## 5. Optional private payment sandbox

The ordinary production-mode pilot remains payment-disabled. It cannot complete a paid checkout. The sandbox is a separate disposable environment with test identities and no real funds. Do not use an additional VM beyond the free allowance. Use an isolated local VM or a dedicated test host instead of running the two profiles concurrently on the same address.

1. Obtain Cashfree test credentials and confirm [domain approval](https://www.cashfree.com/docs/payments/online/web/redirect) for sandbox.nijomart.in. Use synthetic orders, approved test phone numbers and a controlled test email inbox. Brevo may send actual email. Use no live credentials.
2. On a dedicated clean Ubuntu test machine install Docker and Git as above. Set up private DNS and certificates for sandbox.nijomart.in. Copy deploy/pilot/sandbox.env.example to /etc/nijomart-sandbox/host.env and protect it with ownership root and mode 0600. Generate each of the six local secrets separately using openssl rand -hex 32. Supply the private bind IP, test credentials and contact settings privately. Keep the shell clear of conflicting exported configuration. Never print rendered Compose config.
3. In a clean approved checkout run the following as root. The check builds both images and validates configuration and certificates. Start creates a separate Compose project and volume. Stop preserves test data.

       bash deploy/pilot/sandbox.sh check
       bash deploy/pilot/sandbox.sh start
       bash deploy/pilot/sandbox.sh stop

4. Confirm TLS admission and denial, register a test customer and use the sandbox modal. Submit only product quantities, quote, address and optional delivery slot. Payment initiation and reattempt accept no method or amount. Confirm both failure and success by retrieving server payment status. A closed modal is never proof of payment. Test failed attempt followed by success, unresolved payment, duplicate notification, expiry, late capture, cancellation and refund. Compare inventory, ledger and provider records.
5. A private mTLS site cannot directly receive public Cashfree callbacks. Keep that boundary. Use status reconciliation and local signed-event tests until an independently reviewed callback design is available. [Test webhooks](https://www.cashfree.com/docs/payments/online/webhooks/overview) before considering live processing. This temporary stack has no production backup schedule.

## 6. Live launch gate

After merchant approval, plan a distinct live adapter and explicit enablement with separate credentials, approved domains, reviewed callback delivery, provider reconciliation, support procedures, reversal handling and payout approvals. Require signed events, verified order, amount and currency, idempotency and a tested disable switch. Verify live-provider API version and refund behavior before implementation. Confirm taxes, terms, privacy and refund policies with the owners. No live switch or real transaction is included.
