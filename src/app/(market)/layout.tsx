import type { Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/gabarito";
import "@fontsource-variable/figtree";
import "@/components/market/market.css";
import { ACTIVE_SEASON, SEASONS } from "@/components/market/season";
import { MarketProvider } from "@/components/market/state";
import { SiteHeader } from "@/components/market/ui";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: SEASONS[ACTIVE_SEASON].themeColor,
};

export default function MarketLayout({ children }: { children: ReactNode }) {
  return (
    <MarketProvider>
      <div className="nj" data-season={ACTIVE_SEASON}>
        <SiteHeader />
        {children}
      </div>
    </MarketProvider>
  );
}
