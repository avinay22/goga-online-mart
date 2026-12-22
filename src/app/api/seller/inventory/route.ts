import { NextRequest, NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { z } from "zod";
import { AuthError } from "@/server/auth/session";
import { resolveActiveAuthorizedShop } from "@/server/auth/shop-credentials";
import { stockAdjustmentSchema } from "@/lib/validators/product";
import {
  adjustShopStock,
  listShopInventory,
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
  const message = err instanceof Error ? err.message : "Inventory error";
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function GET() {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const { shop } = await resolveActiveAuthorizedShop();
    const result = await listShopInventory(shop.id);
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
    const parsed = stockAdjustmentSchema.parse(json);
    const result = await adjustShopStock(shop.id, parsed, actorId);
    return NextResponse.json(result);
  } catch (err) {
    return handleError(err);
  }
}
