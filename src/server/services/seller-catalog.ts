import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/server/auth/session";
import {
  ApprovedCategorySlug,
  APPROVED_BUSINESS_CATEGORIES,
} from "@/lib/constants/categories";
import {
  SellerProductFormInput,
  StockAdjustmentInput,
} from "@/lib/validators/product";

export interface SellerProductRecord {
  id: string;
  shop_id: string;
  shop_code: string;
  shop_name: string;
  category_slug: ApprovedCategorySlug;
  category_name: string;
  subcategory_slug: string;
  subcategory_name: string;
  name: string;
  slug: string;
  description: string;
  brand: string;
  unit: string;
  package_size: string;
  is_prepacked: boolean;
  mrp: number;
  selling_price: number;
  stock_quantity: number;
  low_stock_threshold: number;
  image_url: string;
  is_active: boolean;
  attributes: Record<string, unknown>;
  variants: Array<{
    id: string;
    variant_name: string;
    size?: string;
    colour?: string;
    mrp: number;
    selling_price: number;
    stock_quantity: number;
  }>;
  updated_at: string;
}

export interface InventoryMovementRecord {
  id: string;
  shop_id: string;
  product_id: string;
  product_name: string;
  change_type: "manual_adjustment" | "restock" | "order_reserve" | "order_release";
  quantity_delta: number;
  previous_qty: number;
  new_qty: number;
  notes: string;
  created_at: string;
}

// Synthetic multi-category products for the demo authorised shops
const initialMockProducts: SellerProductRecord[] = [
  {
    id: "prod-demo-101",
    shop_id: "00000000-0000-4000-8000-000000000101",
    shop_code: "GMK-SHP-001",
    shop_name: "Demo Town General Store",
    category_slug: "grocery-daily-essentials",
    category_name: "Grocery & Daily Essentials",
    subcategory_slug: "packaged-rice-grains",
    subcategory_name: "Packaged Rice & Grains",
    name: "Packaged Assamese Joha Rice (Sealed 1 kg)",
    slug: "packaged-joha-rice-1kg",
    description: "Pre-packed aromatic Joha rice with fixed weight and sealed MRP pack.",
    brand: "Gogamukh Agro Pack",
    unit: "1 kg Sealed Pack",
    package_size: "1 kg",
    is_prepacked: true,
    mrp: 150,
    selling_price: 135,
    stock_quantity: 42,
    low_stock_threshold: 8,
    image_url:
      "https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=600&q=80",
    is_active: true,
    attributes: { package_size: "1 kg", is_prepacked: true },
    variants: [],
    updated_at: "2026-12-06T09:00:00.000Z",
  },
  {
    id: "prod-demo-102",
    shop_id: "00000000-0000-4000-8000-000000000101",
    shop_code: "GMK-SHP-001",
    shop_name: "Demo Town General Store",
    category_slug: "books-stationery-office",
    category_name: "Books, Stationery & Office Supplies",
    subcategory_slug: "notebooks-pens",
    subcategory_name: "Notebooks, Pens & Art",
    name: "Classmate Ruled Notebook Pack (Set of 4)",
    slug: "classmate-notebook-pack-4",
    description: "Multi-category general store item: ruled 180-page notebooks.",
    brand: "Classmate",
    unit: "Pack of 4",
    package_size: "4 Books",
    is_prepacked: true,
    mrp: 240,
    selling_price: 215,
    stock_quantity: 4,
    low_stock_threshold: 5,
    image_url:
      "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=600&q=80",
    is_active: true,
    attributes: { author: "Classmate", language: "English" },
    variants: [],
    updated_at: "2026-12-06T09:10:00.000Z",
  },
  {
    id: "prod-demo-103",
    shop_id: "00000000-0000-4000-8000-000000000102",
    shop_code: "GMK-SHP-002",
    shop_name: "Demo Town Book & Gift Corner",
    category_slug: "gifts-toys-flowers-handicrafts",
    category_name: "Gifts, Toys, Flowers & Handicrafts",
    subcategory_slug: "bamboo-tribal-handicrafts",
    subcategory_name: "Bamboo & Tribal Handicrafts",
    name: "Handcrafted Bamboo Tabletop Lamp",
    slug: "handcrafted-bamboo-lamp",
    description: "Traditional Assamese cane and bamboo lamp crafted locally.",
    brand: "Dhemaji Craft Guild",
    unit: "1 Piece",
    package_size: "1 Unit Box",
    is_prepacked: true,
    mrp: 650,
    selling_price: 540,
    stock_quantity: 11,
    low_stock_threshold: 3,
    image_url:
      "https://images.unsplash.com/photo-1513885535751-8b9238bd345a?auto=format&fit=crop&w=600&q=80",
    is_active: true,
    attributes: { material: "Treated Bamboo" },
    variants: [],
    updated_at: "2026-12-06T09:20:00.000Z",
  },
];

