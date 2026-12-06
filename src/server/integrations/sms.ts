import "server-only";

export interface SmsDispatchResult {
  sent: boolean;
  provider: "mock" | "fast2sms" | "supabase_auth";
  message: string;
}

/**
 * Safe SMS/OTP adapter.
 * Never sends real SMS messages unless a live provider is explicitly configured
 * and OTP_PROVIDER is not 'mock'.
 */
export async function sendOtpSmsAdapter(
  phoneNumber: string,
  purpose: "login" | "order_update"
): Promise<SmsDispatchResult> {
  const provider = (process.env.OTP_PROVIDER || "mock").toLowerCase();

  if (provider === "mock" || !process.env.FAST2SMS_API_KEY) {
    return {
      sent: false,
      provider: "mock",
      message: `Development mock adapter active for ${purpose} (${phoneNumber.slice(-4)}). No external SMS sent.`,
    };
  }

  return {
    sent: false,
    provider: "fast2sms",
    message: "Live SMS provider adapter ready; awaiting Milestone 8 activation.",
  };
}
