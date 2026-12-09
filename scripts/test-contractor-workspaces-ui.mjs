import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const appUrl = process.env.TEST_APP_URL;
assert.equal(new URL(appUrl).hostname, "localhost", "Use an isolated localhost preview");
const env = fs.readFileSync(".env.local", "utf8");
const origin = new URL(env.match(/^NEXT_PUBLIC_SUPABASE_URL\s*=\s*["']?([^"'\r\n]+)/m)[1].trim()).origin;
const storageKey = `sb-${new URL(origin).hostname.split(".")[0]}-auth-token`;
const user = { id: "00000000-0000-0000-0000-000000000001", email: "fixture@example.invalid", aud: "authenticated", app_metadata: {}, user_metadata: {} };
const contractor = { id: 8, company_name: "Isolated Workspace Fixture", active: true };
const projects = Array.from({ length: 125 }, (_, index) => ({
  id: index + 1, project_number: `26-${String(index + 1).padStart(3, "0")}`, project_name: `Fixture Project ${index + 1}`, status: "Active",
}));
projects.push({ id: 126, project_number: "25-999", project_name: "Historical Terminal Project", status: "Completed" });
const combinations = [["MANUAL"], ["PROCORE"], ["MYCOI"], ["MANUAL", "PROCORE"], ["MANUAL", "MYCOI"], ["PROCORE", "MYCOI"], ["MANUAL", "PROCORE", "MYCOI", "MERGE"], [], ["MANUAL"]];
const assignments = combinations.flatMap((sources, index) => sources.length ? [{
  id: index + 1, contractor_id: 8, project_id: index + 1, active: true,
  manual_owned: sources.includes("MANUAL"), mycoi_owned: sources.includes("MYCOI"), ownership_sources: [...sources],
  assigned_date: "2026-01-01", projects: projects[index],
}] : []);
assignments.push({ id: 126, contractor_id: 8, project_id: 126, active: false, manual_owned: false, mycoi_owned: false, ownership_sources: [], assigned_date: "2025-01-01", projects: projects[125] });
const controls = combinations.flatMap((sources, index) => sources.map(source => ({ project_id: index + 1, source, present: true, excluded: false, revision: 1 })));
controls.push({ project_id: 8, source: "PROCORE", present: true, excluded: true, revision: 1 },
  { project_id: 8, source: "MYCOI", present: false, excluded: true, revision: 1 });
const provenance = { last_imported_at: "2026-10-27T20:23:50Z", import_reference: "Isolated import", import_history_id: null };
const tables = {
  contractors: [contractor], projects, contractor_projects: assignments,
  contractor_followups: [{ id: 1, contractor_id: 8, followup_date: "2026-11-01", followup_method: "Phone", subject: "Fixture follow-up", status: "Open", notes: "Existing contractor follow-up" }],
  mycoi_vendor_mappings: [{ id: 1, contractor_id: 8, raw_vendor_name: "Fixture Vendor", vendor_email: null, vendor_phone: null, active: true, ...provenance }],
  mycoi_contractor_divisions: [{ id: 1, vendor_mapping_id: 1, active: true, is_current: true, compliance_status: "Compliant Finalized", division: { project_id: 3, project: projects[2] }, ...provenance }],
  mycoi_policies: [{ id: 1, contractor_id: 8, vendor_mapping_id: 1, active: true, is_current: true, policy_line: "General Liability", policy_number: "FIXTURE-POLICY", expiration_date: "2025-12-10", expired: true, divisions: [{ contractor_division_id: 1 }], ...provenance }],
};
const writes = [];
const reads = [];
const browserErrors = [];
const screenshotDirectory = process.env.TEST_SCREENSHOT_DIR;
if (screenshotDirectory) fs.mkdirSync(screenshotDirectory, { recursive: true });
let failProject = null;
let failNextControlsRead = false;
let cancelNextConfirmation = false;
const confirmations = [];
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
  await context.addInitScript(({ storageKey, user }) => localStorage.setItem(storageKey, JSON.stringify({
    access_token: "fixture-token", refresh_token: "fixture-refresh", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  })), { storageKey, user });
  await context.route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === new URL(appUrl).origin) {
      if (url.pathname === "/api/admin/bootstrap") return route.fulfill({ json: {} });
      if (url.pathname.startsWith("/__nextjs")) return route.abort();
      assert.ok(["GET", "HEAD"].includes(request.method()), `Unexpected app write: ${url.pathname}`);
      if (url.pathname === "/api/followups/email-origins") return route.fulfill({ json: { origins: { 1: null } } });
      if (url.pathname.endsWith("/merge-history")) return route.fulfill({ json: { contractor_id: 8, companies: [], receipts: [], categories: [] } });
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {
        profile: { auth_user_id: user.id, name: "Fixture", email: user.email, role: "Administrator", status: "Active", system_administrator: true },
        permissions: ["contractors", "compliance", "insurance", "projects", "followups", "imports", "compliance_sync"].map(module => ({ module, can_view: true, can_manage: true, can_add: true, can_edit: true, can_delete: true })),
        data: [], contacts: [],
      } });
      return route.continue();
    }
    assert.equal(url.origin, origin, "Unexpected external traffic blocked");
    if (url.pathname.startsWith("/auth/")) return route.fulfill({ json: user });
    if (url.pathname.endsWith("/rpc/get_project_assignment_source_controls")) {
      if (failNextControlsRead) { failNextControlsRead = false; return route.fulfill({ status: 503, json: { message: "Fixture reload unavailable" } }); }
      return route.fulfill({ json: controls });
    }
    if (url.pathname.endsWith("/rpc/save_project_assignment_controls")) {
      const input = request.postDataJSON();
      assert.equal(input.p_contractor, 8);
      writes.push(input);
      await new Promise(resolve => setTimeout(resolve, 200));
      if (input.p_projects.some(item => item.project_id === failProject)) return route.fulfill({ status: 403, json: { message: "Fixture source save denied" } });
      for (const item of input.p_projects) {
        const assignment = assignments.find(row => row.project_id === item.project_id && row.active);
        const currentControls = controls.filter(row => row.project_id === item.project_id)
          .map(({ source, present, excluded, revision }) => ({ source, present, excluded, revision }))
          .sort((left, right) => left.source < right.source ? -1 : left.source > right.source ? 1 : 0);
        if ((assignment?.id ?? null) !== item.expected_assignment_id ||
            JSON.stringify([...(assignment?.ownership_sources ?? [])].sort()) !== JSON.stringify([...item.expected_sources].sort()) ||
            JSON.stringify(currentControls) !== JSON.stringify(item.expected_controls)) {
          return route.fulfill({ status: 409, json: { message: "Project assignment or source evidence changed; review before saving" } });
        }
      }
      for (const included of [true, false]) for (const item of input.p_projects) for (const change of item.changes.filter(value => value.included === included)) {
        let assignment = assignments.find(row => row.project_id === item.project_id && row.active);
        let control = controls.find(row => row.project_id === item.project_id && row.source === change.source);
        const hasEvidence = change.source === "MANUAL" || control?.present;
        if (included && !hasEvidence) { control.excluded = false; control.revision++; continue; }
        if (!assignment) {
          assignment = { id: 200 + assignments.length, contractor_id: 8, project_id: item.project_id, active: true, ownership_sources: [], manual_owned: false, mycoi_owned: false, assigned_date: "2026-01-01", projects: projects.find(project => project.id === item.project_id) };
          assignments.push(assignment);
        }
        assignment.ownership_sources = [...assignment.ownership_sources.filter(source => source !== change.source), ...(included ? [change.source] : [])];
        assignment.manual_owned = assignment.ownership_sources.includes("MANUAL");
        assignment.mycoi_owned = assignment.ownership_sources.includes("MYCOI");
        assignment.active = assignment.ownership_sources.length > 0;
        if (!control) { control = { project_id: item.project_id, source: change.source, present: true, excluded: false, revision: 0 }; controls.push(control); }
        control.present = true;
        control.excluded = !included;
        control.revision++;
      }
      return route.fulfill({ json: null });
    }
    assert.ok(["GET", "HEAD"].includes(request.method()), `Unexpected database write: ${url.pathname}`);
    const table = url.pathname.split("/").at(-1);
    reads.push(table);
    let rows = tables[table] ?? [];
    for (const [key, value] of url.searchParams) {
      const get = row => key.split(".").reduce((item, part) => item?.[part], row);
      if (value.startsWith("eq.")) rows = rows.filter(row => String(get(row)) === value.slice(3));
      if (value.startsWith("neq.")) rows = rows.filter(row => String(get(row)) !== value.slice(4));
      if (value.startsWith("in.(")) rows = rows.filter(row => value.slice(4, -1).split(",").includes(String(get(row))));
    }
    return route.fulfill({ json: (request.headers().accept ?? "").includes("vnd.pgrst.object") ? rows[0] ?? null : rows });
  });
  const page = await context.newPage();
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("dialog", async dialog => {
    confirmations.push(dialog.message());
    if (cancelNextConfirmation) { cancelNextConfirmation = false; await dialog.dismiss(); }
    else await dialog.accept();
  });
  await page.goto(`${appUrl}/contractors/8`);
  try { await page.getByRole("tab", { name: "Overview", exact: true }).waitFor(); }
  catch (error) {
    console.error("Fixture page:", page.url(), (await page.locator("body").innerText()).slice(0, 1000), browserErrors);
    throw error;
  }
  await page.locator('#view-insurance [aria-label="Imported myCOI summary"]').waitFor({ state: "attached" });
  await page.waitForLoadState("networkidle");
  const baselineReads = reads.length;
  assert.equal(await page.getByRole("tab").count(), 5);
  assert.deepEqual(await page.getByRole("tabpanel").getByRole("heading").allTextContents(), ["Company Information", "Compliance Records"]);
  for (const name of ["Overview", "Insurance (myCOI)", "Projects", "Follow-Ups", "Company History"]) {
    await page.getByRole("tab", { name, exact: true }).click();
    assert.equal(await page.getByRole("tabpanel").count(), 1);
    assert.equal(await page.getByRole("tab", { name, exact: true }).getAttribute("aria-selected"), "true");
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.ok(await page.getByRole("heading", { name: contractor.company_name, exact: true }).isVisible());
    assert.ok(await page.getByRole("group", { name: "Contractor quick links" }).isVisible());
  }
  assert.equal(reads.length, baselineReads, "View switches reuse loaded data without re-fetches");
  assert.deepEqual(writes, [], "View navigation performs no writes");
  await page.goBack();
  assert.equal(await page.getByRole("tab", { name: "Follow-Ups", exact: true }).getAttribute("aria-selected"), "true");
  await page.goForward();
  assert.equal(await page.getByRole("tab", { name: "Company History", exact: true }).getAttribute("aria-selected"), "true");
  await page.getByRole("button", { name: "Project History", exact: true }).click();
  assert.ok(await page.getByText("Historical Terminal Project", { exact: true }).isVisible());
  await page.getByRole("tab", { name: "Insurance (myCOI)", exact: true }).click();
  await page.getByRole("button", { name: "Has Expired Policies (1)", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search insurance projects" }).fill("26-003");
  for (const name of ["View compliance", "View expiring", "View expired"]) {
    await page.getByRole("link").filter({ hasText: name }).click();
    assert.equal(await page.getByRole("tab", { name: "Overview", exact: true }).getAttribute("aria-selected"), "true");
    await page.waitForFunction(() => {
      const bounds = document.getElementById("compliance").getBoundingClientRect();
      return bounds.top >= 0 && bounds.top < innerHeight;
    });
    assert.equal(new URL(page.url()).hash, "#compliance");
    if (name !== "View expired") await page.getByRole("tab", { name: "Insurance (myCOI)", exact: true }).click();
  }
  await page.getByRole("button", { name: "Add Compliance Record", exact: true }).click();
  await page.getByRole("textbox", { name: "Registration Number", exact: true }).fill("UNSAVED-FIXTURE");
  await page.goBack();
  assert.equal(await page.getByRole("textbox", { name: "Registration Number", exact: true }).inputValue(), "UNSAVED-FIXTURE", "History navigation must not lose open modal form state");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await page.getByRole("searchbox", { name: "Search insurance projects" }).inputValue(), "26-003");
  assert.equal(await page.getByRole("button", { name: "Has Expired Policies (1)" }).getAttribute("aria-pressed"), "true");
  await page.getByRole("tab", { name: "Projects", exact: true }).click();
  assert.equal(await page.getByRole("tabpanel").getByRole("checkbox").count(), 0, "Normal Projects workspace is read-only");
  assert.equal(await page.getByRole("tabpanel").getByText("Historical Terminal Project", { exact: false }).count(), 0);
  const assignedSearch = page.getByRole("searchbox", { name: "Search assigned projects" });
  await assignedSearch.fill("26-004");
  assert.equal(await page.getByRole("tabpanel").getByText("26-004 · Fixture Project 4", { exact: true }).count(), 1);
  await assignedSearch.fill("Fixture Project 7");
  assert.equal(await page.getByRole("tabpanel").getByText("26-007 · Fixture Project 7", { exact: true }).count(), 1);
  await assignedSearch.fill("");
  await page.getByRole("button", { name: "Manage Project Assignments", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Manage Project Assignments", exact: true });
  assert.ok(await modal.getByText("Excluded sources remain excluded during imports; source history is retained.").isVisible());
  await modal.getByRole("checkbox", { name: "MANUAL 26-001", exact: true }).waitFor({ state: "visible" });
  await page.waitForFunction(() => !document.querySelector('input[aria-label="MANUAL 26-001"]').disabled);
  const save = modal.getByRole("button", { name: "Save Changes", exact: true });
  assert.equal(await save.isDisabled(), true);
  assert.equal(await modal.getByRole("button", { name: "Cancel", exact: true }).count(), 1);
  assert.equal(await modal.locator("tbody tr").count(), 50);
  for (let index = 0; index < combinations.length; index++) {
    const checkbox = modal.getByRole("checkbox", { name: `MANUAL 26-${String(index + 1).padStart(3, "0")}`, exact: true });
    assert.equal(await checkbox.isChecked(), combinations[index].includes("MANUAL"));
    for (const source of ["PROCORE", "MYCOI", "MERGE"]) {
      assert.equal(await modal.getByRole("checkbox", { name: `${source} 26-${String(index + 1).padStart(3, "0")}`, exact: true }).isChecked(), combinations[index].includes(source));
    }
  }
  assert.equal(await modal.getByRole("checkbox", { name: "PROCORE 26-008" }).isDisabled(), false);
  assert.equal(await modal.getByRole("checkbox", { name: "MYCOI 26-008" }).isDisabled(), false);
  if (screenshotDirectory) await modal.screenshot({ path: path.join(screenshotDirectory, "contractor-project-modal-isolated-sources.png") });
  const noEvidence = modal.getByRole("checkbox", { name: "MYCOI 26-008" });
  await noEvidence.click();
  assert.equal(writes.length, 0, "Checking a source makes no database request");
  await save.click();
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="MYCOI 26-008"]');
    return input.disabled && input.closest("label").innerText === "Not present";
  });
  assert.ok(confirmations.at(-1).includes("no assignment will be created"));
  assert.ok(await modal.getByText("Assignment changes saved.").isVisible());
  assert.equal(assignments.some(item => item.project_id === 8 && item.active), false);
  assert.equal(controls.find(item => item.project_id === 8 && item.source === "MYCOI").excluded, false);
  const procore = modal.getByRole("checkbox", { name: "PROCORE 26-008" });
  const merge = modal.getByRole("checkbox", { name: "MERGE 26-007" });
  const beforeDraft = writes.length;
  await procore.click();
  await merge.click();
  await merge.click();
  assert.equal(writes.length, beforeDraft, "Draft edits and reversals do not write");
  await save.click();
  await modal.getByText("Assignment changes saved.").waitFor();
  assert.equal(await procore.isChecked(), true);
  assert.deepEqual(writes.at(-1).p_projects.map(item => item.project_id), [8], "Only the changed project is saved");
  assert.deepEqual(writes.at(-1).p_projects[0].changes, [{ source: "PROCORE", included: true }]);
  const manualSeven = modal.getByRole("checkbox", { name: "MANUAL 26-007" });
  const mycoiSeven = modal.getByRole("checkbox", { name: "MYCOI 26-007" });
  await manualSeven.click();
  await mycoiSeven.click();
  await merge.click();
  await save.click();
  await modal.getByText("Assignment changes saved.").waitFor();
  assert.deepEqual(writes.at(-1).p_projects[0].changes.map(item => item.source), ["MANUAL", "MYCOI", "MERGE"]);
  assert.deepEqual(assignments.find(row => row.project_id === 7 && row.active).ownership_sources, ["PROCORE"]);
  await manualSeven.click();
  await mycoiSeven.click();
  await merge.click();
  await save.click();
  await modal.getByText("Assignment changes saved.").waitFor();
  assert.equal((await merge.isChecked()) && (await mycoiSeven.isChecked()) && (await manualSeven.isChecked()), true,
    "Manual, myCOI and MERGE sources restore together");
  cancelNextConfirmation = true;
  const beforeCancel = writes.length;
  await procore.click();
  await save.click();
  assert.equal(writes.length, beforeCancel, "Canceling last-source confirmation makes no write");
  assert.equal(await procore.isChecked(), false, "Canceled save preserves the draft selection");
  await save.click();
  await page.waitForFunction(() => !document.querySelector('input[aria-label="PROCORE 26-008"]').disabled);
  assert.equal(await procore.isChecked(), false);
  assert.equal(writes.at(-1).p_confirm_last, true);
  assert.ok(confirmations.at(-1).includes("last assignment source"));
  const search = modal.getByRole("searchbox", { name: "Search projects" });
  await search.fill("26-125");
  assert.equal(await modal.locator("tbody tr").count(), 1, "Search spans all pages");
  await search.fill("Fixture Project 125");
  assert.equal(await modal.locator("tbody tr").count(), 1);
  if (screenshotDirectory) await modal.screenshot({ path: path.join(screenshotDirectory, "contractor-project-modal-isolated-search.png") });
  await search.fill("");
  await modal.getByRole("button", { name: "Next", exact: true }).click();
  assert.equal(await modal.locator("tbody tr").count(), 50);
  await modal.getByRole("button", { name: "Next", exact: true }).click();
  assert.equal(await modal.locator("tbody tr").count(), 25);
  await modal.getByRole("button", { name: "Previous", exact: true }).click();
  await modal.getByRole("button", { name: "Previous", exact: true }).click();
  const checkbox = id => modal.getByRole("checkbox", { name: `MANUAL 26-${String(id).padStart(3, "0")}`, exact: true });
  failProject = 9;
  await checkbox(9).click();
  await save.click();
  await modal.getByRole("alert").filter({ hasText: "Fixture source save denied" }).waitFor();
  assert.equal(await checkbox(9).isChecked(), false, "Failed save preserves the requested selection");
  assert.equal(assignments.find(row => row.project_id === 9).active, true);
  failProject = null;
  await save.click();
  await modal.getByText("Assignment changes saved.").waitFor();
  assert.equal(assignments.find(row => row.project_id === 9).active, false);
  await checkbox(2).click();
  controls.find(item => item.project_id === 2 && item.source === "PROCORE").revision++;
  await save.click();
  await modal.getByRole("alert").filter({ hasText: "source evidence changed" }).waitFor();
  assert.equal(await checkbox(2).isChecked(), true, "A stale save keeps the user's draft");
  assert.equal(assignments.find(row => row.project_id === 2).manual_owned, false);
  await modal.getByRole("button", { name: "Reload sources" }).click();
  await page.waitForFunction(() => !document.querySelector('input[aria-label="MANUAL 26-002"]').checked);
  const beforeMultiSave = writes.length;
  await checkbox(2).click();
  await checkbox(3).click();
  assert.equal(writes.length, beforeMultiSave, "Multiple project edits remain local");
  failNextControlsRead = true;
  await save.click();
  await modal.getByRole("alert").filter({ hasText: "Changes were saved, but the latest assignments could not be loaded" }).waitFor();
  assert.deepEqual(writes.at(-1).p_projects.map(item => item.project_id), [2, 3]);
  assert.equal(assignments.find(row => row.project_id === 2).manual_owned, true);
  assert.equal(assignments.find(row => row.project_id === 3).manual_owned, true);
  assert.equal(await save.isDisabled(), true, "A confirmed save cannot be repeated after a reload failure");
  await modal.getByRole("button", { name: "Reload sources" }).click();
  await page.waitForFunction(() => !document.querySelector('input[aria-label="MANUAL 26-002"]').disabled);
  await checkbox(4).click();
  assert.equal(await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }), true, "Leaving or refreshing the page also warns about unsaved changes");
  cancelNextConfirmation = true;
  await modal.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.ok(await modal.isVisible(), "Dismissing the unsaved-changes warning keeps the modal open");
  cancelNextConfirmation = true;
  await page.keyboard.press("Escape");
  assert.ok(await modal.isVisible(), "Escape also warns before discarding changes");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await modal.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
  await modal.getByRole("checkbox", { name: "MERGE 26-004" }).scrollIntoViewIfNeeded();
  if (screenshotDirectory) await modal.screenshot({ path: path.join(screenshotDirectory, "contractor-project-modal-isolated-mobile.png") });
  await modal.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await modal.count(), 0);
  await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector("main").parentElement).marginLeft) === 0);
  assert.equal(await page.getByRole("tabpanel").count(), 1);
  assert.ok(await page.getByRole("tabpanel").evaluate(el => el.getBoundingClientRect().right <= innerWidth));
  assert.deepEqual(browserErrors, []);
  console.log("PASS: localhost draft-only controls, changed-only save, last-source confirmation, save failure retention, stale revision, unsaved close warnings, pagination and responsive layout. All data/mutations isolated and mocked.");
} finally {
  await browser.close();
}
