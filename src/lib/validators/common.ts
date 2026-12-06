import { z } from "zod";

export const indianPhoneSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number");

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, "OTP must be 4 to 6 digits");

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const addressSchema = z.object({
  label: z.string().trim().min(2).max(30).default("Home"),
  recipient_name: z.string().trim().min(2).max(120),
  phone_number: indianPhoneSchema,
  address_line1: z.string().trim().min(5).max(300),
  landmark: z.string().trim().max(150).optional(),
  area_colony: z.string().trim().min(2).max(120),
  pincode: z.string().trim().regex(/^\d{6}$/, "Enter a valid 6-digit pincode"),
  delivery_zone_id: z.string().uuid().optional(),
  is_default: z.boolean().default(false),
});

export const shopCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}-SHP-\d{3,}$/, "Shop ID must follow format like GMK-SHP-001");
