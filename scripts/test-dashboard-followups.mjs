import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { test } from "node:test";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const source = fs.readFileSync(path.join(root, "services", "followups.ts"), "utf8");
const followup = (id, status = "Open", contractorId = 17, date = "2026-10-01") => ({
  id, status, contractor_id: contractorId, followup_date: date, followup_method: "Email",
  compliance_record_id: 31, compliance_type_id: 4, insurance_item_key: null,
  related_type: { compliance_name: "NJ PWC" },
  insurance_policy_id: null,
  priority: "Normal", created_by: "user-1", assigned_to: null,
  description: "Synthetic description",
  subject: `Follow-up ${id}`, notes: `Notes ${id}`, created_at: "2026-10-01T12:00:00Z",
  contractor: { company_name: `Company ${contractorId}` },
});

function serviceFixture(initial, metadataMissing = false, policyMissing = false, reminderMissing = false, descriptionMissing = false) {
  const rows = structuredClone(initial);
  const calls = [];
  let failAt = null;
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.orders = []; this.start = 0; this.end = Infinity; calls.push(this); }
    select(columns) { this.columns = columns; return this; }
    in(field, values) { this.filters.push((row) => values.includes(row[field])); this.statuses = values; return this; }
    eq(field, value) { this.filters.push((row) => row[field] === value); return this; }
    order(field, options) { this.orders.push({ field, ...options }); return this; }
    limit() { return this; }
    range(start, end) { this.start = start; this.end = end; return this; }
    returns() { return this; }
    insert(value) { this.inserted = value; return this; }
    update(value) { this.updated = value; return this; }
    then(resolve, reject) {
      if (metadataMissing && this.columns?.includes("priority,")) return Promise.resolve({ data: null, error: { code: "42703", message: "column priority does not exist" } }).then(resolve, reject);
      if (policyMissing && /(?:^|,)insurance_policy_id(?:,|$)/.test(this.columns ?? "")) return Promise.resolve({ data: null, error: { code: "42703", message: "column insurance_policy_id does not exist" } }).then(resolve, reject);
      if (descriptionMissing && /(?:^|,)description(?:,|$)/.test(this.columns ?? "")) return Promise.resolve({ data: null, error: { code: "42703", message: "column description does not exist" } }).then(resolve, reject);
      if (reminderMissing && this.table === "contractor_followup_reminder_settings") return Promise.resolve({ data: null, error: { code: "PGRST205", message: "table unavailable" } }).then(resolve, reject);
      if (this.start === failAt) return Promise.resolve({ data: null, error: { message: "Synthetic read failure" } }).then(resolve, reject);
      if (this.inserted) rows.push({ id: 10000, created_at: "2026-10-01",
        ...Object.fromEntries(Object.entries(this.inserted).filter(([, value]) => value !== undefined)) });
      let found = rows.filter((row) => this.filters.every((filter) => filter(row)));
      if (this.updated) found.forEach((row) => Object.assign(row, this.updated));
      found = found.toSorted((a, b) => {
        for (const { field, ascending, nullsFirst } of this.orders) {
          if (a[field] === b[field]) continue;
          if (a[field] == null) return nullsFirst === false ? 1 : -1;
          if (b[field] == null) return nullsFirst === false ? -1 : 1;
          const order = a[field] < b[field] ? -1 : 1;
          return ascending ? order : -order;
        }
        return 0;
      });
      return Promise.resolve({ data: found.slice(this.start, this.end + 1), error: null, count: found.length }).then(resolve, reject);
    }
  }
  const loaded = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, {
    module: loaded, exports: loaded.exports, URLSearchParams,
    require(name) {
      if (name === "@/lib/communication-compose-client") return { readJson: async (url, init) => {
        if (url === "/api/followups" && init?.method === "POST") {
          const payload = JSON.parse(init.body);
          const created = { id: 10000, created_at: "2026-10-01", contractor: { company_name: "Synthetic" }, ...payload };
          rows.push(created);
          return { followup: created };
        }
        if (String(url).startsWith("/api/followups?id=") && init?.method === "PATCH") {
          const id = Number(new URL(url, "http://localhost").searchParams.get("id"));
          const row = rows.find(item => item.id === id);
          if (row) Object.assign(row, JSON.parse(init.body));
          return { followup: row ?? null };
        }
        return { origins: Object.fromEntries(new URL(url, "http://localhost").searchParams.get("ids").split(",").map(idValue => [idValue, null])) };
      } };
      assert.equal(name, "@/lib/supabase");
      return { supabase: { from: (table) => new Query(table) } };
    },
  });
  return { service: loaded.exports, calls, rows, fail: (offset) => { failAt = offset; } };
}