const initialMockMovements: InventoryMovementRecord[] = [
  {
    id: "mov-1",
    shop_id: "00000000-0000-4000-8000-000000000101",
    product_id: "prod-demo-101",
    product_name: "Packaged Assamese Joha Rice (Sealed 1 kg)",
    change_type: "restock",
    quantity_delta: 42,
    previous_qty: 0,
    new_qty: 42,
    notes: "Opening verified stock",
    created_at: "2026-12-06T09:00:00.000Z",
  },
];

const globalForCatalog = globalThis as unknown as {
  __avishanMockProducts?: SellerProductRecord[];
  __avishanMockMovements?: InventoryMovementRecord[];
};

const mockProductsStore =
  globalForCatalog.__avishanMockProducts ??
  (globalForCatalog.__avishanMockProducts = [...initialMockProducts]);

const mockMovementsStore =
  globalForCatalog.__avishanMockMovements ??
  (globalForCatalog.__avishanMockMovements = [...initialMockMovements]);

function toSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export async function listShopProducts(shopId: string): Promise<{
  mode: "mock" | "supabase";
  products: SellerProductRecord[];
}> {
  if (!isSupabaseConfigured()) {
    return {
      mode: "mock",
      products: mockProductsStore.filter((p) => p.shop_id === shopId),
    };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return { mode: "mock", products: [] };
  }

  const { data, error } = await admin
    .from("products")
    .select(
      "id, shop_id, name, slug, description, brand, unit, package_size, is_prepacked, mrp, selling_price, image_urls, is_active, product_attributes, updated_at, category:categories(slug, name), inventory(quantity_available, low_stock_threshold)"
    )
    .eq("shop_id", shopId)
    .order("updated_at", { ascending: false })
    .limit(100);

  if (error) throw new Error(`Failed to fetch shop products: ${error.message}`);

  const products: SellerProductRecord[] = (data ?? []).map((row) => {
    const cat = Array.isArray(row.category) ? row.category[0] : row.category;
    const inv = Array.isArray(row.inventory) ? row.inventory[0] : row.inventory;
    const imgs = Array.isArray(row.image_urls) ? row.image_urls : [];
    const catSlug = (cat?.slug || "grocery-daily-essentials") as ApprovedCategorySlug;
    return {
      id: row.id,
      shop_id: row.shop_id,
      shop_code: "",
      shop_name: "",
      category_slug: catSlug,
      category_name: cat?.name || catSlug,
      subcategory_slug: "",
      subcategory_name: "",
      name: row.name,
      slug: row.slug,
      description: row.description || "",
      brand: row.brand || "",
      unit: row.unit,
      package_size: row.package_size || "",
      is_prepacked: Boolean(row.is_prepacked),
      mrp: Number(row.mrp),
      selling_price: Number(row.selling_price),
      stock_quantity: Number(inv?.quantity_available ?? 0),
      low_stock_threshold: Number(inv?.low_stock_threshold ?? 5),
      image_url: typeof imgs[0] === "string" ? imgs[0] : "",
      is_active: Boolean(row.is_active),
      attributes: (row.product_attributes as Record<string, unknown>) || {},
      variants: [],
      updated_at: row.updated_at,
    };
  });

  return { mode: "supabase", products };
}

