import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/server/auth/session";
import { provisionShopCredentials } from "@/server/auth/shop-credentials";
import {
  DriverOnboardingInput,
  LAUNCH_CATEGORIES,
  ShopOnboardingInput,
} from "@/lib/validators/onboarding";
import { APPROVED_SHOP_TYPES } from "@/lib/constants/categories";
import { OnboardingStatus, ShopStatus } from "@/types/database";

export interface OnboardedShopRecord {
  id: string;
  shop_code: string;
  shop_name: string;
  slug: string;
  category_slug: string;
  category_name: string;
  shop_type_code: string;
  shop_type_name: string;
  secondary_business_tags: string[];
  owner_full_name: string;
  owner_phone: string;
  area: string;
  address_line: string;
  contact_phone: string;
  agreement_reference: string;
  setup_fee_amount: number;
  setup_fee_paid: boolean;
  commission_pct: number;
  onboarding_status: OnboardingStatus;
  status: ShopStatus;
  created_at: string;
}

export interface OnboardedDriverRecord {
  user_id: string;
  full_name: string;
  phone_number: string;
  vehicle_type: string;
  vehicle_registration_number: string;
  upi_id: string;
  is_verified: boolean;
  is_online: boolean;
  created_at: string;
}

// Synthetic development-only store (used ONLY when Supabase env is not connected)
const mockShopsStore: OnboardedShopRecord[] = [
  {
    id: "00000000-0000-4000-8000-000000000101",
    shop_code: "GMK-SHP-001",
    shop_name: "Demo Town General Store",
    slug: "demo-town-general-store",
    category_slug: "grocery-daily-essentials",
    category_name: "Grocery & Daily Essentials",
    shop_type_code: "general_store",
    shop_type_name: "General Store / Kirana",
    secondary_business_tags: ["books-stationery-office", "home-kitchen-furniture"],
    owner_full_name: "Demo Owner One",
    owner_phone: "+919000000001",
    area: "Gogamukh Bazar",
    address_line: "Plot 10, Main Market Road, Gogamukh",
    contact_phone: "+919000000001",
    agreement_reference: "AVM-GMK-2026-001",
    setup_fee_amount: 1499,
    setup_fee_paid: true,
    commission_pct: 0,
    onboarding_status: "approved",
    status: "open",
    created_at: "2026-12-01T09:00:00.000Z",
  },
  {
    id: "00000000-0000-4000-8000-000000000102",
    shop_code: "GMK-SHP-002",
    shop_name: "Demo Town Book & Gift Corner",
    slug: "demo-town-book-gift-corner",
    category_slug: "books-stationery-office",
    category_name: "Books, Stationery & Office Supplies",
    shop_type_code: "books_stationery",
    shop_type_name: "Bookstore & Stationery Shop",
    secondary_business_tags: ["gifts-toys-flowers-handicrafts"],
    owner_full_name: "Demo Owner One",
    owner_phone: "+919000000001",
    area: "Station Road",
    address_line: "Shop 4, Station Road, Gogamukh",
    contact_phone: "+919000000001",
    agreement_reference: "AVM-GMK-2026-002",
    setup_fee_amount: 999,
    setup_fee_paid: true,
    commission_pct: 2,
    onboarding_status: "approved",
    status: "open",
    created_at: "2026-12-01T09:15:00.000Z",
  },
];

const mockDriversStore: OnboardedDriverRecord[] = [
  {
    user_id: "00000000-0000-4000-8000-000000000201",
    full_name: "Demo Driver One",
    phone_number: "+919000000011",
    vehicle_type: "Tum-Tum / E-Rickshaw",
    vehicle_registration_number: "AS-22-TEST-01",
    upi_id: "demodriver1@upi",
    is_verified: true,
    is_online: true,
    created_at: "2026-12-01T09:30:00.000Z",
  },
];

