import { NextRequest, NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { MOCK_CATEGORIES, MOCK_PRODUCTS, MOCK_SHOPS } from "@/lib/mock-data";
import { APPROVED_BUSINESS_CATEGORIES } from "@/lib/constants/categories";

export async function GET(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  const { searchParams } = new URL(req.url);
  const categorySlug = searchParams.get("categorySlug")?.trim() || "";
  const subcategorySlug = searchParams.get("subcategorySlug")?.trim() || "";
  const shopSlug = searchParams.get("shopSlug")?.trim() || "";
  const query = searchParams.get("q")?.trim().toLowerCase() || "";
  const activeShopId = searchParams.get("activeShopId")?.trim() || "";

  let filtered = MOCK_PRODUCTS.filter((p) => p.is_active && p.stock_quantity > 0);

  if (categorySlug) {
    filtered = filtered.filter((p) => p.category_slug === categorySlug);
  }

  if (subcategorySlug) {
    filtered = filtered.filter((p) =>
      p.name.toLowerCase().includes(subcategorySlug.split("-")[0]) ||
      p.description.toLowerCase().includes(subcategorySlug.split("-")[0])
    );
  }

  if (shopSlug) {
    const targetShop = MOCK_SHOPS.find((s) => s.slug === shopSlug);
    if (targetShop) {
      filtered = filtered.filter((p) => p.shop_id === targetShop.id);
    } else {
      filtered = [];
    }
  }

  if (query) {
    filtered = filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.description.toLowerCase().includes(query) ||
        (p.brand || "").toLowerCase().includes(query) ||
        (p.shop_name || "").toLowerCase().includes(query)
    );
  }

  // Shops that actually have matching available products (no duplicate shop records)
  const matchingShopIds = new Set(filtered.map((p) => p.shop_id));
  const matchingShops = MOCK_SHOPS.filter((s) => matchingShopIds.has(s.id));

  // Prioritize active cart shop products separately from alternative shops
  const activeShopProducts = activeShopId
    ? filtered.filter((p) => p.shop_id === activeShopId)
    : filtered;
  const alternativeShopProducts = activeShopId
    ? filtered.filter((p) => p.shop_id !== activeShopId)
    : [];

  const categoryMeta = categorySlug
    ? APPROVED_BUSINESS_CATEGORIES.find((c) => c.slug === categorySlug) ?? null
    : null;

  return NextResponse.json({
    categories: MOCK_CATEGORIES,
    categoryMeta,
    matchingShops,
    totalCount: filtered.length,
    activeShopProducts,
    alternativeShopProducts,
    products: activeShopId
      ? [...activeShopProducts, ...alternativeShopProducts]
      : filtered,
  });
}
