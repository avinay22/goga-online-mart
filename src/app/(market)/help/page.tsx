"use client";
import Link from "next/link";
import type { FormEvent } from "react";
import { dayName } from "@/components/market/data";
import { useAction, useLoad, useMarket } from "@/components/market/state";
import { Notice, PageHead } from "@/components/market/ui";
import { api, read } from "@/lib/nijomart/client";

const TOPICS = [
  ["order", "An order"],
  ["payment", "A payment or refund"],
  ["account", "My account"],
  ["safety", "Safety"],
  ["other", "Something else"],
] as const;

export default function HelpPage() {
  const { user } = useMarket();
  const task = useAction();
  const mine = useLoad(user ? "help" + user.userId : "", () => read(api.GET("/customer/support")));
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    void task.run(async () => {
      const topic = TOPICS.find(([v]) => v === data.get("topic"))?.[0] ?? "other";
      await read(api.POST("/customer/support", { body: { topic, message: String(data.get("message") ?? "").trim() } }));
      form.reset();
      mine.refresh();
    });
  }
  return (
    <>
      <PageHead title="Help" back="/account" />
      <main className="nj-main nj-wrap nj-narrow nj-section nj-stack">
        {user === null && (
          <>
            <p>Log in so our team can see your order and answer you here.</p>
            <Link className="nj-btn" href="/join?mode=login&next=/help">Log in</Link>
          </>
        )}
        {user && (
          <form className="nj-stack" onSubmit={submit}>
            <label className="nj-field">
              What is it about?
              <select name="topic">{TOPICS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            </label>
            <label className="nj-field">
              Your message
              <textarea name="message" required minLength={5} maxLength={1000} rows={5} />
              <small>Never write your password or PIN here.</small>
            </label>
            <Notice text={task.error} />
            <button className="nj-btn" disabled={task.busy}>{task.busy ? "Sending…" : "Send message"}</button>
          </form>
        )}
        <Notice text={mine.error} />
        {!!mine.value?.length && <h2>Your messages</h2>}
        {mine.value?.map((m) => (
          <section className="nj-panel" key={m.id}>
            <p className="nj-soft nj-small">{dayName(m.createdAt)}</p>
            <p style={{ whiteSpace: "pre-line" }}>{m.message}</p>
            <p style={{ marginTop: 8 }}><b>{m.response ? "Our answer: " : "Waiting for our team"}</b>{m.response}</p>
          </section>
        ))}
      </main>
    </>
  );
}
