import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError } from '../errors.js';
import type { SmsSender } from './sms.js';
import type { EmailPurpose, EmailSender } from './email.js';

export type InboxKind = 'otp' | EmailPurpose;
const PHONES = new Set(Array.from({ length: 9 }, (_, i) => '+91900000010' + (i + 1)));
const EMAILS = new Set(Array.from({ length: 9 }, (_, i) => 'driver' + (i + 1) + '@nijomart.example.invalid'));

export class StagingInbox {
  constructor(private readonly root = '/tmp/nijomart-staging-auth', private readonly now = Date.now) {
    if (process.env.NODE_ENV === 'production') throw new Error('Staging inbox unavailable in production');
  }

  validate(kind: InboxKind, recipient: string): void {
    if (kind === 'otp' ? !PHONES.has(recipient) : !EMAILS.has(recipient)) {
      throw new HttpError(403, 'Recipient is not allowed in local staging');
    }
  }

  private filename(kind: InboxKind, recipient: string): string {
    this.validate(kind, recipient);
    return join(this.root, createHash('sha256').update(kind + ':' + recipient).digest('hex'));
  }

  async put(kind: InboxKind, recipient: string, value: string): Promise<void> {
    const file = this.filename(kind, recipient);
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const scratch = file + '.' + randomUUID();
    try {
      await writeFile(scratch, JSON.stringify({
        value, expiresAt: this.now() + (kind === 'otp' ? 5 : 15) * 60_000,
      }), { mode: 0o600, flag: 'wx' });
      await rename(scratch, file);
    } finally {
      await unlink(scratch).catch(() => {});
    }
  }

  async take(kind: InboxKind, recipient: string): Promise<string> {
    const file = this.filename(kind, recipient);
    const claimed = file + '.' + randomUUID();
    // Atomic claim prevents parallel operators from consuming the same message.
    await rename(file, claimed);
    try {
      const message = JSON.parse(await readFile(claimed, 'utf8')) as { value: string; expiresAt: number };
      if (!Number.isFinite(message.expiresAt) || message.expiresAt <= this.now()
        || typeof message.value !== 'string') throw new Error('Message expired or invalid');
      return message.value;
    } finally {
      await unlink(claimed);
    }
  }
}

export class StagingSmsSender implements SmsSender {
  constructor(private readonly inbox: StagingInbox) {}
  validateRecipient(phone: string): void { this.inbox.validate('otp', phone); }
  async sendOtp(phone: string, code: string): Promise<void> { await this.inbox.put('otp', phone, code); }
}

export class StagingEmailSender implements EmailSender {
  constructor(private readonly inbox: StagingInbox) {}
  validateRecipient(to: string): void { this.inbox.validate('verify_email', to); }
  async sendEmail(to: string, purpose: EmailPurpose, link: string): Promise<void> {
    await this.inbox.put(purpose, to, link);
  }
}
