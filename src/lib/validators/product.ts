import { z } from "zod";
import {
  APPROVED_BUSINESS_CATEGORIES,
  ApprovedCategorySlug,
  PROHIBITED_GROCERY_KEYWORDS,
} from "@/lib/constants/categories";

export const approvedCategorySlugSchema = z.enum([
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
]);

export const productVariantInputSchema = z.object({
  variant_name: z.string().trim().min(1, "Variant label required").max(80),
  size: z.string().trim().max(40).optional().or(z.literal("")),
  colour: z.string().trim().max(40).optional().or(z.literal("")),
  mrp: z.number().min(0),
  selling_price: z.number().min(0),
  stock_quantity: z.number().int().min(0),
});

export const productAttributesSchema = z.object({
  // Grocery / General
  package_size: z.string().trim().max(60).optional().or(z.literal("")),
  is_prepacked: z.boolean().optional(),
  // Food
  portion_size: z.string().trim().max(60).optional().or(z.literal("")),
  preparation_notes: z.string().trim().max(240).optional().or(z.literal("")),
  // Fashion
  size: z.string().trim().max(40).optional().or(z.literal("")),
  colour: z.string().trim().max(40).optional().or(z.literal("")),
  material: z.string().trim().max(80).optional().or(z.literal("")),
  // Electronics
  model: z.string().trim().max(80).optional().or(z.literal("")),
  specifications: z.string().trim().max(400).optional().or(z.literal("")),
  warranty_info: z.string().trim().max(160).optional().or(z.literal("")),
  // Books
  author: z.string().trim().max(120).optional().or(z.literal("")),
  publisher: z.string().trim().max(120).optional().or(z.literal("")),
  edition: z.string().trim().max(60).optional().or(z.literal("")),
  language: z.string().trim().max(40).optional().or(z.literal("")),
});

export const sellerProductFormSchema = z
  .object({
    name: z.string().trim().min(2, "Product/dish name is required").max(200),
    category_slug: approvedCategorySlugSchema,
    subcategory_slug: z.string().trim().min(1, "Select a subcategory").max(120),
    description: z.string().trim().max(600).optional().or(z.literal("")),
    brand: z.string().trim().max(100).optional().or(z.literal("")),
    unit: z.string().trim().min(1, "Unit is required").max(40),
    package_size: z.string().trim().max(60).optional().or(z.literal("")),
    is_prepacked: z.boolean(),
    mrp: z.number().min(1, "MRP must be at least ₹1"),
    selling_price: z.number().min(1, "Selling price must be at least ₹1"),
    stock_quantity: z.number().int().min(0, "Stock cannot be negative"),
    low_stock_threshold: z.number().int().min(0).max(500),
    image_url: z.string().trim().url("Enter a valid image URL").optional().or(z.literal("")),
    is_active: z.boolean(),
    attributes: productAttributesSchema,
    variants: z.array(productVariantInputSchema).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.selling_price > data.mrp) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["selling_price"],
        message: "Selling price cannot exceed MRP",
      });
    }

    // Validate subcategory belongs to chosen main category
    const cat = APPROVED_BUSINESS_CATEGORIES.find((c) => c.slug === data.category_slug);
    if (cat && !cat.subcategories.some((s) => s.slug === data.subcategory_slug)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["subcategory_slug"],
        message: "Subcategory does not belong to selected category",
      });
    }

    // Grocery strict pre-packed rules (Section 3)
    if (data.category_slug === "grocery-daily-essentials") {
      if (!data.is_prepacked) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["is_prepacked"],
          message: "Only pre-packed grocery items with fixed quantity and price are allowed",
        });
      }
      if (!data.package_size || data.package_size.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["package_size"],
          message: "Package size (e.g. 500 g, 1 kg, 1 L) is required for pre-packed grocery",
        });
      }
      const haystack = `${data.name} ${data.description || ""}`.toLowerCase();
      const matchedBad = PROHIBITED_GROCERY_KEYWORDS.find((kw) => haystack.includes(kw));
      if (matchedBad) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["name"],
          message: `Prohibited grocery listing ("${matchedBad}"). Loose weighing-machine items and raw meat/fish are not allowed.`,
        });
      }
    }

    // Category-specific required attributes
    if (data.category_slug === "books-stationery-office") {
      if (!data.attributes.author && !data.brand) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["attributes", "author"],
          message: "Enter Author (for books) or Brand (for stationery)",
        });
      }
    }
  });

export type SellerProductFormInput = z.input<typeof sellerProductFormSchema>;

export const stockAdjustmentSchema = z.object({
  product_id: z.string().min(1, "Product ID required"),
  delta: z.number().int().refine((v) => v !== 0, "Adjustment cannot be zero"),
  reason: z.string().trim().min(2, "Adjustment reason is required").max(200),
});

export type StockAdjustmentInput = z.input<typeof stockAdjustmentSchema>;

export function getCategoryLabel(slug: ApprovedCategorySlug): string {
  return APPROVED_BUSINESS_CATEGORIES.find((c) => c.slug === slug)?.name ?? slug;
}
