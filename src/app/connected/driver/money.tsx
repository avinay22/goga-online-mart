"use client";
import { useState } from "react";
import { api, read } from "@/lib/nijomart/client";
import { field, form, Notice, useAction, useLoad } from "../shared";

const rupees = (paise: string) => "₹" + (Number(paise) / 100).toFixed(2);
const day = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

export function PayoutDetails() {
  const data = useLoad("driver-payout-destination", () => read(api.GET("/driver/payout-destination")));
  const task = useAction();
  const [kind, setKind] = useState<"upi" | "bank">("upi");
  const [saved, setSaved] = useState(false);
  const value = data.value;
  const current = value?.destination;
  return (
    <details>
      <summary>Payout details</summary>
      <div className="stack">
        <Notice text={data.error || task.error} />
        {!value && !data.error && <p>Loading…</p>}
        {value && (
          <>
            <p>
              Waiting to be paid · {rupees(value.available)} (payouts start at {rupees(value.minimum)})
            </p>
            {current ? (
              <p>
                Saved {current.kind === "upi" ? "UPI ID" : "bank account"} ending {current.last4} ·{" "}
                {current.verifiedAt ? "Verified" : "Waiting for NijoMart to verify"}
              </p>
            ) : (
              <p>No payout details saved yet.</p>
            )}
            {saved && <p role="status">Saved. NijoMart checks it before paying.</p>}
            {!value.enabled ? (
              <p>Payout details are not switched on yet.</p>
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  const target = e.currentTarget;
                  const d = form(e);
                  setSaved(false);
                  void task.run(async () => {
                    const base = { previous: current?.id ?? null, holderName: field(d, "holderName") };
                    if (kind === "bank" && field(d, "accountNumber") !== field(d, "again"))
                      throw Error("The two account numbers do not match.");
                    await read(
                      api.PUT("/driver/payout-destination", {
                        body:
                          kind === "upi"
                            ? { ...base, kind, upiId: field(d, "upiId") }
                            : { ...base, kind, accountNumber: field(d, "accountNumber"), ifsc: field(d, "ifsc").toUpperCase() },
                      }),
                    );
                    target.reset();
                    setSaved(true);
                    data.refresh();
                  });
                }}
              >
                {current && <p>Saving new details replaces the old ones, and they must be verified again.</p>}
                <label>
                  Pay me by
                  <select value={kind} onChange={(e) => setKind(e.target.value as "upi" | "bank")}>
                    <option value="upi">UPI</option>
                    <option value="bank">Bank account</option>
                  </select>
                </label>
                <label>
                  Account holder name
                  <input name="holderName" required minLength={2} maxLength={100} autoComplete="off" />
                </label>
                {kind === "upi" ? (
                  <label>
                    UPI ID
                    <input name="upiId" required maxLength={193} placeholder="name@bank" autoComplete="off" />
                  </label>
                ) : (
                  <>
                    <label>
                      Account number
                      <input name="accountNumber" required inputMode="numeric" pattern="\d{6,20}" autoComplete="off" />
                    </label>
                    <label>
                      Type the account number again
                      <input name="again" required inputMode="numeric" pattern="\d{6,20}" autoComplete="off" />
                    </label>
                    <label>
                      IFSC code
                      <input name="ifsc" required minLength={11} maxLength={11} autoComplete="off" />
                    </label>
                  </>
                )}
                <button disabled={task.busy}>{task.busy ? "Saving…" : "Save payout details"}</button>
              </form>
            )}
          </>
        )}
      </div>
    </details>
  );
}

export function Leaving() {
  const data = useLoad("driver-offboarding", () => read(api.GET("/driver/offboarding")));
  const task = useAction();
  const value = data.value;
  const latest = value?.latest;
  const open = latest?.status === "requested" || latest?.status === "approved";
  const b = value?.balance;
  const pending = b
    ? [
        b.activeTrips && `${b.activeTrips} active trip(s)`,
        b.openProblems && `${b.openProblems} open report(s)`,
        b.openPenalties && `${b.openPenalties} open penalty(ies)`,
        b.pendingReturns && `${b.pendingReturns} pending return(s)`,
        b.unpaidBatches && `${b.unpaidBatches} unpaid statement(s)`,
      ].filter(Boolean)
    : [];
  return (
    <details>
      <summary>Stop delivering for NijoMart</summary>
      <div className="stack">
        <Notice text={data.error || task.error} />
        {!value && !data.error && <p>Loading…</p>}
        {value && (
          <>
            {latest && (
              <p>
                Last request · {latest.status} · {day(latest.requestedAt)}
                {latest.decisionReason ? ` · ${latest.decisionReason}` : ""}
              </p>
            )}
            {pending.length > 0 && <p>Still to be settled: {pending.join(", ")}.</p>}
            {b && b.unbatchedCount > 0 && <p>Earnings not yet in a statement · {rupees(b.unbatchedNet)}</p>}
            {value.profileStatus === "removed" ? (
              <p>Your driver account is closed.</p>
            ) : latest?.status === "approved" ? (
              <p>Approved. NijoMart will settle your earnings and close the account.</p>
            ) : (
              <form
                key={open ? "withdraw" : "request"}
                className="stack"
                onSubmit={(e) => {
                  const reason = field(form(e), "reason");
                  if (!open && !confirm("Ask to stop delivering? You will get no new trips while this is open.")) return;
                  void task.run(async () => {
                    if (open && latest)
                      await read(
                        api.POST("/driver/offboarding/{id}/withdraw", {
                          params: { path: { id: latest.id } },
                          body: { reason },
                        }),
                      );
                    else await read(api.POST("/driver/offboarding", { body: { reason } }));
                    data.refresh();
                  });
                }}
              >
                <label>
                  {open ? "Why are you withdrawing?" : "Why do you want to stop?"}
                  <input name="reason" required minLength={5} maxLength={500} />
                </label>
                <button className={open ? "quiet" : "danger"} disabled={task.busy}>
                  {open ? "Withdraw my request" : "Send request"}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </details>
  );
}