test("queue reuses company follow-ups, including create/close/reopen and retained history", async () => {
  const fixture = serviceFixture([
    followup(1), followup(2, "Waiting Response"), followup(3, "Closed", 18), followup(4, "Resolved", 19),
  ]);
  const { service, calls } = fixture;
  let result = await service.getOpenFollowups();
  assert.deepEqual(Array.from(result.data, (row) => row.id), [1, 2]);
  assert.ok(calls.every((call) => call.table === "contractor_followups"));
  assert.match(calls[0].columns, /contractor:contractors!inner\(company_name\)/);
  assert.deepEqual(Array.from(calls[0].statuses), ["Open", "Waiting Response"]);
  const created = await service.createFollowup({ ...followup(5), id: undefined });
  assert.equal(created.error, null);
  result = await service.getOpenFollowups();
  assert.equal(result.data.length, 3, "a newly created company follow-up joins the queue");
  await service.updateFollowup(1, { status: "Closed" });
  result = await service.getOpenFollowups();
  assert.equal(result.data.length, 2);
  assert.ok(!result.data.some((row) => row.id === 1));
  const history = await service.getFollowupsForContractor(17);
  assert.equal(history.data.find((row) => row.id === 1).status, "Closed", "closing never deletes the record");
  await service.updateFollowup(1, { status: "Open" });
  assert.equal((await service.getOpenFollowups()).data.length, 3);
  assert.ok(!(await service.getOpenFollowups()).data.some((row) => [18, 19].includes(row.contractor_id)));
});

test("queue reads every page, sorts dates oldest first and undated items last", async () => {
  const many = Array.from({ length: 1005 }, (_, id) => followup(id + 10));
  const { service, calls } = serviceFixture([
    followup(1, "Open", 17, "2026-12-01"),
    followup(2, "Open", 17, null),
    followup(3, "Open", 17, "2026-09-01"),
    ...many,
  ]);
  const result = await service.getOpenFollowups();
  assert.equal(result.data.length, 1008);
  assert.equal(result.data[0].id, 3);
  assert.equal(result.data.at(-1).id, 2);
  assert.deepEqual(calls.map(({ start, end }) => [start, end]), [[0, 499], [500, 999], [1000, 1499]]);
  assert.equal(new Set(result.data.map((row) => row.id)).size, result.data.length);
});

test("failed pages expose an error rather than a partial or success-shaped empty queue", async () => {
  const fixture = serviceFixture(Array.from({ length: 501 }, (_, id) => followup(id)));
  fixture.fail(500);
  const result = await fixture.service.getOpenFollowups();
  assert.equal(result.data, null);
  assert.equal(result.error.message, "Synthetic read failure");
});

test("dashboard reads remain available before the identity migration", async () => {
  const fixture = serviceFixture([followup(1)], true);
  const result = await fixture.service.getAllDashboardFollowups();
  assert.equal(result.error, null);
  assert.equal(result.identityAvailable, false);
  assert.equal(result.data[0].id, 1);
  assert.equal(fixture.calls.length, 3);
  assert.doesNotMatch(fixture.calls[1].columns, /priority,/);
});

test("insurance policy fallback does not hide available identity fields", async () => {
  const fixture = serviceFixture([followup(1)], false, true);
  const result = await fixture.service.getAllDashboardFollowups();
  assert.equal(result.error, null);
  assert.equal(result.identityAvailable, true);
  assert.equal(result.insurancePolicyAvailable, false);
  assert.match(fixture.calls[1].columns, /priority,/);
  assert.doesNotMatch(fixture.calls[1].columns, /insurance_policy_id,/);
});

test("missing reminder migration is shown as unavailable, not off", async () => {
  const result = await serviceFixture([followup(1)], false, false, true).service.getAllDashboardFollowups();
  assert.equal(result.error, null);
  assert.equal(result.data[0].reminder_status, "Unavailable");
});

test("dashboard remains available before the description migration", async () => {
  const result = await serviceFixture([followup(1)], false, false, false, true).service.getAllDashboardFollowups();
  assert.equal(result.error, null);
  assert.equal(result.notesAvailable, false);
  assert.equal(result.data[0].id, 1);
});

test("contractor creation detects optional follow-up fields without requiring existing rows", async () => {
  const ready = await serviceFixture([]).service.getFollowupCapabilities();
  assert.equal(ready.data.identity, true);
  assert.equal(ready.data.description, true);
  assert.equal(ready.data.policy, true);
  const legacy = await serviceFixture([], true, false, false, true).service.getFollowupCapabilities();
  assert.equal(legacy.data.identity, false);
  assert.equal(legacy.data.description, false);
  const noPolicy = await serviceFixture([], false, true).service.getFollowupCapabilities();
  assert.equal(noPolicy.data.policy, false);
});

