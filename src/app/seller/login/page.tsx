"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { indianPhoneSchema, otpCodeSchema } from "@/lib/validators/common";
import { KeyRound, Loader2, ShieldCheck, Store } from "lucide-react";

const sellerLoginSchema = z.object({
  phone_number: indianPhoneSchema,
  otp_code: otpCodeSchema,
});

type SellerLoginInput = z.infer<typeof sellerLoginSchema>;

export default function SellerLoginPage() {
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [otpRequested, setOtpRequested] = useState(false);

  const form = useForm<SellerLoginInput>({
    resolver: zodResolver(sellerLoginSchema),
    defaultValues: {
      phone_number: "+919000000001",
      otp_code: "",
    },
  });

  const handleRequestOtp = async () => {
    const valid = await form.trigger("phone_number");
    if (!valid) return;
    setErrorMsg(null);
    setOtpRequested(true);
  };

  const onSubmit = async (values: SellerLoginInput) => {
    setErrorMsg(null);
    const res = await fetch("/api/seller/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "login",
        phone_number: values.phone_number,
        otp_code: values.otp_code,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Unable to sign in.");
      return;
    }
    router.push(data.redirectTo || "/seller/dashboard");
    router.refresh();
  };

  return (
    <div className="max-w-md mx-auto py-8 sm:py-12">
      <div className="bg-white rounded-3xl border-2 border-[#C71F2D]/20 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-center gap-3 pb-4 border-b border-forest-800/10">
          <div className="w-11 h-11 rounded-2xl bg-[#C71F2D]/10 border border-[#C71F2D]/20 flex items-center justify-center text-[#C71F2D]">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-serif font-black text-xl text-forest-950">
              AVISHAN MART Seller Login
            </h1>
            <p className="text-xs text-forest-700">
              Registered shop owners &amp; authorised staff only
            </p>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#FAF4EA] border border-[#D4A338]/40 text-[11px] text-forest-800 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[#C71F2D] shrink-0 mt-0.5" />
          <span>
            Public seller registration is disabled. New shops are onboarded and verified by AVISHAN MART Admin.
            <span className="block mt-1 font-semibold">
              Dev preview phone: <code className="font-mono">+919000000001</code> (enter any 4–6 digit test OTP).
            </span>
          </span>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
            {errorMsg}
          </div>
        )}

        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 text-xs">
          <div>
            <label className="font-bold text-forest-950 block mb-1">
              Registered Mobile Number
            </label>
            <div className="flex gap-2">
              <input
                {...form.register("phone_number")}
                placeholder="+919876543210"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-forest-800/20 focus:outline-none focus:border-[#C71F2D]"
              />
              <button
                type="button"
                onClick={handleRequestOtp}
                className="px-3.5 py-2.5 rounded-xl bg-forest-900 hover:bg-forest-800 text-white font-bold shrink-0"
              >
                {otpRequested ? "Resend OTP" : "Send OTP"}
              </button>
            </div>
            {form.formState.errors.phone_number && (
              <p className="text-red-600 text-[11px] mt-1">
                {form.formState.errors.phone_number.message}
              </p>
            )}
          </div>

          <div>
            <label className="font-bold text-forest-950 block mb-1">
              SMS OTP Code
            </label>
            <div className="relative">
              <input
                {...form.register("otp_code")}
                placeholder="Enter 4–6 digit OTP"
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-forest-800/20 focus:outline-none focus:border-[#C71F2D]"
              />
              <KeyRound className="w-4 h-4 text-forest-500 absolute left-3 top-1/2 -translate-y-1/2" />
            </div>
            {form.formState.errors.otp_code && (
              <p className="text-red-600 text-[11px] mt-1">
                {form.formState.errors.otp_code.message}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={form.formState.isSubmitting}
            className="w-full py-3 rounded-xl bg-[#C71F2D] hover:bg-[#A81925] text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
          >
            {form.formState.isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Verify &amp; Access Authorised Shops</span>
          </button>
        </form>
      </div>
    </div>
  );
}
