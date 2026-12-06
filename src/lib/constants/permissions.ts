import { AppRole } from "@/types/database";

export type AdminPermission =
  | "onboarding:manage"
  | "shops:manage"
  | "drivers:manage"
  | "catalog:manage"
  | "orders:monitor"
  | "orders:override"
  | "delivery:reassign"
  | "finance:ledger_read"
  | "finance:payouts"
  | "finance:refunds"
  | "finance:config"
  | "zones:manage"
  | "loyalty:manage"
  | "support:manage"
  | "admin:roles_manage"
  | "audit:read"
  | "settings:manage";

export const ROLE_DEFAULT_PERMISSIONS: Record<AppRole, AdminPermission[]> = {
  customer: [],
  seller_owner: [],
  seller_staff: [],
  driver: [],
  support_admin: ["orders:monitor", "support:manage"],
  operations_admin: [
    "onboarding:manage",
    "shops:manage",
    "drivers:manage",
    "catalog:manage",
    "orders:monitor",
    "orders:override",
    "delivery:reassign",
    "zones:manage",
  ],
  finance_admin: [
    "orders:monitor",
    "finance:ledger_read",
    "finance:payouts",
    "finance:refunds",
    "finance:config",
  ],
  super_admin: [
    "onboarding:manage",
    "shops:manage",
    "drivers:manage",
    "catalog:manage",
    "orders:monitor",
    "orders:override",
    "delivery:reassign",
    "finance:ledger_read",
    "finance:payouts",
    "finance:refunds",
    "finance:config",
    "zones:manage",
    "loyalty:manage",
    "support:manage",
    "admin:roles_manage",
    "audit:read",
    "settings:manage",
  ],
};
