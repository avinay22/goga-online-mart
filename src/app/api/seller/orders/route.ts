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
import {
  listOrdersForShop,
  transitionSellerOrder,
} from "@/server/services/seller-orders";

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

const transitionSchema = z
  .object({
    order_id: z.string().min(1, "Order ID required"),
    action: z.enum(["accept", "preparing", "ready_for_pickup", "reject"]),
    rejection_reason: z.string().trim().max(240).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === "reject" && (!data.rejection_reason || data.rejection_reason.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejection_reason"],
        message: "A valid rejection reason is required",
      });
    }
  });

function handleError(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.statusCode });
  }
  if (err instanceof z.ZodError) {
    return NextResponse.json(
      { error: err.issues[0]?.message || "Validation failed" },
      { status: 400 }
    );
  }
  const message = err instanceof Error ? err.message : "Seller order error";
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function GET() {
  try {
    const { shop } = await resolveActiveAuthorizedShop();
    const result = await listOrdersForShop(shop.id);
    return NextResponse.json({ ...result, shop });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { actorId, shop } = await resolveActiveAuthorizedShop();
    const json = await req.json();
    const parsed = transitionSchema.parse(json);
    const result = await transitionSellerOrder(
      shop.id,
      parsed.order_id,
      parsed.action,
      parsed.rejection_reason,
      actorId
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleError(err);
  }
}
