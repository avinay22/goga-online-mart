import "server-only";
import crypto from "crypto";

export const WEBSITE_SESSION_COOKIE = "avishan_website_session";
export const SELLER_SESSION_COOKIE = "avishan_seller_session";
export const ACTIVE_SHOP_COOKIE = "avishan_active_shop_id";

export interface WebsiteSessionPayload {
  userId: string;
  phoneNumber: string;
  fullName: string;
  role: string;
  issuedAt: number;
}

export interface SellerSessionPayload {
  shopId: string;
  shopCode: string;
  shopUsername: string;
  shopName: string;
  phoneNumber: string;
  issuedAt: number;
}

function getSigningSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "avishan-mart-local-dev-signing-secret"
  );
}

export function signSessionPayload<T extends object>(payload: T): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken<T>(token: string | undefined | null): T | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}
