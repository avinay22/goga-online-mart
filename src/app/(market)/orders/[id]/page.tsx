"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { DuskSky, paintFor, Scooter, Shopfront } from "@/components/market/art";
import { clock, money, type Order } from "@/components/market/data";
import { orderTime, orderTitle, REFUND_STATUS, SHOP_STATUS, stepsDone } from "@/components/market/orders";
import { photoForClaim } from "@/components/market/photo";
import { ACTIVE_SEASON, SEASONS } from "@/components/market/season";
import { useAction, useLoad, useMarket } from "@/components/market/state";
import { Icon, Notice } from "@/components/market/ui";
import { api, ApiError, read } from "@/lib/nijomart/client";

type Cashfree = (o: { mode: "sandbox" }) => {
  checkout: (o: { paymentSessionId: string; redirectTarget: "_modal" }) => Promise<{ error?: unknown }>;
};
async function openCashfree(paymentSessionId: string) {
  const w = window as Window & { Cashfree?: Cashfree };
  if (!w.Cashfree)
    await new Promise<void>((ok, fail) => {
      const s = document.createElement("script");
      s.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
      s.onload = () => ok();
      s.onerror = () => fail(Error("The payment page did not open. Please check your internet and try again."));
      document.head.append(s);
    });
  if (!w.Cashfree) throw Error("The payment page did not open. Please try again.");
  const result = await w.Cashfree({ mode: "sandbox" }).checkout({ paymentSessionId, redirectTarget: "_modal" });
  if (result?.error) throw Error("The payment was not finished. Check the status before you try again.");
}

function Pay({ order, refresh }: { order: Order; refresh: () => void }) {
  const [mock, setMock] = useState(false);
  const task = useAction();
  const params = { path: { id: order.id } };
  return (
    <section className="nj-panel nj-stack">
      <h2>Pay {money(order.total)} to confirm</h2>
      <p>The shops start packing after you pay. Unpaid orders are cancelled after a few minutes.</p>
      <Notice text={task.error} />
      {mock ? (
        <p className="nj-good">
          Test payment only. No money will move. Refresh the order to check its status.
        </p>
      ) : (
        <button
          type="button"
          className="nj-btn"
          disabled={task.busy}
          onClick={() =>
            task.run(async () => {
              try {
                const now = await read(api.GET("/orders/{id}/payment", { params }));
                if (now.status !== "pending_payment") return;
                const pay = await read(api.POST("/orders/{id}/pay", { params }));
                if ("paymentUrl" in pay && pay.paymentUrl.startsWith("mock://")) setMock(true);
                else if ("paymentSessionId" in pay && pay.provider === "cashfree_sandbox") await openCashfree(pay.paymentSessionId);
                else throw Error("Online payment is not ready yet. Please try again later.");
              } finally {
                refresh();
              }
            })
          }
        >
          {task.busy ? "Opening payment…" : "Pay now"}
        </button>
      )}
      <button type="button" className="nj-btn nj-btn-line" onClick={refresh}>I have paid, check again</button>
    </section>
  );
}

