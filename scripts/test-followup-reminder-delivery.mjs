import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
class EmailError extends Error { constructor(category) { super(category); this.category = category; } }
function load(file, dependencies, env) {
  const moduleObject = { exports: {} };
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(compiled, { module: moduleObject, exports: moduleObject.exports, process: { env }, URL, Response, Buffer,
    require: name => name in dependencies ? dependencies[name] : name === "server-only" ? {} : require(name) });
  return moduleObject.exports;
}
const token = "00000000-0000-0000-0000-000000000001";
const item = { token, recipient: "user@example.invalid", followup_id: 7, contractor: "<Example & Co>",
  subject: "Test <subject>", due_date: "2027-01-08", status: "Open" };
function fixture(env = {}) {
  const calls = [], sent = [], pending = [];
  let sendError = null, finishError = null, confirmation = true;
  const admin = { rpc: async (name, args) => {
    calls.push({ name, args });
    return name === "claim_followup_internal_reminders" ? { data: pending.splice(0, 1), error: null }
      : name === "confirm_followup_internal_reminder" ? { data: confirmation, error: null }
        : { data: null, error: finishError };
  } };
  const processor = load("src/lib/server-followup-reminder-delivery.ts", {
    "@/lib/server-admin": { AdminApiError: ApiError },
    "@/lib/server-communication-email-delivery": { savedEmailSettings: async () => ({ revision: 3 }), assertEmailDeliveryReady() {} },
    "@/lib/server-email-provider": { MicrosoftEmailError: EmailError, sendMicrosoftEmail: async (_settings, message) => {
      sent.push(message); if (sendError) throw sendError;
    } },
  }, env);
  return { admin, processor, calls, sent, pending, failSend: error => { sendError = error; }, failFinish: error => { finishError = error; }, cancel: () => { confirmation = false; } };
}

test("delivery is disabled by default and rejects invalid application origins before claiming", async () => {
  const disabled = fixture();
  assert.equal((await disabled.processor.processFollowupReminders(disabled.admin)).enabled, false);
  assert.equal(disabled.calls.length, 0);
  const invalid = fixture({ FOLLOWUP_REMINDER_ENABLED: "true", FOLLOWUP_REMINDER_APP_ORIGIN: "http://example.invalid/path" });
  await assert.rejects(invalid.processor.processFollowupReminders(invalid.admin), /HTTPS origin/);
  assert.equal(invalid.calls.length, 0);
});

test("reserved user reminders contain escaped content and a direct follow-up link", async () => {
  const instance = fixture({ FOLLOWUP_REMINDER_ENABLED: "true", FOLLOWUP_REMINDER_APP_ORIGIN: "https://example.invalid" });
  instance.pending.push(item);
  const result = await instance.processor.processFollowupReminders(instance.admin);
  assert.equal(result.accepted, 1);
  assert.equal(instance.sent.length, 1);
  assert.equal(instance.sent[0].recipients[0], "user@example.invalid");
  assert.match(instance.sent[0].body, /&lt;Example &amp; Co&gt;/);
  assert.match(instance.sent[0].body, /https:\/\/example\.invalid\/followups\?followup=7/);
  assert.equal(instance.calls.find(call => call.name === "finish_followup_internal_reminder").args.p_outcome, "accepted");
});

test("unknown provider outcomes are recorded and completion errors stop processing", async () => {
  const env = { FOLLOWUP_REMINDER_ENABLED: "true", FOLLOWUP_REMINDER_APP_ORIGIN: "https://example.invalid" };
  const unknown = fixture(env);
  unknown.pending.push(item);
  unknown.failSend(new Error("synthetic timeout"));
  assert.equal((await unknown.processor.processFollowupReminders(unknown.admin)).outcome_unknown, 1);
  assert.equal(unknown.calls.find(call => call.name === "finish_followup_internal_reminder").args.p_outcome, "outcome_unknown");
  const finish = fixture(env);
  finish.pending.push(item, { ...item, token: "00000000-0000-0000-0000-000000000002" });
  finish.failFinish({ message: "synthetic failure" });
  await assert.rejects(finish.processor.processFollowupReminders(finish.admin), /Review the reservation/);
  assert.equal(finish.sent.length, 1, "no second message is sent after an unrecorded outcome");
});

