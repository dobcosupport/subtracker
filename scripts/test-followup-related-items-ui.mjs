import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appUrl = process.env.TEST_APP_URL;
assert.ok(appUrl && new URL(appUrl).hostname === "localhost", "Use an isolated localhost production preview");
const env = fs.readFileSync(path.join(root, ".env.local"), "utf8");
const origin = new URL(env.match(/^NEXT_PUBLIC_SUPABASE_URL\s*=\s*["']?([^"'\r\n]+)/m)[1].trim()).origin;
const storageKey = `sb-${new URL(origin).hostname.split(".")[0]}-auth-token`;
const user = { id: "00000000-0000-0000-0000-000000000001", email: "synthetic@example.invalid", aud: "authenticated", app_metadata: {}, user_metadata: {} };
const otherUserId = "00000000-0000-0000-0000-000000000002";
const types = ["NJ PWC", "NJ BRC", "NY PWC", "NY BRC", "W9", "Safety Certification"].map((compliance_name, index) => ({ id: index + 1, compliance_name, active: true, requires_expiration: !compliance_name.endsWith("BRC") }));
const record = (id, type, active, registration_number) => ({
  id, contractor_id: 1, compliance_type_id: type, registration_number, active, is_current: active,
  expiration_date: type === 2 ? null : "2026-12-31", effective_date: null,
  compliance_types: { compliance_name: types[type - 1].compliance_name, requires_expiration: types[type - 1].requires_expiration },
});
const tables = {
  contractors: [{ id: 1, company_name: "SYNTHETIC Related Item Contractor", active: true }],
  compliance_types: types,
  compliance_records: [record(100, 1, false, "67890"), record(101, 1, true, "12345"), record(102, 1, true, "54321"), record(200, 2, true, "ABC123456")],
  mycoi_policies: [{ id: 51, contractor_id: 1, policy_line: "General Liability", expiration_date: "2027-01-01", active: true, is_current: true, vendor: { contractor_id: 1, active: true } }],
  contractor_followups: [{
    id: 5, contractor_id: 1, compliance_type_id: null, insurance_item_key: null, compliance_record_id: 100,
    followup_date: "2026-10-08", followup_method: "Email", subject: "SYNTHETIC legacy", notes: null,
    description: "Original description",
    priority: "High", created_by: user.id, assigned_to: user.id,
    status: "Open", created_at: "2026-10-08T12:00:00Z", updated_at: "2026-10-08T12:00:00Z",
  }],
  contractor_followup_notes: [],
};
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const writes = [];
let failSave = false;
let readOnlyFollowups = false;
let nextId = 6;
try {
  await context.addInitScript(({ storageKey, user }) => localStorage.setItem(storageKey, JSON.stringify({
    access_token: "synthetic-token", refresh_token: "synthetic-refresh", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  })), { storageKey, user });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === new URL(appUrl).origin) {
      if (url.pathname === "/api/followups/email-origins") return route.fulfill({ json: {
        origins: Object.fromEntries(url.searchParams.get("ids").split(",").map(id => [id, id === "5"
          ? { communication_id: "00000000-0000-0000-0000-000000000021", sent_at: "2026-11-17T21:56:20.81295Z" } : null])),
      } });
      if (url.pathname === "/api/followups/users") return route.fulfill({ json: { users: [{ id: user.id, name: "Synthetic User", eligible: true }, { id: otherUserId, name: "Other User", eligible: true }] } });
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {
        profile: { auth_user_id: user.id, name: "SYNTHETIC", email: user.email, role: "Administrator", status: "Active", system_administrator: !readOnlyFollowups },
        permissions: ["dashboard", "imports", "contractors", "compliance", "insurance", "projects", "followups"].map((module) => ({ module, can_view: true, can_manage: true, can_add: module !== "followups" || !readOnlyFollowups, can_edit: module !== "followups" || !readOnlyFollowups, can_delete: true })),
      } });
      return route.continue();
    }
    assert.equal(url.origin, origin, "Unexpected external request blocked");
    if (url.pathname.startsWith("/auth/")) return route.fulfill({ json: user });
    const table = url.pathname.split("/").at(-1);
    if (["POST", "PATCH"].includes(request.method())) {
      if (table === "contractor_followup_notes" && request.method() === "POST") {
        const note = { id: tables.contractor_followup_notes.length + 1, ...request.postDataJSON(), created_by: user.id, created_at: "2026-12-01T12:00:00Z" };
        tables.contractor_followup_notes.push(note);
        return route.fulfill({ json: { id: note.id } });
      }
      assert.equal(table, "contractor_followups", "All writes are synthetic follow-ups only");
      if (failSave) return route.fulfill({ status: 403, json: { message: "SYNTHETIC save denied" } });
      const payload = request.postDataJSON();
      writes.push(payload);
      let saved;
      if (request.method() === "POST") {
        saved = { id: nextId++, created_at: "2026-10-08T12:00:00Z", updated_at: "2026-10-08T12:00:00Z", ...payload };
        tables.contractor_followups.push(saved);
      } else {
        saved = tables.contractor_followups.find((row) => `eq.${row.id}` === url.searchParams.get("id"));
        assert.ok(saved, "Update uses actual follow-up ID");
        Object.assign(saved, payload);
      }
      return route.fulfill({ json: request.method() === "POST" ? [saved] : null, headers: { "content-range": "0-0/1" } });
    }
    assert.ok(["GET", "HEAD"].includes(request.method()), "Unexpected mutation blocked");
    let rows = tables[table] ?? [];
    for (const [key, value] of url.searchParams) {
      if (value.startsWith("eq.")) rows = rows.filter((row) => String(key === "vendor.active" ? row.vendor?.active : row[key]) === value.slice(3));
      if (value.startsWith("neq.")) rows = rows.filter((row) => String(row[key]) !== value.slice(4));
      if (value.startsWith("in.(")) rows = rows.filter((row) => value.slice(4, -1).split(",").includes(String(row[key])));
    }
    if (table === "contractor_followups") rows = rows.map((row) => ({ ...row, related_type: row.compliance_type_id ? { compliance_name: types.find((type) => type.id === row.compliance_type_id)?.compliance_name } : null }));
    return route.fulfill({ json: (request.headers().accept ?? "").includes("vnd.pgrst.object") ? rows[0] ?? null : rows });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${appUrl}/contractors/1`);
  const active = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: /^Active Follow-Ups/ }) });
  const related = page.getByRole("combobox", { name: "Related Item", exact: true });
  const specific = page.getByRole("combobox", { name: "Specific Compliance Record (Optional)", exact: true });
  const editor = page.getByRole("heading", { name: /^(Edit|Add) Follow-Up$/ });
  const save = async (editing = true) => {
    await page.getByRole("button", { name: editing ? "Save Changes" : "Save Follow-Up", exact: true }).click();
    await editor.waitFor({ state: "hidden" });
  };
  const open = async (subject) => {
    if (!await active.evaluate(el => el.open)) await active.locator("summary").click();
    await active.getByText(subject, { exact: true }).locator("..").getByRole("button", { name: "View/Edit Follow-Up", exact: true }).click();
    await editor.waitFor();
    if (subject === "SYNTHETIC legacy") {
      assert.equal(await page.getByText("Email Sent:", { exact: false }).filter({ hasText: "11/17/2026" }).count() > 0, true);
      assert.equal(await page.locator('input[name="email_sent"],input#email_sent').count(), 0, "Email Sent has no editable input");
    }
  };
  await active.locator("summary").click();
  await active.getByRole("button", { name: "View/Edit Follow-Up", exact: true }).focus();
  await page.keyboard.press("Enter");
  assert.equal(await related.inputValue(), "compliance:1");
  await page.getByLabel("Description", { exact: true }).fill("Updated contractor description");
  await page.getByLabel("Priority", { exact: true }).selectOption("Urgent");
  await page.getByRole("option", { name: "Other User", exact: true }).waitFor({ state: "attached" });
  await page.getByLabel("Assigned To", { exact: true }).selectOption(otherUserId);
  assert.equal(await specific.inputValue(), "100");
  assert.match(await specific.locator("option:checked").textContent(), /67890 \(Historical\)/);
  assert.match(await specific.locator('option[value="101"]').textContent(), /NJ PWC - 12345 - Expires 12\/31\/2026/);
  assert.equal(await specific.locator('option[value="200"]').count(), 0);
  for (const id of ["101", "102", "100"]) {
    await specific.selectOption(id);
    await save();
    await open("SYNTHETIC legacy");
    assert.equal(await specific.inputValue(), id);
  }
  page.once("dialog", (dialog) => dialog.dismiss());
  await related.selectOption("compliance:2");
  assert.equal(await related.inputValue(), "compliance:1");
  assert.equal(await specific.inputValue(), "100");
  page.once("dialog", (dialog) => dialog.accept());
  await related.selectOption("compliance:2");
  assert.equal(await specific.inputValue(), "");
  assert.equal(await specific.locator('option[value="100"]').count(), 0);
  assert.equal(await specific.locator("optgroup").count(), 1, "Empty Historical group is hidden");
  await save();
  await open("SYNTHETIC legacy");
  assert.equal(await related.inputValue(), "compliance:2");
  await related.selectOption("compliance:1");
  await specific.selectOption("101");
  await save();
  await open("SYNTHETIC legacy");
  await specific.selectOption("");
  await save();
  await open("SYNTHETIC legacy");
  assert.equal(await related.inputValue(), "compliance:1");
  assert.equal(await specific.inputValue(), "");
  await specific.selectOption("100");
  await save();
  await open("SYNTHETIC legacy");
  page.once("dialog", (dialog) => dialog.accept());
  await related.selectOption("");
  assert.equal(tables.contractor_followups[0].compliance_record_id, 100, "General does not clear DB before save");
  await save();
  assert.equal(tables.contractor_followups[0].compliance_record_id, null);
  assert.equal(tables.contractor_followups[0].compliance_type_id, null);
  assert.equal(tables.contractor_followups[0].insurance_item_key, null);
  await open("SYNTHETIC legacy");
  assert.equal(await related.inputValue(), "");
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("Closed");
  await save();
  await page.getByRole("tab", { name: "Follow-Ups", exact: true }).click();
  const identityRow = page.getByRole("row").filter({ hasText: "SYNTHETIC legacy" });
  await identityRow.getByRole("cell", { name: "Urgent", exact: true }).waitFor();
  assert.match(await identityRow.innerText(), /Updated contractor description/);
  assert.equal(await identityRow.getByRole("cell", { name: "Synthetic User", exact: true }).count(), 1);
  assert.equal(await identityRow.getByRole("cell", { name: "Other User", exact: true }).count(), 1);
  await identityRow.getByRole("button", { name: "Notes", exact: true }).click();
  const notesDialog = page.getByRole("dialog", { name: "Follow-Up Notes" });
  await notesDialog.getByText("No notes recorded.").waitFor();
  await notesDialog.getByLabel("Add note").fill("Contractor-page note");
  await notesDialog.getByRole("button", { name: "Add Note" }).click();
  await notesDialog.getByText("Contractor-page note").waitFor();
  await notesDialog.getByRole("button", { name: "Close" }).click();
  const categories = [
    ["", "General Follow-Up"],
    ...types.map((type) => [`compliance:${type.id}`, type.compliance_name]),
    ["insurance:certificate_of_insurance", "Certificate of Insurance (COI)"],
    ["insurance:general_liability", "General Liability"],
    ["insurance:workers_compensation", "Workers Compensation"],
  ];
  for (const [value, label] of categories) {
    const subject = `SYNTHETIC category ${label}`;
    await page.getByRole("button", { name: "+ Add Follow-Up", exact: true }).first().click();
    await related.selectOption(value);
    if (value === "insurance:general_liability") {
      const policy = page.getByLabel("Specific Insurance Policy (Optional)");
      await policy.locator('option[value="51"]').waitFor({ state: "attached" });
      await policy.selectOption("51");
    }
    if (!value) {
      await page.getByLabel("Description", { exact: true }).fill("Created from contractor page");
      await page.getByLabel("Priority", { exact: true }).selectOption("High");
      await page.getByLabel("Assigned To", { exact: true }).selectOption(otherUserId);
    }
    assert.equal(await specific.count(), value.startsWith("compliance:") ? 1 : 0);
    if (value === "compliance:3") assert.equal(await specific.locator("optgroup").count(), 0);
    await page.getByRole("textbox", { name: "Subject", exact: true }).fill(subject);
    await save(false);
    if (value === "insurance:general_liability") assert.equal(writes.at(-1).insurance_policy_id, 51);
    if (!value) {
      assert.equal(writes.at(-1).description, "Created from contractor page");
      assert.equal(writes.at(-1).priority, "High");
      assert.equal(writes.at(-1).assigned_to, otherUserId);
    }
    await page.getByRole("tab", { name: "Follow-Ups", exact: true }).click();
    await page.getByRole("row").filter({ hasText: subject }).getByRole("cell", { name: label, exact: true }).waitFor();
    await page.reload();
    await open(subject);
    assert.equal(await related.inputValue(), value);
    assert.equal(writes.at(-1).compliance_record_id, null);
    if (value.startsWith("insurance:")) assert.equal(writes.at(-1).compliance_type_id, null);
    for (const status of ["Waiting Response", "Open", "Resolved"]) {
      await page.getByRole("combobox", { name: "Status", exact: true }).selectOption(status);
      await save();
      assert.equal(await active.getByText(subject, { exact: true }).count(), status === "Resolved" ? 0 : 1);
      if (status !== "Resolved") await open(subject);
    }
    await page.getByRole("tab", { name: "Follow-Ups", exact: true }).click();
    const historyRow = page.getByRole("row").filter({ hasText: subject });
    await historyRow.getByRole("cell", { name: label, exact: true }).waitFor();
    await historyRow.getByRole("button", { name: "View/Edit", exact: true }).click();
    assert.equal(await related.inputValue(), value);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
  }
  const policyFollowup = tables.contractor_followups.find(row => row.subject === "SYNTHETIC category General Liability");
  policyFollowup.status = "Open";
  policyFollowup.insurance_policy_id = 51;
  await page.reload();
  await open(policyFollowup.subject);
  page.once("dialog", dialog => dialog.accept());
  await related.selectOption("insurance:workers_compensation");
  await save();
  assert.equal(policyFollowup.insurance_policy_id, null, "changing a related category explicitly clears its specific policy");
  await page.getByRole("button", { name: "+ Add Follow-Up", exact: true }).first().click();
  await related.selectOption("insurance:general_liability");
  await page.getByRole("textbox", { name: "Subject", exact: true }).fill("SYNTHETIC failed save");
  failSave = true;
  await page.getByRole("button", { name: "Save Follow-Up", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "SYNTHETIC save denied" }).waitFor();
  assert.equal(await related.inputValue(), "insurance:general_liability");
  assert.equal(await editor.isVisible(), true);
  failSave = false;
  readOnlyFollowups = true;
  const writesBeforeReadOnly = writes.length;
  await page.goto(`${appUrl}/contractors/1?view=follow-up-history`);
  const readOnlyRow = page.getByRole("row").filter({ hasText: policyFollowup.subject });
  await readOnlyRow.getByRole("button", { name: "View/Edit", exact: true }).click();
  assert.equal(await page.getByRole("textbox", { name: "Subject", exact: true }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "Save Changes", exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "+ Add Follow-Up", exact: true }).count(), 0);
  assert.equal(writes.length, writesBeforeReadOnly);
  assert.deepEqual(errors, []);
  assert.ok(writes.every(row => !Object.hasOwn(row, "email_origin") && !Object.hasOwn(row, "sent_at")), "Follow-Up edits never persist an audit timestamp or source projection");
  console.log("PASS: isolated browser creates/reopens General, six compliance categories without records, and three insurance categories");
  console.log("PASS: legacy/historical links, matching-record switching, No specific record, General clearing after save, confirm/cancel, Active and History, failed saves; all network writes intercepted");
} finally {
  await context.close();
  await browser.close();
}
