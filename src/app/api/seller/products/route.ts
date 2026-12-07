import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import {
  AuthError,
  getAuthenticatedActor,
  isSupabaseConfigured,
  requireShopAccess,
} from "@/server/auth/session";
import { findAuthorizedShopsByPhone } from "@/server/services/onboarding";
import { sellerProductFormSchema } from "@/lib/validators/product";
import {
  createShopProduct,
  listShopProducts,
  toggleProductActive,
} from "@/server/services/seller-catalog";

async function resolveActiveAuthorizedShop() {
  const cookieStore = await cookies();
  const activeShopId = cookieStore.get("avishan_active_shop_id")?.value ?? null;

  if (isSupabaseConfigured()) {
    const actor = await getAuthenticatedActor();
    if (!actor) throw new AuthError("Seller authentication required", 401);
    const { shops } = await findAuthorizedShopsByPhone(actor.phoneNumber);
    const shop =
      shops.find((s) => s.id === activeShopId) ??
      (shops.length >= 1 ? shops[0] : null);
    if (!shop) throw new AuthError("No authorised shop found for seller", 403);
    await requireShopAccess(shop.id);
    return { actorId: actor.userId, shop };
  }

  const phone = cookieStore.get("avishan_seller_phone")?.value ?? "+919000000001";
  const { shops } = await findAuthorizedShopsByPhone(phone);
  const shop =
    shops.find((s) => s.id === activeShopId) ??
    (shops.length >= 1 ? shops[0] : null);
  if (!shop) throw new AuthError("No authorised shop found for seller", 403);
  return { actorId: null, shop };
}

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
  try {
    const { shop } = await resolveActiveAuthorizedShop();
    const result = await listShopProducts(shop.id);
    return NextResponse.json({ ...result, shop });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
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
