import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { configuredMessaging } from '../src/services/messaging-providers.js';

const base = { DATABASE_URL: 'test', OTP_PEPPER: 'a'.repeat(20), AUTH_TOKEN_PEPPER: 'b'.repeat(20) };
const staging = {
  ...base, NODE_ENV: 'staging', LOCAL_STAGING_AUTH: 'true',
  ALLOW_MOCK_MESSAGING: 'true', PAYMENT_PROVIDER: 'off',
  DATABASE_URL: 'postgresql://nijomart:example@db:5432/nijomart_staging',
  APP_BASE_URL: 'http://localhost:3000',
};
const real = {
  ...base, NODE_ENV: 'production', SMS_PROVIDER: 'msg91', EMAIL_PROVIDER: 'brevo',
  MSG91_AUTH_KEY: 'dummy', MSG91_TEMPLATE_ID: 'dummy',
  BREVO_API_KEY: 'dummy', BREVO_SENDER_EMAIL: 'sender@example.invalid',
  APP_BASE_URL: 'https://example.invalid',
};
describe('launch guards', () => {
  it('refuses to start production with mock SMS and email', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/real SMS and email provider/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', ALLOW_MOCK_MESSAGING: 'true' })).toThrow(/LOCAL_STAGING_AUTH/);
  });
  it('isolates Cashfree test payments from production, demo auth and real payouts', () => {
    const sandbox = { ...base, NODE_ENV: 'sandbox', SMS_PROVIDER: 'off', EMAIL_PROVIDER: 'brevo',
      BREVO_API_KEY: 'dummy', BREVO_SENDER_EMAIL: 'sender@example.invalid',
      CORS_ORIGIN: 'https://sandbox.nijomart.in', APP_BASE_URL: 'https://sandbox.nijomart.in',
      PAYMENT_PROVIDER: 'cashfree_sandbox', CASHFREE_CLIENT_ID: 'dummy', CASHFREE_CLIENT_SECRET: 'dummy' };
    expect(loadEnv(sandbox).PAYMENT_PROVIDER).toBe('cashfree_sandbox');
    for (const change of [{ CASHFREE_CLIENT_SECRET: '' }, { PAYMENT_PROVIDER: 'mock' },
      { LOCAL_STAGING_AUTH: 'true' }, { ENABLE_MANUAL_DRIVER_PAYOUTS: 'true' },
      { APP_BASE_URL: 'https://pilot.nijomart.in' }, { SMS_PROVIDER: 'mock' }]) {
      expect(() => loadEnv({ ...sandbox, ...change })).toThrow(/sandbox/);
    }
  });

  it('allows synthetic messages only in the isolated staging configuration', () => {
    expect(loadEnv(staging).LOCAL_STAGING_AUTH).toBe(true);
    expect(() => loadEnv({ ...staging, NODE_ENV: 'production' })).toThrow(/Production cannot enable/);
    expect(() => loadEnv({ ...real, LOCAL_STAGING_AUTH: 'true' })).toThrow(/Production cannot enable/);
    expect(() => loadEnv({ ...staging, LOCAL_STAGING_AUTH: 'false' })).toThrow(/staging requires/);
  });
  it.each([
    { ALLOW_MOCK_MESSAGING: 'false' }, { NODE_ENV: 'development' },
    { DATABASE_URL: 'postgresql://nijomart:example@db:5432/nijomart' },
    { DATABASE_URL: 'postgresql://nijomart:example@db:5432/nijomart_staging?host=elsewhere' },
    { DATABASE_URL: 'postgresql://nijomart:example@evil:5432/nijomart_staging' },
    { CORS_ORIGIN: 'http://localhost:3000,https://external.example' },
    { APP_BASE_URL: 'http://localhost.evil.example' },
    { TRUST_PROXY: 'true' }, { PAYMENT_PROVIDER: 'cashfree_sandbox' },
    { SMS_PROVIDER: 'msg91' }, { EMAIL_PROVIDER: 'brevo' },
    { CASHFREE_CLIENT_SECRET: 'dummy' }, { GOOGLE_ROUTES_API_KEY: 'dummy' },
    { MSG91_AUTH_KEY: 'dummy' }, { BREVO_API_KEY: 'dummy' },
  ])('refuses unsafe local staging overrides %o', override => {
    expect(() => loadEnv({ ...staging, ...override })).toThrow(/LOCAL_STAGING_AUTH/);
  });
  it('requires both real providers and complete configuration', () => {
    expect(loadEnv(real).EMAIL_PROVIDER).toBe('brevo');
    for (const key of ['MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID', 'BREVO_API_KEY', 'BREVO_SENDER_EMAIL']) {
      expect(() => loadEnv({ ...real, [key]: '' })).toThrow();
    }
    expect(() => loadEnv({ ...real, SMS_PROVIDER: 'mock' })).toThrow();
    expect(() => loadEnv({ ...real, EMAIL_PROVIDER: 'mock' })).toThrow();
    expect(() => loadEnv({ ...real, APP_BASE_URL: 'http://example.invalid' })).toThrow();
    expect(() => loadEnv({ ...real, MSG91_OTP_VARIABLE: 'mobiles' })).toThrow();
    expect(() => loadEnv({ ...real, NODE_ENV: 'test' })).toThrow(/test must use mock/);
  });
  it('permits explicitly disabled SMS but never uses mock in production', async () => {
    const off=loadEnv({...real,SMS_PROVIDER:'off',MSG91_AUTH_KEY:'',MSG91_TEMPLATE_ID:''});
    expect(off.SMS_PROVIDER).toBe('off');
    const sms=configuredMessaging(off).smsSender;
    await expect(sms.sendOtp('+919876541221','483729')).rejects.toThrow('SMS verification is unavailable');
    expect(()=>loadEnv({...real,SMS_PROVIDER:'off'})).toThrow(/Remove MSG91/);
    expect(()=>loadEnv({...real,SMS_PROVIDER:'off',MSG91_AUTH_KEY:'',MSG91_TEMPLATE_ID:'',EMAIL_PROVIDER:'mock'})).toThrow();
  });
  it('refuses the production sender factory even if a caller bypasses environment parsing', () => {
    const env = loadEnv(staging);
    expect(() => configuredMessaging({ ...env, NODE_ENV: 'production' })).toThrow(/Production requires real messaging/);
    expect(() => configuredMessaging({ ...loadEnv(real), SMS_PROVIDER: 'mock' })).toThrow();
  });
  it('keeps development and test unaffected and requires NODE_ENV', () => {
    expect(loadEnv({ ...base, NODE_ENV: 'development' }).NODE_ENV).toBe('development');
    expect(loadEnv({ ...base, NODE_ENV: 'test' }).NODE_ENV).toBe('test');
    expect(() => loadEnv({ ...base })).toThrow(/NODE_ENV/);
  });
});
