"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Art, Awning, paintFor, Shopfront, type ArtName } from "./art";
import { aisleOf, money, type Aisle, type Product, type Shop } from "./data";
import { LAUNCH_CATEGORIES } from "./categories";
import { keepLook, MAX_QTY, useMarket } from "./state";

type IconName = "back" | "search" | "pin" | "clock" | "browse" | "basket" | "you" | "next" | "heart" | "help";
const ICONS: Record<IconName, ReactNode> = {
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></>,
  pin: <><path d="M12 22s7-7 7-13a7 7 0 0 0-14 0c0 6 7 13 7 13z" /><circle cx="12" cy="9" r="2" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  browse: <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>,
  basket: <><path d="M3 10h18l-2 10H5z" /><path d="M8 10l3-6M16 10l-3-6" /></>,
  you: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-5 4-7 8-7s7 2 8 7" /></>,
  help: <path d="M4 5h16v11h-9l-5 4v-4H4z" />,
  heart: <path d="M12 20S3 14 3 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 9 2.5C21 14 12 20 12 20z" />,
};
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="nj-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  );
}

export function Notice({ text, retry }: { text?: string; retry?: () => void }) {
  if (!text) return null;
  return (
    <div className="nj-notice" role="alert">
      <span>{text}</span>
      {retry && (
        <button type="button" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Empty({ art, title, children }: { art: ArtName; title: string; children?: ReactNode }) {
  return (
    <div className="nj-empty">
      <Art name={art} />
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function SearchBox({ initial = "", autoFocus }: { initial?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  function submit(e: FormEvent) {
    e.preventDefault();
    const q = text.trim();
    router.push(q.length >= 2 ? "/browse?q=" + encodeURIComponent(q.slice(0, 60)) : "/browse");
  }
  return (
    <form className="nj-search" role="search" onSubmit={submit}>
      <Icon name="search" />
      <input
        type="search"
        aria-label="Search products"
        placeholder="Search a product"
        maxLength={60}
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value)}
      />
    </form>
  );
}

export function PlaceButton() {
  const { place, user } = useMarket();
  return (
    <Link className="nj-place" href={user ? "/address" : "/join?next=/address"}>
      <Icon name="pin" />
      <span>{place ? place.label + ", " + place.addressText : "Set your address"}</span>
    </Link>
  );
}

const TABS: { href: string; label: string; icon: IconName | "street"; also?: string[] }[] = [
  { href: "/", label: "Street", icon: "street", also: ["/shops"] },
  { href: "/browse", label: "Browse", icon: "browse", also: ["/products"] },
  { href: "/basket", label: "Basket", icon: "basket" },
  { href: "/account", label: "You", icon: "you", also: ["/orders", "/saved", "/help", "/address"] },
];
export function SiteNav() {
  const path = usePathname();
  const { count } = useMarket();
  return (
    <nav className="nj-nav" aria-label="Main">
      {TABS.map((t) => {
        const on = path === t.href || !!t.also?.some((a) => path.startsWith(a));
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}>
            {t.icon === "street" ? (
              <svg className="nj-icon nj-icon-street" viewBox="0 0 26 24" aria-hidden="true">
                <path d="M3 11h20v11H3z" />
                <path d="M1 2h24v7a4 4 0 0 1-8 0a4 4 0 0 1-8 0a4 4 0 0 1-8 0z" />
              </svg>
            ) : (
              <Icon name={t.icon} />
            )}
            {t.label}
            {t.href === "/basket" && count > 0 && (
              <b className="nj-count" aria-label={count + " in basket"}>
                {count > 99 ? "99+" : count}
              </b>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export function SiteHeader() {
  const path = usePathname();
  if (path === "/join") return null;
  return (
    <header className={"nj-top" + (path === "/" ? "" : " nj-top-wide")}>
      <div className="nj-wrap">
        <Link className="nj-logo" href="/" aria-label="NijoMart home">
          NijoMart
          <small>Gogamukh</small>
        </Link>
        <SearchBox key={path} />
        <PlaceButton />
        <SiteNav />
      </div>
    </header>
  );
}

export function PageHead({ title, back = "/", children }: { title: string; back?: string; children?: ReactNode }) {
  return (
    <div className="nj-head">
      <div className="nj-wrap">
        <div className="nj-head-row">
          <Link className="nj-round" href={back} aria-label="Back">
            <Icon name="back" />
          </Link>
          <h1>{title}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Stepper({ id, name, max = MAX_QTY }: { id: string; name: string; max?: number }) {
  const { qtyOf, setQty } = useMarket();
  const qty = qtyOf(id);
  return (
    <div className="nj-stepper">
      <button type="button" aria-label={"One less " + name} onClick={() => setQty(id, qty - 1)}>
        −
      </button>
      <b aria-live="polite">{qty}</b>
      <button type="button" aria-label={"One more " + name} disabled={qty >= max} onClick={() => setQty(id, qty + 1)}>
        +
      </button>
    </div>
  );
}

export function ProductPhoto({ product, aisles }: { product: Pick<Product, "imageUrl" | "category" | "name">; aisles?: Aisle[] }) {
  const [broken, setBroken] = useState(false);
  if (product.imageUrl?.startsWith("https://") && !broken)
    return (
      <Image
        fill
        unoptimized
        src={product.imageUrl}
        alt=""
        sizes="(max-width: 700px) 50vw, 25vw"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    );
  return <Art name={artFor(product, aisles)} />;
}

const CLOTHES = /shirt|kurta|shawl|saree|jacket|sweater|hoodie|mekhela|chador|dress|gamosa/i;
/** The drawing shown until a shop adds a real photo. */
function artFor(p: Pick<Product, "category" | "name">, aisles?: Aisle[]): ArtName {
  const art = aisleOf(aisles, p.category.categoryId)?.art ?? "gift";
  return art === "shoe" && CLOTHES.test(p.name) ? "shirt" : art;
}

/** Put one in the basket and remember its picture for the basket page. */
export function useAdd() {
  const { setQty } = useMarket();
  return (p: Product, aisles?: Aisle[]) => {
    const aisle = aisleOf(aisles, p.category.categoryId);
    keepLook(p.productId, { image: p.imageUrl, art: artFor(p, aisles), tint: aisle?.tint ?? "#DDF5F3" });
    setQty(p.productId, 1);
  };
}

export function whyNot(p: Product): string | null {
  if (!p.shop.isOpen) return "Shop closed";
  if (p.stock === "sold_out") return "Sold out";
  return p.canOrder ? null : "Not available";
}

export function ProductCard({ product: p, aisles, showShop = true }: { product: Product; aisles?: Aisle[]; showShop?: boolean }) {
  const { qtyOf } = useMarket();
  const add = useAdd();
  const paint = paintFor(p.shop.shopId);
  const reason = whyNot(p);
  const tint = aisleOf(aisles, p.category.categoryId)?.tint;
  return (
    <article className={"nj-card" + (reason ? " nj-card-off" : "")}>
      <Link className="nj-window" href={"/products/" + p.productId} style={{ backgroundColor: tint }}>
        <ProductPhoto product={p} aisles={aisles} />
        <Awning className="nj-window-awning" color={paint.awning} pale={paint.pale} count={11} height={12} />
        {p.discountPercent > 0 && <span className="nj-off">{p.discountPercent}% off</span>}
        <span className="nj-sr">{p.name}</span>
      </Link>
      <h3>
        <Link href={"/products/" + p.productId}>{p.name}</Link>
      </h3>
      <p>{showShop ? p.shop.name : (p.unitLabel ?? p.category.name)}</p>
      <div className="nj-card-foot">
        <span className="nj-price">
          <b>{money(p.pricePaise)}</b>
          {p.discountPercent > 0 && p.mrpPaise !== null && <s>{money(p.mrpPaise)}</s>}
        </span>
        {reason ? (
          <span className="nj-reason">{reason}</span>
        ) : qtyOf(p.productId) ? (
          <Stepper id={p.productId} name={p.name} />
        ) : (
          <button type="button" className="nj-add" aria-label={"Add " + p.name} onClick={() => add(p, aisles)}>
            Add
          </button>
        )}
      </div>
    </article>
  );
}

export function CardSkeletons({ count = 4 }: { count?: number }) {
  return (
    <div className="nj-grid" aria-label="Loading products" role="status">
      {Array.from({ length: count }, (_, i) => (
        <div className="nj-skeleton" key={i} />
      ))}
    </div>
  );
}

export function shopArt(shop: Shop, aisles?: Aisle[]): ArtName {
  for (const c of shop.categories) {
    const aisle = aisleOf(aisles, c.categoryId);
    if (aisle) return aisle.art;
  }
  return "gift";
}

export function ShopLink({ shop, aisles }: { shop: Shop; aisles?: Aisle[] }) {
  return (
    <Link className="nj-shop" href={"/shops/" + shop.shopId}>
      <Shopfront name={shop.name} paint={paintFor(shop.shopId)} art={shopArt(shop, aisles)} open={shop.isOpen} />
      <span className="nj-sr">
        {shop.name}, {shop.isOpen ? "open now" : "closed"}
      </span>
      {!shop.isOpen && <span className="nj-closed" aria-hidden="true">Closed</span>}
    </Link>
  );
}

const FOOT_LINKS = [
  { title: "Shop", links: LAUNCH_CATEGORIES.map((c) => ({ name: c.name, href: "/browse?category=" + c.slug })) },
  {
    title: "Your account",
    links: [
      { name: "My orders", href: "/orders" },
      { name: "Saved products", href: "/saved" },
      { name: "My address", href: "/address" },
      { name: "Help", href: "/help" },
    ],
  },
];
const WHATSAPP = (process.env.NEXT_PUBLIC_NIJOMART_WHATSAPP ?? "").replace(/\D/g, "");

export function SiteFooter() {
  return (
    <footer className="nj-foot">
      <div className="nj-wrap nj-foot-cols">
        <div className="nj-foot-brand">
          <b>NijoMart</b>
          <p>Gogamukh&apos;s own shops, brought to your door.</p>
          <p className="nj-foot-place"><Icon name="pin" />Gogamukh, Dhemaji, Assam 787034</p>
          {WHATSAPP && <a href={"https://wa.me/" + WHATSAPP}>Message us on WhatsApp</a>}
        </div>
        {FOOT_LINKS.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2>{group.title}</h2>
            {group.links.map((l) => <Link key={l.href} href={l.href}>{l.name}</Link>)}
          </nav>
        ))}
        <nav className="nj-foot-join" aria-label="Work with us">
          <h2>Work with us</h2>
          <Link href="/connected/seller"><Icon name="basket" /><span><strong>Sell on NijoMart</strong>For shop owners</span><Icon name="next" /></Link>
          <Link href="/connected/driver"><Icon name="pin" /><span><strong>Deliver with us</strong>For delivery partners</span><Icon name="next" /></Link>
        </nav>
      </div>
      <p className="nj-wrap nj-foot-end">
        © 2026 NijoMart. Made in Gogamukh · <Link href="/connected/admin" style={{ color: "inherit", textDecoration: "underline", opacity: 0.78 }}>Admin</Link>
      </p>
    </footer>
  );
}