export async function createShopProduct(
  shop: { id: string; shop_code: string; shop_name: string },
  input: SellerProductFormInput,
  actorId: string | null
): Promise<{ mode: "mock" | "supabase"; product: SellerProductRecord }> {
  const cat = APPROVED_BUSINESS_CATEGORIES.find((c) => c.slug === input.category_slug)!;
  const sub = cat.subcategories.find((s) => s.slug === input.subcategory_slug);

  if (!isSupabaseConfigured()) {
    const id = `prod-${crypto.randomUUID().slice(0, 8)}`;
    const variants = (input.variants ?? []).map((v, idx) => ({
      id: `${id}-var-${idx + 1}`,
      variant_name: v.variant_name,
      size: v.size,
      colour: v.colour,
      mrp: v.mrp,
      selling_price: v.selling_price,
      stock_quantity: v.stock_quantity,
    }));

    const totalStock =
      variants.length > 0
        ? variants.reduce((sum, v) => sum + v.stock_quantity, 0)
        : input.stock_quantity;

    const record: SellerProductRecord = {
      id,
      shop_id: shop.id,
      shop_code: shop.shop_code,
      shop_name: shop.shop_name,
      category_slug: input.category_slug,
      category_name: cat.name,
      subcategory_slug: input.subcategory_slug,
      subcategory_name: sub?.name || input.subcategory_slug,
      name: input.name,
      slug: `${toSlug(input.name)}-${id.slice(-4)}`,
      description: input.description || "",
      brand: input.brand || "",
      unit: input.unit,
      package_size: input.package_size || "",
      is_prepacked: input.is_prepacked,
      mrp: input.mrp,
      selling_price: input.selling_price,
      stock_quantity: totalStock,
      low_stock_threshold: input.low_stock_threshold,
      image_url:
        input.image_url ||
        cat.imageUrl,
      is_active: input.is_active,
      attributes: input.attributes as Record<string, unknown>,
      variants,
      updated_at: new Date().toISOString(),
    };

    mockProductsStore.unshift(record);
    mockMovementsStore.unshift({
      id: `mov-${crypto.randomUUID().slice(0, 8)}`,
      shop_id: shop.id,
      product_id: record.id,
      product_name: record.name,
      change_type: "restock",
      quantity_delta: totalStock,
      previous_qty: 0,
      new_qty: totalStock,
      notes: "Initial product creation",
      created_at: new Date().toISOString(),
    });

    return { mode: "mock", product: record };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");

  const { data: catRow, error: catErr } = await admin
    .from("categories")
    .select("id")
    .eq("slug", input.category_slug)
    .single();
  if (catErr || !catRow) throw new Error("Category not seeded in Supabase");

  const slug = `${toSlug(input.name)}-${crypto.randomUUID().slice(0, 6)}`;
  const { data: prodRow, error: prodErr } = await admin
    .from("products")
    .insert({
      shop_id: shop.id,
      category_id: catRow.id,
      name: input.name,
      slug,
      description: input.description || null,
      brand: input.brand || null,
      unit: input.unit,
      package_size: input.package_size || null,
      is_prepacked: input.is_prepacked,
      mrp: input.mrp,
      selling_price: input.selling_price,
      image_urls: input.image_url ? [input.image_url] : [cat.imageUrl],
      is_active: input.is_active,
      product_attributes: input.attributes,
    })
    .select()
    .single();

  if (prodErr || !prodRow) {
    throw new Error(`Failed to create product: ${prodErr?.message}`);
  }

  await admin.from("inventory").insert({
    product_id: prodRow.id,
    quantity_available: input.stock_quantity,
    quantity_reserved: 0,
    low_stock_threshold: input.low_stock_threshold,
  });

  await admin.from("inventory_movements").insert({
    product_id: prodRow.id,
    actor_id: actorId,
    change_type: "restock",
    quantity_delta: input.stock_quantity,
    previous_qty: 0,
    new_qty: input.stock_quantity,
    notes: "Initial product creation",
  });

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    actor_role: "seller",
    action: "product_created",
    entity_type: "product",
    entity_id: prodRow.id,
    new_state: { name: prodRow.name, selling_price: prodRow.selling_price, stock: input.stock_quantity },
  });

  const { products } = await listShopProducts(shop.id);
  const created = products.find((p) => p.id === prodRow.id);
  if (!created) throw new Error("Created product lookup failed");
  return { mode: "supabase", product: created };
}

