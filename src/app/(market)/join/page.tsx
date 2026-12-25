"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { DuskSky, Shopfront } from "@/components/market/art";
import { ACTIVE_SEASON, SEASONS } from "@/components/market/season";
import { safeNext, useAction, useMarket } from "@/components/market/state";
import { Notice } from "@/components/market/ui";
import { api, ApiError, read } from "@/lib/nijomart/client";

const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);
/** Accepts pasted numbers such as +91 98765 43210. */
const mobile = (v: string) => {
  const d = v.replace(/\D/g, "");
  return (d.length > 10 && d.startsWith("91") ? d.slice(2) : d).slice(0, 10);
};
const isMobile = (v: string) => /^[6-9]\d{9}$/.test(v);

/** A random name for this browser. It is not a secret and proves nothing. */
function deviceId(): string {
  try {
    const old = localStorage.getItem("nm.device");
    if (old) return old;
    const made = crypto.randomUUID();
    localStorage.setItem("nm.device", made);
    return made;
  } catch {
    return crypto.randomUUID();
  }
}

type Step = "number" | "again" | "login";
function JoinForm() {
  const params = useSearchParams();
  const router = useRouter();
  const { refreshUser, user } = useMarket();
  const next = safeNext(params.get("next"));
  const [step, setStep] = useState<Step>(params.get("mode") === "login" ? "login" : "number");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [again, setAgain] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [show, setShow] = useState(false);
  const task = useAction();
  const same = again.length === 10 && again === phone;

  function go(to: Step) {
    task.setError("");
    setAgain("");
    setPassword("");
    setPin("");
    setStep(to);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void task.run(async () => {
      if (!isMobile(phone)) throw Error("Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.");
      if (step === "number") {
        if (!name.trim()) throw Error("Please enter your name.");
        setStep("again");
        return;
      }
      if (step === "login") {
        try {
          await read(api.POST("/auth/customer/login", { body: { phone, password, deviceId: deviceId() } }));
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) throw Error("That number or password is not right.");
          throw err;
        }
        refreshUser();
        router.replace(next);
        return;
      }
      if (!same) throw Error("The two numbers are different.");
      if (password.length < 8 || password.length > 128)
        throw Error("Your password needs 8–128 characters.");
      if (
        !/\p{Lu}/u.test(password) ||
        !/\p{Ll}/u.test(password) ||
        !/\p{N}/u.test(password) ||
        !/[^\p{L}\p{N}\s\p{C}]/u.test(password)
      )
        throw Error("Use an uppercase letter, a lowercase letter, a number and a special character.");
      if (password.replace(/\D/g, "").includes(phone))
        throw Error("Do not put your phone number in your password.");
      if (/^(.)\1+$/.test(password))
        throw Error("Do not repeat the same character for your password.");
      if (pin.length !== 4) throw Error("Your PIN needs 4 digits.");
      try {
        await read(
          api.POST("/auth/customer/register", {
            body: { phone, confirmPhone: again, fullName: name.trim(), password, pin, deviceId: deviceId() },
          }),
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 409)
          throw Error("This number cannot be registered. If you already have an account, please log in.");
        throw err;
      }
      refreshUser();
      router.replace("/verify?next=" + encodeURIComponent(next));
    });
  }

  if (user && !task.busy)
    return (
      <div className="nj-stack">
        <h1>You are logged in</h1>
        <Link className="nj-btn" href={next}>Continue</Link>
      </div>
    );

  const passwordBox = (
    <label className="nj-field">
      {step === "login" ? "Password" : "Make a password"}
      <input
        type={show ? "text" : "password"}
        required
        maxLength={128}
        autoComplete={step === "login" ? "current-password" : "new-password"}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {step === "again" && (
        <small>
          8–128 characters with an uppercase letter, a lowercase letter, a number and a special character. Do not use your phone number or a common password.
        </small>
      )}
    </label>
  );
  const showBox = (
    <button type="button" className="nj-btn-text" style={{ alignSelf: "flex-start" }} aria-pressed={show} onClick={() => setShow(!show)}>
      {show ? "Hide password" : "Show password"}
    </button>
  );
  return (
    <form className="nj-stack" onSubmit={submit} noValidate>
      {step === "number" && (
        <>
          <div>
            <h1>Come on in</h1>
            <p style={{ marginTop: 6 }}>Join in two small steps. No OTP.</p>
          </div>
          <label className="nj-field">
            Mobile number
            <input type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="10-digit number" value={phone} onChange={(e) => setPhone(mobile(e.target.value))} />
          </label>
          <label className="nj-field">
            Your name
            <input autoComplete="name" maxLength={120} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <Notice text={task.error} />
          <button className="nj-btn">Continue</button>
          <button type="button" className="nj-btn nj-btn-text" onClick={() => go("login")}>I already have an account</button>
        </>
      )}
      {step === "again" && (
        <>
          <h1>Type your number again</h1>
          <label className="nj-field">
            Same mobile number
            <input type="tel" inputMode="numeric" autoComplete="off" autoFocus placeholder="10-digit number" value={again} onChange={(e) => setAgain(mobile(e.target.value))} />
          </label>
          {again.length === 10 && !same && <Notice text="This does not match your first number." />}
          {same && (
            <>
              <p className="nj-good" role="status">Numbers match.</p>
              {passwordBox}
              {showBox}
              <label className="nj-field">
                Pick a 4-digit PIN
                <input type={show ? "text" : "password"} inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value, 4))} />
                <small>Not easy ones like 1234 or 1111.</small>
              </label>
            </>
          )}
          <Notice text={task.error} />
          {same && <button className="nj-btn" disabled={task.busy}>{task.busy ? "Opening your account…" : "Create my account"}</button>}
          <button type="button" className="nj-btn nj-btn-text" onClick={() => go("number")}>Change my first number</button>
        </>
      )}
      {step === "login" && (
        <>
          <h1>Welcome back</h1>
          <label className="nj-field">
            Mobile number
            <input type="tel" inputMode="numeric" autoComplete="username" placeholder="10-digit number" value={phone} onChange={(e) => setPhone(mobile(e.target.value))} />
          </label>
          {passwordBox}
          {showBox}
          <Notice text={task.error} />
          <button className="nj-btn" disabled={task.busy}>{task.busy ? "Logging in…" : "Log in"}</button>
          <button type="button" className="nj-btn nj-btn-text" onClick={() => go("number")}>I am new here</button>
        </>
      )}
    </form>
  );
}

const paint = (wall: string, awning: string) => ({ wall, awning, pale: "#FFFFFF" });
export default function JoinPage() {
  const dusk = SEASONS[ACTIVE_SEASON].dusk;
  return (
    <main className="nj-main">
      <div className="nj-door-scene">
        {dusk && <DuskSky />}
        <Link className="nj-logo" href="/" aria-label="NijoMart home">NijoMart</Link>
        <div className="nj-shops" aria-hidden="true">
          <div className="nj-shop"><Shopfront name="" paint={paint("#3D62C4", "#8FB0FF")} art="book" /></div>
          <div className="nj-shop"><Shopfront name="" paint={paint("#B92C52", "#FF7D9C")} art="shoe" /></div>
          <div className="nj-shop"><Shopfront name="" paint={paint("#B5501A", "#FFB07A")} art="bear" /></div>
        </div>
        <div className="nj-road" />
      </div>
      <div className="nj-wrap nj-narrow nj-join">
        <Suspense>
          <JoinForm />
        </Suspense>
      </div>
    </main>
  );
}
