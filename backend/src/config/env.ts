import 'dotenv/config';
import { z } from 'zod';

const booleanFromEnv = z.preprocess((val) => {
  if (val === undefined || val === '') {
    return undefined;
  }
  if (typeof val === 'boolean') {
    return val;
  }
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }
  }
  return val;
}, z.boolean().default(false));

const optionalSecret = z.preprocess(
  (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
  z.string().trim().min(1).optional(),
);

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().min(1).default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'staging', 'sandbox', 'production']),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  APP_BASE_URL: z.string().default(''),
  TRUST_PROXY: booleanFromEnv,
  NIJOMART_BRIDGE_IP_SECRET: z.preprocess(v => v === '' ? undefined : v, z.string().regex(/^[a-fA-F0-9]{64}$/).optional()),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  OTP_PEPPER: z.string().min(16, 'OTP_PEPPER must be at least 16 characters'),
  AUTH_TOKEN_PEPPER: z
    .string()
    .min(16, 'AUTH_TOKEN_PEPPER must be at least 16 characters'),
  ADMIN_TOTP_KEY: z.preprocess(v => v === "" ? undefined : v, z.string().regex(/^[a-fA-F0-9]{64}$/).optional()),
  GOOGLE_ROUTES_API_KEY: z.string().trim().optional(),
  SMS_PROVIDER: z.enum(['mock', 'msg91', 'off']).default('mock'),
  EMAIL_PROVIDER: z.enum(['mock', 'brevo']).default('mock'),
  MSG91_AUTH_KEY: optionalSecret,
  MSG91_TEMPLATE_ID: optionalSecret,
  MSG91_OTP_VARIABLE: z.preprocess(value => value === '' ? undefined : value, z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,31}$/).refine(
    name => !['mobiles', 'constructor', 'prototype'].includes(name),
  ).default('VAR1')),
  BREVO_API_KEY: optionalSecret,
  BREVO_SENDER_EMAIL: z.preprocess(
    value => value === '' ? undefined : value,
    z.string().email().optional(),
  ),
  BREVO_SENDER_NAME: z.preprocess(value => value === '' ? undefined : value, z.string().trim().min(1).default('NijoMart')),
  // Only the isolated local Docker staging environment may run a synthetic inbox.
  ALLOW_MOCK_MESSAGING: booleanFromEnv,
  LOCAL_STAGING_AUTH: booleanFromEnv,
  ENABLE_MANUAL_DRIVER_PAYOUTS: booleanFromEnv,
  PAYOUT_ENCRYPTION_KEY: z.preprocess(v => v === '' ? undefined : v, z.string().regex(/^[a-fA-F0-9]{64}$/).optional()),
  PUSH_PROVIDER: z.preprocess(v => v === '' ? undefined : v, z.enum(['off','expo']).default('off')),
  EXPO_PUSH_ACCESS_TOKEN: optionalSecret,
  PAYMENT_PROVIDER: z.enum(['', 'mock', 'off', 'cashfree_sandbox']).default(''),
  CASHFREE_CLIENT_ID: z.string().trim().optional(),
  CASHFREE_CLIENT_SECRET: z.string().trim().optional(),
  // Used only for the local mock.
  PAYMENT_WEBHOOK_SECRET: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.string().min(16, 'PAYMENT_WEBHOOK_SECRET must be at least 16 characters').optional(),
  ),
});

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Parse and validate runtime environment variables from process.env.
 * Throws without logging secret values if required variables are missing.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const env = parsed.data;
  const invalid = (message: string): never => {
    throw new Error('Invalid environment configuration: ' + message);
  };
  if (env.NODE_ENV === 'sandbox') {
    if (env.PAYMENT_PROVIDER !== 'cashfree_sandbox' || !env.CASHFREE_CLIENT_ID ||
        !env.CASHFREE_CLIENT_SECRET || env.PAYMENT_WEBHOOK_SECRET || env.LOCAL_STAGING_AUTH ||
        env.ALLOW_MOCK_MESSAGING || env.ENABLE_MANUAL_DRIVER_PAYOUTS || env.TRUST_PROXY ||
        env.SMS_PROVIDER !== 'off' || env.EMAIL_PROVIDER !== 'brevo' || env.PUSH_PROVIDER !== 'off' ||
        env.APP_BASE_URL !== 'https://sandbox.nijomart.in' || env.CORS_ORIGIN !== env.APP_BASE_URL) {
      invalid('Isolated sandbox requires Cashfree test credentials and the private sandbox origin.');
    }
  }
  if (env.ENABLE_MANUAL_DRIVER_PAYOUTS && (!env.PAYOUT_ENCRYPTION_KEY || env.LOCAL_STAGING_AUTH || env.NODE_ENV === 'staging' || env.PAYMENT_PROVIDER !== 'off')) {
    invalid('Manual driver payouts require a dedicated encryption key, PAYMENT_PROVIDER=off and non-staging configuration.');
  }
  if (env.NIJOMART_BRIDGE_IP_SECRET && env.TRUST_PROXY) invalid('Signed bridge IP requires TRUST_PROXY=false.');
  const mock = env.SMS_PROVIDER === 'mock' || env.EMAIL_PROVIDER === 'mock';
  if (env.NODE_ENV === 'production' && (env.LOCAL_STAGING_AUTH || env.ALLOW_MOCK_MESSAGING)) {
    invalid('Production cannot enable LOCAL_STAGING_AUTH or mock messaging overrides.');
  }
  if (env.NODE_ENV === 'staging' && !env.LOCAL_STAGING_AUTH) {
    invalid('staging requires LOCAL_STAGING_AUTH.');
  }
  if (env.LOCAL_STAGING_AUTH) {
    let db: URL | undefined;
    try { db = new URL(env.DATABASE_URL); } catch { /* fail closed below */ }
    const localOrigin = (value: string): boolean => {
      try {
        const u = new URL(value);
        return ['http:', 'https:'].includes(u.protocol)
          && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
          && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash;
      } catch { return false; }
    };
    if (env.NODE_ENV !== 'staging' || !env.ALLOW_MOCK_MESSAGING
      || env.SMS_PROVIDER !== 'mock' || env.EMAIL_PROVIDER !== 'mock'
      || env.PAYMENT_PROVIDER !== 'off' || env.TRUST_PROXY
      || !db || !['postgres:', 'postgresql:'].includes(db.protocol)
      || db.hostname !== 'db' || db.port !== '5432' || db.username !== 'nijomart'
      || !db.password || db.pathname !== '/nijomart_staging' || db.search || db.hash
      || !localOrigin(env.APP_BASE_URL)
      || !env.CORS_ORIGIN.split(',').every(origin => localOrigin(origin.trim()))
      || env.MSG91_AUTH_KEY || env.MSG91_TEMPLATE_ID || env.BREVO_API_KEY
      || env.BREVO_SENDER_EMAIL || env.CASHFREE_CLIENT_ID || env.CASHFREE_CLIENT_SECRET
      || env.PAYMENT_WEBHOOK_SECRET || env.GOOGLE_ROUTES_API_KEY
      || env.PUSH_PROVIDER !== 'off' || env.EXPO_PUSH_ACCESS_TOKEN) {
      invalid('LOCAL_STAGING_AUTH requires isolated local staging, mock providers, loopback origins and no external credentials.');
    }
  } else {
    if (env.ALLOW_MOCK_MESSAGING) invalid('Mock messaging override requires LOCAL_STAGING_AUTH.');
    if (env.NODE_ENV === 'production' && mock) invalid('production needs a real SMS and email provider, or explicitly disabled SMS with real email');
    if (env.NODE_ENV === 'test' && (env.SMS_PROVIDER !== 'mock' || env.EMAIL_PROVIDER !== 'mock')) {
      invalid('test must use mock messaging providers');
    }
  }
  if (env.NODE_ENV === 'test' && (env.PUSH_PROVIDER !== 'off' || env.EXPO_PUSH_ACCESS_TOKEN)) {
    invalid('test must disable external push delivery');
  }
  if (env.PUSH_PROVIDER === 'expo' && !env.EXPO_PUSH_ACCESS_TOKEN) {
    invalid('Expo push requires a server access token');
  }
  if (env.PUSH_PROVIDER === 'off' && env.EXPO_PUSH_ACCESS_TOKEN) {
    invalid('Remove Expo push credentials when push delivery is off');
  }
  if (env.SMS_PROVIDER === 'off' && (env.MSG91_AUTH_KEY || env.MSG91_TEMPLATE_ID)) {
    invalid('Remove MSG91 credentials when SMS delivery is explicitly off');
  }
  if (env.SMS_PROVIDER === 'msg91' && (!env.MSG91_AUTH_KEY || !env.MSG91_TEMPLATE_ID)) {
    invalid('MSG91 requires an auth key and approved template ID');
  }
  if (env.EMAIL_PROVIDER === 'brevo') {
    if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) invalid('Brevo requires an API key and verified sender');
    let appUrl: URL | undefined;
    try { appUrl = new URL(env.APP_BASE_URL); } catch { /* fail closed below */ }
    if (!appUrl || appUrl.protocol !== 'https:' || appUrl.username || appUrl.password
      || appUrl.search || appUrl.hash || appUrl.pathname !== '/') {
      invalid('Brevo requires an HTTPS APP_BASE_URL origin');
    }
  }
  return env;
}
