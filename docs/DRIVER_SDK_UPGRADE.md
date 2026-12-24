# Driver SDK and toolchain upgrade — isolated review

22 December 2026 (IST). Branch stage8c-driver-sdk-review, forked from stage8c-launch-safety-review (712b122). Existing anish, finance, push, launch safety and production bridge review branches are not changed. This experiment is intended to address the driver dependency advisories without forcing mismatched Expo/React Native/native module versions. No app screens, business workflows or native permission policies are intentionally modified.

## Method

Expo recommends incremental SDK upgrades; see https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/ and SDK-specific release notes. At each step install the target SDK, run Expo's dependency alignment, typecheck, perform the online dependency compatibility check, record npm audit --omit=dev findings, and export an Android production JS bundle in an isolated worktree. The test script does not contact a live NijoMart backend or use real environment credentials. Keep the current stable branch until the candidate is reviewed and native tested. Do not use npm audit fix --force or downgrade to obsolete SDK just to suppress an advisory.

SDK 54's previous targeted Metro/PostCSS overrides were scoped to that older release; remove them during the SDK upgrade rather than pinning old Metro packages globally. The SDK 54 tar v8 override was already rejected in the prior review because it broke the installed CLI's extraction API. SDK 55 removes that tar dependency, but adds Zod-related audit findings in the CLI's transitive chain; do not treat removal of tar alone as remediation.

## Verified checkpoints

- Prior SDK 54 / RN 0.81.5: latest baseline audit on 21 December = 6 package findings (5 moderate, 1 high tar). Historical counts varied as advisories changed. Prior Android JS bundle passed, no native verification.
- SDK 55.0.32 / RN 0.83.10 / React 19.2.0: typecheck, online Expo dependency compatibility and Android JS export passed (588 modules). Audit 6 package findings (3 moderate, 3 high); high through zod 3.25.76, @expo/cli and expo. SDK 55 is not a release candidate merely because tar disappeared.
- SDK 56.0.24 / RN 0.85.3 / React 19.2.3: dependency install completed, audit 6 package findings (3 moderate, 3 high) through same Zod chain. Typecheck, online Expo dependency compatibility and Android JS export passed (577 modules). Still not a security release candidate.

## Native and production release gates

The laptop currently has Java but no configured Android SDK or adb; the existing Android 8 phone has insufficient storage for Expo Go. The Expo SDK 58 reference lists Android 7+ support (https://docs.expo.dev/versions/v58.0.0/), but that is not evidence that NijoMart works on this particular device. SDK 55+ also requires React Native's New Architecture (https://docs.expo.dev/guides/new-architecture/).

Before adopting any candidate: review the final lockfile and Expo/React Native changes; validate with Expo Doctor, native Android build using an approved installed toolchain or separately approved build service, and physical phone(s), preferably including the lowest supported Android version used by pilot drivers. Confirm actual app startup/login/PIN/logout and secure storage; GPS and online/offline lifecycle; notification permissions/background delivery; offer expiry/acceptance, pickup and delivery proof; network loss/reconnect; no forbidden release/transfer or money behavior. Test the reviewed combined branch with push support once integrated. Production EXPO_PUBLIC_API_URL must be the actual approved HTTPS Fastify ingress, not loopback or a laptop tunnel.

Use the shared pilot/operations runbook and release review. No publication, cloud builds, payment, provider credential setup, UI changes or main/anish merges are authorized by this trial.

## SDK 57 checkpoint (22 December 2026 IST)

- Previous install attempts were interrupted by registry TLS reset (ECONNRESET) and Windows cleanup warnings; cached registry metadata also initially lacked newly published Babel versions. Recovered by pre-aligning direct modules using Expo's bundledNativeModules.json, refreshing registry metadata, generating the lockfile, and running a clean npm ci. No TLS/security bypass, npm force audit fix or downgrade.
- SDK 57.0.34 / RN 0.86.3: clean install (472 packages), online Expo compatibility check, driver typecheck and Android JS bundle (591 modules, 1.5 MB) passed.
- npm audit --omit=dev: 13 affected package records (11 high, 2 moderate). Most high records descend from plist 3.1.1 via simple-plist/xcode in Expo configuration tools; moderate minimatch through Expo fingerprint. These are package records, not 13 independent vulnerabilities. SDK 57 is not the final security candidate. Native APK/device verification not performed.

## SDK 58 trial and final candidate selection

- SDK 58.1.4 / RN 0.88.2 installed after Expo's coordinated compatibility alignment. Production dependency audit remained 13 affected packages (11 high, 2 moderate), same plist/minimatch chains as SDK 57. Driver typecheck failed because RN 0.88 removes the StatusBar backgroundColor prop used by existing App.tsx. No screen/UI changes were authorized or made. Rejected SDK 58 instead of editing UI for no audit improvement.
- Restored the locally saved, verified SDK 57 package/lock checkpoint. Scoped npm overrides ONLY at simple-plist -> plist 5.1.2 and @expo/fingerprint -> minimatch 11.0.21. These versions cross the original dependency major ranges and are explicit review decisions, not upstream Expo pins or blanket overrides. plist 5.1.2 also includes a follow-up fix for incomplete remediation in 5.0.1 (https://github.com/TooTallNate/plist.js/releases); minimatch 11 uses changed matcher internals (https://github.com/isaacs/minimatch/blob/main/changelog.md). Do not assume compatibility merely because package audit passes.
- Clean install: 471 packages, Expo 57.0.34 / RN 0.86.3. npm audit --omit=dev returned 0 affected packages (0 info/low/moderate/high/critical) at test time.
- Actual installed consumer tests: xcode/simple-plist XML and binary round trips, plist XML build/parse, two deterministic Android project fingerprints with matching hash and empty diff through Expo fingerprint, actual Expo config-plugin introspection checking unchanged app identity. All passed. Driver typecheck, online Expo dependency compatibility check and production Android JS export (591 modules, 1.5 MB) passed after patches. Existing driver App.tsx and app configuration unchanged.
- Reproduce from repo root in an isolated checkout with no real env files: npm --prefix driver-app ci; npm --prefix driver-app audit; node scripts/staging/check-driver-deps.mjs. The historical SDK 54 Metro/tar check remains unchanged on stage8c-launch-safety-review. New wrapper runs the SDK 57 toolchain and JS checks. This verifies only the current advisory database, installed build tooling and JS export; native Android/iOS build, actual Android phone behavior, push integration and combined backend/driver workflows remain release gates. Do not force a merge or distribute the app on this evidence alone.

Final repeat run: full npm audit (including dev dependencies) 0/0/0/0/0 findings, npm ls --depth=0 exited 0, Expo Doctor 21/21 checks passed, combined check-driver-deps wrapper exited 0 (all toolchain checks, typecheck, online Expo compatibility and repeated Android JS export). Node v24.14.1. No native toolchain installation or paid build; no native app release approval. No integration with finance/push/bridge branches or new DB migrations; full combined Stage 8C tests remain deferred as agreed.