function Code({ id }: { id: string }) {
  const task = useAction();
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setCode(null), Math.max(0, Date.parse(code.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [code]);
  return (
    <>
      <section className="nj-code">
        <span>
          <b>Delivery code</b>
          Tell the driver only when your order is in your hands.
          {code && " Works until " + clock(code.expiresAt) + "."}
        </span>
        {code ? (
          <strong>{code.code}</strong>
        ) : (
          <button
            type="button"
            disabled={task.busy}
            onClick={() => task.run(async () => setCode(await read(api.POST("/orders/{id}/delivery-code", { params: { path: { id } } }))))}
          >
            Show code
          </button>
        )}
      </section>
      <Notice text={task.error} />
    </>
  );
}

const LOW_REASONS = ["Late", "Rude", "Parcel damaged", "Hard to reach", "Other"];
function Rate({ id, done }: { id: string; done: () => void }) {
  const [comment, setComment] = useState("");
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const task = useAction();
  return (
    <section className="nj-panel nj-stack">
      <h2>How was your driver?</h2>
      <div className="nj-stars" role="group" aria-label="Stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" className={n <= stars ? "on" : ""} aria-label={n + (n === 1 ? " star" : " stars")} aria-pressed={n === stars} onClick={() => setStars(n)}>
            ★
          </button>
        ))}
      </div>
      {stars > 0 && stars <= 2 && (
        <div className="nj-chips" role="group" aria-label="What went wrong?">
          {LOW_REASONS.map((t) => (
            <button key={t} type="button" className="nj-chip" aria-pressed={tags.includes(t)} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>
              {t}
            </button>
          ))}
        </div>
      )}
      {stars > 0 && (
        <label className="nj-field">
          Delivery feedback (optional)
          <textarea rows={3} maxLength={500} value={comment} disabled={task.busy}
            onChange={(event) => setComment(event.target.value)} />
          <small>{comment.length}/500 characters</small>
        </label>
      )}
      <Notice text={task.error} />
      {stars > 0 && (
        <button
          type="button"
          className="nj-btn"
          disabled={task.busy || (stars <= 2 && !tags.length)}
          onClick={() =>
            task.run(async () => {
              await read(api.POST("/customer/orders/{id}/feedback", { params: { path: { id } }, body: { stars, tags: stars <= 2 ? tags : [], comment: comment.trim() } }));
              done();
            })
          }
        >
          Send rating
        </button>
      )}
    </section>
  );
}

