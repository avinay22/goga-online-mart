import { NextRequest, NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { z } from "zod";
import { driverOnboardingSchema } from "@/lib/validators/onboarding";
import {
  AuthError,
  isSupabaseConfigured,
  requireAdminPermission,
} from "@/server/auth/session";
import {
  createDriverOnboarding,
  listOnboardedDrivers,
  verifyDriverOnboarding,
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
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    if (isSupabaseConfigured()) {
      await requireAdminPermission("drivers:manage");
    }
    const result = await listOnboardedDrivers();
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
      const actor = await requireAdminPermission("drivers:manage");
      actorId = actor.userId;
    }

    const json = await req.json();
    const parsed = driverOnboardingSchema.parse(json);
    const result = await createDriverOnboarding(parsed, actorId);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

const verifySchema = z.object({
  user_id: z.string().uuid("Invalid driver user ID"),
});

export async function PATCH(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    let actorId: string | null = null;
    if (isSupabaseConfigured()) {
      const actor = await requireAdminPermission("drivers:manage");
      actorId = actor.userId;
    }

    const json = await req.json();
    const { user_id } = verifySchema.parse(json);
    const result = await verifyDriverOnboarding(user_id, actorId);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
