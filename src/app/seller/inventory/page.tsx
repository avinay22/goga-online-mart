"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, History, Layers } from "lucide-react";

interface InventoryProduct {
  id: string;
  name: string;
  unit: string;
  category_name: string;
  stock_quantity: number;
  low_stock_threshold: number;
}

interface MovementRow {
  id: string;
  product_name: string;
  change_type: string;
  quantity_delta: number;
  previous_qty: number;
  new_qty: number;
  notes: string;
  created_at: string;
}

export default function SellerInventoryPage() {
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [shopCode, setShopCode] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch("/api/seller/inventory");
        const data = await res.json();
        if (res.ok) {
          setProducts(data.products || []);
          setMovements(data.movements || []);
          setShopCode(data.shop?.shop_code || "");
        }
      } catch {
        setErrorMsg("Failed to load inventory.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const updateStock = async (productId: string, delta: number, reason: string) => {
    setErrorMsg(null);
    const res = await fetch("/api/seller/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_id: productId, delta, reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Failed to adjust stock.");
      return;
    }
    setProducts((prev) => prev.map((p) => (p.id === productId ? data.product : p)));
    if (data.movement) {
      setMovements((prev) => [data.movement, ...prev]);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-forest-800/10 pb-4 flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-serif font-bold text-2xl sm:text-3xl text-forest-900">
              Inventory &amp; Stock Management
            </h1>
            {shopCode && (
              <span className="px-2 py-0.5 rounded bg-forest-950 text-[#F5D061] font-mono text-[10px] font-bold">
                {shopCode}
              </span>
            )}
          </div>
          <p className="text-xs text-forest-700 mt-0.5">
            Live stock control with automatic out-of-stock locking and audit movement log
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-forest-800/10 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-8 text-center text-xs text-forest-600">Loading shop stock...</div>
        ) : products.length === 0 ? (
          <div className="p-8 text-center text-xs text-forest-600">
            <Layers className="w-7 h-7 text-forest-400 mx-auto mb-2" />
            <span>No products in this shop yet.</span>
          </div>
        ) : (
          <div className="divide-y divide-forest-800/10">
            {products.map((p) => {
              const isOut = p.stock_quantity === 0;
              const isLow = p.stock_quantity > 0 && p.stock_quantity <= p.low_stock_threshold;

              return (
                <div key={p.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-forest-900 text-sm">{p.name}</h4>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-sage-100 text-forest-700 font-semibold">
                        {p.category_name}
                      </span>
                    </div>
                    <div className="text-forest-600 mt-0.5">{p.unit}</div>
                    <div className="mt-1">
                      {isOut ? (
                        <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 font-bold text-[10px]">
                          Out of Stock (Locked on Storefront)
                        </span>
                      ) : isLow ? (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                          Low Stock Alert ({p.stock_quantity} left, threshold {p.low_stock_threshold})
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                          In Stock ({p.stock_quantity} units)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => updateStock(p.id, -1, "Manual deduction (-1)")}
                      disabled={p.stock_quantity === 0}
                      className="px-2.5 py-1.5 rounded-lg border border-forest-800/20 hover:bg-forest-50 font-bold text-xs disabled:opacity-40"
                    >
                      -1
                    </button>
                    <button
                      onClick={() => updateStock(p.id, -5, "Manual deduction (-5)")}
                      disabled={p.stock_quantity === 0}
                      className="px-2.5 py-1.5 rounded-lg border border-forest-800/20 hover:bg-forest-50 font-bold text-xs disabled:opacity-40"
                    >
                      -5
                    </button>
                    <span className="font-bold text-sm text-forest-900 min-w-[36px] text-center">
                      {p.stock_quantity}
                    </span>
                    <button
                      onClick={() => updateStock(p.id, 10, "Seller restock (+10)")}
                      className="px-3 py-1.5 rounded-lg bg-forest-800 text-white hover:bg-forest-900 font-bold text-xs"
                    >
                      +10 Restock
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Stock Movement Audit History */}
      <div className="bg-white rounded-2xl border border-forest-800/10 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-forest-800/10 flex items-center gap-2">
          <History className="w-4 h-4 text-forest-700" />
          <h2 className="font-bold text-sm text-forest-900">Recent Stock Movement Log</h2>
        </div>
        {movements.length === 0 ? (
          <div className="p-6 text-center text-xs text-forest-600">No stock adjustments logged yet.</div>
        ) : (
          <div className="divide-y divide-forest-800/10 text-xs">
            {movements.slice(0, 10).map((m) => (
              <div key={m.id} className="p-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-forest-900">{m.product_name}</div>
                  <div className="text-[11px] text-forest-600">{m.notes}</div>
                </div>
                <div className="text-right font-mono">
                  <span className={m.quantity_delta >= 0 ? "text-emerald-700 font-bold" : "text-red-700 font-bold"}>
                    {m.quantity_delta >= 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                  </span>
                  <div className="text-[10px] text-forest-500">
                    {m.previous_qty} → {m.new_qty}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
