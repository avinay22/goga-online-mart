import "server-only";
import crypto from "crypto";

export interface GatewayOrderResult {
  gateway: "mock" | "razorpay";
  gatewayOrderId: string;
  amountInPaise: number;
  isLiveConfigured: boolean;
}

export function isPaymentGatewayConfigured(): boolean {
  const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
  const secret = process.env.RAZORPAY_KEY_SECRET || "";
  return (
    Boolean(keyId) &&
    Boolean(secret) &&
    !keyId.includes("gogamukh123") &&
    !secret.includes("dummy")
  );
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null
): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !signatureHeader) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(signatureHeader, "utf8");

  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export async function createGatewayOrderAdapter(
  internalOrderId: string,
  amountInRupees: number
): Promise<GatewayOrderResult> {
  const amountInPaise = Math.round(amountInRupees * 100);

  if (!isPaymentGatewayConfigured()) {
    return {
      gateway: "mock",
      gatewayOrderId: `mock_order_${internalOrderId.slice(0, 8)}`,
      amountInPaise,
      isLiveConfigured: false,
    };
  }

  const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
  const secret = process.env.RAZORPAY_KEY_SECRET || "";
  const authHeader = Buffer.from(`${keyId}:${secret}`).toString("base64");

  const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${authHeader}`,
    },
    body: JSON.stringify({
      amount: amountInPaise,
      currency: "INR",
      receipt: internalOrderId.slice(0, 32),
      notes: { internal_order_id: internalOrderId },
    }),
  });

  if (!rzpRes.ok) {
    const errText = await rzpRes.text();
    throw new Error(`Razorpay order creation failed: ${errText}`);
  }

  const rzpData = (await rzpRes.json()) as { id: string };
  return {
    gateway: "razorpay",
    gatewayOrderId: rzpData.id,
    amountInPaise,
    isLiveConfigured: true,
  };
}
