"use client";
import Link from "next/link";
import { money } from "@/components/market/data";
import { useAction, useLoad, useMarket } from "@/components/market/state";
import { Empty, Notice, PageHead } from "@/components/market/ui";
import { api, read } from "@/lib/nijomart/client";

export default function SavedPage() {
  const { user } = useMarket();
  const task = useAction();
  const saved = useLoad(user ? "saved" + user.userId : "", () => read(api.GET("/customer/saved")));
  const v = saved.value;
  const remove = (fn: () => Promise<unknown>) =>
    task.run(async () => {
      await fn();
      saved.refresh();
    });
  return (
    <>
      <PageHead title="Saved" back="/account" />
      <main className="nj-main nj-wrap nj-narrow nj-section nj-stack">
        {user === null && <Link className="nj-btn" href="/join?mode=login&next=/saved">Log in to see saved things</Link>}
        <Notice text={saved.error || task.error} />
        {v && !v.products.length && !v.shops.length && (
          <Empty art="bear" title="Nothing saved yet"><p>Open a product and press “Save for later”.</p></Empty>
        )}
        {!!v?.products.length && <h2>Products</h2>}
        {v?.products.map((p) => (
          <div className="nj-panel nj-row" key={p.id + p.collection}>
            <Link className="nj-row-text" href={"/products/" + p.id}>
              <b>{p.name}</b>
              <span>{p.shop}, {money(p.pricePaise)}</span>
            </Link>
            <button
              type="button"
              className="nj-chip"
              disabled={task.busy}
              aria-label={"Remove " + p.name}
              onClick={() => remove(() => read(api.DELETE("/customer/saved/{id}", { params: { path: { id: p.id }, query: { collection: p.collection === "later" ? "later" : "wishlist" } } })))}
            >
              Remove
            </button>
          </div>
        ))}
        {!!v?.shops.length && <h2>Shops</h2>}
        {v?.shops.map((s) => (
          <div className="nj-panel nj-row" key={s.id}>
            <Link className="nj-row-text" href={"/shops/" + s.id}>
              <b>{s.name}</b>
              <span>{s.isOpen ? "Open now" : "Closed now"}</span>
            </Link>
            <button type="button" className="nj-chip" disabled={task.busy} aria-label={"Remove " + s.name} onClick={() => remove(() => read(api.DELETE("/customer/favourites/{id}", { params: { path: { id: s.id } } })))}>
              Remove
            </button>
          </div>
        ))}
      </main>
    </>
  );
}