export function generateNextShopCode(townCode: string, existingCodes: string[]): string {
  const prefix = `${townCode.toUpperCase()}-SHP-`;
  let maxSeq = 0;
  for (const code of existingCodes) {
    if (code.startsWith(prefix)) {
      const seq = Number.parseInt(code.slice(prefix.length), 10);
      if (!Number.isNaN(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export async function listOnboardedShops(): Promise<{
  mode: "mock" | "supabase";
  shops: OnboardedShopRecord[];
}> {
  if (!isSupabaseConfigured()) {
    return { mode: "mock", shops: [...mockShopsStore] };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) return { mode: "mock", shops: [...mockShopsStore] };

  const { data, error } = await admin
    .from("shops")
    .select(
      "id, shop_code, shop_name, slug, area, address_line, contact_phone, agreement_reference, setup_fee_amount, setup_fee_paid, commission_override_pct, onboarding_status, status, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(`Failed to load shops: ${error.message}`);
  }

  const shops: OnboardedShopRecord[] = (data ?? []).map((row) => ({
    id: row.id,
    shop_code: row.shop_code,
    shop_name: row.shop_name,
    slug: row.slug,
    category_slug: "grocery-daily-essentials",
    category_name: "Configured in Catalog",
    shop_type_code: "general_store",
    shop_type_name: "General Store / Kirana",
    secondary_business_tags: [],
    owner_full_name: "Linked Seller",
    owner_phone: row.contact_phone,
    area: row.area,
    address_line: row.address_line,
    contact_phone: row.contact_phone,
    agreement_reference: row.agreement_reference || "",
    setup_fee_amount: Number(row.setup_fee_amount ?? 0),
    setup_fee_paid: Boolean(row.setup_fee_paid),
    commission_pct: Number(row.commission_override_pct ?? 0),
    onboarding_status: row.onboarding_status as OnboardingStatus,
    status: row.status as ShopStatus,
    created_at: row.created_at,
  }));

  return { mode: "supabase", shops };
}

export async function createShopOnboarding(
  input: ShopOnboardingInput,
  actorId: string | null
): Promise<{
  mode: "mock" | "supabase";
  shop: OnboardedShopRecord;
  credentials: { shop_username: string; shop_password: string };
}> {
  const category =
    LAUNCH_CATEGORIES.find((c) => c.slug === input.category_slug) ?? LAUNCH_CATEGORIES[0];
  const shopType =
    APPROVED_SHOP_TYPES.find((t) => t.code === input.shop_type_code) ?? APPROVED_SHOP_TYPES[0];
  const secondaryTags = input.secondary_business_tags ?? [];
  const commissionPct =
    typeof input.commission_override_pct === "number"
      ? input.commission_override_pct
      : category.commissionPct;

  if (!isSupabaseConfigured()) {
    const shopCode = generateNextShopCode(
      "GMK",
      mockShopsStore.map((s) => s.shop_code)
    );
    const created: OnboardedShopRecord = {
      id: crypto.randomUUID(),
      shop_code: shopCode,
      shop_name: input.shop_name,
      slug: `${toSlug(input.shop_name)}-${shopCode.toLowerCase()}`,
      category_slug: category.slug,
      category_name: category.name,
      shop_type_code: shopType.code,
      shop_type_name: shopType.name,
      secondary_business_tags: secondaryTags,
      owner_full_name: input.owner_full_name,
      owner_phone: input.owner_phone,
      area: input.area,
      address_line: input.address_line,
      contact_phone: input.contact_phone,
      agreement_reference: input.agreement_reference,
      setup_fee_amount: input.setup_fee_amount,
      setup_fee_paid: input.setup_fee_paid,
      commission_pct: commissionPct,
      onboarding_status: input.setup_fee_paid ? "agreement_signed" : "draft",
      status: "pending_approval",
      created_at: new Date().toISOString(),
    };
    mockShopsStore.unshift(created);
    const credentials = await provisionShopCredentials({
      shopId: created.id,
      shopCode: created.shop_code,
      shopName: created.shop_name,
      shopUsername: input.shop_username,
      rawPassword: input.shop_password,
      createdBy: actorId,
    });
    return { mode: "mock", shop: created, credentials };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");

  const { data: townRow, error: townErr } = await admin
    .from("towns")
    .select("id, code")
    .eq("code", "GMK")
    .single();
  if (townErr || !townRow) throw new Error("Launch town GMK not seeded");

  const { data: existingCodes } = await admin.from("shops").select("shop_code");
  const shopCode = generateNextShopCode(
    townRow.code,
    (existingCodes ?? []).map((r) => r.shop_code)
  );

  // Upsert seller profile & role
  const { data: existingProfile } = await admin
    .from("profiles")
    .select("id")
    .eq("phone_number", input.owner_phone)
    .maybeSingle();

  const ownerId = existingProfile?.id ?? crypto.randomUUID();
  if (!existingProfile) {
    const { error: profErr } = await admin.from("profiles").insert({
      id: ownerId,
      phone_number: input.owner_phone,
      email: input.owner_email || null,
      full_name: input.owner_full_name,
      is_active: true,
      is_verified: false,
    });
    if (profErr) throw new Error(`Failed to create seller profile: ${profErr.message}`);
  }

  await admin.from("user_roles").upsert(
    {
      user_id: ownerId,
      role: "seller_owner",
      is_active: true,
      granted_by: actorId,
    },
    { onConflict: "user_id,role" }
  );

  const slug = `${toSlug(input.shop_name)}-${shopCode.toLowerCase()}`;
  const onboardingStatus: OnboardingStatus = input.setup_fee_paid
    ? "agreement_signed"
    : "draft";

  const { data: shopRow, error: shopErr } = await admin
    .from("shops")
    .insert({
      shop_code: shopCode,
      town_id: townRow.id,
      shop_name: input.shop_name,
      slug,
      description: input.description || null,
      address_line: input.address_line,
      landmark: input.landmark || null,
      area: input.area,
      contact_phone: input.contact_phone,
      opening_time: `${input.opening_time}:00`,
      closing_time: `${input.closing_time}:00`,
      agreement_reference: input.agreement_reference,
      setup_fee_amount: input.setup_fee_amount,
      setup_fee_paid: input.setup_fee_paid,
      commission_override_pct:
        typeof input.commission_override_pct === "number"
          ? input.commission_override_pct
          : null,
      onboarding_status: onboardingStatus,
      status: "pending_approval",
    })
    .select()
    .single();

  if (shopErr || !shopRow) {
    throw new Error(`Failed to create shop: ${shopErr?.message}`);
  }

  await admin.from("shop_members").insert({
    shop_id: shopRow.id,
    user_id: ownerId,
    member_role: "owner",
    is_active: true,
    invited_by: actorId,
  });

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    actor_role: "admin",
    action: "shop_onboarded",
    entity_type: "shop",
    entity_id: shopRow.id,
    new_state: { shop_code: shopCode, onboarding_status: onboardingStatus },
  });

  const credentials = await provisionShopCredentials({
    shopId: shopRow.id,
    shopCode,
    shopName: shopRow.shop_name,
    shopUsername: input.shop_username,
    rawPassword: input.shop_password,
    createdBy: actorId,
  });

  return {
    mode: "supabase",
    shop: {
      id: shopRow.id,
      shop_code: shopCode,
      shop_name: shopRow.shop_name,
      slug: shopRow.slug,
      category_slug: category.slug,
      category_name: category.name,
      shop_type_code: shopType.code,
      shop_type_name: shopType.name,
      secondary_business_tags: secondaryTags,
      owner_full_name: input.owner_full_name,
      owner_phone: input.owner_phone,
      area: shopRow.area,
      address_line: shopRow.address_line,
      contact_phone: shopRow.contact_phone,
      agreement_reference: input.agreement_reference,
      setup_fee_amount: input.setup_fee_amount,
      setup_fee_paid: input.setup_fee_paid,
      commission_pct: commissionPct,
      onboarding_status: onboardingStatus,
      status: "pending_approval",
      created_at: shopRow.created_at,
    },
    credentials,
  };
}

export async function approveShopOnboarding(
  shopId: string,
  actorId: string | null
): Promise<{ mode: "mock" | "supabase"; shop: OnboardedShopRecord }> {
  if (!isSupabaseConfigured()) {
    const idx = mockShopsStore.findIndex((s) => s.id === shopId);
    if (idx === -1) throw new Error("Shop not found");
    mockShopsStore[idx] = {
      ...mockShopsStore[idx],
      onboarding_status: "approved",
      status: "open",
    };
    return { mode: "mock", shop: mockShopsStore[idx] };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");

  const { data: updated, error } = await admin
    .from("shops")
    .update({
      onboarding_status: "approved",
      status: "open",
      verified_by: actorId,
      verified_at: new Date().toISOString(),
    })
    .eq("id", shopId)
    .select()
    .single();

  if (error || !updated) {
    throw new Error(`Failed to approve shop: ${error?.message}`);
  }

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    actor_role: "admin",
    action: "shop_approved",
    entity_type: "shop",
    entity_id: shopId,
    new_state: { onboarding_status: "approved", status: "open" },
  });

  const { shops } = await listOnboardedShops();
  const found = shops.find((s) => s.id === shopId);
  if (!found) throw new Error("Approved shop not found");
  return { mode: "supabase", shop: found };
}

export async function listOnboardedDrivers(): Promise<{
  mode: "mock" | "supabase";
  drivers: OnboardedDriverRecord[];
}> {
  if (!isSupabaseConfigured()) {
    return { mode: "mock", drivers: [...mockDriversStore] };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) return { mode: "mock", drivers: [...mockDriversStore] };

  const { data, error } = await admin
    .from("delivery_profiles")
    .select(
      "user_id, vehicle_type, vehicle_registration_number, upi_id, is_verified, is_online, created_at, profile:profiles!delivery_profiles_user_id_fkey(full_name, phone_number)"
    )
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) throw new Error(`Failed to load drivers: ${error.message}`);

  const drivers: OnboardedDriverRecord[] = (data ?? []).map((row) => {
    const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
    return {
      user_id: row.user_id,
      full_name: profile?.full_name || "Driver Partner",
      phone_number: profile?.phone_number || "",
      vehicle_type: row.vehicle_type,
      vehicle_registration_number: row.vehicle_registration_number,
      upi_id: row.upi_id || "",
      is_verified: row.is_verified,
      is_online: row.is_online,
      created_at: row.created_at,
    };
  });

  return { mode: "supabase", drivers };
}

export async function createDriverOnboarding(
  input: DriverOnboardingInput,
  actorId: string | null
): Promise<{ mode: "mock" | "supabase"; driver: OnboardedDriverRecord }> {
  if (!isSupabaseConfigured()) {
    const created: OnboardedDriverRecord = {
      user_id: crypto.randomUUID(),
      full_name: input.full_name,
      phone_number: input.phone_number,
      vehicle_type: input.vehicle_type,
      vehicle_registration_number: input.vehicle_registration_number.toUpperCase(),
      upi_id: input.upi_id,
      is_verified: false,
      is_online: false,
      created_at: new Date().toISOString(),
    };
    mockDriversStore.unshift(created);
    return { mode: "mock", driver: created };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");

  const { data: existingProfile } = await admin
    .from("profiles")
    .select("id")
    .eq("phone_number", input.phone_number)
    .maybeSingle();

  const userId = existingProfile?.id ?? crypto.randomUUID();
  if (!existingProfile) {
    const { error: profErr } = await admin.from("profiles").insert({
      id: userId,
      phone_number: input.phone_number,
      full_name: input.full_name,
      is_active: true,
      is_verified: false,
    });
    if (profErr) throw new Error(`Failed to create driver profile: ${profErr.message}`);
  }

  await admin.from("user_roles").upsert(
    {
      user_id: userId,
      role: "driver",
      is_active: true,
      granted_by: actorId,
    },
    { onConflict: "user_id,role" }
  );

  const { data: drvRow, error: drvErr } = await admin
    .from("delivery_profiles")
    .insert({
      user_id: userId,
      vehicle_type: input.vehicle_type,
      vehicle_registration_number: input.vehicle_registration_number.toUpperCase(),
      driving_license_number: input.driving_license_number || null,
      upi_id: input.upi_id,
      is_verified: false,
      is_online: false,
    })
    .select()
    .single();

  if (drvErr || !drvRow) {
    throw new Error(`Failed to create delivery profile: ${drvErr?.message}`);
  }

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    actor_role: "admin",
    action: "driver_onboarded",
    entity_type: "delivery_profile",
    entity_id: userId,
    new_state: { vehicle_registration_number: drvRow.vehicle_registration_number },
  });

  return {
    mode: "supabase",
    driver: {
      user_id: userId,
      full_name: input.full_name,
      phone_number: input.phone_number,
      vehicle_type: drvRow.vehicle_type,
      vehicle_registration_number: drvRow.vehicle_registration_number,
      upi_id: drvRow.upi_id || "",
      is_verified: false,
      is_online: false,
      created_at: drvRow.created_at,
    },
  };
}

export async function verifyDriverOnboarding(
  userId: string,
  actorId: string | null
): Promise<{ mode: "mock" | "supabase"; driver: OnboardedDriverRecord }> {
  if (!isSupabaseConfigured()) {
    const idx = mockDriversStore.findIndex((d) => d.user_id === userId);
    if (idx === -1) throw new Error("Driver not found");
    mockDriversStore[idx] = { ...mockDriversStore[idx], is_verified: true };
    return { mode: "mock", driver: mockDriversStore[idx] };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");

  const { error } = await admin
    .from("delivery_profiles")
    .update({
      is_verified: true,
      verified_by: actorId,
      verified_at: new Date().toISOString(),
    })
    .eq("user_id", userId);

  if (error) throw new Error(`Failed to verify driver: ${error.message}`);

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    actor_role: "admin",
    action: "driver_verified",
    entity_type: "delivery_profile",
    entity_id: userId,
    new_state: { is_verified: true },
  });

  const { drivers } = await listOnboardedDrivers();
  const found = drivers.find((d) => d.user_id === userId);
  if (!found) throw new Error("Verified driver not found");
  return { mode: "supabase", driver: found };
}

