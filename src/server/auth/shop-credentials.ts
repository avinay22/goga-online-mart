import "server-only";
import crypto from "crypto";
import { cookies } from "next/headers";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, isSupabaseConfigured } from "@/server/auth/session";
import {
  ACTIVE_SHOP_COOKIE,
  SELLER_SESSION_COOKIE,
  SellerSessionPayload,
  WEBSITE_SESSION_COOKIE,
  WebsiteSessionPayload,
  signSessionPayload,
  verifySessionToken,
} from "@/server/auth/tokens";

export {
  ACTIVE_SHOP_COOKIE,
  SELLER_SESSION_COOKIE,
  WEBSITE_SESSION_COOKIE,
  signSessionPayload,
  verifySessionToken,
};
export type { SellerSessionPayload, WebsiteSessionPayload };

export function hashPassword(rawPassword: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(rawPassword, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(rawPassword: string, storedHash: string): boolean {
  const [salt, hashHex] = storedHash.split(":");
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(rawPassword, salt, 64);
  const storedBuf = Buffer.from(hashHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function generateShopPassword(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (pool: string) => pool[crypto.randomInt(0, pool.length)];
  return `${pick(letters)}${pick(letters)}${pick(letters)}@${pick(digits)}${pick(digits)}${pick(digits)}${pick(digits)}`;
}

// Development-only mock credentials when Supabase is not configured
const mockCredentialsStore = new Map<
  string,
  {
    shopId: string;
    shopCode: string;
    shopUsername: string;
    shopName: string;
    passwordHash: string;
    isActive: boolean;
  }
>([
  [
    "gmk-shp-001",
    {
      shopId: "00000000-0000-4000-8000-000000000101",
      shopCode: "GMK-SHP-001",
      shopUsername: "GMK-SHP-001",
      shopName: "Demo Town General Store",
      passwordHash: hashPassword("Demo@1234"),
      isActive: true,
    },
  ],
  [
    "gmk-shp-002",
    {
      shopId: "00000000-0000-4000-8000-000000000102",
      shopCode: "GMK-SHP-002",
      shopUsername: "GMK-SHP-002",
      shopName: "Demo Town Book & Gift Corner",
      passwordHash: hashPassword("Demo@1234"),
      isActive: true,
    },
  ],
]);

export async function getWebsiteSession(): Promise<WebsiteSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(WEBSITE_SESSION_COOKIE)?.value;
  return verifySessionToken<WebsiteSessionPayload>(token);
}

export async function getSellerSession(): Promise<SellerSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SELLER_SESSION_COOKIE)?.value;
  return verifySessionToken<SellerSessionPayload>(token);
}

export async function provisionShopCredentials(params: {
  shopId: string;
  shopCode: string;
  shopName: string;
  shopUsername?: string;
  rawPassword?: string;
  createdBy?: string | null;
}): Promise<{ shop_username: string; shop_password: string }> {
  const shopUsername = (params.shopUsername?.trim() || params.shopCode).toUpperCase();
  const rawPassword = params.rawPassword?.trim() || generateShopPassword();
  const passwordHash = hashPassword(rawPassword);

  if (!isSupabaseConfigured()) {
    mockCredentialsStore.set(shopUsername.toLowerCase(), {
      shopId: params.shopId,
      shopCode: params.shopCode,
      shopUsername,
      shopName: params.shopName,
      passwordHash,
      isActive: true,
    });
    return { shop_username: shopUsername, shop_password: rawPassword };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");
  const { error } = await admin.from("shop_credentials").upsert(
    {
      shop_id: params.shopId,
      shop_username: shopUsername,
      password_hash: passwordHash,
      is_active: true,
      created_by: params.createdBy ?? null,
    },
    { onConflict: "shop_id" }
  );

  if (error) {
    throw new Error(`Failed to store shop credentials: ${error.message}`);
  }

  return { shop_username: shopUsername, shop_password: rawPassword };
}

export async function resetShopPassword(params: {
  shopId: string;
  rawPassword?: string;
}): Promise<{ shop_username: string; shop_password: string }> {
  const rawPassword = params.rawPassword?.trim() || generateShopPassword();
  const passwordHash = hashPassword(rawPassword);

  if (!isSupabaseConfigured()) {
    for (const [key, entry] of mockCredentialsStore.entries()) {
      if (entry.shopId === params.shopId) {
        entry.passwordHash = passwordHash;
        mockCredentialsStore.set(key, entry);
        return { shop_username: entry.shopUsername, shop_password: rawPassword };
      }
    }
    throw new Error("Shop credentials not found in mock store.");
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");
  const { data: existing } = await admin
    .from("shop_credentials")
    .select("shop_username")
    .eq("shop_id", params.shopId)
    .maybeSingle();

  if (existing) {
    const { error } = await admin
      .from("shop_credentials")
      .update({ password_hash: passwordHash, is_active: true })
      .eq("shop_id", params.shopId);
    if (error) throw new Error(error.message);
    return { shop_username: existing.shop_username, shop_password: rawPassword };
  }

  const { data: shop, error: shopError } = await admin
    .from("shops")
    .select("id, shop_code, shop_name")
    .eq("id", params.shopId)
    .single();
  if (shopError || !shop) {
    throw new Error("Shop not found.");
  }

  return provisionShopCredentials({
    shopId: shop.id,
    shopCode: shop.shop_code,
    shopName: shop.shop_name,
    rawPassword,
  });
}

export async function verifyShopCredentials(params: {
  shopUsername: string;
  rawPassword: string;
}): Promise<{
  shopId: string;
  shopCode: string;
  shopUsername: string;
  shopName: string;
  status: string;
} | null> {
  const normalizedUsername = params.shopUsername.trim().toLowerCase();
  if (!normalizedUsername || !params.rawPassword) return null;

  if (!isSupabaseConfigured()) {
    const entry = mockCredentialsStore.get(normalizedUsername);
    if (!entry || !entry.isActive) return null;
    if (!verifyPassword(params.rawPassword, entry.passwordHash)) return null;
    return {
      shopId: entry.shopId,
      shopCode: entry.shopCode,
      shopUsername: entry.shopUsername,
      shopName: entry.shopName,
      status: "open",
    };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");
  const { data: cred, error } = await admin
    .from("shop_credentials")
    .select(
      "shop_id, shop_username, password_hash, is_active, shop:shops(id, shop_code, shop_name, status)"
    )
    .ilike("shop_username", normalizedUsername)
    .maybeSingle();

  if (error || !cred || !cred.is_active) return null;
  if (!verifyPassword(params.rawPassword, cred.password_hash)) return null;

  const shop = Array.isArray(cred.shop) ? cred.shop[0] : cred.shop;
  if (!shop || shop.status === "suspended") return null;

  await admin
    .from("shop_credentials")
    .update({ last_login_at: new Date().toISOString() })
    .eq("shop_id", cred.shop_id);

  return {
    shopId: shop.id,
    shopCode: shop.shop_code,
    shopUsername: cred.shop_username,
    shopName: shop.shop_name,
    status: shop.status,
  };
}

export async function resolveActiveAuthorizedShop(): Promise<{
  actorId: string | null;
  shop: { id: string; shop_code: string; shop_name: string };
}> {
  const [sellerSession, websiteSession] = await Promise.all([
    getSellerSession(),
    getWebsiteSession(),
  ]);

  if (sellerSession) {
    if (isSupabaseConfigured()) {
      const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");
      const { data: shop } = await admin
        .from("shops")
        .select("id, shop_code, shop_name, status")
        .eq("id", sellerSession.shopId)
        .maybeSingle();

      if (!shop || shop.status === "suspended") {
        throw new AuthError("Shop account is inactive or suspended", 403);
      }

      return {
        actorId: websiteSession?.userId ?? null,
        shop: {
          id: shop.id,
          shop_code: shop.shop_code,
          shop_name: shop.shop_name,
        },
      };
    }

    return {
      actorId: websiteSession?.userId ?? null,
      shop: {
        id: sellerSession.shopId,
        shop_code: sellerSession.shopCode,
        shop_name: sellerSession.shopName,
      },
    };
  }

  throw new AuthError(
    "Seller sign-in required. Please log in with your Shop Number & Password.",
    401
  );
}
