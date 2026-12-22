import { NextRequest, NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { z } from "zod";
import { AuthError } from "@/server/auth/session";
import { resolveActiveAuthorizedShop } from "@/server/auth/shop-credentials";
import { sellerProductFormSchema } from "@/lib/validators/product";
import {
  createShopProduct,
  listShopProducts,
  toggleProductActive,
} from "@/server/services/seller-catalog";

function handleError(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.statusCode });
  }
  if (err instanceof z.ZodError) {
    return NextResponse.json(
      { error: err.issues[0]?.message || "Validation failed", details: err.flatten().fieldErrors },
      { status: 400 }
    );
  }
  const message = err instanceof Error ? err.message : "Seller catalog error";
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function GET() {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const { shop } = await resolveActiveAuthorizedShop();
    const result = await listShopProducts(shop.id);
    return NextResponse.json({ ...result, shop });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const { actorId, shop } = await resolveActiveAuthorizedShop();
    const json = await req.json();
    const parsed = sellerProductFormSchema.parse(json);
    const result = await createShopProduct(
      { id: shop.id, shop_code: shop.shop_code, shop_name: shop.shop_name },
      parsed,
      actorId
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}

const patchSchema = z.object({
  product_id: z.string().min(1),
  is_active: z.boolean(),
});

export async function PATCH(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const { actorId, shop } = await resolveActiveAuthorizedShop();
    const json = await req.json();
    const { product_id, is_active } = patchSchema.parse(json);
    const result = await toggleProductActive(shop.id, product_id, is_active, actorId);
    return NextResponse.json(result);
  } catch (err) {
    return handleError(err);
  }
}
