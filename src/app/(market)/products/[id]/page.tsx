"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Awning, paintFor, Shopfront } from "@/components/market/art";
import { aisleOf, loadAisles, loadProducts, money } from "@/components/market/data";
import { useAction, useLoad, useMarket } from "@/components/market/state";
import { Icon, Notice, ProductCard, ProductPhoto, Stepper, useAdd, whyNot } from "@/components/market/ui";
import { api, read } from "@/lib/nijomart/client";

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { qtyOf, user } = useMarket();
  const add = useAdd();
  const [saved, setSaved] = useState(false);
  const save = useAction();
  const product = useLoad("product" + id, () => read(api.GET("/catalogue/products/{id}", { params: { path: { id } } })));
  const aisles = useLoad("aisles", loadAisles);
  const p = product.value;
  const shopId = p?.shop.shopId;
  const others = useLoad(shopId ? "more" + shopId : "", () => loadProducts({ shopId, count: 5 }));

  if (!p)
    return (
      <main className="nj-main nj-wrap nj-section nj-stack">
        {product.error ? <Notice text={product.error} retry={product.refresh} /> : <p role="status">Bringing it to the counter…</p>}
        <Link className="nj-btn nj-btn-line" href="/browse">See other products</Link>
      </main>
    );

  const paint = paintFor(p.shop.shopId);
  const aisle = aisleOf(aisles.value, p.category.categoryId);
  const reason = whyNot(p);
  const more = others.value?.products.filter((o) => o.productId !== p.productId).slice(0, 4) ?? [];

  return (
    <main className="nj-main">
      <div className="nj-product">
        <div className="nj-photo" style={{ backgroundColor: aisle?.tint ?? "#DDF5F3" }}>
          <ProductPhoto product={p} aisles={aisles.value} />
          <Awning className="nj-bigawning" color={paint.awning} pale={paint.pale} />
          <Link className="nj-round" href={"/shops/" + p.shop.shopId} aria-label={"Back to " + p.shop.name}>
            <Icon name="back" />
          </Link>
        </div>
        <div className="nj-product-copy">
          <div className="nj-title">
            <h1>{p.name}</h1>
            <span className="nj-price">
              <b>{money(p.pricePaise)}</b>
              {p.discountPercent > 0 && p.mrpPaise !== null && <s>MRP {money(p.mrpPaise)}</s>}
            </span>
          </div>
          <div className="nj-tags">
            {p.unitLabel && <span>{p.unitLabel}</span>}
            {p.discountPercent > 0 && <span>{p.discountPercent}% off</span>}
            {p.stock === "low" && <span className="nj-low">Few left</span>}
          </div>
          {p.description && <p style={{ whiteSpace: "pre-line" }}>{p.description}</p>}
          <Link className="nj-soldby" href={"/shops/" + p.shop.shopId}>
            <Shopfront name="" paint={paint} art={aisle?.art ?? "gift"} open={p.shop.isOpen} />
            <span>
              <b>Sold by {p.shop.name}</b>
              <br />
              <span className="nj-soft nj-small">{p.shop.isOpen ? "Open now" : "Closed now"}. Step into the shop</span>
            </span>
          </Link>
          {reason ? (
            <p className="nj-good">{reason}. You can come back to it later.</p>
          ) : qtyOf(p.productId) ? (
            <div className="nj-buy">
              <Stepper id={p.productId} name={p.name} />
              <Link className="nj-btn" href="/basket">View basket</Link>
            </div>
          ) : (
            <button type="button" className="nj-btn" onClick={() => add(p, aisles.value)}>
              Add to basket, {money(p.pricePaise)}
            </button>
          )}
          {user && (
            <button
              type="button"
              className="nj-btn nj-btn-line"
              disabled={save.busy || saved}
              onClick={() =>
                save.run(async () => {
                  await read(api.PUT("/customer/saved/{id}", { params: { path: { id } }, body: { collection: "wishlist" } }));
                  setSaved(true);
                })
              }
            >
              <Icon name="heart" />
              {saved ? "Saved for later" : "Save for later"}
            </button>
          )}
          <Notice text={save.error} />
          <div className="nj-promise">
            <Icon name="clock" />
            <span>
              <b>You choose the delivery time</b>
              <br />
              Something missing or damaged? Report it with a photo within 2 hours of delivery.
            </span>
          </div>
        </div>
      </div>
      {more.length > 0 && (
        <section className="nj-wrap nj-section">
          <h2 style={{ marginBottom: 14 }}>More from {p.shop.name}</h2>
          <div className="nj-grid">
            {more.map((o) => (
              <ProductCard key={o.productId} product={o} aisles={aisles.value} showShop={false} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
