"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Awning } from "@/components/market/art";
import { useAction, useLoad, useMarket } from "@/components/market/state";
import { Icon, Notice } from "@/components/market/ui";
import { api, read } from "@/lib/nijomart/client";

function Row({ href, title, text, tint, children }: { href: string; title: string; text: string; tint: string; children: ReactNode }) {
  return (
    <Link href={href}>
      <span className="nj-tile" style={{ backgroundColor: tint }}>{children}</span>
      <span>
        <b>{title}</b>
        <span className="nj-soft nj-small">{text}</span>
      </span>
      <Icon name="next" />
    </Link>
  );
}

function deliveryName(mode: string) {
  if (mode === "window") return "Scheduled delivery";
  if (mode === "on_demand") return "On-demand delivery";
  return mode.replaceAll("_", " ");
}

const dateTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
});

function Rewards({ userId }: { userId: string }) {
  const { value, error, loading, refresh } = useLoad("rewards:" + userId, () => read(api.GET("/customer/rewards")));
  return (
    <section className="nj-panel nj-stack" aria-labelledby="rewards-title">
      <h2 id="rewards-title">Delivery rewards</h2>
      <Notice text={error} retry={refresh} />
      {loading && <p role="status">Loading your rewards.</p>}
      {value && (
        <>
          {value.progress.map((p) => (
            <p key={p.mode}>{deliveryName(p.mode)} &middot; <b>{p.count} {p.count === 1 ? "order" : "orders"} counted</b></p>
          ))}
          {!value.rewards.length && <p className="nj-soft">No rewards yet. Eligible deliveries count towards your next reward.</p>}
          {value.rewards.map((r) => (
            <div key={r.id}>
              <b>{deliveryName(r.mode)}</b> &middot; {r.status.replaceAll("_", " ")}
              {r.expiresAt && (r.status === "available" || r.status === "reserved") && (
                <p className="nj-small nj-soft">Expiry <time dateTime={r.expiresAt}>{dateTime.format(new Date(r.expiresAt))} IST</time></p>
              )}
            </div>
          ))}
          <details>
            <summary>Reported issues ({value.issues.length})</summary>
            {!value.issues.length && <p>No issues reported.</p>}
            {value.issues.map((issue) => (
              <div key={issue.id} className="nj-section">
                <b>{issue.reason.replaceAll("_", " ")}</b> &middot; {issue.status.replaceAll("_", " ")}
                <p className="nj-small nj-soft">{dateTime.format(new Date(issue.createdAt))} IST</p>
                <Link href={"/orders/" + issue.orderId}>View order</Link>
              </div>
            ))}
          </details>
          <button type="button" className="nj-btn nj-btn-line" onClick={refresh}>Refresh rewards and issues</button>
        </>
      )}
    </section>
  );
}

export default function AccountPage() {
  const { user, userError, refreshUser, signOut, place } = useMarket();
  const task = useAction();
  const me = useLoad(user ? "status" + user.userId : "", () => read(api.GET("/auth/customer/status")));
  const first = me.value?.fullName?.trim().split(/\s+/)[0];
  return (
    <main className="nj-main">
      <div className="nj-hello">
        <div className="nj-wrap nj-narrow">
          <h1>{user ? (first ? "Hello, " + first : "Hello") : "Your account"}</h1>
          <p style={{ marginTop: 6 }}>
            {user ? (me.value ? me.value.phone + (me.value.phoneVerified ? ", verified" : ", not verified yet") : "") : "Join to order, track and save things."}
          </p>
        </div>
      </div>
      <Awning className="nj-bigawning" color="#FF7D9C" pale="#FFE1E9" count={13} />
      <div className="nj-wrap nj-narrow nj-stack" style={{ paddingTop: 18 }}>
        <Notice text={userError && "We could not open your account just now."} retry={refreshUser} />
        <Notice text={me.error} retry={me.refresh} />
        {user === null && (
          <>
            <Link className="nj-btn" href="/join?next=/account">Join now</Link>
            <Link className="nj-btn nj-btn-line" href="/join?mode=login&next=/account">Log in</Link>
          </>
        )}
        {user && me.value?.phoneVerified === false && (
          <Link className="nj-code" href="/verify?next=/account">
            <span><b>Verify on WhatsApp</b>Send one message to show it is your number.</span>
            <Icon name="next" />
          </Link>
        )}
        {user && (
          <div className="nj-menu">
            <Row href="/orders" title="My orders" text="Track, cancel or report a problem" tint="#FFE39A"><Icon name="basket" /></Row>
            <Row href="/address" title="Addresses" text={place ? place.label + ", " + place.addressText : "Where should we come?"} tint="#C9EFEC"><Icon name="pin" /></Row>
            <Row href="/saved" title="Saved" text="Products and shops you like" tint="#FFD3DE"><Icon name="heart" /></Row>
            <Row href="/help" title="Help" text="Send a message to our team" tint="#DCE8FF"><Icon name="help" /></Row>
          </div>
        )}
        {user && <Rewards userId={user.userId} />}
        <Notice text={task.error} />
        {user && (
          <button type="button" className="nj-btn nj-btn-line" disabled={task.busy} onClick={() => task.run(signOut)}>
            Log out
          </button>
        )}
      </div>
    </main>
  );
}
