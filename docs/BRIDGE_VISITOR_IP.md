# Trusted visitor IP (production bridge)

The Next.js bridge is disabled by default. It must not be made publicly reachable until a trusted ingress is configured and tested. No paid service is needed for laptop-only development.

## Configuration (server-only)
- On Next.js, keep NIJOMART_WEB_BRIDGE_ENABLED=false until deployment checks pass. Set NIJOMART_WEB_ORIGIN and NIJOMART_API_ORIGIN as before.
- Set NIJOMART_TRUSTED_IP_HEADER explicitly on Next.js: cf-connecting-ip for Cloudflare Tunnel, true-client-ip only where Cloudflare provides it, or x-real-ip for an ingress you control that strips and replaces that header. The bridge rejects any other name, including X-Forwarded-For. Never use a browser-supplied header.
- Generate a unique 32-byte random secret as 64 hexadecimal characters locally (e.g. node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" in a private terminal). Store the same NIJOMART_BRIDGE_IP_SECRET in server-only secret settings on Next.js and Fastify. Keep it outside Git and never use NEXT_PUBLIC_. Do not reuse account, OTP or payment secrets. Rotate both ends together.
- Keep backend TRUST_PROXY=false when using signed IP assertions. Native/direct API visitors without a valid assertion are still rate limited by the socket IP. Do not enable general forwarding trust.
- In production, missing/invalid header name, missing/invalid secret or missing/invalid IP returns 503 without making any upstream request. Development may use the existing loopback fallback; the production bridge remains disabled by default elsewhere.

## Trust boundary
The signature authenticates Next.js, NOT the person or the incoming IP header. A spoofed inbound header would still be signed if the public can bypass the trusted ingress. Use a Cloudflare Tunnel with no public direct access to Next.js, or a controlled authenticated reverse proxy that overwrites the selected header and blocks direct ingress bypass. Protect the backend connection (HTTPS or strictly private loopback). Before enabling, verify two different real source IPs and attempt direct access and malicious header injection. On a cloud platform choose its supported trusted ingress; if none is available do not enable the bridge. Source: https://developers.cloudflare.com/fundamentals/reference/http-headers/

The outbound assertion is HMAC-SHA256 over a version, IP, milliseconds since epoch, exact HTTP method and path+query. Backend checks fixed-length digest in constant time, allows at most 30 seconds past and 5 seconds future clock skew, and ignores missing/bad assertions. Short lifetime limits but does not prevent replay within the window; protect internal transport, keep clocks synchronized. IPv6 addresses are canonicalized and bucketed by /64 (including direct connections); IPv4-mapped IPv6 uses the corresponding IPv4 address bucket. An IP is not a person; NAT networks may share limits. No password/MPIN/phone limits are removed. Multiple backend instances need a shared rate-limit store before scaling out.

## Registration review integration
The separate registration-mpin-review branch must not be merged without approval. When integrating it with the bridge, change the registration service call from req.ip to req.rateLimitIp (verified IP or direct socket fallback) so the signup IP quota also distinguishes real visitors. Keep all existing per-phone, account and trusted-device limits unchanged. Re-test the customer registration, device login, legacy OTP and launch guards after review.

No database migration or UI is needed for this bridge change.
