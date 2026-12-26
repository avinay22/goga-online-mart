import { notFound } from "next/navigation";
import { Connected } from "./shared";
import "./market.css";
export const metadata = { title: "NijoMart · Gogamukh", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function Layout({ children }: { children: React.ReactNode }) {
  const allowed =
    process.env.NODE_ENV === "development" ||
    process.env.NIJOMART_WEB_BRIDGE_ENABLED === "true";
  if (!allowed) notFound();
  return <Connected>{children}</Connected>;
}
