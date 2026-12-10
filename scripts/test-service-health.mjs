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
function load(relative, dependencies = {}) {
  const source = fs.readFileSync(path.join(root, relative), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const loadedModule = { exports: {} };
  vm.runInNewContext(compiled, {
    module: loadedModule, exports: loadedModule.exports, Intl, Date, Infinity, Object, Number,
    require: (name) => name in dependencies ? dependencies[name] : require(name),
  }, { filename: relative });
  return loadedModule.exports;
}
const workerHealth = load("src\\lib\\worker-health.ts");
const { nextDailyRun, summarizeNjPwc, summarizeScheduledEmail } = load("src\\lib\\service-health.ts", { "@/lib/worker-health": workerHealth });
const now = Date.parse("2026-12-10T20:00:00Z");
const iso = (offsetMs) => new Date(now + offsetMs).toISOString();
const worker = (overrides = {}) => ({
  worker_key: "nj-pwc", display_name: "NJ PWC Worker", enabled: true, instance_id: null,
  started_at: iso(-3600_000), last_heartbeat_at: iso(-10_000), lifecycle: "ready", last_poll_at: iso(-10_000),
  browser_connected: true, file_modified_at: iso(-7200_000), loaded_hash: "a", current_hash: "a",
  current_request_id: null, last_search_at: iso(-600_000), last_search_request_id: 1, last_search_result: "Found",
  last_error_at: null, last_error: null, test_id: null, test_requested_at: null, test_acknowledged_at: null, ...overrides,
});

test("next daily run honours the schedule time zone and daylight saving", () => {
  assert.equal(nextDailyRun("21:00:00", "America/New_York", now), "2026-12-11T02:00:00.000Z");
  assert.equal(nextDailyRun("14:00:00", "America/New_York", now), "2026-12-11T19:00:00.000Z");
  assert.equal(nextDailyRun("03:00:00", "America/New_York", Date.parse("2026-03-07T12:00:00Z")), "2026-03-08T07:00:00.000Z");
  assert.equal(nextDailyRun("bad", "America/New_York", now), null);
  assert.equal(nextDailyRun("09:00:00", "Not/AZone", now), null);
});

test("NJ PWC reports running, stopped, restart-required and recovery states", () => {
  const schedule = { daily_sync_enabled: true, daily_sync_time: "21:00:00", daily_sync_timezone: "America/New_York" };
  const healthy = summarizeNjPwc(worker(), [], schedule, now);
  assert.equal(healthy.state, "healthy");
  assert.equal(healthy.last_success_at, iso(-600_000));
  assert.equal(healthy.next_run_at, "2026-12-11T02:00:00.000Z");
  assert.match(healthy.recovery, /without restarts/);
  const restarted = summarizeNjPwc(worker(), [{ event: "start", received_at: iso(-60_000) }, { event: "start", received_at: iso(-5000_000) }], null, now);
  assert.match(restarted.recovery, /Restarted 1 time/);
  assert.match(restarted.next_run_label, /no daily sync/);
  const stopped = summarizeNjPwc(worker({ last_heartbeat_at: iso(-200_000), last_error: "Browser   crashed\nbadly", last_error_at: iso(-300_000) }), [], null, now);
  assert.equal(stopped.state, "offline");
  assert.equal(stopped.last_error, "Browser crashed badly");
  assert.match(stopped.recovery, /Not running/);
  assert.match(summarizeNjPwc(worker({ current_hash: "b" }), [], null, now).recovery, /Restart required/);
  assert.equal(summarizeNjPwc(null, [], null, now).state, "not_configured");
});

test("Scheduled Email derives health from the one-minute wake-up cadence", () => {
  const row = (age, enabled = true) => ({ enabled, last_polled_at: age === null ? null : iso(-age), stale_claim_seconds: 600 });
  assert.equal(summarizeScheduledEmail(row(30_000), null, now).state, "healthy");
  assert.equal(summarizeScheduledEmail(row(30_000), null, now).next_run_at, iso(30_000));
  assert.equal(summarizeScheduledEmail(row(240_000), null, now).state, "degraded");
  assert.match(summarizeScheduledEmail(row(240_000), null, now).next_run_label, /Overdue/);
  assert.equal(summarizeScheduledEmail(row(700_000), null, now).state, "offline");
  assert.equal(summarizeScheduledEmail(row(null), null, now).state, "offline");
  assert.equal(summarizeScheduledEmail(row(30_000, false), null, now).state, "not_configured");
  assert.equal(summarizeScheduledEmail(null, null, now).state, "not_configured");
  const failed = summarizeScheduledEmail(row(30_000), { finished_at: iso(-900_000), outcome: "failed", reason: null }, now);
  assert.equal(failed.last_error, "Delivery outcome: failed");
  assert.equal(failed.last_failure_at, iso(-900_000));
});
