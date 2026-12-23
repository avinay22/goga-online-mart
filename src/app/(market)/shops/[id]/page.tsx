"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Awning, paintFor } from "@/components/market/art";
import { loadAisles, loadProducts, shopTime, type Sort } from "@/components/market/data";
import { useAction, useLoad, useMarket } from "@/components/market/state";
import { CardSkeletons, Empty, Icon, Notice, ProductCard } from "@/components/market/ui";
import { api, read } from "@/lib/nijomart/client";

const CHOICES: { label: string; sort: Sort; inStock?: boolean }[] = [
  { label: "All", sort: "relevance" },
  { label: "Low price", sort: "price_asc" },
  { label: "Newest", sort: "newest" },
  { label: "In stock", sort: "relevance", inStock: true },
];
const STEP = 24;

export default function ShopPage() {
  const { id } = useParams<{ id: string }>();
  const { count: inBasket, user } = useMarket();
  const [choice, setChoice] = useState(0);
  const [count, setCount] = useState(STEP);
  const [saved, setSaved] = useState(false);
  const save = useAction();
  const { sort, inStock } = CHOICES[choice];
  const shop = useLoad("shop" + id, () => read(api.GET("/catalogue/shops/{id}", { params: { path: { id } } })));
  const aisles = useLoad("aisles", loadAisles);
  const list = useLoad(JSON.stringify([id, choice, count]), () => loadProducts({ shopId: id, sort, inStock, count }));
  const paint = paintFor(id);
  const s = shop.value;
  const closes = shopTime(s?.closesAt ?? null);
  const opens = shopTime(s?.opensAt ?? null);

  return (
    <main className="nj-main">
      <div className="nj-shophead" style={{ backgroundColor: paint.wall }}>
        <Link className="nj-round" href="/" aria-label="Back to the street">
          <Icon name="back" />
        </Link>
        <h1>{s?.name ?? (shop.error ? "Shop not found" : "Opening the door…")}</h1>
        {s && <p>{s.description || s.landmark || s.addressText}</p>}
      </div>
      <Awning className="nj-bigawning" color={paint.awning} pale={paint.pale} />
      <div className="nj-wrap nj-stack" style={{ paddingTop: 18 }}>
        <Notice text={shop.error} retry={shop.refresh} />
        {s && (
          <div className="nj-facts">
            <div>
              <b>{s.isOpen ? "Open now" : "Closed now"}</b>
              {s.isOpen ? (closes ? "Closes at " + closes : "Taking orders") : opens ? "Opens at " + opens : "Look around for now"}
            </div>
            <div>
              <b>Where</b>
              {s.landmark || s.addressText}
            </div>
          </div>
        )}
        <div className="nj-chips" role="group" aria-label="Sort and filter">
          {CHOICES.map((c, i) => (
            <button key={c.label} type="button" className="nj-chip" aria-pressed={choice === i} onClick={() => { setChoice(i); setCount(STEP); }}>
              {c.label}
            </button>
          ))}
          {user && s && (
            <button
              type="button"
              className="nj-chip"
              disabled={save.busy || saved}
              onClick={() =>
                save.run(async () => {
                  await read(api.PUT("/customer/favourites/{id}", { params: { path: { id } } }));
                  setSaved(true);
                })
              }
            >
              {saved ? "Saved shop" : "Save shop"}
            </button>
          )}
        </div>
        <Notice text={list.error || save.error} />
        {list.loading && <CardSkeletons count={6} />}
        {list.value && list.value.products.length > 0 && (
          <div className="nj-grid">
            {list.value.products.map((p) => (
              <ProductCard key={p.productId} product={p} aisles={aisles.value} showShop={false} />
            ))}
          </div>
        )}
        {list.value?.products.length === 0 && (
          <Empty art="gift" title="No products to show">
            <p>This shop has not put anything here yet.</p>
          </Empty>
        )}
        {list.value?.more && (
          <button type="button" className="nj-btn nj-btn-line" onClick={() => setCount((n) => n + STEP)}>
            Show more
          </button>
        )}
        {inBasket > 0 && (
          <Link className="nj-btn" href="/basket">
            View basket ({inBasket})
          </Link>
        )}
      </div>
    </main>
  );
}
