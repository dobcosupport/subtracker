import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../worker/nj-pwc/node_modules/playwright");
const app = process.env.TEST_APP_URL;
assert.ok(app && ["localhost", "127.0.0.1"].includes(new URL(app).hostname), "Use an isolated local preview.");
const output = process.env.FOLLOWUP_SCREENSHOT_DIR;
if (output) fs.mkdirSync(output, { recursive: true });
const user = { id: "00000000-0000-0000-0000-000000000001", email: "fixture@example.invalid", aud: "authenticated", app_metadata: {}, user_metadata: {} };
const followups = [{ id: 1, contractor_id: 17, contractor: { company_name: "Example Construction" },
  followup_date: "2027-01-08", followup_method: "Email", compliance_record_id: null, compliance_type_id: null,
  insurance_item_key: null, subject: "Request updated certificate", notes: "Awaiting updated policy documentation.",
  priority: "High", created_by: user.id, assigned_to: user.id,
  status: "Open", created_at: "2026-12-01T12:00:00Z" }];
const browser = await chromium.launch({ headless: true });
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    await context.addInitScript((account) => localStorage.setItem("sb-synthetic-auth-token", JSON.stringify({
      access_token: "synthetic-token", refresh_token: "synthetic-refresh", token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 3600, user: account,
    })), user);
    await context.route("**/*", async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === new URL(app).origin) {
        if (url.pathname === "/api/auth/session") return route.fulfill({ json: {
          profile: { ...user, name: "Example Admin", role: "Administrator", status: "Active", system_administrator: true },
          permissions: ["dashboard", "contractors", "followups"].map(module => ({ module, can_view: true, can_add: true, can_edit: true, can_manage: true, can_delete: false })),
        } });
        if (url.pathname === "/api/followups/email-origins") return route.fulfill({ json: { origins: { 1: null } } });
        if (url.pathname === "/api/followups/users") return route.fulfill({ json: { users: [{ id: user.id, name: "Example Admin", eligible: true }] } });
        if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 403, json: { error: "Unexpected API blocked" } });
        return route.continue();
      }
      assert.equal(url.origin, "https://synthetic.invalid", "Unexpected external network request");
      assert.ok(["GET", "HEAD"].includes(request.method()), "Mutations are blocked");
      if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
      const table = url.pathname.split("/").at(-1);
      if (table === "contractor_followup_reminder_settings") return route.fulfill({ json: url.searchParams.get("select") === "followup_id,enabled" ? [] : null });
      if (table === "contractor_followup_reminder_delivery_control") return route.fulfill({ json: { enabled: false } });
      return route.fulfill({ json: table === "contractor_followups" ? followups : [] });
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${app}/followups`, { waitUntil: "domcontentloaded" });
    await page.getByText("Request updated certificate", { exact: true }).waitFor({ timeout: 30000 });
    await page.getByRole("cell", { name: "Off", exact: true }).waitFor();
    await page.getByRole("columnheader", { name: "Related Item", exact: true }).waitFor();
    assert.equal(await page.getByLabel("Search Follow-Ups").count(), 1);
    assert.equal(await page.getByRole("button", { name: "Complete", exact: true }).count(), 1);
    const statusFits = await page.locator("tbody tr").first().locator("td").nth(9).locator("span").evaluate(element => {
      const style = getComputedStyle(element);
      return element.getBoundingClientRect().height <= parseFloat(style.lineHeight) + 7;
    });
    assert.equal(statusFits, true, `Open status fits on one line at ${width}px`);
    await page.getByRole("cell", { name: "High", exact: true }).waitFor();
    assert.equal(await page.getByRole("cell", { name: "Example Admin", exact: true }).count(), 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Horizontal overflow at ${width}px`);
    if (width > 900) {
      const visible = await page.getByRole("button", { name: "Edit", exact: true }).evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const container = element.closest("[class*='tableScroll']").getBoundingClientRect();
        return bounds.left >= container.left && bounds.right <= container.right;
      });
      assert.equal(visible, true, "Edit action is visible without horizontal scrolling on desktop");
    }
    if (output) await page.screenshot({ path: path.join(output, `followups-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit Follow-Up" });
    await dialog.getByLabel("Subject").waitFor();
    assert.equal(await dialog.getByLabel("Subject").inputValue(), "Request updated certificate");
    assert.equal(await dialog.getByLabel("Priority").inputValue(), "High");
    assert.equal(await dialog.getByLabel("Assigned To").inputValue(), user.id);
    const saveBounds = await dialog.getByRole("button", { name: "Save Changes" }).boundingBox();
    assert.ok(saveBounds && saveBounds.y >= 0 && saveBounds.y + saveBounds.height <= height, `Save action is visible at ${width}px`);
    if (output) await page.screenshot({ path: path.join(output, `followups-editor-${width}.png`), fullPage: true });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByText("More", { exact: true }).click();
    await page.getByRole("button", { name: "Reminders", exact: true }).click();
    const reminders = page.getByRole("dialog", { name: "Follow-Up Reminders" });
    await reminders.getByText("Automatic reminder delivery is disabled.").waitFor();
    if (output) await page.screenshot({ path: path.join(output, `followups-reminders-${width}.png`), fullPage: true });
    await reminders.getByRole("button", { name: "Close" }).click();
    await page.getByText("Request updated certificate", { exact: true }).waitFor();
    await page.getByText("More", { exact: true }).click();
    await page.getByRole("button", { name: "Notes", exact: true }).click();
    const notes = page.getByRole("dialog", { name: "Follow-Up Notes" });
    await notes.getByText("No notes recorded.").waitFor();
    if (output) await page.screenshot({ path: path.join(output, `followups-notes-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("PASS: styled dashboard renders at desktop and mobile widths using synthetic data.");
} finally { await browser.close(); }