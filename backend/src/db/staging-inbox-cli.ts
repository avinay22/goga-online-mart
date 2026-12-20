import { loadEnv } from '../config/env.js';
import { StagingInbox, type InboxKind } from '../services/staging-inbox.js';

async function main(): Promise<void> {
  const env = loadEnv();
  if (env.NODE_ENV !== 'staging' || !env.LOCAL_STAGING_AUTH) throw new Error('Local staging only');
  const [kind, recipient, ...extra] = process.argv.slice(2);
  if (!kind || !recipient || extra.length || !['otp', 'verify_email', 'reset_password'].includes(kind)) {
    throw new Error('Usage: staging-inbox-cli <otp|verify_email|reset_password> <synthetic recipient>');
  }
  console.log(await new StagingInbox().take(kind as InboxKind, recipient));
}
main().catch(() => {
  console.error('Staging inbox unavailable, expired, already consumed, or invalid arguments.');
  process.exitCode = 1;
});
