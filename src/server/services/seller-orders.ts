import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/server/auth/session";
import { canTransitionOrder } from "@/lib/constants/state-machines";
import { creditOrderLedgersOnDelivery } from "@/server/services/checkout";
import { OrderStatus } from "@/types/database";

export interface SellerOrderRecord {
  id: string;
  shop_order_number: string;
  shop_id: string;
  shop_code: string;
  shop_name: string;
  customer_name: string;
  customer_phone: string;
  delivery_area: string;
  items: Array<{
    product_name: string;
    unit: string;
    quantity: number;
    unit_price: number;
    total_price: number;
  }>;
  subtotal_amount: number;
  commission_amount: number;
  seller_payable_amount: number;
  order_status: OrderStatus;
  rejection_reason?: string;
  delivery_dispatch_triggered: boolean;
  seller_response_deadline: string;
  created_at: string;
}

const initialMockOrders: SellerOrderRecord[] = [
  {
    id: "ord-demo-1001",
    shop_order_number: "AVM-GMK-1001",
    shop_id: "00000000-0000-4000-8000-000000000101",
    shop_code: "GMK-SHP-001",
    shop_name: "Demo Town General Store",
    customer_name: "Demo Customer",
    customer_phone: "+919000000099",
    delivery_area: "Gogamukh Bazar",
    items: [
      {
        product_name: "Packaged Assamese Joha Rice (Sealed 1 kg)",
        unit: "1 kg Sealed Pack",
        quantity: 2,
        unit_price: 135,
        total_price: 270,
      },
    ],
    subtotal_amount: 270,
    commission_amount: 0,
    seller_payable_amount: 270,
    order_status: "awaiting_seller",
    delivery_dispatch_triggered: false,
    seller_response_deadline: new Date(Date.now() + 3 * 60 * 1000).toISOString(),
    created_at: new Date().toISOString(),
  },
];

const globalForOrders = globalThis as unknown as {
  __avishanMockSellerOrders?: SellerOrderRecord[];
};

const mockOrdersStore =
  globalForOrders.__avishanMockSellerOrders ??
  (globalForOrders.__avishanMockSellerOrders = [...initialMockOrders]);

export async function listOrdersForShop(shopId: string): Promise<{
  mode: "mock" | "supabase";
  orders: SellerOrderRecord[];
}> {
  if (!isSupabaseConfigured()) {
    return {
      mode: "mock",
      orders: mockOrdersStore.filter((o) => o.shop_id === shopId),
    };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) return { mode: "mock", orders: [] };

  const { data, error } = await admin
    .from("shop_orders")
    .select(
      "id, shop_order_number, shop_id, subtotal_amount, platform_commission_amount, seller_payable_amount, order_status, rejection_reason, seller_response_deadline, created_at, order_items(product_name, unit, quantity, unit_price, total_price)"
    )
    .eq("shop_id", shopId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) throw new Error(`Failed to fetch shop orders: ${error.message}`);

  const orders: SellerOrderRecord[] = (data ?? []).map((row) => ({
    id: row.id,
    shop_order_number: row.shop_order_number,
    shop_id: row.shop_id,
    shop_code: "",
    shop_name: "",
    customer_name: "Customer",
    customer_phone: "",
    delivery_area: "Gogamukh",
    items: Array.isArray(row.order_items)
      ? row.order_items.map((it) => ({
          product_name: it.product_name,
          unit: it.unit,
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          total_price: Number(it.total_price),
        }))
      : [],
    subtotal_amount: Number(row.subtotal_amount),
    commission_amount: Number(row.platform_commission_amount),
    seller_payable_amount: Number(row.seller_payable_amount),
    order_status: row.order_status as OrderStatus,
    rejection_reason: row.rejection_reason || undefined,
    delivery_dispatch_triggered: ["ready_for_pickup", "picked_up", "out_for_delivery", "delivered"].includes(
      row.order_status
    ),
    seller_response_deadline: row.seller_response_deadline || row.created_at,
    created_at: row.created_at,
  }));

  return { mode: "supabase", orders };
}

