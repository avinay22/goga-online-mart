/**
 * Seasonal look for the customer website.
 *
 * To change the season, change ACTIVE_SEASON and nothing else. Each season only
 * swaps colours (see "[data-season]" in market.css), the sky behind the shops,
 * and one line of text. The layout never changes.
 */
export type Season = "winter" | "classic";

export const ACTIVE_SEASON: Season = "winter";

export const SEASONS: Record<Season, { line: string; dusk: boolean; snow: boolean; themeColor: string }> = {
  winter: {
    line: "Stay warm. Your shops will come to you.",
    dusk: true,
    snow: true,
    themeColor: "#0A4854",
  },
  classic: {
    line: "Walk down the street and step into a shop.",
    dusk: false,
    snow: false,
    themeColor: "#00505A",
  },
};
