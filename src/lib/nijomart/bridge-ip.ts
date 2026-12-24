// Server-only visitor IP assertion. No NEXT_PUBLIC_ variables or browser credentials.
import { createHmac } from "node:crypto";
import { isIP } from "node:net";

const trustedHeaders = new Set(["cf-connecting-ip", "true-client-ip", "x-real-ip"]);
export function trustedVisitor(headers: Headers, configured: string | undefined, secret: string | undefined) {
  // These names are acceptable ONLY behind an ingress which overwrites them
  // and prevents direct access to Next.js. Never select X-Forwarded-For.
  const name = configured?.toLowerCase();
  if (!name || !trustedHeaders.has(name) || !secret || !/^[a-fA-F0-9]{64}$/.test(secret)) return;
  const ip = headers.get(name);
  if (!ip || ip.length > 45 || ip.includes("%") || !isIP(ip)) return;
  return { ip, secret };
}

export function signVisitor(visitor: { ip: string; secret: string }, method: string, target: string, now = Date.now()) {
  const timestamp=String(now);
  const signature=createHmac("sha256",Buffer.from(visitor.secret,"hex"))
    .update(JSON.stringify(["nm-bridge-ip-v1",visitor.ip,timestamp,method,target]))
    .digest("hex");
  return {
    "x-nijomart-client-ip":visitor.ip,
    "x-nijomart-client-ts":timestamp,
    "x-nijomart-client-signature":signature,
  };
}
