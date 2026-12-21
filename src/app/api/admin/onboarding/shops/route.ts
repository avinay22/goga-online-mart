import { NextRequest, NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { z } from "zod";
import { shopOnboardingSchema } from "@/lib/validators/onboarding";
import {
  AuthError,
  isSupabaseConfigured,
  requireAdminPermission,
} from "@/server/auth/session";
import {
  approveShopOnboarding,
  createShopOnboarding,
  listOnboardedShops,
} from "@/server/services/onboarding";
import { resetShopPassword } from "@/server/auth/shop-credentials";

function handleRouteError(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.statusCode });
  }
  if (err instanceof z.ZodError) {
    return NextResponse.json(
      { error: "Validation failed", details: err.flatten().fieldErrors },
      { status: 400 }
    );
  }
  const message = err instanceof Error ? err.message : "Unexpected server error";
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function GET() {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    if (isSupabaseConfigured()) {
      await requireAdminPermission("onboarding:manage");
    }
    const result = await listOnboardedShops();
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    let actorId: string | null = null;
    if (isSupabaseConfigured()) {
      const actor = await requireAdminPermission("onboarding:manage");
      actorId = actor.userId;
    }

    const json = await req.json();
    const parsed = shopOnboardingSchema.parse(json);
    const result = await createShopOnboarding(parsed, actorId);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

const patchSchema = z.object({
  action: z.enum(["approve", "reset_password"]).optional().default("approve"),
  shop_id: z.string().uuid("Invalid shop ID"),
  shop_password: z.string().trim().max(60).optional().or(z.literal("")),
});

export async function PATCH(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    let actorId: string | null = null;
    if (isSupabaseConfigured()) {
      const actor = await requireAdminPermission("onboarding:manage");
      actorId = actor.userId;
    }

    const json = await req.json();
    const parsed = patchSchema.parse(json);

    if (parsed.action === "reset_password") {
      const credentials = await resetShopPassword({
        shopId: parsed.shop_id,
        rawPassword: parsed.shop_password || undefined,
      });
      return NextResponse.json({ shop_id: parsed.shop_id, credentials });
    }

    const result = await approveShopOnboarding(parsed.shop_id, actorId);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
