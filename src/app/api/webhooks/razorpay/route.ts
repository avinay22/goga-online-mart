import { NextRequest, NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { verifyRazorpayWebhookSignature } from "@/server/integrations/payments";
import { confirmUpiPayment } from "@/server/services/checkout";

export async function POST(req: NextRequest) {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-razorpay-signature");

    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
      return NextResponse.json({ error: "Invalid cryptographic signature" }, { status: 400 });
    }

    const payload = JSON.parse(rawBody);

    if (payload.event === "payment.captured") {
      const paymentEntity = payload.payload?.payment?.entity;
      const internalOrderId = paymentEntity?.notes?.internal_order_id as string | undefined;

      if (internalOrderId) {
        await confirmUpiPayment({
          orderId: internalOrderId,
          gatewayPaymentId: paymentEntity?.id,
          gatewayOrderId: paymentEntity?.order_id,
          upiApp: paymentEntity?.vpa || "razorpay_upi",
        });
      }

      return NextResponse.json({ status: "success", event: "payment.captured" });
    }

    return NextResponse.json({ received: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Webhook processing error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
