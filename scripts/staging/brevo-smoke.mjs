import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BrevoEmailSender } from '../../backend/src/services/messaging-providers.ts';

if (process.argv.length !== 3 || process.argv[2] !== '--send-one-test-to-sender') {
  console.error('Real send disabled. Run with --send-one-test-to-sender only after owner approval.');
  process.exit(1);
}
const requireBackend = createRequire(resolve('backend/package.json'));
const lab = requireBackend('dotenv').parse(readFileSync('.env.provider-lab'));
const key = lab.BREVO_API_KEY?.trim();
const sender = lab.BREVO_SENDER_EMAIL?.trim();
if (!key || !sender || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender)) {
  console.error('Fill BREVO_API_KEY and BREVO_SENDER_EMAIL in ignored .env.provider-lab first.');
  process.exit(1);
}
try {
  // Single explicit send, only to the verified sender's own inbox. No auth tokens.
  await new BrevoEmailSender(key, sender, 'NijoMart Test').sendEmail(
    sender, 'verify_email', 'https://example.invalid/nijomart-test-link-not-for-use',
  );
  console.log('PASS: Brevo accepted the one test email. Confirm receipt in the sender inbox.');
} catch {
  console.error('Brevo did not confirm acceptance. Inspect the dashboard without sharing secrets.');
  process.exitCode = 1;
}
