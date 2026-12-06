import { NextRequest, NextResponse } from "next/server";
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

const approveSchema = z.object({
  shop_id: z.string().uuid("Invalid shop ID"),
});

export async function PATCH(req: NextRequest) {
  try {
    let actorId: string | null = null;
    if (isSupabaseConfigured()) {
      const actor = await requireAdminPermission("onboarding:manage");
      actorId = actor.userId;
    }

    const json = await req.json();
    const { shop_id } = approveSchema.parse(json);
    const result = await approveShopOnboarding(shop_id, actorId);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
