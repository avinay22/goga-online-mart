import { z } from "zod";
import { indianPhoneSchema } from "./common";
import { APPROVED_BUSINESS_CATEGORIES } from "@/lib/constants/categories";

export const LAUNCH_CATEGORIES = APPROVED_BUSINESS_CATEGORIES.map((c) => ({
  slug: c.slug,
  name: c.name,
  commissionPct: 0,
}));

export const shopOnboardingSchema = z.object({
  owner_full_name: z.string().trim().min(2, "Owner name is required").max(120),
  owner_phone: indianPhoneSchema,
  owner_email: z.string().trim().email("Invalid email").optional().or(z.literal("")),
  shop_name: z.string().trim().min(2, "Shop name is required").max(160),
  category_slug: z.enum([
    "grocery-daily-essentials",
    "food-restaurants",
    "pharmacy-healthcare",
    "fashion-footwear-accessories",
    "beauty-personal-care",
    "mobile-electronics-appliances",
    "home-kitchen-furniture",
    "hardware-electrical-building",
    "books-stationery-office",
    "gifts-toys-flowers-handicrafts",
  ]),
  shop_type_code: z.enum([
    "general_store",
    "supermarket",
    "restaurant_kitchen",
    "pharmacy_chemist",
    "fashion_boutique",
    "beauty_store",
    "electronics_mobile",
    "home_furniture",
    "hardware_electrical",
    "books_stationery",
    "gifts_handicrafts",
  ]),
  secondary_business_tags: z.array(z.string()).optional(),
  area: z.string().trim().min(2, "Locality/area is required").max(120),
  address_line: z.string().trim().min(5, "Full address is required").max(300),
  landmark: z.string().trim().max(150).optional().or(z.literal("")),
  contact_phone: indianPhoneSchema,
  opening_time: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM format"),
  closing_time: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM format"),
  agreement_reference: z.string().trim().min(3, "Agreement reference is required").max(120),
  setup_fee_amount: z.number().min(0, "Setup fee cannot be negative").max(50000),
  setup_fee_paid: z.boolean(),
  commission_override_pct: z
    .union([z.number().min(0).max(100), z.nan(), z.undefined()])
    .optional()
    .transform((v) => (typeof v === "number" && !Number.isNaN(v) ? v : undefined)),
  description: z.string().trim().max(500).optional().or(z.literal("")),
  shop_username: z
    .string()
    .trim()
    .max(60)
    .regex(/^[a-zA-Z0-9_-]*$/, "Use letters, numbers, - or _ only")
    .optional()
    .or(z.literal("")),
  shop_password: z
    .string()
    .trim()
    .max(60)
    .optional()
    .or(z.literal("")),
});

export type ShopOnboardingInput = z.input<typeof shopOnboardingSchema>;

export const driverOnboardingSchema = z.object({
  full_name: z.string().trim().min(2, "Driver name is required").max(120),
  phone_number: indianPhoneSchema,
  vehicle_type: z.string().trim().min(2).max(60),
  vehicle_registration_number: z
    .string()
    .trim()
    .min(4, "Vehicle registration number is required")
    .max(30),
  driving_license_number: z.string().trim().max(40).optional().or(z.literal("")),
  upi_id: z
    .string()
    .trim()
    .regex(/^[\w.\-]+@[\w]+$/, "Enter a valid UPI ID (e.g. name@bank)"),
});

export type DriverOnboardingInput = z.input<typeof driverOnboardingSchema>;