export type SellerOrderAction = "accept" | "preparing" | "ready_for_pickup" | "reject";

const ACTION_TO_STATUS: Record<SellerOrderAction, OrderStatus> = {
  accept: "accepted",
  preparing: "preparing",
  ready_for_pickup: "ready_for_pickup",
  reject: "cancelled",
};

export async function transitionSellerOrder(
  shopId: string,
  orderId: string,
  action: SellerOrderAction,
  rejectionReason: string | undefined,
  actorId: string | null
): Promise<{
  mode: "mock" | "supabase";
  order: SellerOrderRecord;
  deliveryDispatchTriggered: boolean;
}> {
  const targetStatus = ACTION_TO_STATUS[action];

  if (!isSupabaseConfigured()) {
    const idx = mockOrdersStore.findIndex(
      (o) => o.id === orderId && o.shop_id === shopId
    );
    if (idx === -1) throw new Error("Order not found for this shop");

    const current = mockOrdersStore[idx];
    if (!canTransitionOrder(current.order_status, targetStatus)) {
      throw new Error(
        `Invalid order transition from '${current.order_status}' to '${targetStatus}'`
      );
    }

    const deliveryDispatchTriggered = targetStatus === "ready_for_pickup";
    mockOrdersStore[idx] = {
      ...current,
      order_status: targetStatus,
      rejection_reason: action === "reject" ? rejectionReason : current.rejection_reason,
      delivery_dispatch_triggered:
        current.delivery_dispatch_triggered || deliveryDispatchTriggered,
    };

    return {
      mode: "mock",
      order: mockOrdersStore[idx],
      deliveryDispatchTriggered,
    };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Admin Supabase client unavailable");

  const { data: existing, error: fetchErr } = await admin
    .from("shop_orders")
    .select("id, order_status")
    .eq("id", orderId)
    .eq("shop_id", shopId)
    .single();

  if (fetchErr || !existing) throw new Error("Order not found for this shop");

  const fromStatus = existing.order_status as OrderStatus;
  if (!canTransitionOrder(fromStatus, targetStatus)) {
    throw new Error(`Invalid order transition from '${fromStatus}' to '${targetStatus}'`);
  }

  const now = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    order_status: targetStatus,
    updated_at: now,
  };
  if (action === "accept") updatePayload.accepted_at = now;
  if (action === "preparing") updatePayload.preparing_at = now;
  if (action === "ready_for_pickup") updatePayload.ready_at = now;
  if (action === "reject") {
    updatePayload.cancelled_at = now;
    updatePayload.rejection_reason = rejectionReason || "Rejected by seller";
  }

  const { error: updErr } = await admin
    .from("shop_orders")
    .update(updatePayload)
    .eq("id", orderId)
    .eq("shop_id", shopId);

  if (updErr) throw new Error(`Failed to update order: ${updErr.message}`);

  // Emit shared Ready-for-Pickup event to delivery_assignments (never modifying driver portal code)
  const deliveryDispatchTriggered = targetStatus === "ready_for_pickup";
  if (deliveryDispatchTriggered) {
    await admin.from("delivery_assignments").insert({
      shop_order_id: orderId,
      delivery_status: "searching_for_driver",
    });
  }

  if (targetStatus === "delivered") {
    await creditOrderLedgersOnDelivery(orderId);
  }

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    actor_role: "seller",
    action: `order_${action}`,
    entity_type: "shop_order",
    entity_id: orderId,
    old_state: { order_status: fromStatus },
    new_state: { order_status: targetStatus, rejection_reason: rejectionReason },
  });

  const { orders } = await listOrdersForShop(shopId);
  const updated = orders.find((o) => o.id === orderId)!;
  return {
    mode: "supabase",
    order: updated,
    deliveryDispatchTriggered,
  };
}
