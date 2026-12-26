"use client";
import Link from "next/link";
import { Art, DuskSky, PAINTS, Scooter, Shopfront, Snow, StreetLights, TownSign } from "@/components/market/art";
import { LAUNCH_CATEGORIES } from "@/components/market/categories";
import { loadAisles, loadProducts, loadShops } from "@/components/market/data";
import { NijorBazar } from "@/components/market/lettering";
import { ACTIVE_SEASON, SEASONS } from "@/components/market/season";
import { useLoad, useMarket } from "@/components/market/state";
import { CardSkeletons, Notice, ProductCard, ShopLink, SiteFooter } from "@/components/market/ui";

const season = SEASONS[ACTIVE_SEASON];

/** Neighbouring category shops never share a colour. */
const STREET_PAINT = [0, 1, 3, 2, 5];

export default function HomePage() {
  const { place, ready } = useMarket();
  const pin = place ? { lat: place.lat, lng: place.lng } : undefined;
  const key = ready ? JSON.stringify(pin ?? "any") : "";
  const aisles = useLoad("aisles", loadAisles);
  const shops = useLoad(key, () => loadShops(pin));
  const products = useLoad(key, () => loadProducts({ pin, count: 8, inStock: true }));

  return (
    <>
      <main className="nj-main">
        <section className="nj-street" aria-labelledby="street">
          {season.dusk && <DuskSky />}
          <div className="nj-wrap nj-street-copy">
            <h1 id="street">
              <NijorBazar />
              <span>Gogamukh&apos;s own market</span>
            </h1>
            <p>{season.line}</p>
          </div>
          {season.dusk && <StreetLights />}
          <div className="nj-shops">
            <TownSign />
            {shops.value?.shops.map((s) => <ShopLink key={s.shopId} shop={s} aisles={aisles.value} />)}
            {/* The street is never empty: until real shops arrive, each category keeps a shop here. */}
            {!shops.value?.shops.length &&
              LAUNCH_CATEGORIES.map((c, i) => (
                <Link className="nj-shop" key={c.slug} href={"/browse?category=" + c.slug}>
                  <Shopfront name={c.short} paint={PAINTS[STREET_PAINT[i]]} art={c.art} />
                  <span className="nj-sr">{c.name}</span>
                </Link>
              ))}
          </div>
          <div className="nj-road">
            <Scooter />
          </div>
          {season.snow && <Snow />}
        </section>

        <div className="nj-wrap">
          {shops.value?.inside === false && (
            <div className="nj-section">
              <Notice text="Your address is outside our delivery area. You can look around, or change your address." />
            </div>
          )}

          <section className="nj-section">
            <h2 style={{ marginBottom: 14 }}>What do you need?</h2>
            <div className="nj-aisles">
              {LAUNCH_CATEGORIES.map((c) => (
                <Link className="nj-aisle" key={c.slug} href={"/browse?category=" + c.slug} style={{ backgroundColor: c.tint }}>
                  {c.name}
                  <Art name={c.art} />
                </Link>
              ))}
            </div>
          </section>

          {(shops.error || products.error) && (
            <div className="nj-section nj-calm">
              <Notice
                text="We could not reach the shops just now. Please try again in a minute."
                retry={() => {
                  aisles.refresh();
                  shops.refresh();
                  products.refresh();
                }}
              />
            </div>
          )}
          {!products.error && (
            <section className="nj-section">
              <div className="nj-section-head">
                <h2>In the shop windows today</h2>
                <Link href="/browse">See all</Link>
              </div>
              {!products.value ? (
                <CardSkeletons />
              ) : products.value.products.length ? (
                <div className="nj-grid">
                  {products.value.products.map((p) => (
                    <ProductCard key={p.productId} product={p} aisles={aisles.value} />
                  ))}
                </div>
              ) : (
                <p className="nj-soft">The shops are still filling their windows. Please look again soon.</p>
              )}
            </section>
          )}
        </div>

        <Link className="nj-banner" href="/browse" style={{ display: "block" }}>
          <div className="nj-wrap">
            <span>
              <b>Many shops, one basket</b>
              Mix things from different shops and pay for one order.
            </span>
            <Scooter />
          </div>
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
