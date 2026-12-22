import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

export function canonicalClientIp(ip: string): string {
  // Prevent alternate IPv6 spellings or mapped IPv4 from creating extra buckets.
  if (isIP(ip) !== 6 || ip.includes('%')) return ip;
  const host = new URL('http://[' + ip + ']/').hostname.slice(1,-1);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!mapped) return host;
  const first=parseInt(mapped[1]!,16), second=parseInt(mapped[2]!,16);
  return [first>>8,first&255,second>>8,second&255].join('.');
}

/** Bucket IPv6 privacy addresses by network prefix; keep IPv4 addresses distinct. */
export function clientRateLimitBucket(ip: string): string {
  const canonical=canonicalClientIp(ip.split('%')[0]!);
  if (isIP(canonical)!==6) return canonical;
  const [left,right]=canonical.split('::');
  const head=left ? left.split(':') : [];
  const tail=right ? right.split(':') : [];
  const groups=right===undefined ? head : [...head,...Array<string>(8-head.length-tail.length).fill('0'),...tail];
  return groups.slice(0,4).map(h=>parseInt(h,16).toString(16)).join(':')+'::/64';
}

/** Valid only for the signed method and exact request target, at most 30s old. */
export function verifiedBridgeIp(request: FastifyRequest, secret: string | undefined, nowMs: number): string | undefined {
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) return;
  const ip=request.headers['x-nijomart-client-ip'];
  const timestamp=request.headers['x-nijomart-client-ts'];
  const signature=request.headers['x-nijomart-client-signature'];
  // Reject duplicates, lists, zone IDs, malformed timestamps and non-hex signatures.
  if (typeof ip!=='string' || ip.length>45 || ip.includes('%') || !isIP(ip)
      || typeof timestamp!=='string' || !/^\d{13}$/.test(timestamp)
      || typeof signature!=='string' || !/^[a-fA-F0-9]{64}$/.test(signature)) return;
  const age=nowMs-Number(timestamp);
  if (!Number.isFinite(age) || age>30_000 || age< -5_000) return;
  const expected=createHmac('sha256',Buffer.from(secret,'hex'))
    .update(JSON.stringify(['nm-bridge-ip-v1',ip,timestamp,request.method,request.url])).digest();
  const supplied=Buffer.from(signature,'hex');
  // Both are exactly 32 bytes due to validation above.
  if (!timingSafeEqual(expected,supplied)) return;
  return canonicalClientIp(ip);
}
