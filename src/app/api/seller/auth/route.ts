import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { indianPhoneSchema, otpCodeSchema } from "@/lib/validators/common";
import {
  getAuthenticatedActor,
  isSupabaseConfigured,
} from "@/server/auth/session";
import { findAuthorizedShopsByPhone } from "@/server/services/onboarding";

const SELLER_PHONE_COOKIE = "avishan_seller_phone";
const ACTIVE_SHOP_COOKIE = "avishan_active_shop_id";

const loginPayloadSchema = z.object({
  action: z.literal("login"),
  phone_number: indianPhoneSchema,
  otp_code: otpCodeSchema,
});

const selectShopPayloadSchema = z.object({
  action: z.literal("select_shop"),
  shop_id: z.string().uuid("Invalid shop ID"),
});

const logoutPayloadSchema = z.object({
  action: z.literal("logout"),
});

const postSchema = z.discriminatedUnion("action", [
  loginPayloadSchema,
  selectShopPayloadSchema,
  logoutPayloadSchema,
]);

export async function GET() {
  try {
    const cookieStore = await cookies();
    const activeShopId = cookieStore.get(ACTIVE_SHOP_COOKIE)?.value ?? null;

    if (isSupabaseConfigured()) {
      const actor = await getAuthenticatedActor();
      if (!actor) {
        return NextResponse.json({
          mode: "supabase",
          authenticated: false,
          activeShopId: null,
          shops: [],
        });
      }
      const { shops } = await findAuthorizedShopsByPhone(actor.phoneNumber);
      const validActive =
        shops.find((s) => s.id === activeShopId)?.id ??
        (shops.length === 1 ? shops[0].id : null);

      return NextResponse.json({
        mode: "supabase",
        authenticated: shops.length > 0,
        phoneNumber: actor.phoneNumber,
        activeShopId: validActive,
        shops,
      });
    }

    // Development mock session (uses registered phone cookie, defaults to demo seller for preview)
    const mockPhone = cookieStore.get(SELLER_PHONE_COOKIE)?.value ?? "+919000000001";
    const { shops } = await findAuthorizedShopsByPhone(mockPhone);
    const validActive =
      shops.find((s) => s.id === activeShopId)?.id ??
      (shops.length >= 1 ? shops[0].id : null);

    return NextResponse.json({
      mode: "mock",
      authenticated: shops.length > 0,
      phoneNumber: mockPhone,
      activeShopId: validActive,
      shops,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to resolve seller session";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
    const parsed = postSchema.parse(json);
    const cookieStore = await cookies();

    if (parsed.action === "logout") {
      const res = NextResponse.json({ success: true, redirectTo: "/seller/login" });
      res.cookies.delete(SELLER_PHONE_COOKIE);
      res.cookies.delete(ACTIVE_SHOP_COOKIE);
      return res;
    }

    if (parsed.action === "login") {
      const { mode, shops } = await findAuthorizedShopsByPhone(parsed.phone_number);

      if (shops.length === 0) {
        return NextResponse.json(
          {
            error:
              "No seller account or authorized shop found for this phone number. Public seller registration is disabled; please contact AVISHAN MART Admin.",
          },
          { status: 403 }
        );
      }

      const redirectTo = shops.length === 1 ? "/seller/dashboard" : "/seller/select-shop";
      const res = NextResponse.json({
        mode,
        authenticated: true,
        shops,
        activeShopId: shops.length === 1 ? shops[0].id : null,
        redirectTo,
      });

      res.cookies.set(SELLER_PHONE_COOKIE, parsed.phone_number, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });

      if (shops.length === 1) {
        res.cookies.set(ACTIVE_SHOP_COOKIE, shops[0].id, {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 30,
        });
      } else {
        res.cookies.delete(ACTIVE_SHOP_COOKIE);
      }

      return res;
    }

    // action === "select_shop"
    const currentPhone = isSupabaseConfigured()
      ? (await getAuthenticatedActor())?.phoneNumber
      : cookieStore.get(SELLER_PHONE_COOKIE)?.value ?? "+919000000001";

    if (!currentPhone) {
      return NextResponse.json({ error: "Seller authentication required" }, { status: 401 });
    }

    const { shops } = await findAuthorizedShopsByPhone(currentPhone);
    const matchedShop = shops.find((s) => s.id === parsed.shop_id);

    if (!matchedShop) {
      return NextResponse.json(
        { error: "Forbidden: you are not authorized to manage this shop" },
        { status: 403 }
      );
    }

    const res = NextResponse.json({
      success: true,
      activeShop: matchedShop,
      redirectTo: "/seller/dashboard",
    });

    res.cookies.set(ACTIVE_SHOP_COOKIE, matchedShop.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    return res;
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: err.flatten().fieldErrors },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : "Seller auth error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