test("COI is available as a follow-up association", () => {
  const loadedModule = { exports: {} };
  const source = fs.readFileSync(path.join(root, "src", "lib", "followup-related-item.ts"), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { module: loadedModule, exports: loadedModule.exports });
  const payload = loadedModule.exports.followupRelationshipPayload("insurance:certificate_of_insurance", "");
  assert.equal(payload.insurance_item_key, "certificate_of_insurance");
  assert.equal(payload.compliance_record_id, null);
});

test("follow-up user directory requires view permission and exposes names without email", async () => {
  const source = fs.readFileSync(path.join(root, "src", "app", "api", "followups", "users", "route.ts"), "utf8");
  const loadedModule = { exports: {} };
  let allowed = false;
  let reads = 0;
  const admin = { from(table) {
    reads++;
    let selectedModule;
    const query = {
      select() { return query; }, eq(field, value) { if (field === "module") selectedModule = value; return query; }, not() { return query; }, order() { return query; }, range() { return query; },
      then(resolve) { return resolve({ data: table === "role_permissions" ? [{ role: "Editor" }, ...(selectedModule === "followups" ? [{ role: "NoContractors" }] : [])] : [
        { auth_user_id: "user-1", name: "Active User", role: "Editor", status: "Active", system_administrator: false },
        { auth_user_id: "user-2", name: "Inactive User", role: "Editor", status: "Inactive", system_administrator: false },
        { auth_user_id: "user-3", name: "Restricted User", role: "NoContractors", status: "Active", system_administrator: false },
      ], error: null }); },
    };
    return query;
  } };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { module: loadedModule, exports: loadedModule.exports, Response, require(name) {
      assert.equal(name, "@/lib/server-admin");
      return { requireModulePermission: async (_request, module, action) => {
        assert.equal(module, "followups"); assert.equal(action, "view");
        if (!allowed) throw new Error("denied");
        return { admin, actor: { id: "user-1" } };
      }, jsonError: () => new Response(null, { status: 403 }) };
    } });
  assert.equal((await loadedModule.exports.GET(new Request("http://localhost"))).status, 403);
  assert.equal(reads, 0);
  allowed = true;
  const response = await loadedModule.exports.GET(new Request("http://localhost"));
  const result = await response.json();
  assert.deepEqual(result.users, [{ id: "user-1", name: "Active User", eligible: true }, { id: "user-2", name: "Inactive User", eligible: false }, { id: "user-3", name: "Restricted User", eligible: true }]);
  assert.equal(result.current_user_id, "user-1");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("mounted Dashboard queue, count, navigation, permissions, refresh and unchanged compliance cards", async () => {
  const webpack = require("next/dist/compiled/webpack/webpack").webpack;
  const { chromium } = createRequire(path.join(root, "worker", "nj-pwc", "package.json"))("playwright");
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "subtracker-dashboard-followups-"));
  const file = (name, content) => {
    const target = path.join(temporary, name);
    fs.writeFileSync(target, content);
    return target;
  };
  const entry = file("entry.js", `
    const React = require(${JSON.stringify(require.resolve("react"))});
    const {createRoot} = require(${JSON.stringify(require.resolve("react-dom/client"))});
    const Home = require(${JSON.stringify(path.join(root, "src", "components", "LegacyDashboard.tsx"))}).default;
    const Followups = require(${JSON.stringify(path.join(root, "src", "components", "DashboardFollowups.tsx"))}).default;
    const {SessionContext} = require(${JSON.stringify(path.join(root, "src", "components", "SessionContext.tsx"))});
    const allowed = new URLSearchParams(location.search).get("access") !== "denied";
    const projectsAllowed = new URLSearchParams(location.search).get("projects") === "allowed";
    const page = new URLSearchParams(location.search).get("page") === "followups";
    const edit = new URLSearchParams(location.search).get("edit") === "allowed";
    const add = new URLSearchParams(location.search).get("add") === "allowed";
    createRoot(document.getElementById("root")).render(React.createElement(SessionContext.Provider, {
      value: {system_administrator:false, permissions: [
        {module:"contractors",can_view:true}, {module:"insurance",can_view:true}, {module:"followups",can_view:allowed,can_edit:edit,can_add:add},
        {module:"projects",can_view:projectsAllowed}
      ]}
    }, page ? React.createElement(Followups, {page:true}) : React.createElement(Home)));
  `);
  const supabase = file("supabase.js", `
    export const supabase = {from(table) {
      const request = {table,orders:[]};
      const query = {
        select(columns){request.columns=columns;return query},
        in(field,values){request[field]=values;return query},
        eq(field,value){request[field]=value;return query},
        is(field,value){request[field]=value;return query},
        ilike(field,value){request.search=value;return query},
        limit(value){request.limit=value;return query},
        insert(value){request.insert=value;return query},
        upsert(value){request.upsert=value;return query},
        update(value){request.update=value;return query},
        maybeSingle(){request.single=true;return query},
        single(){request.single=true;return query},
        order(field,options){request.orders.push({field,...options});return query},
        range(start,end){request.start=start;request.end=end;return query},
        returns(){return query},
        then(resolve,reject){return fetch("/followups?query="+encodeURIComponent(JSON.stringify(request)))
          .then(response=>response.json()).then(resolve,reject)}
      };
      return query;
    }};
  `);
  const dashboard = file("dashboard.js", `
    export const getCompanyComplianceStatus = () => "Compliant";
    export const getDashboardData = async () => ({error:null,data:{
      activeContractorCount:7, materialVendorCount:2, inactiveContractorCount:3, inactiveProjectCount:4,
      projectNumbersByContractor:new Map(), records:[{
        contractor_id:17,company_name:"Company 17",record_key:"compliance:1",compliance_name:"NJ PWC",
        registration_number:"123",expiration_date:"2027-01-01",calculated_status:"Active"
      }]
    }});
  `);
  const pwc = file("pwc.js", `export const getPwcMissing = async () => ({data:[{
    contractor_id:17,company_name:"Company 17",status:"Missing",expiration_date:null,
    projects:[{id:25,project_number:"25-001",project_name:"Public Project"}]
  }],error:null});`);
  const link = file("link.js", `const React=require(${JSON.stringify(require.resolve("react"))});module.exports=({href,children,...props})=>React.createElement("a",{href,...props},children);`);
  const dynamic = file("dynamic.js", "module.exports=()=>()=>null;");
  const emailOrigins = file("email-origins.js", `export const readJson = async (url, init) => {
    if (url === "/api/followups/users") return {users:[{id:"user-1",name:"Example User",eligible:true}],current_user_id:"user-1"};
    if (url === "/api/followups" && init?.method === "POST") {
      const response = await fetch(url, init);
      if (!response.ok) throw new Error("Unable to create Follow-Up.");
      return response.json();
    }
    if (String(url).startsWith("/api/followups?id=") && init?.method === "PATCH") {
      const response = await fetch(url, init);
      if (!response.ok) throw new Error("Unable to update Follow-Up.");
      return response.json();
    }
    return {origins:Object.fromEntries(new URL(url,location.origin).searchParams.get("ids").split(",").map(id=>[id,null]))};
  };`);
  const compliance = file("compliance.js", `
    export const getComplianceTypes = async () => ({data:[{id:4,compliance_name:"NJ PWC",active:true}],error:null});
    export const getComplianceHistoryForContractor = async id => ({data:[{id:31,contractor_id:id,compliance_type_id:4,compliance_name:"NJ PWC",registration_number:"123",active:true,is_current:true,expiration_date:null}],error:null});
  `);
  const insurance = file("insurance.js", `export const getMycoiPolicies = async ids => ({data:[{id:51,contractor_id:ids[0],policy_line:"General Liability",expiration_date:"2027-01-01",active:true,is_current:true,vendor:{contractor_id:ids[0],active:true}}],error:null});`);
  let server;
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const compiler = webpack({
        mode: "development", devtool: false, entry, output: { path: temporary, filename: "bundle.js" },
        resolve: {
          extensions: [".tsx", ".ts", ".js"],
          modules: [path.join(root, "node_modules"), "node_modules"],
          alias: {
            "next/link": link, "next/dynamic": dynamic,
            "@/components/exports/DashboardExportDialog": dynamic,
            "@/lib/supabase": supabase,
            "@/lib/communication-compose-client": emailOrigins,
            "@/components/FollowupEmailSent": path.join(root, "src", "components", "FollowupEmailSent.tsx"),
            "@/components/FollowupReminders": path.join(root, "src", "components", "FollowupReminders.tsx"),
            "@/components/FollowupNotes": path.join(root, "src", "components", "FollowupNotes.tsx"),
            "@/components/style3/style3.module.css": path.join(root, "src", "components", "style3", "style3.module.css"),
            "@/components/style3/operations.module.css": path.join(root, "src", "components", "style3", "operations.module.css"),
            "@/components/ContractorCommunicationDetails": dynamic,
            "@/lib/followup-email": path.join(root, "src", "lib", "followup-email.ts"),
            "@/lib/followup-related-item": path.join(root, "src", "lib", "followup-related-item.ts"),
            "@/services/compliance": compliance,
            "@/services/insurance": insurance,
            "@/lib/permissions": path.join(root, "src", "lib", "permissions.ts"),
            "@/services/dashboard": dashboard, "@/services/pwc-missing": pwc,
            "@/services/followups": path.join(root, "services", "followups.ts"),
            "@/services/followup-queue": path.join(root, "services", "followup-queue.ts"),
            "@/services/contractorContacts": path.join(root, "services", "contractorContacts.ts"),
            "@/services/style3-project-metrics": path.join(root, "services", "style3-project-metrics.ts"),
            "@/components/DashboardFollowups": path.join(root, "src", "components", "DashboardFollowups.tsx"),
            "@/components/style3/ProjectWorkTypeChart": path.join(root, "src", "components", "style3", "ProjectWorkTypeChart.tsx"),
            "@/components/SessionContext": path.join(root, "src", "components", "SessionContext.tsx"),
            "@/app/DashboardCards.module.css": path.join(root, "src", "app", "DashboardCards.module.css"),
            "@/app/DashboardCompliance.module.css": path.join(root, "src", "app", "DashboardCompliance.module.css"),
          },
        },
        module: { rules: [
          { test: /\.tsx?$/, use: [{ loader: path.join(root, "scripts", "fixtures", "company-merge-ui", "tsx-loader.cjs") }] },
          { test: /\.css$/, type: "asset/source" },
        ] },
      });
      compiler.run((error, stats) => compiler.close(() => {
        if (error) reject(error);
        else if (stats.hasErrors()) reject(new Error(stats.toString({ all: false, errors: true })));
        else resolve();
      }));
    });
    server = http.createServer((request, response) => {
      if (request.url === "/bundle.js") {
        response.writeHead(200, { "content-type": "text/javascript" });
        fs.createReadStream(path.join(temporary, "bundle.js")).pipe(response);
      } else {
        response.writeHead(200, { "content-type": "text/html" });
        response.end('<!doctype html><html><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
      }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let rows = [followup(1), followup(2, "Waiting Response"), followup(3, "Closed", 18)];
    let failure = false;
    let reads = 0;
    let projectReads = 0;
    let projectFailure = false;
    let reminderSettings = null;
    let reminderWrites = 0;
    const noteRows = [];
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, origin, "no external or production requests");
      if (url.pathname === "/api/followups") {
        if (route.request().method() === "POST") {
          const payload = route.request().postDataJSON();
          rows.push({ ...followup(10), ...payload, created_by: "user-1", assigned_to: payload.assigned_to ?? "user-1", contractor: { company_name: "Company 17" } });
          return route.fulfill({ json: { followup: rows.at(-1) } });
        }
        if (route.request().method() === "PATCH") {
          const id = Number(url.searchParams.get("id"));
          const row = rows.find(item => item.id === id);
          if (row) Object.assign(row, route.request().postDataJSON());
          return route.fulfill({ json: { followup: row } });
        }
      }
      if (url.pathname !== "/followups") return route.continue();
      assert.equal(route.request().method(), "GET", "the dashboard queue is read-only");
      const query = JSON.parse(url.searchParams.get("query"));
      if (query.table === "contractor_contacts") return route.fulfill({ json: { data: [], error: null } });
      if (query.table === "contractors") return route.fulfill({ json: { data: [{ id: 17, company_name: "Company 17" }], error: null } });
      if (query.table === "contractor_followup_reminder_settings") {
        if (query.upsert) { reminderSettings = query.upsert; reminderWrites++; }
        return route.fulfill({ json: { data: query.single ? reminderSettings : reminderSettings ? [reminderSettings] : [], error: null } });
      }
      if (query.table === "contractor_followup_reminder_delivery_control") return route.fulfill({ json: { data: { enabled: false }, error: null } });
      if (query.table === "contractor_followup_reminder_deliveries") return route.fulfill({ json: { data: [], error: null } });
      if (query.table === "contractor_followup_notes") {
        if (query.insert) {
          const note = { id: noteRows.length + 1, body: query.insert.body, created_by: "user-1", created_at: "2026-12-01T12:00:00Z" };
          noteRows.unshift(note);
          return route.fulfill({ json: { data: { id: note.id }, error: null } });
        }
        return route.fulfill({ json: { data: noteRows, error: null } });
      }
      if (query.table === "contractor_followup_history") return route.fulfill({ json: { data: [{ id: 1, recorded_at: "2026-12-01T12:00:00Z", actor_id: "user-1", action: "UPDATE", previous_values: { notes: "Old note" }, current_values: { notes: "New note" } }], error: null } });
      if (query.table === "projects") {
        projectReads++;
        assert.equal(query.status, "Active");
        return route.fulfill({ json: projectFailure ? { data: null, error: { message: "Project read denied" } } : {
          data: [{ id: 1, status: "Active", public_works: true }, { id: 2, status: "Active", public_works: false }, { id: 3, status: "Active", public_works: null }], error: null,
        } });
      }
      assert.equal(query.table, "contractor_followups");
      reads++;
      if (query.insert) {
        rows.push({ ...followup(10), ...query.insert, contractor: { company_name: "Company 17" } });
        return route.fulfill({ json: { data: [rows.at(-1)], error: null, count: 1 } });
      }
      if (query.update) {
        const row = rows.find((item) => item.id === query.id);
        if (row) Object.assign(row, query.update);
        return route.fulfill({ json: { data: row ? [row] : [], error: null, count: row ? 1 : 0 } });
      }
      const data = rows.filter((row) => query.status.includes(row.status)).slice(query.start, query.end + 1);
      return route.fulfill({ json: failure ? { data: null, error: { message: "Synthetic denied read" } } : { data, error: null } });
    });
    await page.goto(origin);
    await page.getByRole("button", { name: "2 Follow-Ups", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "New Review", exact: true }).count(), 0);
    const cards = page.locator('section[aria-label="Dashboard filters"]');
    const originalCards = cards.locator(":scope > button, :scope > a").filter({ hasNotText: "Follow-Ups" });
    const complianceCounts = await originalCards.allTextContents();
    const summaryCards = cards.locator(":scope > button, :scope > a");
    assert.equal(await summaryCards.count(), 9);
    assert.match(await summaryCards.nth(7).innerText(), /PWC Missing/);
    assert.equal(await summaryCards.nth(8).innerText(), "2\nFollow-Ups");
    assert.match(await summaryCards.nth(8).getAttribute("class"), /bg-violet-50/);
    assert.match(await summaryCards.nth(8).getAttribute("class"), /rounded-2xl/);
    assert.equal(await page.locator("main > div > header").getByRole("button", { name: /Follow-Ups/ }).count(), 0);
    assert.match(complianceCounts.join(" "), /7\s*All Companies/);
    assert.equal(await page.getByRole("button", { name: "Export", exact: true }).isEnabled(), true);
    await page.getByRole("button", { name: /Expired/ }).click();
    assert.equal(await page.getByText("No contractors found.").count(), 1);
    await page.getByRole("button", { name: /PWC Missing/ }).click();
    assert.equal(await page.getByRole("link", { name: "25-001 — Public Project" }).getAttribute("href"), "/projects?projectId=25");
    await page.getByRole("button", { name: /All Companies/ }).click();
    assert.equal(await page.getByRole("link", { name: "Company 17" }).count(), 1);
    await page.getByRole("button", { name: "2 Follow-Ups", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Open Follow-Ups", exact: true });
    await dialog.getByText("Follow-up 2", { exact: true }).waitFor();
    assert.equal(await dialog.locator("tbody tr").count(), 2, "multiple items for the same company remain separate");
    assert.equal(await dialog.getByRole("link", { name: "Company 17", exact: true }).first().getAttribute("href"), "/contractors/17");
    assert.equal(await dialog.getByRole("link", { name: "Open Company" }).count(), 0, "Open Company is not duplicated beside the company name");
    assert.equal(await dialog.getByText("Company 18", { exact: true }).count(), 0, "closed-history-only company is absent");
    assert.match(await dialog.innerText(), /Waiting Response/);
    rows.push(followup(4));
    await dialog.getByRole("button", { name: "Refresh follow-ups" }).click();
    await page.getByRole("button", { name: "3 Follow-Ups", exact: true }).waitFor();
    assert.equal(await dialog.locator("tbody tr").count(), 3);
    rows[0].status = "Closed";
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.getByRole("button", { name: "2 Follow-Ups", exact: true }).waitFor();
    assert.equal(await dialog.locator("tbody tr").count(), 2);
    assert.equal(rows.find((row) => row.id === 1).status, "Closed", "source history still contains the closed item");
    rows[0].status = "Open";
    await dialog.getByRole("button", { name: "Close Follow-Ups" }).click();
    await page.getByRole("button", { name: "2 Follow-Ups", exact: true }).click();
    await page.getByRole("button", { name: "3 Follow-Ups", exact: true }).waitFor();
    assert.equal(await dialog.locator("tbody tr").count(), 3, "reopened company item returns");
    assert.deepEqual(await originalCards.allTextContents(), complianceCounts, "compliance card counts are unchanged by follow-up mutations");
    failure = true;
    await dialog.getByRole("button", { name: "Refresh follow-ups" }).click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(await dialog.getByRole("alert").innerText(), "Synthetic denied read");
    assert.equal(await page.getByRole("button", { name: "! Follow-Ups", exact: true }).count(), 1);
    assert.equal(await dialog.locator("tbody tr").count(), 0);
    failure = false;
    rows = rows.map((row) => ({ ...row, status: "Closed" }));
    await dialog.getByRole("button", { name: "Refresh follow-ups" }).click();
    await page.getByRole("button", { name: "0 Follow-Ups", exact: true }).waitFor();
    await dialog.getByText("No open follow-ups.", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await dialog.count(), 0);
    assert.equal(await page.getByRole("button", { name: "0 Follow-Ups", exact: true }).evaluate((element) => element === document.activeElement), true);
    const beforeDenied = reads;
    await page.goto(`${origin}/?access=denied`);
    await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: /Follow-Ups/ }).count(), 0);
    assert.equal(reads, beforeDenied, "follow-up data is not queried without view permission");
    assert.equal(projectReads, 0, "project data is not queried without view permission");
    await page.goto(`${origin}/?projects=allowed`);
    await page.getByText("Public Works", { exact: true }).waitFor();
    assert.equal(await page.getByText("Non-Public Works", { exact: true }).count(), 1);
    assert.equal(await page.getByText("Unspecified", { exact: true }).count(), 1);
    assert.equal(projectReads, 1);
    projectFailure = true;
    await page.reload();
    await page.getByText("Unable to load active projects: Project read denied", { exact: true }).waitFor();
    failure = false;
    rows = [followup(1), followup(2, "Waiting Response")];
    await page.goto(`${origin}/?page=followups`);
    await page.getByText("Follow-up 1", { exact: true }).waitFor();
    assert.equal(await page.getByRole("cell", { name: "NJ PWC", exact: true }).count(), 2);
    assert.equal(await page.getByRole("cell", { name: "Off", exact: true }).count(), 2);
    await page.getByLabel("Search Follow-Ups").fill("follow-up 2");
    await page.getByText("Follow-up 2", { exact: true }).waitFor();
    assert.equal(await page.getByText("Follow-up 1", { exact: true }).count(), 0);
    await page.getByLabel("Search Follow-Ups").fill("");
    await page.getByLabel("Sort Follow-Ups").selectOption("subject");
    assert.equal(await page.locator("tbody tr").first().getByText("Follow-up 1", { exact: true }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "Edit", exact: true }).count(), 0, "view access alone does not permit editing");
    assert.equal(await page.getByRole("button", { name: "Complete", exact: true }).count(), 0, "view access alone does not permit status changes");
    assert.equal(await page.getByRole("button", { name: "Add Follow-Up" }).count(), 0, "view access alone does not permit creation");
    await page.getByText("More", { exact: true }).first().click();
    await page.getByRole("button", { name: "History", exact: true }).first().click();
    const historyDialog = page.getByRole("dialog", { name: "Follow-Up History" });
    await historyDialog.getByText("Changed: notes").waitFor();
    await historyDialog.getByText("View values").click();
    assert.match(await historyDialog.innerText(), /Old note.*New note/);
    await historyDialog.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Reminders", exact: true }).first().click();
    const reminderDialog = page.getByRole("dialog", { name: "Follow-Up Reminders" });
    await reminderDialog.getByText("Automatic reminder delivery is disabled.").waitFor();
    assert.equal(await reminderDialog.getByLabel("Enable reminders").isDisabled(), true);
    assert.equal(reminderWrites, 0);
    await reminderDialog.getByRole("button", { name: "Close" }).click();
    await page.getByText("More", { exact: true }).first().click();
    await page.getByRole("button", { name: "Notes", exact: true }).first().click();
    const notesDialog = page.getByRole("dialog", { name: "Follow-Up Notes" });
    await notesDialog.getByText("No notes recorded.").waitFor();
    assert.equal(await notesDialog.getByLabel("Add note").count(), 0, "view-only users cannot add notes");
    await notesDialog.getByRole("button", { name: "Close" }).click();
    await page.goto(`${origin}/?page=followups&edit=allowed`);
    await page.getByText("Follow-up 1", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    const editor = page.getByRole("dialog", { name: "Edit Follow-Up" });
    await editor.getByRole("option", { name: "NJ PWC", exact: true }).waitFor({ state: "attached" });
    assert.equal(await editor.getByLabel("Specific Compliance Record (Optional)").inputValue(), "31");
    await editor.getByLabel("Subject").fill("Updated subject");
    await editor.getByLabel("Description").fill("Updated description");
    await editor.getByLabel("Notes").fill("Updated notes");
    await editor.getByLabel("Priority").selectOption("High");
    await editor.getByRole("option", { name: "Example User" }).waitFor({ state: "attached" });
    await editor.getByLabel("Assigned To").selectOption("user-1");
    await editor.getByLabel("Status").selectOption("Closed");
    await editor.getByRole("button", { name: "Save Changes" }).click();
    await page.getByText("Updated subject", { exact: true }).waitFor({ state: "hidden" });
    assert.equal(rows[0].subject, "Updated subject");
    assert.equal(rows[0].notes, "Updated notes");
    assert.equal(rows[0].description, "Updated description");
    assert.equal(rows[0].status, "Closed");
    assert.equal(rows[0].priority, "High");
    assert.equal(rows[0].assigned_to, "user-1");
    assert.equal(rows[0].created_by, "user-1");
    assert.equal(rows[0].compliance_record_id, 31, "existing compliance association is preserved");
    assert.equal(rows[0].compliance_type_id, 4);
    await page.getByRole("button", { name: "Show completed" }).click();
    await page.getByText("Updated subject", { exact: true }).waitFor();
    await page.getByText("More", { exact: true }).first().click();
    await page.getByRole("button", { name: "Reminders", exact: true }).first().click();
    await reminderDialog.getByText("Automatic reminder delivery is disabled.").waitFor();
    await reminderDialog.getByLabel("Enable reminders").check();
    await reminderDialog.getByLabel("Recipients").selectOption("both");
    await reminderDialog.getByLabel("7 days before").check();
    await reminderDialog.getByLabel("On due date").check();
    await reminderDialog.getByRole("button", { name: "Save Reminders" }).click();
    await reminderDialog.getByText("Reminder settings saved.").waitFor();
    assert.equal(reminderSettings.recipients, "both");
    assert.equal(reminderSettings.before_7_days, true);
    assert.equal(reminderSettings.on_due_date, true);
    assert.equal(reminderWrites, 1);
    await reminderDialog.getByRole("button", { name: "Close" }).click();
    await page.getByRole("cell", { name: "Configured", exact: true }).waitFor();
    await page.getByText("More", { exact: true }).first().click();
    await page.getByRole("button", { name: "Notes", exact: true }).first().click();
    await notesDialog.getByText("No notes recorded.").waitFor();
    await notesDialog.getByLabel("Add note").fill("New synthetic note");
    await notesDialog.getByRole("button", { name: "Add Note" }).click();
    await notesDialog.getByText("New synthetic note").waitFor();
    assert.equal(noteRows.length, 1);
    await notesDialog.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await editor.getByLabel("Status").selectOption("Open");
    await editor.getByRole("button", { name: "Save Changes" }).click();
    await page.getByText("No completed follow-ups.").waitFor();
    assert.equal(rows[0].status, "Open", "a closed follow-up can be reopened without deleting its history");
    await page.getByRole("button", { name: "Show open" }).click();
    await page.getByText("Updated subject", { exact: true }).waitFor();
    await page.goto(`${origin}/?page=followups&add=allowed`);
    await page.getByRole("button", { name: "Add Follow-Up" }).click();
    const creator = page.getByRole("dialog", { name: "Add Follow-Up" });
    await creator.getByLabel("Search contractors").fill("Company");
    await creator.getByRole("option", { name: "Company 17" }).waitFor({ state: "attached" });
    await creator.getByLabel("Contractor", { exact: true }).selectOption("17");
    await creator.getByRole("option", { name: "General Liability", exact: true }).waitFor({ state: "attached" });
    await creator.getByLabel("Related Item").selectOption("insurance:general_liability");
    await creator.getByRole("option", { name: /Policy #51/ }).waitFor({ state: "attached" });
    await creator.getByLabel("Specific Insurance Policy (Optional)").selectOption("51");
    await creator.getByLabel("Subject").fill("Synthetic new follow-up");
    await creator.getByRole("button", { name: "Create Follow-Up" }).click();
    await page.getByText("Synthetic new follow-up", { exact: true }).waitFor();
    assert.equal(rows.at(-1).contractor_id, 17);
    assert.equal(rows.at(-1).compliance_record_id, null);
    assert.equal(rows.at(-1).insurance_item_key, "general_liability");
    assert.equal(rows.at(-1).insurance_policy_id, 51);
    await page.goto(`${origin}/?page=followups&edit=allowed`);
    const newRow = page.getByRole("row").filter({ hasText: "Synthetic new follow-up" });
    await newRow.getByRole("button", { name: "Complete", exact: true }).click();
    await page.getByRole("button", { name: "Show completed" }).click();
    await newRow.getByRole("button", { name: "Reopen", exact: true }).click();
    await page.getByText("No completed follow-ups.").waitFor();
    assert.equal(rows.at(-1).status, "Open");
    assert.equal(rows.at(-1).insurance_policy_id, 51, "status-only updates preserve the policy link");
    await page.getByRole("button", { name: "Show open" }).click();
    await newRow.getByRole("button", { name: "Edit", exact: true }).click();
    await editor.getByLabel("Status").selectOption("Cancelled");
    await editor.getByRole("button", { name: "Save Changes" }).click();
    await page.getByRole("button", { name: "Show completed" }).click();
    await newRow.getByRole("button", { name: "Reopen", exact: true }).click();
    await page.getByText("No completed follow-ups.").waitFor();
    assert.equal(rows.at(-1).status, "Open", "cancelled follow-ups can be reopened");
    await page.goto(`${origin}/?page=followups&followup=1`);
    await page.locator("#followup-1").waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "followup-1");
    assert.equal(await page.locator("#followup-1").evaluate(element => element === document.activeElement), true, "direct links focus the requested follow-up");
    rows[0].status = "Closed";
    await page.goto(`${origin}/?page=followups&followup=1`);
    await page.getByRole("heading", { name: "Completed Follow-Ups" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "followup-1");
    await page.goto(`${origin}/?page=followups&followup=99999`);
    await page.getByRole("alert").filter({ hasText: "The requested Follow-Up is unavailable." }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
