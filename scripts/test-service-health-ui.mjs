import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../worker/nj-pwc/node_modules/playwright");
const app = process.env.TEST_APP_URL || "http://localhost:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(app).hostname), "Use an intercepted localhost preview.");
const origin = new URL(fs.readFileSync(path.join(root, ".env.local"), "utf8")
  .match(/^NEXT_PUBLIC_SUPABASE_URL\s*=\s*["']?([^"'\r\n]+)/m)[1].trim()).origin;
const screenshots = process.env.SERVICE_HEALTH_SCREENSHOT_DIR;
if (screenshots) fs.mkdirSync(screenshots, { recursive: true });

function load(relative, dependencies = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, relative), "utf8"), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(compiled, { module: loaded, exports: loaded.exports, Intl, Date, Infinity, Object, Number,
    require: (name) => name in dependencies ? dependencies[name] : require(name) }, { filename: relative });
  return loaded.exports;
}
const workerHealth = load("src\\lib\\worker-health.ts");
const { summarizeNjPwc, summarizeScheduledEmail } = load("src\\lib\\service-health.ts", { "@/lib/worker-health": workerHealth });

const now = Date.now();
const iso = (offset) => new Date(now + offset).toISOString();
const base = { last_failure_at: null, last_error: null, last_success_label: "Last wake-up received", next_run_at: iso(60_000), next_run_label: "Every 60 seconds" };
const scenarios = {
  states: { services: [
    { ...base, key: "nj-pwc", name: "NJ PWC Monitoring Worker", state: "healthy", status: "Running", last_success_at: iso(-60_000), recovery: "Running without restarts in the last 24 hours." },
    { ...base, key: "scheduled-email", name: "Scheduled Email Wake-up", state: "delayed", status: "Wake-ups delayed", last_success_at: iso(-240_000), last_failure_at: iso(-900_000), last_error: "Delivery outcome: failed", recovery: "Waiting for the next wake-up." },
  ] },
  failedUnknown: { services: [
    { ...base, key: "nj-pwc", name: "NJ PWC Monitoring Worker", state: "failed", status: "Stopped", last_success_at: null, recovery: "Not running." },
    { ...base, key: "scheduled-email", name: "Scheduled Email Wake-up", state: "unknown", status: "Worker gate is off", last_success_at: null, next_run_at: null, recovery: "Wake-ups are ignored." },
  ] },
};
if (process.env.SERVICE_HEALTH_REAL_JSON) {
  const real = JSON.parse(fs.readFileSync(process.env.SERVICE_HEALTH_REAL_JSON, "utf8"));
  const at = Date.parse(real.fetched_at);
  scenarios.real = { services: [summarizeNjPwc(real.worker, real.starts, real.schedule, at), summarizeScheduledEmail(real.email, real.failure, at)] };
  console.log("Real data states:", scenarios.real.services.map((s) => `${s.key}=${s.state}`).join(", "));
}

const user = { id: "00000000-0000-0000-0000-000000000001", email: "fixture@example.invalid", aud: "authenticated", app_metadata: {}, user_metadata: {} };
const modules = ["dashboard", "settings"];
const browser = await chromium.launch({ headless: true });
const apiRequests = [];

async function open(scenario, { settingsView = true, apiStatus = 200, viewport = { width: 1366, height: 800 } } = {}) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(({ origin, user }) => localStorage.setItem(`sb-${new URL(origin).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "synthetic-token", refresh_token: "synthetic-refresh", token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 3600, user })), { origin, user });
  await context.route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === new URL(app).origin) {
      if (url.pathname === "/api/auth/session") return route.fulfill({ json: {
        profile: { ...user, name: "Synthetic Administrator", role: "Administrator", status: "Active", system_administrator: false },
        permissions: modules.map((module) => ({ module, can_view: module === "dashboard" || settingsView, can_manage: false, can_add: false, can_edit: false, can_delete: false })) } });
      if (url.pathname === "/api/admin/service-health") {
        apiRequests.push(request.method());
        return apiStatus === 200 ? route.fulfill({ json: { generated_at: new Date().toISOString(), ...scenario } })
          : route.fulfill({ status: apiStatus, json: { error: "You do not have permission to perform this action." } });
      }
      assert.ok(!url.pathname.startsWith("/api/"), `Unexpected API request: ${url.pathname}`);
      return route.continue();
    }
    assert.equal(url.origin, origin, "All external traffic must be intercepted.");
    assert.ok(["GET", "HEAD"].includes(request.method()), "No mutations.");
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    return route.fulfill({ json: [] });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${app}/admin/service-health`);
  return { page, context, errors };
}

try {
  let { page, context, errors } = await open(scenarios.states);
  await page.getByRole("heading", { name: "NJ PWC Monitoring Worker" }).waitFor();
  assert.equal(await page.locator("#app-navigation").count(), 1, "Uses the Style 3 shell.");
  assert.equal(await page.locator("header").count(), 1);
  assert.equal(await page.locator("#app-navigation [aria-current='page']").innerText(), "Service Health");
  const njCard = page.getByRole("region", { name: "NJ PWC Monitoring Worker" });
  const emailCard = page.getByRole("region", { name: "Scheduled Email Wake-up" });
  assert.equal(await njCard.getByRole("status").innerText(), "Healthy");
  assert.equal(await emailCard.getByRole("status").innerText(), "Delayed");
  for (const label of ["Last successful execution", "Last failure", "Next scheduled execution", "Restart / recovery"]) {
    assert.equal(await emailCard.getByText(label, { exact: true }).count(), 1, label);
  }
  assert.match(await emailCard.innerText(), /Delivery outcome: failed/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  if (screenshots) await page.screenshot({ path: path.join(screenshots, "states-healthy-delayed.png"), fullPage: true });
  await context.close();

  ({ page, context, errors } = await open(scenarios.failedUnknown));
  await page.getByRole("heading", { name: "NJ PWC Monitoring Worker" }).waitFor();
  assert.equal(await page.getByRole("region", { name: "NJ PWC Monitoring Worker" }).getByRole("status").innerText(), "Failed");
  assert.equal(await page.getByRole("region", { name: "Scheduled Email Wake-up" }).getByRole("status").innerText(), "Unknown");
  assert.equal(await page.getByText("Healthy", { exact: true }).count(), 0, "Nothing is healthy without a check-in.");
  if (screenshots) await page.screenshot({ path: path.join(screenshots, "states-failed-unknown.png"), fullPage: true });
  await context.close();

  if (scenarios.real) {
    ({ page, context, errors } = await open(scenarios.real));
    await page.getByRole("heading", { name: "NJ PWC Monitoring Worker" }).waitFor();
    if (screenshots) await page.screenshot({ path: path.join(screenshots, "real-data.png"), fullPage: true });
    console.log((await page.getByRole("region").allInnerTexts()).join("\n---\n"));
    await context.close();
  }

  ({ page, context, errors } = await open(scenarios.states, { apiStatus: 403 }));
  const unavailable = page.getByText(/Service health unavailable/);
  await unavailable.waitFor();
  assert.match(await unavailable.innerText(), /shown as unknown/);
  assert.equal(await page.getByText("Healthy", { exact: true }).count(), 0);
  await context.close();

  ({ page, context, errors } = await open(scenarios.states, { settingsView: false }));
  await page.getByRole("heading", { name: "Access Denied" }).waitFor();
  assert.equal(await page.getByText("NJ PWC Monitoring Worker").count(), 0, "Unauthorized users never see service data.");
  assert.equal(apiRequests.length >= 3, true);
  await context.close();

  for (const [width, height] of [[1920, 1080], [1024, 768], [390, 844]]) {
    ({ page, context, errors } = await open(scenarios.states, { viewport: { width, height } }));
    await page.getByRole("heading", { name: "NJ PWC Monitoring Worker" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `No overflow at ${width}px`);
    if (screenshots) await page.screenshot({ path: path.join(screenshots, `viewport-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("PASS: Service Health uses Style 3, distinguishes states, and is permission-gated.");
} finally {
  await browser.close();
}
