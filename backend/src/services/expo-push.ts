// Fixed Expo Push Service endpoints; no URL, content or recipients from arbitrary callers.
export const expoPushTokenPattern = /^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{16,128}\]$/;
export const isExpoPushToken = (token: string) => expoPushTokenPattern.test(token);

type SendResult = { kind: 'ticket'; ticket: string } | { kind: 'invalid' | 'failed' | 'retry' };
type ReceiptResult = 'handed_off' | 'invalid' | 'failed' | 'pending';
export interface DriverPushSender {
  send(token: string, expiresAt: Date): Promise<SendResult>;
  receipt(ticket: string): Promise<ReceiptResult>;
}

type ExpoItem = { status?: unknown; id?: unknown; details?: { error?: unknown } };
type ExpoResponse = { data?: unknown };
type Fetcher = typeof fetch;

export class ExpoPushSender implements DriverPushSender {
  constructor(private readonly accessToken: string, private readonly fetcher: Fetcher = fetch) {
    if (!accessToken.trim()) throw new Error('Expo access token required');
  }

  private async request(path: 'send' | 'getReceipts', body: unknown):
    Promise<{ kind: 'ok'; data: unknown } | { kind: 'failed' | 'retry' }> {
    try {
      const response = await this.fetcher('https://exp.host/--/api/v2/push/' + path, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { Authorization: 'Bearer ' + this.accessToken,
          'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        return { kind: response.status === 429 || response.status >= 500 ? 'retry' : 'failed' };
      }
      const result = await response.json() as ExpoResponse;
      return { kind: 'ok', data: result?.data };
    } catch {
      // Never log network exceptions, tokens, credentials or provider bodies.
      return { kind: 'retry' };
    }
  }

  async send(token: string, expiresAt: Date): Promise<SendResult> {
    if (!isExpoPushToken(token) || !Number.isFinite(+expiresAt)) return { kind: 'failed' };
    const result = await this.request('send', {
      to: token,
      title: 'New delivery offer',
      body: 'Open NijoMart Driver to check available deliveries.',
      data: { type: 'driver_offer' },
      priority: 'high',
      expiration: Math.floor(+expiresAt / 1000),
    });
    if (result.kind !== 'ok') return result;
    // Expo returns a single ticket object for a single message.
    const item = (Array.isArray(result.data) ? result.data[0] : result.data) as ExpoItem | undefined;
    if (item?.status === 'ok' && typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(item.id)) {
      return { kind: 'ticket', ticket: item.id };
    }
    if (item?.status !== 'error') return { kind: 'retry' };
    switch (item.details?.error) {
      case 'DeviceNotRegistered': return { kind: 'invalid' };
      case 'MessageRateExceeded': return { kind: 'retry' };
      default: return { kind: 'failed' };
    }
  }

  async receipt(ticket: string): Promise<ReceiptResult> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(ticket)) return 'failed';
    const result = await this.request('getReceipts', { ids: [ticket] });
    // Even permanent HTTP errors do not establish failed handoff. Keep polling
    // within the retention window so an operator can repair credentials.
    if (result.kind !== 'ok') return 'pending';
    const map = result.data as Record<string, ExpoItem> | undefined;
    const item = map && Object.hasOwn(map, ticket) ? map[ticket] : undefined;
    if (item?.status === 'ok') return 'handed_off';
    if (item?.status === 'error') {
      return item.details?.error === 'DeviceNotRegistered' ? 'invalid' : 'failed';
    }
    return 'pending';
  }
}
