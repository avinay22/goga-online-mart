"use client";
import Link from "next/link";
import { dayName, money } from "@/components/market/data";
import { orderTime, orderTitle } from "@/components/market/orders";
import { useLoad, useMarket } from "@/components/market/state";
import { Empty, Icon, Notice, PageHead } from "@/components/market/ui";
import { api, read } from "@/lib/nijomart/client";

export default function OrdersPage() {
  const { user } = useMarket();
  const orders = useLoad(user ? "orders" + user.userId : "", () =>
    read(api.GET("/customer/orders", { params: { query: { limit: 50 } } })),
  );
  return (
    <>
      <PageHead title="My orders" back="/account" />
      <main className="nj-main nj-wrap nj-narrow nj-section nj-stack">
        {user === null && <Link className="nj-btn" href="/join?mode=login&next=/orders">Log in to see your orders</Link>}
        <Notice text={orders.error} retry={orders.refresh} />
        {orders.loading && <p role="status">Loading your orders…</p>}
        {orders.value?.length === 0 && (
          <Empty art="gift" title="No orders yet">
            <Link className="nj-btn" href="/browse">Start shopping</Link>
          </Empty>
        )}
        <div className="nj-menu">
          {orders.value?.map((o) => (
            <Link key={o.id} href={"/orders/" + o.id}>
              <span>
                <b>{orderTitle(o)}</b>
                <span className="nj-soft nj-small">
                  Order {o.number}, {dayName(o.createdAt)}. {o.shops.map((s) => s.name).join(", ")}
                  {["cancelled", "completed"].includes(o.status) ? "" : ". " + orderTime(o)}
                </span>
              </span>
              <b>{money(o.total)}</b>
              <Icon name="next" />
            </Link>
          ))}
        </div>
      </main>
    </>
  );
}
