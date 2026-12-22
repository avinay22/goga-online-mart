import { NextRequest, NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { z } from "zod";
import { getWebsiteSession } from "@/server/auth/shop-credentials";
import { confirmUpiPayment } from "@/server/services/checkout";

const verifySchema = z.object({
  order_id: z.string().uuid("Invalid order ID"),
  gateway_payment_id: z.string().trim().optional(),
  gateway_order_id: z.string().trim().optional(),
  gateway_signature: z.string().trim().optional(),
  upi_app: z.string().trim().max(40).optional(),
});

export async function POST(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const session = await getWebsiteSession();
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const json = await req.json();
    const parsed = verifySchema.parse(json);

    const result = await confirmUpiPayment({
      orderId: parsed.order_id,
      gatewayPaymentId: parsed.gateway_payment_id,
      gatewayOrderId: parsed.gateway_order_id,
      gatewaySignature: parsed.gateway_signature,
      upiApp: parsed.upi_app,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid payment verification payload" },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : "Payment verification failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