export async function toggleProductActive(
  shopId: string,
  productId: string,
  isActive: boolean,
  actorId: string | null
): Promise<{ mode: "mock" | "supabase"; product: SellerProductRecord }> {
  if (!isSupabaseConfigured()) {
    const idx = mockProductsStore.findIndex(
      (p) => p.id === productId && p.shop_id === shopId
    );
    if (idx === -1) throw new Error("Product not found for this shop");
    mockProductsStore[idx] = {
      ...mockProductsStore[idx],
      is_active: isActive,
      updated_at: new Date().toISOString(),
    };
    return { mode: "mock", product: mockProductsStore[idx] };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");

  const { error } = await admin
    .from("products")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", productId)
    .eq("shop_id", shopId);

  if (error) throw new Error(`Failed to update product status: ${error.message}`);

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    actor_role: "seller",
    action: isActive ? "product_activated" : "product_deactivated",
    entity_type: "product",
    entity_id: productId,
    new_state: { is_active: isActive },
  });

  const { products } = await listShopProducts(shopId);
  const updated = products.find((p) => p.id === productId);
  if (!updated) throw new Error("Updated product not found");
  return { mode: "supabase", product: updated };
}

export async function listShopInventory(shopId: string): Promise<{
  mode: "mock" | "supabase";
  products: SellerProductRecord[];
  movements: InventoryMovementRecord[];
}> {
  const { mode, products } = await listShopProducts(shopId);

  if (!isSupabaseConfigured()) {
    return {
      mode,
      products,
      movements: mockMovementsStore.filter((m) => m.shop_id === shopId),
    };
  }

  return { mode, products, movements: [] };
}

export async function adjustShopStock(
  shopId: string,
  input: StockAdjustmentInput,
  actorId: string | null
): Promise<{
  mode: "mock" | "supabase";
  product: SellerProductRecord;
  movement: InventoryMovementRecord;
}> {
  if (!isSupabaseConfigured()) {
    const idx = mockProductsStore.findIndex(
      (p) => p.id === input.product_id && p.shop_id === shopId
    );
    if (idx === -1) throw new Error("Product not found for this shop");

    const prev = mockProductsStore[idx].stock_quantity;
    const next = Math.max(0, prev + input.delta);
    mockProductsStore[idx] = {
      ...mockProductsStore[idx],
      stock_quantity: next,
      updated_at: new Date().toISOString(),
    };

    const movement: InventoryMovementRecord = {
      id: `mov-${crypto.randomUUID().slice(0, 8)}`,
      shop_id: shopId,
      product_id: input.product_id,
      product_name: mockProductsStore[idx].name,
      change_type: input.delta > 0 ? "restock" : "manual_adjustment",
      quantity_delta: next - prev,
      previous_qty: prev,
      new_qty: next,
      notes: input.reason,
      created_at: new Date().toISOString(),
    };
    mockMovementsStore.unshift(movement);
    return { mode: "mock", product: mockProductsStore[idx], movement };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");

  const { data: prodRow } = await admin
    .from("products")
    .select("id, name")
    .eq("id", input.product_id)
    .eq("shop_id", shopId)
    .single();
  if (!prodRow) throw new Error("Product not found in this shop");

  const { data: invRow } = await admin
    .from("inventory")
    .select("quantity_available")
    .eq("product_id", input.product_id)
    .single();

  const prev = Number(invRow?.quantity_available ?? 0);
  const next = Math.max(0, prev + input.delta);

  await admin
    .from("inventory")
    .update({ quantity_available: next, updated_at: new Date().toISOString() })
    .eq("product_id", input.product_id);

  const { data: movRow } = await admin
    .from("inventory_movements")
    .insert({
      product_id: input.product_id,
      actor_id: actorId,
      change_type: input.delta > 0 ? "restock" : "manual_adjustment",
      quantity_delta: next - prev,
      previous_qty: prev,
      new_qty: next,
      notes: input.reason,
    })
    .select()
    .single();

  const { products } = await listShopProducts(shopId);
  const updated = products.find((p) => p.id === input.product_id)!;
  return {
    mode: "supabase",
    product: updated,
    movement: {
      id: movRow?.id || crypto.randomUUID(),
      shop_id: shopId,
      product_id: input.product_id,
      product_name: prodRow.name,
      change_type: input.delta > 0 ? "restock" : "manual_adjustment",
      quantity_delta: next - prev,
      previous_qty: prev,
      new_qty: next,
      notes: input.reason,
      created_at: movRow?.created_at || new Date().toISOString(),
    },
  };
}
