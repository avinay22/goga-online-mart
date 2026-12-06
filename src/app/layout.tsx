import type { Metadata, Viewport } from "next";
import "@/styles/globals.css";
import { MarketplaceProvider } from "@/lib/store";
import RoleSwitcherBar from "@/components/navigation/RoleSwitcherBar";
import Header from "@/components/navigation/Header";
import Footer from "@/components/navigation/Footer";
import BottomNav from "@/components/navigation/BottomNav";
import FloatingCartBar from "@/components/navigation/FloatingCartBar";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#C71F2D",
};

export const metadata: Metadata = {
  title: "AVISHAN MART — Our Gogamukh • Our Shops • Our Doorsteps",
  description:
    "AVISHAN MART hyper-local marketplace and Tum-Tum delivery ecosystem launching in Gogamukh, Dhemaji, Assam. Groceries, local restaurants, OTC pharmacy, fashion, gifts, and books delivered to your doorstep.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "AVISHAN MART",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col bg-[#FFFDF8] text-charcoal-900 selection:bg-[#F5D061] selection:text-forest-950 antialiased overflow-x-clip">
        <MarketplaceProvider>
          <RoleSwitcherBar />
          <Header />
          <main className="flex-1 pb-24 md:pb-0">{children}</main>
          <Footer />
          <FloatingCartBar />
          <BottomNav />
        </MarketplaceProvider>
      </body>
    </html>
  );
}
