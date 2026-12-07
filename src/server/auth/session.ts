import "server-only";
import { cookies } from "next/headers";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  verifySessionToken,
  WEBSITE_SESSION_COOKIE,
  WebsiteSessionPayload,
} from "@/server/auth/tokens";
import { AdminPermission, ROLE_DEFAULT_PERMISSIONS } from "@/lib/constants/permissions";
import { AppRole, AuthenticatedActor, ShopMembershipRecord } from "@/types/database";

export class AuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
  }
}

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  return (
    Boolean(url) &&
    Boolean(key) &&
    !url.includes("demo-project.supabase.co") &&
    !url.includes("demo-gogamukh.supabase.co") &&
    !key.startsWith("demo-")
  );
}

/**
 * Resolves the currently authenticated user, their active roles,
 * shop memberships, and admin permissions from the server session.
 */
export async function getAuthenticatedActor(): Promise<AuthenticatedActor | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) return null;

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  let actorUserId: string | null = !authError && user ? user.id : null;

  if (!actorUserId) {
    const cookieStore = await cookies();
    const websiteSession = verifySessionToken<WebsiteSessionPayload>(
      cookieStore.get(WEBSITE_SESSION_COOKIE)?.value
    );
    if (!websiteSession?.userId) {
      return null;
    }
    actorUserId = websiteSession.userId;
  }

  const db = !authError && user ? supabase : createAdminSupabaseClient();
  if (!db) return null;

  const [{ data: profile }, { data: roleRows }, { data: membershipRows }, { data: adminRows }] =
    await Promise.all([
      db
        .from("profiles")
        .select("id, phone_number, full_name, is_active")
        .eq("id", actorUserId)
        .single(),
      db
        .from("user_roles")
        .select("role")
        .eq("user_id", actorUserId)
        .eq("is_active", true),
      db
        .from("shop_members")
        .select(
          "id, shop_id, user_id, member_role, is_active, shop:shops(id, shop_code, shop_name, slug, status)"
        )
        .eq("user_id", actorUserId)
        .eq("is_active", true),
      db
        .from("admin_permissions")
        .select("admin_role, permissions")
        .eq("user_id", actorUserId)
        .eq("is_active", true),
    ]);

  if (!profile || !profile.is_active) {
    return null;
  }

  const roles = (roleRows ?? []).map((r) => r.role as AppRole);
  const permissionSet = new Set<string>();

  for (const role of roles) {
    for (const perm of ROLE_DEFAULT_PERMISSIONS[role] ?? []) {
      permissionSet.add(perm);
    }
  }

  for (const row of adminRows ?? []) {
    if (Array.isArray(row.permissions)) {
      for (const p of row.permissions) {
        if (typeof p === "string") permissionSet.add(p);
      }
    }
  }

  const shopMemberships = (membershipRows ?? []).map((m) => ({
    id: m.id,
    shop_id: m.shop_id,
    user_id: m.user_id,
    member_role: m.member_role as "owner" | "manager" | "staff",
    is_active: m.is_active,
    shop: Array.isArray(m.shop) ? m.shop[0] : m.shop,
  })) as ShopMembershipRecord[];

  return {
    userId: profile.id,
    phoneNumber: profile.phone_number,
    fullName: profile.full_name,
    roles,
    adminPermissions: Array.from(permissionSet),
    shopMemberships,
    isMockSession: false,
  };
}

export async function requireAuth(): Promise<AuthenticatedActor> {
  const actor = await getAuthenticatedActor();
  if (!actor) {
    throw new AuthError("Authentication required", 401);
  }
  return actor;
}

export async function requireRole(allowedRoles: AppRole[]): Promise<AuthenticatedActor> {
  const actor = await requireAuth();
  const hasMatch = actor.roles.some((r) => allowedRoles.includes(r));
  if (!hasMatch) {
    throw new AuthError("Forbidden: insufficient role privileges", 403);
  }
  return actor;
}

export async function requireShopAccess(shopId: string): Promise<AuthenticatedActor> {
  const actor = await requireAuth();
  const isAdmin = actor.roles.some((r) =>
    ["super_admin", "operations_admin"].includes(r)
  );
  if (isAdmin) return actor;

  const isMember = actor.shopMemberships.some(
    (m) => m.shop_id === shopId && m.is_active
  );
  if (!isMember) {
    throw new AuthError("Forbidden: no access to this shop", 403);
  }
  return actor;
}

export async function requireAdminPermission(
  permission: AdminPermission
): Promise<AuthenticatedActor> {
  const actor = await requireAuth();
  if (
    !actor.roles.includes("super_admin") &&
    !actor.adminPermissions.includes(permission)
  ) {
    throw new AuthError(`Forbidden: missing permission '${permission}'`, 403);
  }
  return actor;
}