function Report({ id }: { id: string }) {
  const claims = useLoad("claims" + id, () => read(api.GET("/customer/orders/{id}/claims", { params: { path: { id } } })));
  const [open, setOpen] = useState(false);
  const [item, setItem] = useState("");
  const task = useAction();
  const [sent, setSent] = useState(false);
  const c = claims.value;
  const can = c?.items.filter((i) => i.canClaim) ?? [];
  const chosen = can.find((i) => i.id === item) ?? can[0];
  if (claims.loading) return <p role="status">Checking item reports...</p>;
  if (claims.error) return <Notice text={claims.error} retry={claims.refresh} />;
  if (!c) return null;
  if (!can.length && !c.claims.length && !sent)
    return <p>Item reporting is unavailable for this order. <Link href="/help">Contact support</Link></p>;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void task.run(async () => {
      const file = data.get("photo");
      if (!(file instanceof File) || !file.size) throw Error("Please add a photo.");
      await read(
        api.POST("/customer/orders/{id}/claims", {
          params: { path: { id } },
          body: {
            itemId: chosen.id,
            kind: data.get("kind") === "missing_item" ? "missing_item" : "damaged",
            quantity: Number(data.get("quantity")),
            description: String(data.get("description") ?? "").trim(),
            image: await photoForClaim(file),
          },
        }),
      );
      setOpen(false);
      setSent(true);
      claims.refresh();
    });
  }
  return (
    <section className="nj-panel nj-stack">
      <h2>Missing or damaged?</h2>
      {sent && <p className="nj-good" role="status">Report received. You can check its status here.</p>}
      {c.claims.map((x) => (
        <p key={x.id}>
          <b>{c.items.find((i) => i.id === x.itemId)?.name}</b>:{" "}
          {x.kind === "missing_item" ? "Missing" : "Damaged"} &middot; {x.quantity} reported
          <br />
          {x.status === "open" ? "Under review" : x.status === "rejected" ? "Report not approved" :
            `${x.status === "resolved" ? "Resolved" : "Approved"} - ${money(x.amountPaise)}`}
          {x.refundStatus && <span> &middot; Refund: {REFUND_STATUS[x.refundStatus] ?? x.refundStatus.replaceAll("_", " ")}</span>}
        </p>
      ))}
      {can.length > 0 && !open && (
        <>
          <p>{c.reportUntil ? `You can report a problem until ${clock(c.reportUntil)}.` : "Tell us what went wrong."}</p>
          <button type="button" className="nj-btn nj-btn-line" onClick={() => { setSent(false); setOpen(true); }}>Report a problem</button>
        </>
      )}
      {open && chosen && (
        <form className="nj-stack" onSubmit={submit}>
          <label className="nj-field">
            Which item?
            <select value={chosen.id} onChange={(e) => setItem(e.target.value)}>
              {can.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </label>
          <label className="nj-field">
            What happened?
            <select name="kind" defaultValue="damaged">
              <option value="damaged">It is damaged</option>
              <option value="missing_item">It is missing</option>
            </select>
          </label>
          <label className="nj-field">
            How many?
            <input key={chosen.id} name="quantity" type="number" inputMode="numeric" min={1} max={chosen.quantity} defaultValue={1} required />
          </label>
          <label className="nj-field">
            Tell us more
            <textarea name="description" required minLength={5} maxLength={500} rows={3} />
          </label>
          <label className="nj-field">
            Photo
            <input name="photo" type="file" accept="image/*" required />
            <small>Show the item, or the open parcel if something is missing.</small>
          </label>
          <Notice text={task.error} />
          <button className="nj-btn" disabled={task.busy}>{task.busy ? "Sending…" : "Send report"}</button>
          <button type="button" className="nj-btn nj-btn-text" disabled={task.busy} onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
    </section>
  );
}

const STEPS = ["Order placed", "Shops pack your things", "Driver picks up", "On the way", "Delivered"];

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useMarket();
  const cancel = useAction();
  /* The backend gives a customer's orders as one list, so find this one in it. */
  const load = useLoad(user ? "order:" + user.userId + ":" + id : "", async () => {
    const list = await read(api.GET("/customer/orders", { params: { query: { limit: 50 } } }));
    return { order: list.find((o) => o.id === id) ?? null, checkedAt: new Date().toISOString() };
  });
  const o = load.value?.order;
  const refresh = load.refresh;
  const live = !!o && !["completed", "cancelled"].includes(o.status);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => {
    if (!live) return;
    const check = () => document.visibilityState === "visible" && refresh();
    timer.current = setInterval(check, 20_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer.current);
      document.removeEventListener("visibilitychange", check);
    };
  }, [live, refresh]);

  if (!o)
    return (
      <main className="nj-main nj-wrap nj-narrow nj-section nj-stack">
        {user === null ? (
          <Link className="nj-btn" href={"/join?mode=login&next=/orders/" + id}>Log in to see this order</Link>
        ) : load.error ? (
          <Notice text={load.error} retry={refresh} />
        ) : o === null ? (
          <>
            <h1>We cannot find this order</h1>
            <Link className="nj-btn" href="/orders">See my orders</Link>
          </>
        ) : (
          <p role="status">Finding your order…</p>
        )}
      </main>
    );

  const done = stepsDone(o);
  const waiting = o.status === "pending_payment";
  const cancelled = o.status === "cancelled";
  const dusk = SEASONS[ACTIVE_SEASON].dusk;
  const paint = paintFor(o.shops[0]?.name ?? id);
  const canCancel = waiting || (o.status === "placed" && !["picked_up", "on_the_way", "delivered", "failed"].includes(o.delivery ?? ""));
  return (
    <main className="nj-main">
      <div className="nj-scene" style={{ "--way": waiting || cancelled ? 0.12 : [0.12, 0.14, 0.24, 0.62, 0.62, 0.7][done] } as CSSProperties}>
        {dusk && <DuskSky />}
        <div className="nj-wrap nj-scene-top">
          <div className="nj-head-row">
            <Link className="nj-round" href="/orders" aria-label="Back to my orders"><Icon name="back" /></Link>
            <b>Order {o.number}</b>
          </div>
          <h1 aria-live="polite">{orderTitle(o)}</h1>
          {live && <p>{orderTime(o)}</p>}
        </div>
        <div className="nj-scene-road" aria-hidden="true">
          <div className="nj-scene-shop"><Shopfront name="" paint={paint} art="gift" /></div>
          <svg className="nj-scene-home" viewBox="0 0 120 112">
            <path d="M16 50l44-38 44 38v62H16z" fill="#FFFFFF" />
            <path d="M8 54l52-46 52 46" fill="none" stroke="#E8436C" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M48 70h24v42H48z" fill="#00505A" />
            <path d="M24 66h16v16H24zM80 66h16v16H80z" fill="#FFC94D" />
          </svg>
          <Scooter className="nj-scoot" />
        </div>
      </div>
      <div className="nj-wrap nj-narrow nj-section nj-stack" style={{ paddingTop: 20, gap: 20 }}>
        <Notice text={load.error} retry={refresh} />
        {live && load.value && (
          <div className="nj-stack">
            <p className="nj-small nj-soft">
              {load.error ? "Showing the last known status from " : "Last checked at "}
              <time dateTime={load.value.checkedAt}>{clock(load.value.checkedAt)}</time>.
              {!load.error && " Checks every 20 seconds while this page is open."}
            </p>
            {!load.error && <button type="button" className="nj-btn nj-btn-line" onClick={refresh}>Refresh order</button>}
          </div>
        )}
        <section className="nj-panel nj-stack" aria-label="Order summary">
          <h2>{waiting ? "Order created - payment required" : cancelled ? "Order cancelled" :
            o.paymentStatus === "paid" ? "Payment received" : "Order summary"}</h2>
          <p>Order {o.number} &middot; {money(o.total)}</p>
          <p>Online payment: <b>{o.paymentStatus.replaceAll("_", " ")}</b></p>
          {waiting && o.paymentStatus === "failed" && <p>Your payment failed. Check the status before trying again.</p>}
          {!waiting && !cancelled && o.paymentStatus === "paid" && <p>No cash is due at delivery.</p>}
        </section>
        {waiting && <Pay order={o} refresh={refresh} />}
        {o.canShowCode && <Code id={o.id} />}
        {o.delivery === "failed" && <Notice text="The driver could not hand over your order. Our team will contact you." />}
        {!waiting && !cancelled && o.delivery !== "failed" && (
          <ol className="nj-steps">
            {STEPS.map((title, i) => (
              <li key={title} className={i < done ? "done" : i === done ? "now" : ""} aria-current={i === done ? "step" : undefined}>
                <i aria-hidden="true" />
                <span><b>{title}</b></span>
              </li>
            ))}
          </ol>
        )}
        {o.delivery === "delivered" && (o.stars === null ? <Rate key={o.id} id={o.id} done={refresh} /> : <p className="nj-good">You gave your driver {o.stars} {o.stars === 1 ? "star" : "stars"}. Thank you.</p>)}
        {o.delivery === "delivered" && <Report key={o.id} id={o.id} />}
        {o.shops.map((s) => (
          <section className="nj-panel" key={s.id}>
            <h2 style={{ fontSize: 19 }}>{s.name}</h2>
            <p className="nj-soft nj-small" style={{ marginBottom: 8 }}>{waiting ? "Waiting for your payment" : (SHOP_STATUS[s.status] ?? s.status)}</p>
            <dl className="nj-bill">
              {s.items?.map((i) => <div key={i.id}><dt>{i.name} × {i.qty}</dt><dd>{money(i.total)}</dd></div>)}
            </dl>
          </section>
        ))}
        <dl className="nj-bill"><div className="nj-total"><dt>Total with fees</dt><dd>{money(o.total)}</dd></div></dl>
        {o.refunds.map((r, n) => <p className="nj-good" key={n}>Refund of {money(r.amount)}: {REFUND_STATUS[r.status] ?? r.status}</p>)}
        <Notice text={cancel.error} />
        {canCancel && (
          <button
            type="button"
            className="nj-btn nj-btn-line"
            disabled={cancel.busy}
            onClick={() => {
              if (window.confirm("Cancel this order?"))
                void cancel.run(async () => {
                  await read(api.POST("/orders/{id}/cancel", { params: { path: { id: o.id } } }));
                  refresh();
                });
            }}
          >
            Cancel order
          </button>
        )}
        <Link className="nj-btn nj-btn-text" href="/help">Get help</Link>
      </div>
    </main>
  );
}
