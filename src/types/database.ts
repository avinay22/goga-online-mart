export type AppRole =
  | "customer"
  | "seller_owner"
  | "seller_staff"
  | "driver"
  | "operations_admin"
  | "finance_admin"
  | "support_admin"
  | "super_admin";

export type AdminRole =
  | "operations_admin"
  | "finance_admin"
  | "support_admin"
  | "super_admin";

export type ShopStatus =
  | "pending_approval"
  | "open"
  | "busy"
  | "closed"
  | "suspended";

export type OnboardingStatus =
  | "draft"
  | "agreement_signed"
  | "catalog_setup"
  | "pending_verification"
  | "approved"
  | "rejected";

export type OrderStatus =
  | "awaiting_payment"
  | "awaiting_seller"
  | "accepted"
  | "preparing"
  | "ready_for_pickup"
  | "picked_up"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";

export type PaymentStatus =
  | "pending"
  | "successful"
  | "failed"
  | "refund_pending"
  | "partially_refunded"
  | "refunded";

export type DeliveryStatus =
  | "unassigned"
  | "searching_for_driver"
  | "assigned"
  | "accepted"
  | "at_shop"
  | "picked_up"
  | "delivered"
  | "failed";

export interface ProfileRecord {
  id: string;
  phone_number: string;
  email: string | null;
  full_name: string;
  avatar_url: string | null;
  is_active: boolean;
  is_verified: boolean;
  created_at: string;
}

export interface ShopMembershipRecord {
  id: string;
  shop_id: string;
  user_id: string;
  member_role: "owner" | "manager" | "staff";
  is_active: boolean;
  shop?: {
    id: string;
    shop_code: string;
    shop_name: string;
    slug: string;
    status: ShopStatus;
  };
}

export interface AuthenticatedActor {
  userId: string;
  phoneNumber: string;
  fullName: string;
  roles: AppRole[];
  adminPermissions: string[];
  shopMemberships: ShopMembershipRecord[];
  isMockSession: boolean;
}
