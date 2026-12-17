import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../worker/nj-pwc/node_modules/playwright");
const appUrl = process.env.TEST_APP_URL;
assert.ok(appUrl && new URL(appUrl).hostname === "localhost", "Use only an intercepted localhost preview");
const env = fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const origin = new URL(env.match(/^NEXT_PUBLIC_SUPABASE_URL\s*=\s*["']?([^"'\r\n]+)/m)[1].trim()).origin;
const storageKey = `sb-${new URL(origin).hostname.split(".")[0]}-auth-token`;
const id = "00000000-0000-0000-0000-000000000001";
const user = { id, email: "synthetic@example.invalid", aud: "authenticated", app_metadata: {}, user_metadata: {} };
let state = { email_enabled: false, in_app_enabled: true, email_ready: true };
let administrator = true;
let writes = 0;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
try {
  await context.addInitScript(({ storageKey, user }) => localStorage.setItem(storageKey, JSON.stringify({
    access_token: "synthetic-token", refresh_token: "synthetic-refresh", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  })), { storageKey, user });
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== new URL(appUrl).origin) {
      assert.equal(url.origin, origin, "Unexpected external request blocked");
      assert.ok(["GET", "HEAD"].includes(request.method()) && url.pathname.startsWith("/auth/"), "No external mutations");
      return route.fulfill({ json: user });
    }
    if (url.pathname === "/api/auth/session") return route.fulfill({ json: {
      profile: { auth_user_id: id, name: "Synthetic Administrator", email: user.email, role: administrator ? "Administrator" : "Read Only", status: "Active", system_administrator: administrator },
      permissions: [{ role: administrator ? "Administrator" : "Read Only", module: "settings", can_view: true, can_manage: administrator }],
    } });
    if (url.pathname === "/api/followups/reminders/due") return route.fulfill({ json: { due: [] } });
    if (url.pathname === "/api/admin/followup-reminder-controls") {
      if (request.method() === "PATCH") {
        assert.ok(administrator);
        const input = request.postDataJSON();
        state = { ...state, [input.control === "email" ? "email_enabled" : "in_app_enabled"]: input.enabled };
        writes++;
      }
      return route.fulfill({ json: state });
    }
    if (url.pathname === "/api/admin/bootstrap") return route.fulfill({ json: {} });
    if (url.pathname === "/__nextjs_original-stack-frames") return route.fulfill({ json: [] });
    assert.ok(!url.pathname.startsWith("/api/"), `Unexpected app API: ${url.pathname}`);
    assert.ok(["GET", "HEAD"].includes(request.method()), "No unrelated app mutations");
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${appUrl}/settings`);
  await page.getByRole("heading", { name: "Follow-Up Reminder Settings" }).waitFor();
  const email = page.getByRole("switch", { name: "Email Reminders" });
  const inApp = page.getByRole("switch", { name: "In-App Reminders" });
  assert.equal(await email.getAttribute("aria-checked"), "false");
  assert.equal(await inApp.getAttribute("aria-checked"), "true");
  await email.click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Email Reminders"]')?.getAttribute("aria-checked") === "true");
  assert.equal(await inApp.getAttribute("aria-checked"), "true");
  await inApp.click();
  await page.waitForFunction(() => document.querySelector('[aria-label="In-App Reminders"]')?.getAttribute("aria-checked") === "false");
  assert.equal(await email.getAttribute("aria-checked"), "true");
  await page.reload();
  await inApp.waitFor();
  assert.equal(await inApp.getAttribute("aria-checked"), "false");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.screenshot().then(buffer => buffer.length > 1000));
  const boxes = await Promise.all([email.boundingBox(), inApp.boundingBox()]);
  assert.ok(boxes.every(box => box && box.x >= 0 && box.x + box.width <= 390), "Switches fit on mobile");
  administrator = false;
  await page.reload();
  await inApp.waitFor();
  assert.ok(await email.isDisabled() && await inApp.isDisabled(), "Non-admins cannot change settings");
  assert.equal(writes, 2);
  assert.deepEqual(errors, []);
  console.log("PASS: Settings switches render, persist independently, fit mobile, and restrict non-administrators; all network mutations intercepted.");
} finally {
  await context.close();
  await browser.close();
}