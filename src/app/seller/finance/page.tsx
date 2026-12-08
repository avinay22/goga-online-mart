"use client";

import React, { useEffect, useState } from "react";
import { formatPrice } from "@/lib/utils";
import { IndianRupee, ArrowDownLeft, ArrowUpRight } from "lucide-react";

interface LedgerEntry {
  id: string;
  entry_type: "credit" | "debit";
  amount: number;
  category: string;
  description: string;
  created_at: string;
}

export default function SellerFinancePage() {
  const [totalSales, setTotalSales] = useState(0);
  const [pendingPayoutBalance, setPendingPayoutBalance] = useState(0);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/seller/dashboard")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.metrics) {
          setTotalSales(Number(data.metrics.totalSales || 0));
          setPendingPayoutBalance(Number(data.metrics.pendingPayoutBalance || 0));
        }
        if (Array.isArray(data?.ledger)) {
          setLedger(data.ledger);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div className="border-b border-forest-800/10 pb-4 flex items-center justify-between">
        <div>
          <h1 className="font-serif font-bold text-2xl sm:text-3xl text-forest-900">
            Finance &amp; UPI Ledger
          </h1>
          <p className="text-xs text-forest-700 mt-0.5">
            Isolated per-shop UPI earnings, commission breakdown, and admin payout records
          </p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-forest-800/10 shadow-sm space-y-1">
          <div className="text-[11px] font-bold uppercase text-forest-600 flex items-center justify-between">
            <span>Delivered Product Sales</span>
            <IndianRupee className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="font-serif font-bold text-3xl text-forest-900">{formatPrice(totalSales)}</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-forest-800/10 shadow-sm space-y-1">
          <div className="text-[11px] font-bold uppercase text-forest-600 flex items-center justify-between">
            <span>Net Payable Balance</span>
            <IndianRupee className="w-4 h-4 text-muga-600" />
          </div>
          <div className="font-serif font-bold text-3xl text-forest-900">{formatPrice(pendingPayoutBalance)}</div>
          <p className="text-[11px] text-forest-600">Credited automatically when orders are delivered</p>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white rounded-2xl border border-forest-800/10 overflow-hidden shadow-sm">
        <div className="p-4 sm:p-5 bg-sage-50/50 border-b border-forest-800/10 font-bold text-xs uppercase text-forest-800">
          Shop Ledger Entries
        </div>

        {loading ? (
          <div className="p-6 text-center text-xs text-forest-600">Loading ledger...</div>
        ) : ledger.length === 0 ? (
          <div className="p-6 text-center text-xs text-forest-600">
            No ledger entries yet. Earnings are credited automatically once a UPI order is delivered.
          </div>
        ) : (
          <div className="divide-y divide-forest-800/10">
            {ledger.map((rec) => (
              <div key={rec.id} className="p-4 sm:p-5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center ${
                      rec.entry_type === "credit"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {rec.entry_type === "credit" ? (
                      <ArrowDownLeft className="w-4 h-4" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <div className="font-bold text-forest-900">{rec.description}</div>
                    <div className="text-forest-600 text-[11px] mt-0.5">
                      {new Date(rec.created_at).toLocaleString()} • {rec.category}
                    </div>
                  </div>
                </div>

                <div
                  className={`font-bold text-sm ${
                    rec.entry_type === "credit" ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  {rec.entry_type === "credit" ? "+" : "-"}
                  {formatPrice(Number(rec.amount))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
