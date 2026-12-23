"use client";
import { usePathname } from "next/navigation";
import { MarketplaceProvider } from "@/lib/store";
import RoleSwitcherBar from "@/components/navigation/RoleSwitcherBar";
import Header from "@/components/navigation/Header";
import Footer from "@/components/navigation/Footer";
import BottomNav from "@/components/navigation/BottomNav";
import FloatingCartBar from "@/components/navigation/FloatingCartBar";

export default function MarketplaceFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  // Only the older panels use this frame. The customer website has its own layout in app/(market).
  const older = ["/admin", "/seller", "/driver", "/login"].some((p) => path === p || path.startsWith(p + "/"));
  if (!older) return children;
  return (
    <MarketplaceProvider>
      <RoleSwitcherBar />
      <Header />
      <main className="flex-1 pb-24 md:pb-0">{children}</main>
      <Footer />
      <FloatingCartBar />
      <BottomNav />
    </MarketplaceProvider>
  );
}
