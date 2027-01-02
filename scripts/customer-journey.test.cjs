// Run from the website root with node --test scripts/customer-journey.test.cjs
// Render the real Next pages with deterministic API responses, without network access.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { transformSync } = require("next/dist/build/swc");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function render(route, data = {}) {
  const filename = "src/app/(market)/" + route + "/page.tsx";
  const { code } = transformSync(readFileSync(filename, "utf8"), {
    filename, module: { type: "commonjs" },
    jsc: { parser: { syntax: "typescript", tsx: true }, target: "es2022",
      transform: { react: { runtime: "automatic" } } },
  });
  const empty = () => null;
  const mock = {
    __esModule: true, default: "a", Icon: empty, Art: empty, PageHead: empty, SearchBox: empty,
    ProductCard: empty, SiteFooter: empty, Shopfront: empty, Scooter: empty, Awning: empty,
    Stepper: empty, Empty: ({ title }) => title, Notice: ({ text }) => text || null,
    useRouter: () => ({}), useSearchParams: () => new URLSearchParams(data.query),
    useParams: () => ({ id: "o" }), useAction: () => ({}), useBrowserState: () => [null],
    useMarket: () => ({ user: { userId: "u" }, ready: true, cart: data.cart || [],
      place: { lat: 1, lng: 1, addressText: "Fixture" } }),
    looks: () => ({}), paintFor: () => ({}), LAUNCH_CATEGORIES: [], ACTIVE_SEASON: 0,
    SEASONS: [{}], clock: () => "10 am", orderTime: () => "", stepsDone: () => 1,
    orderTitle: () => "Order", money: String, REFUND_STATUS: { processing: "on its way to you" },
    useLoad(key) {
      if (key.startsWith("order:")) return { value: { order: data.order, checkedAt: "2027-01-01" } };
      if (key.startsWith("claims")) return data.claims || {};
      if (key.startsWith("rewards:")) return { value: data.rewards };
      if (key === "slots") return { value: { slots: [] } };
      if (route === "basket") return key === JSON.stringify(data.cart) ? data.preview : data.quote;
      if (route === "browse" && key.startsWith("{")) {
        assert.equal(JSON.parse(key).inStock, true);
        return { value: { products: [], more: false } };
      }
      return {};
    },
  };
  const mod = {};
  new Function("exports", "require", code)(mod, name => name.startsWith("react") ? require(name) : mock);
  return renderToStaticMarkup(React.createElement(mod.default));
}

const order = { id: "o", number: "A1", total: "12000", status: "completed",
  delivery: "delivered", stars: 5, paymentStatus: "paid", shops: [], refunds: [] };
const detail = (changes, claims) => render("orders/[id]", { order: { ...order, ...changes }, claims });

test("stock filter reaches the catalogue query and offers a reset", () => {
  const html = render("browse", { query: "stock=1" });
  assert.match(html, /No matching items in stock/);
  assert.match(html, /Clear all filters/);
});
test("quote refresh failure removes the stale checkout total", () => {
  const basket = { cart: [{ productId: "a", qty: 1 }],
    preview: { value: { issues: [], lines: [{ productId: "a", canOrder: true }], itemsTotalPaise: 10000 } },
    quote: { value: { load: { checkoutAllowed: true }, totalPayablePaise: 12000 } } };
  assert.match(render("basket", basket), /Continue to payment - 12000/);
  basket.quote.error = "Retry quote";
  const html = render("basket", basket);
  assert.match(html, /Retry quote/);
  assert.doesNotMatch(html, /12000/);
  assert.match(html, /Clear basket/);
});
test("failed payment never becomes confirmation", () => {
  const html = detail({ status: "pending_payment", delivery: null, paymentStatus: "failed" });
  assert.match(html, /Your payment failed/);
  assert.doesNotMatch(html, /Payment received|No cash is due/);
});
test("paid delivery, unavailable claims and support", () => {
  const html = detail({}, { value: { items: [], claims: [] } });
  assert.match(html, /Payment received/);
  assert.match(html, /Contact support/);
});
test("claim errors stay visible", () => {
  assert.match(detail({}, { error: "Unable to load reports" }), /Unable to load reports/);
});
test("approved claim and pending refund remain distinct", () => {
  const html = detail({}, { value: { items: [], claims: [{ id: "c", status: "approved",
    quantity: 1, kind: "missing_item", amountPaise: "500", refundStatus: "processing" }] } });
  assert.match(html, /Approved - 500/);
  assert.match(html, /Refund: on its way to you/);
});
test("account displays reward progress separately from issue history", () => {
  const html = render("account", { rewards: { progress: [{ mode: "window", count: 2 }],
    rewards: [], issues: [{ id: "i", orderId: "o", reason: "damaged", status: "open", createdAt: "2027-01-01" }] } });
  assert.match(html, /2 orders counted/);
  assert.match(html, /No rewards yet/);
  assert.match(html, /href="\/orders\/o"/);
});
