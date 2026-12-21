import { NextResponse } from "next/server";
import { blockLegacyApi } from "@/lib/nijomart/legacy-api-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, isSupabaseConfigured } from "@/server/auth/session";
import { resolveActiveAuthorizedShop } from "@/server/auth/shop-credentials";

export async function GET() {
  const legacyBlock = blockLegacyApi();
  if (legacyBlock) return legacyBlock;
  try {
    const { shop } = await resolveActiveAuthorizedShop();

    if (!isSupabaseConfigured()) {
      return NextResponse.json({
        mode: "mock",
        shop,
        metrics: {
          awaitingSellerCount: 1,
          activeOrdersCount: 1,
          deliveredCount: 0,
          totalSales: 0,
          pendingPayoutBalance: 0,
          productCount: 0,
          lowStockCount: 0,
        },
        ledger: [],
      });
    }

    const admin = createAdminSupabaseClient();
    if (!admin) throw new Error("Admin Supabase client unavailable");

    const [{ data: orders }, { data: products }, { data: ledgerRows }] = await Promise.all([
      admin
        .from("shop_orders")
        .select("id, order_status, seller_payable_amount")
        .eq("shop_id", shop.id),
      admin
        .from("products")
        .select("id, stock_quantity, is_active")
        .eq("shop_id", shop.id),
      admin
        .from("seller_ledger")
        .select("id, entry_type, amount, category, description, created_at")
        .eq("shop_id", shop.id)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    const orderList = orders ?? [];
    const productList = products ?? [];
    const ledger = ledgerRows ?? [];

    const awaitingSellerCount = orderList.filter((o) => o.order_status === "awaiting_seller").length;
    const activeOrdersCount = orderList.filter((o) =>
      ["awaiting_seller", "accepted", "preparing", "ready_for_pickup", "picked_up", "out_for_delivery"].includes(
        o.order_status
      )
    ).length;
    const deliveredOrders = orderList.filter((o) => o.order_status === "delivered");
    const totalSales = deliveredOrders.reduce((sum, o) => sum + Number(o.seller_payable_amount || 0), 0);

    const credits = ledger
      .filter((l) => l.entry_type === "credit")
      .reduce((sum, l) => sum + Number(l.amount || 0), 0);
    const debits = ledger
      .filter((l) => l.entry_type === "debit")
      .reduce((sum, l) => sum + Number(l.amount || 0), 0);

    return NextResponse.json({
      mode: "supabase",
      shop,
      metrics: {
        awaitingSellerCount,
        activeOrdersCount,
        deliveredCount: deliveredOrders.length,
        totalSales,
        pendingPayoutBalance: Math.max(0, credits - debits),
        productCount: productList.filter((p) => p.is_active).length,
        lowStockCount: productList.filter((p) => Number(p.stock_quantity) <= 5).length,
      },
      ledger,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : "Failed to load seller dashboard";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
