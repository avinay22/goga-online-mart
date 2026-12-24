// Entrypoint for the reviewed SDK 57 candidate. The SDK 54-specific Metro/tar checks remain in stage8c-launch-safety-review.
// Run from repo root after a clean locked dependency installation; synthetic only.
await import('./check-driver-toolchain.mjs');
await import('./check-driver-sdk.mjs');
