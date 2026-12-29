import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { validate } from "../../deploy/pilot/guard.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const secret = () => randomBytes(32).toString("hex");
function render(sandbox) {
  const project = sandbox ? "nijomart-sandbox" : "nijomart-pilot";
  const env = {
    ...process.env,
    PILOT_RELEASE: "local-config",
    PILOT_BIND: "10.1.2.3",
    PILOT_PORT: "443",
    PILOT_TLS_DIR: root,
    NIJOMART_WEB_ORIGIN: sandbox
      ? "https://sandbox.nijomart.in"
      : "https://pilot.nijomart.in",
    NEXT_PUBLIC_NIJOMART_WHATSAPP: "919000000100",
    NEXT_PUBLIC_SUPABASE_URL: "",
    BREVO_SENDER_EMAIL: "test@nijomart.in",
    CUSTOMER_PIN_ONLY: "false",
  };
  for (const key of [
    "BREVO_API_KEY",
    "SANDBOX_CLIENT_ID",
    "SANDBOX_CLIENT_SECRET",
    "PILOT_POSTGRES_PASSWORD",
    "PILOT_DB_PASSWORD",
    "OTP_PEPPER",
    "AUTH_TOKEN_PEPPER",
    "ADMIN_TOTP_KEY",
    "NIJOMART_BRIDGE_IP_SECRET",
  ])
    env[key] = secret();
  const args = [
    "compose",
    "-p",
    project,
    "--env-file",
    "deploy/pilot/" + (sandbox ? "sandbox" : "host") + ".env.example",
    "-f",
    "compose.pilot.yml",
  ];
  if (sandbox) args.push("-f", "compose.sandbox.yml");
  const config = JSON.parse(
    execFileSync("docker", [...args, "config", "--format", "json"], {
      cwd: root,
      env,
      encoding: "utf8",
    }),
  );
  const { backend, ...others } = config.services;
  for (const key of ["SANDBOX_CLIENT_ID", "SANDBOX_CLIENT_SECRET"]) {
    assert.ok(!JSON.stringify(others).includes(env[key]));
    assert.equal(JSON.stringify(backend).includes(env[key]), sandbox);
  }
  validate(config, false, sandbox);
  assert.throws(() => validate(config, false, !sandbox));
  return config;
}
const pilot = render(false);
const test = render(true);
assert.notEqual(pilot.volumes.data.name, test.volumes.data.name);
for (const mutate of [
  (c) => (c.services.backend.environment.PAYMENT_PROVIDER = "live"),
  (c) => (c.services.backend.environment.ENABLE_MANUAL_DRIVER_PAYOUTS = "true"),
  (c) => (c.services.web.build.args.CASHFREE_CLIENT_SECRET = "test"),
  (c) => (c.volumes.data.name = pilot.volumes.data.name),
  (c) => (c.services.backend.environment.CASHFREE_CLIENT_SECRET = ""),
]) {
  const bad = structuredClone(test);
  mutate(bad);
  assert.throws(() => validate(bad, false, true));
}
console.log(
  "PASS isolated pilot and sandbox profiles, gateway credentials and volumes",
);
