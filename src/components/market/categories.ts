import type { ArtName } from "./art";

/**
 * The backend stores more categories than we launch with. The website shows only
 * these five. The slugs match the backend's own category slugs.
 */
export type LaunchCategory = {
  slug: string;
  name: string;
  short: string;
  art: ArtName;
  tint: string;
};

export const LAUNCH_CATEGORIES: LaunchCategory[] = [
  { slug: "fashion", name: "Fashion", short: "Fashion", art: "shoe", tint: "#FFE39A" },
  { slug: "electronics", name: "Mobiles and electronics", short: "Mobiles", art: "buds", tint: "#C9EFEC" },
  { slug: "beauty", name: "Beauty", short: "Beauty", art: "lip", tint: "#FFD3DE" },
  { slug: "books", name: "Books", short: "Books", art: "book", tint: "#DCE8FF" },
  { slug: "gifts-toys", name: "Gifts and toys", short: "Gifts", art: "bear", tint: "#FFDCC2" },
];
