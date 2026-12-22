import { NextRequest, NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/server/auth/session";
import { getWebsiteSession } from "@/server/auth/shop-credentials";
import { createUpiCheckoutOrder } from "@/server/services/checkout";

const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        product_id: z.string().uuid("Invalid product ID"),
        quantity: z.number().int().min(1).max(100),
      })
    )
    .min(1, "Cart is empty"),
  address: z.object({
    recipient_name: z.string().trim().min(1, "Recipient name is required"),
    phone_number: z.string().trim().min(8, "Phone number is required"),
    address_line1: z.string().trim().min(3, "Delivery address is required"),
    area_colony: z.string().trim().min(2, "Area/colony is required"),
    landmark: z.string().trim().optional(),
    pincode: z.string().trim().optional(),
  }),
  notes: z.string().trim().max(300).optional(),
});

export async function GET() {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const session = await getWebsiteSession();
    if (!session) {
      return NextResponse.json({ authenticated: false, orders: [] }, { status: 401 });
    }

    if (!isSupabaseConfigured()) {
      return NextResponse.json({ mode: "mock", orders: [] });
    }

    const admin = createAdminSupabaseClient();
    if (!admin) return NextResponse.json({ mode: "mock", orders: [] });

    const { data, error } = await admin
      .from("orders")
      .select(
        "id, order_number, subtotal_amount, delivery_fee, platform_fee, total_payable, created_at, shop_orders(id, shop_order_number, order_status, seller_payable_amount, driver_payout_amount, delivery_otp, shop:shops(shop_name, shop_code), order_items(product_name, unit, quantity, unit_price, total_price)), payments(payment_status, payment_method, gateway_payment_id)"
      )
      .eq("customer_id", session.userId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) {
      throw new Error(error.message);
    }

    return NextResponse.json({ mode: "supabase", orders: data ?? [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load orders";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const session = await getWebsiteSession();
    if (!session) {
      return NextResponse.json(
        {
          error: "Please sign in with your phone number before placing an order.",
          requireWebsiteLogin: true,
          redirectTo: "/login?next=/checkout",
        },
        { status: 401 }
      );
    }

    const json = await req.json();
    const parsed = createOrderSchema.parse(json);

    const result = await createUpiCheckoutOrder({
      customerUserId: session.userId,
      customerPhone: session.phoneNumber,
      customerName: session.fullName,
      items: parsed.items,
      address: parsed.address,
      notes: parsed.notes,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid checkout payload" },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to create UPI order";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