test("trigger requires a separate configured secret before creating an admin client", async () => {
  let clients = 0;
  const env = { FOLLOWUP_REMINDER_SECRET: "x".repeat(32) };
  const route = load("src/app/api/cron/followup-reminders/route.ts", {
    "@/lib/server-admin": { AdminApiError: ApiError, createAdminClient: () => { clients++; return {}; },
      jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }) },
    "@/lib/server-followup-reminder-delivery": { processFollowupReminders: async () => ({ enabled: false }) },
  }, env);
  assert.equal((await route.GET(new Request("http://localhost"))).status, 401);
  assert.equal(clients, 0);
  const accepted = await route.GET(new Request("http://localhost", { headers: { authorization: `Bearer ${env.FOLLOWUP_REMINDER_SECRET}` } }));
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).enabled, false);
  assert.equal(clients, 1);
});

test("expiration trigger is separately authenticated and disabled before any database call", async () => {
  let clients = 0;
  const env = { FOLLOWUP_EXPIRATION_SECRET: "y".repeat(32) };
  const route = load("src/app/api/cron/followup-expirations/route.ts", {
    "@/lib/server-admin": { AdminApiError: ApiError, createAdminClient: () => { clients++; return { rpc: async name => {
      assert.equal(name, "generate_expiration_followups"); return { data: 2, error: null };
    } }; }, jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }) },
  }, env);
  assert.equal((await route.GET(new Request("http://localhost"))).status, 401);
  const request = () => new Request("http://localhost", { headers: { authorization: `Bearer ${env.FOLLOWUP_EXPIRATION_SECRET}` } });
  const disabled = await route.GET(request());
  assert.equal((await disabled.json()).enabled, false);
  assert.equal(clients, 0);
  env.FOLLOWUP_EXPIRATION_ENABLED = "true";
  assert.equal((await (await route.GET(request())).json()).generated, 2);
  assert.equal(clients, 1);
});

