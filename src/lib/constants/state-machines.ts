import { DeliveryStatus, OrderStatus, PaymentStatus } from "@/types/database";

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  awaiting_payment: ["awaiting_seller", "cancelled"],
  awaiting_seller: ["accepted", "cancelled"],
  accepted: ["preparing", "ready_for_pickup", "cancelled"],
  preparing: ["ready_for_pickup", "cancelled"],
  ready_for_pickup: ["picked_up", "cancelled"],
  picked_up: ["out_for_delivery", "delivered"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: [],
};

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  pending: ["successful", "failed"],
  successful: ["refund_pending"],
  failed: ["pending"],
  refund_pending: ["partially_refunded", "refunded"],
  partially_refunded: ["refunded"],
  refunded: [],
};

export const DELIVERY_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  unassigned: ["searching_for_driver"],
  searching_for_driver: ["assigned", "failed"],
  assigned: ["accepted", "searching_for_driver", "failed"],
  accepted: ["at_shop", "searching_for_driver", "failed"],
  at_shop: ["picked_up", "failed"],
  picked_up: ["delivered", "failed"],
  delivered: [],
  failed: ["searching_for_driver"],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canTransitionPayment(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canTransitionDelivery(from: DeliveryStatus, to: DeliveryStatus): boolean {
  return DELIVERY_TRANSITIONS[from]?.includes(to) ?? false;
}
