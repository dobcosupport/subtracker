import { classifyWorker, type WorkerHealthRow } from "@/lib/worker-health";

export type ServiceState = "healthy" | "delayed" | "failed" | "unknown";

export interface ServiceHealth {
  key: "nj-pwc" | "scheduled-email";
  name: string;
  state: ServiceState;
  status: string;
  last_success_at: string | null;
  last_success_label: string;
  last_failure_at: string | null;
  last_error: string | null;
  next_run_at: string | null;
  next_run_label: string;
  recovery: string;
}

export interface EmailWorkerRow {
  enabled: boolean;
  last_polled_at: string | null;
  stale_claim_seconds: number;
}
export interface EmailFailureRow { finished_at: string | null; outcome: string | null; reason: string | null }
export interface WorkerEventRow { event: string; received_at: string }
export interface NjPwcScheduleRow { daily_sync_enabled: boolean | null; daily_sync_time: string | null; daily_sync_timezone: string | null }

// The Windows wake-up task runs every minute (Install-ScheduledEmailTrigger.ps1).
export const EMAIL_WAKEUP_SECONDS = 60;
const EMAIL_DEGRADED_MS = 3 * EMAIL_WAKEUP_SECONDS * 1000;
const WORKER_POLL_SECONDS = 15;

const cap = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null;

function zoneOffsetMs(instant: number, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let result = guess - zoneOffsetMs(guess, timeZone);
  result = guess - zoneOffsetMs(result, timeZone);
  return result;
}

export function nextDailyRun(time: string, timeZone: string, now = Date.now()): string | null {
  const match = /^(\d{2}):(\d{2})/.exec(time);
  if (!match) return null;
  try {
    const local = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date(now)).map((part) => [part.type, part.value]));
    for (let offset = 0; offset < 3; offset++) {
      const base = Date.UTC(+local.year, +local.month - 1, +local.day + offset);
      const date = new Date(base);
      const candidate = zonedToUtc(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), +match[1], +match[2], timeZone);
      if (candidate > now) return new Date(candidate).toISOString();
    }
  } catch { return null; }
  return null;
}

export function summarizeNjPwc(
  row: WorkerHealthRow | null, events: WorkerEventRow[], schedule: NjPwcScheduleRow | null, now = Date.now(),
): ServiceHealth {
  const base = { key: "nj-pwc" as const, name: "NJ PWC Monitoring Worker" };
  if (!row || !row.enabled) {
    return { ...base, state: "unknown", status: "Not reported", last_success_at: null,
      last_success_label: "Never", last_failure_at: null, last_error: null, next_run_at: null,
      next_run_label: "Not scheduled", recovery: "No worker has reported." };
  }
  const classified = classifyWorker(row, now);
  const state: ServiceState = classified.health === "online" ? "healthy" : classified.health === "offline" ? "failed" : "delayed";
  const starts = events.filter((event) => event.event === "start");
  const lastStart = starts[0]?.received_at ?? row.started_at;
  const recovery = classified.restartRequired
    ? "Restart required: worker code changed after the running process started."
    : state === "failed"
      ? "Not running. Automatic restart applies only after the boot task is enabled; otherwise start it manually."
      : starts.length > 1
        ? `Restarted ${starts.length - 1} time(s) in the last 24 hours; last start ${lastStart}.`
        : "Running without restarts in the last 24 hours.";
  const scheduled = schedule?.daily_sync_enabled && schedule.daily_sync_time
    ? nextDailyRun(schedule.daily_sync_time, schedule.daily_sync_timezone || "America/New_York", now) : null;
  return {
    ...base, state, status: state === "healthy" ? "Running" : state === "failed" ? "Stopped" : "Running (delayed)",
    last_success_at: row.last_search_at, last_success_label: row.last_search_at ? "Last completed search" : "No search completed yet",
    last_failure_at: row.last_error_at, last_error: cap(row.last_error),
    next_run_at: scheduled,
    next_run_label: scheduled ? "Daily registry sync" : `Queue poll every ${WORKER_POLL_SECONDS} seconds; no daily sync scheduled`,
    recovery,
  };
}

export function summarizeScheduledEmail(
  row: EmailWorkerRow | null, failure: EmailFailureRow | null, now = Date.now(),
): ServiceHealth {
  const base = { key: "scheduled-email" as const, name: "Scheduled Email Wake-up" };
  const failed = failure ? {
    last_failure_at: failure.finished_at,
    last_error: cap(failure.reason) ?? `Delivery outcome: ${failure.outcome ?? "unknown"}`,
  } : { last_failure_at: null, last_error: null };
  if (!row || !row.enabled) {
    return { ...base, ...failed, state: "unknown", status: "Worker gate is off", last_success_at: null,
      last_success_label: "No wake-up recorded", next_run_at: null, next_run_label: "Not scheduled",
      recovery: "Wake-ups are ignored until the scheduled delivery worker is activated." };
  }
  const age = row.last_polled_at ? now - Date.parse(row.last_polled_at) : Infinity;
  if (!Number.isFinite(age)) {
    return { ...base, ...failed, state: "unknown", status: "No wake-up received yet", last_success_at: null,
      last_success_label: "No wake-up recorded", next_run_at: null, next_run_label: "Expected every minute",
      recovery: "The worker gate is on but no wake-up has ever been recorded. Check the Windows task." };
  }
  const state: ServiceState = age <= EMAIL_DEGRADED_MS ? "healthy" : age <= row.stale_claim_seconds * 1000 ? "delayed" : "failed";
  const next = row.last_polled_at ? Date.parse(row.last_polled_at) + EMAIL_WAKEUP_SECONDS * 1000 : null;
  return {
    ...base, ...failed, state,
    status: state === "healthy" ? "Receiving wake-ups" : state === "delayed" ? "Wake-ups delayed" : "No recent wake-up",
    last_success_at: row.last_polled_at, last_success_label: "Last wake-up received",
    next_run_at: next ? new Date(next).toISOString() : null,
    next_run_label: next && next < now ? "Overdue; expected every minute" : `Every ${EMAIL_WAKEUP_SECONDS} seconds`,
    recovery: state === "healthy"
      ? "Windows Task Scheduler retries every minute, so a failed wake-up recovers on the next one."
      : "Waiting for the next wake-up. Check the Windows task and the server's network access.",
  };
}