test("in-app due reminders are independent of email delivery", async () => {
  const easternParts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const easternValues = Object.fromEntries(easternParts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  const easternToday = `${easternValues.year}-${easternValues.month}-${easternValues.day}`;
  const followupDate = (() => {
    const date = new Date(`${easternToday}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 7);
    return date.toISOString().slice(0, 10);
  })();
  let inAppEnabled = true;
  let emailEnabled = false;
  const admin = { from(table) {
    const query = { select() { return query; }, in() { return query; }, eq() { return query; }, single() {
      assert.equal(table, "contractor_followup_reminder_delivery_control");
      return Promise.resolve({ data: { in_app_enabled: inAppEnabled, enabled: emailEnabled }, error: null });
    }, then(resolve) { return resolve({ data: table === "contractor_followups"
      ? [{ id: 7, contractor_id: 14, followup_date: followupDate, subject: "Synthetic popup", status: "Open", created_by: token, assigned_to: token, contractor: { company_name: "ABCO Electric LLC" } },
         { id: 8, contractor_id: 14, followup_date: followupDate, subject: "Completed popup", status: "Resolved", created_by: token, assigned_to: token, contractor: { company_name: "ABCO Electric LLC" } }]
      : [{ followup_id: 7, enabled: true, recipients: "both", before_7_days: true, before_3_days: false, before_1_day: false, on_due_date: false, custom_date: null },
         { followup_id: 8, enabled: true, recipients: "both", before_7_days: true, before_3_days: false, before_1_day: false, on_due_date: false, custom_date: null }], error: null }); } };
    return query;
  } };
  const route = load("src/app/api/followups/reminders/due/route.ts", {
    "@/lib/server-admin": { AdminApiError: ApiError, requireModulePermission: async () => ({ admin, actor: { id: token } }), jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }) },
  }, {});
  const response = await route.GET(new Request("http://localhost", { headers: { authorization: "Bearer synthetic" } }));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(result.due.map(item => item.id), [7]);
  assert.equal(result.due[0].contractor, "ABCO Electric LLC");
  inAppEnabled = false;
  emailEnabled = true;
  const disabled = await route.GET(new Request("http://localhost"));
  assert.deepEqual((await disabled.json()).due, []);
  inAppEnabled = true;
  const reenabled = await route.GET(new Request("http://localhost"));
  assert.deepEqual((await reenabled.json()).due.map(item => item.id), [7]);
});

test("administrator reminder controls persist independently and reject unauthorized changes", async () => {
  const state = { enabled: false, in_app_enabled: true };
  let profile = { auth_user_id: token, role: "Administrator", system_administrator: false };
  const emailPolicy = { revision: 3, enabled: true, automated_enabled: true, internal_email_enabled: true };
  const admin = {
    from(table) {
      const query = { select() { return query; }, eq() { return query; },
        async single() { return { data: table === "communication_channel_settings"
          ? { ...emailPolicy } : { ...state }, error: null }; },
        async maybeSingle() { return { data: { settings_revision: 3, authentication_status: "Verified", delivery_status: "Accepted by Graph" }, error: null }; } };
      assert.ok(["contractor_followup_reminder_delivery_control", "microsoft_email_connection_state", "communication_channel_settings"].includes(table));
      return query;
    },
    async rpc(name, args) {
      assert.equal(name, "save_followup_reminder_control");
      assert.equal(args.p_actor, token);
      state[args.p_control === "email" ? "enabled" : "in_app_enabled"] = args.p_enabled;
      return { data: { email_enabled: state.enabled, in_app_enabled: state.in_app_enabled }, error: null };
    },
  };
  const route = load("src/app/api/admin/followup-reminder-controls/route.ts", {
    "@/lib/server-admin": { AdminApiError: ApiError, requireModulePermission: async () => ({ admin, profile }),
      jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }) },
    "@/lib/server-communication-email-delivery": { savedEmailSettings: async () => ({ revision: 3, enabled: true, automated_enabled: true }), assertEmailDeliveryReady() {} },
  }, { FOLLOWUP_REMINDER_ENABLED: "true", FOLLOWUP_REMINDER_SECRET: "x".repeat(32), FOLLOWUP_REMINDER_APP_ORIGIN: "https://example.invalid" });
  const patch = (control, enabled) => route.PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ control, enabled }) }));
  assert.equal((await (await route.GET(new Request("http://localhost"))).json()).email_ready, true);
  emailPolicy.internal_email_enabled = false;
  assert.equal((await (await route.GET(new Request("http://localhost"))).json()).email_ready, false);
  emailPolicy.internal_email_enabled = true;
  assert.equal((await patch("in_app", false)).status, 200);
  assert.equal((await patch("email", true)).status, 200);
  assert.deepEqual(state, { enabled: true, in_app_enabled: false });
  assert.equal((await patch("email", "false")).status, 400);
  profile = { ...profile, role: "Compliance Manager" };
  assert.equal((await patch("in_app", true)).status, 403);
  assert.deepEqual(state, { enabled: true, in_app_enabled: false });
});

test("cancelled eligibility never calls the email provider", async () => {
  const instance = fixture({ FOLLOWUP_REMINDER_ENABLED: "true", FOLLOWUP_REMINDER_APP_ORIGIN: "https://example.invalid" });
  instance.pending.push(item);
  instance.cancel();
  assert.equal((await instance.processor.processFollowupReminders(instance.admin)).cancelled, 1);
  assert.equal(instance.sent.length, 0);
  assert.equal(instance.calls.filter(call => call.name === "finish_followup_internal_reminder").length, 0);
});