/**
 * Retrieves all shops a registered seller phone is authorized to manage.
 * Returns empty array if the phone is not a registered seller (no public signup).
 */
export async function findAuthorizedShopsByPhone(
  phoneNumber: string
): Promise<{ mode: "mock" | "supabase"; shops: OnboardedShopRecord[] }> {
  const normalized = phoneNumber.startsWith("+91")
    ? phoneNumber
    : `+91${phoneNumber.replace(/\D/g, "").slice(-10)}`;

  if (!isSupabaseConfigured()) {
    const matches = mockShopsStore.filter(
      (s) => s.owner_phone === normalized || s.contact_phone === normalized
    );
    return { mode: "mock", shops: matches };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) return { mode: "mock", shops: [] };

  const { data: profile } = await admin
    .from("profiles")
    .select("id")
    .eq("phone_number", normalized)
    .maybeSingle();

  if (!profile) {
    return { mode: "supabase", shops: [] };
  }

  const { data: memberships } = await admin
    .from("shop_members")
    .select(
      "shop:shops(id, shop_code, shop_name, slug, area, address_line, contact_phone, agreement_reference, setup_fee_amount, setup_fee_paid, commission_override_pct, onboarding_status, status, created_at)"
    )
    .eq("user_id", profile.id)
    .eq("is_active", true);

  const shops: OnboardedShopRecord[] = (memberships ?? [])
    .map((m) => (Array.isArray(m.shop) ? m.shop[0] : m.shop))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((row) => ({
      id: row.id,
      shop_code: row.shop_code,
      shop_name: row.shop_name,
      slug: row.slug,
      category_slug: "grocery-daily-essentials",
      category_name: "Authorized Shop",
      shop_type_code: "general_store",
      shop_type_name: "General Store / Kirana",
      secondary_business_tags: [],
      owner_full_name: "Authorized Seller",
      owner_phone: normalized,
      area: row.area,
      address_line: row.address_line,
      contact_phone: row.contact_phone,
      agreement_reference: row.agreement_reference || "",
      setup_fee_amount: Number(row.setup_fee_amount ?? 0),
      setup_fee_paid: Boolean(row.setup_fee_paid),
      commission_pct: Number(row.commission_override_pct ?? 0),
      onboarding_status: row.onboarding_status as OnboardingStatus,
      status: row.status as ShopStatus,
      created_at: row.created_at,
    }));

  return { mode: "supabase", shops };
}
