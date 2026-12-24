import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { ExpoPushSender, isExpoPushToken } from '../src/services/expo-push.js';

const token = 'ExpoPushToken[synthetic_test_device_01]';
const key = 'synthetic-test-access-token';
const base = { DATABASE_URL: 'test', OTP_PEPPER: 'a'.repeat(20), AUTH_TOKEN_PEPPER: 'b'.repeat(20) };
const staging = { ...base, NODE_ENV: 'staging', LOCAL_STAGING_AUTH: 'true',
  ALLOW_MOCK_MESSAGING: 'true', PAYMENT_PROVIDER: 'off',
  DATABASE_URL: 'postgresql://nijomart:example@db:5432/nijomart_staging',
  APP_BASE_URL: 'http://localhost:3000' };
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });

describe('Expo push adapter and launch guards', () => {
  it('defaults off, requires an explicit access token and disallows test/staging credentials', () => {
    expect(loadEnv({...base,NODE_ENV:'development'}).PUSH_PROVIDER).toBe('off');
    expect(loadEnv({...base,NODE_ENV:'development',PUSH_PROVIDER:''}).PUSH_PROVIDER).toBe('off');
    expect(() => loadEnv({...base,NODE_ENV:'development',PUSH_PROVIDER:'expo'})).toThrow(/Expo push requires/);
    expect(loadEnv({...base,NODE_ENV:'development',PUSH_PROVIDER:'expo',EXPO_PUSH_ACCESS_TOKEN:key}).PUSH_PROVIDER).toBe('expo');
    expect(() => loadEnv({...base,NODE_ENV:'development',EXPO_PUSH_ACCESS_TOKEN:key})).toThrow(/Remove Expo/);
    expect(() => loadEnv({...base,NODE_ENV:'test',PUSH_PROVIDER:'expo',EXPO_PUSH_ACCESS_TOKEN:key})).toThrow(/test must disable/);
    expect(() => loadEnv({...staging,PUSH_PROVIDER:'expo',EXPO_PUSH_ACCESS_TOKEN:key})).toThrow(/LOCAL_STAGING_AUTH/);
    expect(() => loadEnv({...staging,EXPO_PUSH_ACCESS_TOKEN:key})).toThrow(/LOCAL_STAGING_AUTH/);
    expect(() => new ExpoPushSender('')).toThrow(/access token required/);
  });

  it('accepts supported opaque token formats and rejects malformed/oversized input', () => {
    expect(isExpoPushToken(token)).toBe(true);
    expect(isExpoPushToken('ExponentPushToken[legacy_synthetic_token]')).toBe(true);
    for (const invalid of ['https://attacker.invalid','ExpoPushToken[x]','ExpoPushToken[invalid token]',
      'ExpoPushToken['+'x'.repeat(129)+']', token+'\n']) {
      // JavaScript $ may match just before a trailing newline; registration
      // and sending must reject it too.
      expect(isExpoPushToken(invalid)).toBe(false);
    }
  });

  it('sends only a fixed generic wakeup to the provided token, with offer expiry', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply({data:{status:'ok',id:'ticket-01'}}));
    const sender = new ExpoPushSender(key, fetcher);
    const expiresAt = new Date('2026-12-20T10:02:00Z');
    await expect(sender.send(token,expiresAt)).resolves.toEqual({kind:'ticket',ticket:'ticket-01'});
    const [url,init] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://exp.host/--/api/v2/push/send');
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.headers).toMatchObject({Authorization:'Bearer '+key});
    expect(JSON.parse(String(init?.body))).toEqual({
      to:token,title:'New delivery offer',body:'Open NijoMart Driver to check available deliveries.',
      data:{type:'driver_offer'},priority:'high',expiration:Math.floor(+expiresAt/1000),
    });
  });

  it.each([
    [429, {}, 'retry'], [503, {}, 'retry'], [401, {}, 'failed'],
    [200, {data:{status:'error',details:{error:'DeviceNotRegistered'}}}, 'invalid'],
    [200, {data:[{status:'error',details:{error:'MessageRateExceeded'}}]}, 'retry'],
    [200, {data:{status:'error',details:{error:'InvalidCredentials'}}}, 'failed'],
    [200, {data:{status:'ok'}}, 'retry'],
  ] as const)('classifies sanitized ticket/HTTP outcomes %s %o', async (status, data, kind) => {
    const sender = new ExpoPushSender(key, vi.fn<typeof fetch>().mockResolvedValue(reply(data,status)));
    await expect(sender.send(token,new Date())).resolves.toEqual({kind});
  });

  it('retry on transport error without exposing the raw provider error', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error('private provider payload'));
    expect(await new ExpoPushSender(key,fetcher).send(token,new Date())).toEqual({kind:'retry'});
  });

  it('checks handoff receipts and distinguishes missing and unregistered devices', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({data:{}}))
      .mockResolvedValueOnce(reply({data:{ticket:{status:'ok'}}}))
      .mockResolvedValueOnce(reply({data:{ticket:{status:'error',details:{error:'DeviceNotRegistered'}}}}));
    const sender = new ExpoPushSender(key,fetcher);
    expect(await sender.receipt('ticket')).toBe('pending');
    expect(await sender.receipt('ticket')).toBe('handed_off');
    expect(await sender.receipt('ticket')).toBe('invalid');
    expect(fetcher.mock.calls[0]![0]).toBe('https://exp.host/--/api/v2/push/getReceipts');
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({ids:['ticket']});
  });
});
