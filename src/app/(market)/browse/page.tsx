"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Art } from "@/components/market/art";
import { LAUNCH_CATEGORIES } from "@/components/market/categories";
import { loadAisles, loadProducts, type Sort } from "@/components/market/data";
import { useLoad, useMarket } from "@/components/market/state";
import { CardSkeletons, Empty, Notice, PageHead, ProductCard, SearchBox, SiteFooter } from "@/components/market/ui";

const SORTS: { value: Sort; label: string }[] = [
  { value: "relevance", label: "For you" },
  { value: "price_asc", label: "Low price" },
  { value: "price_desc", label: "High price" },
  { value: "newest", label: "Newest" },
];
const STEP = 24;

function Browse() {
  const params = useSearchParams();
  const router = useRouter();
  const { place, ready } = useMarket();
  const q = (params.get("q") ?? "").trim().slice(0, 60);
  const search = q.length >= 2 ? q : undefined;
  const category = LAUNCH_CATEGORIES.find((c) => c.slug === params.get("category"));
  const sort = SORTS.find((s) => s.value === params.get("sort"))?.value ?? "relevance";
  const [count, setCount] = useState(STEP);

  function go(change: Record<string, string | undefined>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(change)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setCount(STEP);
    router.replace("/browse" + (next.size ? "?" + next : ""), { scroll: false });
  }

  const pin = place ? { lat: place.lat, lng: place.lng } : undefined;
  const inStock = params.get("stock") === "1";
  const ask = { inStock, pin, aisle: category?.slug, search, sort };
  const aisles = useLoad("aisles", loadAisles);
  const list = useLoad(ready ? JSON.stringify({ ...ask, count }) : "", () => loadProducts({ ...ask, count }));
  const title = search ? `Results for “${search}”` : (category?.name ?? "Everything on the street");

  return (
    <>
      <PageHead title="Browse">
        <SearchBox key={q} initial={q} />
      </PageHead>
      <main className="nj-main nj-wrap">
        <div className="nj-section nj-stack" style={{ paddingTop: 16 }}>
          <div className="nj-doors" role="group" aria-label="Categories">
            {LAUNCH_CATEGORIES.map((c) => (
              <button
                key={c.slug}
                type="button"
                className="nj-door"
                aria-pressed={category?.slug === c.slug}
                style={{ backgroundColor: c.tint }}
                onClick={() => go({ category: category?.slug === c.slug ? undefined : c.slug })}
              >
                <Art name={c.art} />
                {c.short}
              </button>
            ))}
          </div>
          <div className="nj-chips" role="group" aria-label="Sort">
            {SORTS.map((s) => (
              <button
                key={s.value}
                type="button"
                className="nj-chip"
                aria-pressed={sort === s.value}
                onClick={() => go({ sort: s.value === "relevance" ? undefined : s.value })}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="nj-chips">
            <button type="button" className="nj-chip" aria-pressed={inStock}
              onClick={() => go({ stock: inStock ? undefined : "1" })}>In stock only</button>
            {(search || category || inStock || sort !== "relevance") && (
              <button type="button" className="nj-btn-text" onClick={() => {
                setCount(STEP);
                router.replace("/browse", { scroll: false });
              }}>Clear all filters</button>
            )}
          </div>
          <h2 style={{ overflowWrap: "anywhere" }}>{title}</h2>
          {q && !search && <p role="status">Enter at least two characters to search.</p>}
          {list.value && <p className="nj-small nj-soft" role="status">
            Showing {list.value.products.length} {list.value.products.length === 1 ? "product" : "products"}
          </p>}
          <Notice text={list.error} retry={list.refresh} />
          {list.loading && <CardSkeletons count={8} />}
          {list.value && list.value.products.length > 0 && (
            <div className="nj-grid">
              {list.value.products.map((p) => (
                <ProductCard key={p.productId} product={p} aisles={aisles.value} />
              ))}
            </div>
          )}
          {list.value?.products.length === 0 && (
            <Empty art={category?.art ?? "gift"} title={inStock ? "No matching items in stock" : "Nothing here yet"}>
              <p>{inStock ? "Turn off the stock filter or try another category." : search ? "Try a shorter word or another category." : "Shops are adding products. Please look again soon."}</p>
              {(search || category) && (
                <button type="button" className="nj-btn" onClick={() => router.replace("/browse")}>
                  Show everything
                </button>
              )}
            </Empty>
          )}
          {list.value?.more && (
            <button type="button" className="nj-btn nj-btn-line" onClick={() => setCount((n) => n + STEP)}>
              Show more
            </button>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

export default function BrowsePage() {
  return (
    <Suspense>
      <Browse />
    </Suspense>
  );
}
