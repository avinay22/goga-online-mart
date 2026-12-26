import { dayName, span, type Order } from "./data";

/** One plain sentence for where an order is. */
export function orderTitle(o: Order): string {
  if (o.status === "cancelled") return "Cancelled";
  if (o.status === "pending_payment") return "Waiting for payment";
  switch (o.delivery) {
    case "delivered":
      return "Delivered";
    case "on_the_way":
      return "On the way";
    case "picked_up":
      return "Picked up";
    case "failed":
      return "We could not deliver";
  }
  if (o.status === "completed") return "Completed";
  const live = o.shops.filter((s) => s.status !== "rejected" && s.status !== "cancelled");
  if (live.length && live.every((s) => s.status === "ready_for_pickup")) return "Packed and ready";
  if (live.some((s) => s.status !== "awaiting_shop")) return "Being packed";
  return "Order placed";
}

/** How many of the five steps are finished: placed, packed, picked up, on the way, delivered. */
export function stepsDone(o: Order): number {
  if (o.delivery === "delivered" || o.status === "completed") return 5;
  if (o.delivery === "on_the_way") return 3;
  if (o.delivery === "picked_up") return 2;
  const live = o.shops.filter((s) => s.status !== "rejected" && s.status !== "cancelled");
  if (live.length && live.every((s) => ["ready_for_pickup", "picked_up", "delivered"].includes(s.status))) return 2;
  return 1;
}

export function orderTime(o: Order): string {
  if (o.slotStart && o.slotEnd) return `${dayName(o.slotStart)}, ${span(o.slotStart, o.slotEnd)}`;
  return "As soon as possible";
}

export const SHOP_STATUS: Record<string, string> = {
  awaiting_shop: "Waiting for the shop to accept",
  accepted: "Accepted by the shop",
  preparing: "Being packed",
  ready_for_pickup: "Packed and ready",
  picked_up: "With the driver",
  delivered: "Delivered",
  rejected: "The shop could not send this",
  cancelled: "Cancelled",
};

export const REFUND_STATUS: Record<string, string> = {
  requested: "being checked",
  approved: "approved",
  processing: "on its way to you",
  completed: "paid back",
  rejected: "not approved",
  failed: "delayed, our team is on it",
};
