import "server-only";
import { jsonError, requireModulePermission } from "@/lib/server-admin";
import { summarizeNjPwc, summarizeScheduledEmail, type EmailFailureRow, type EmailWorkerRow, type NjPwcScheduleRow, type WorkerEventRow } from "@/lib/service-health";
import type { WorkerHealthRow } from "@/lib/worker-health";

export const dynamic = "force-dynamic";

const missingTable = (code?: string) => code === "42P01" || code === "PGRST205";

export async function GET(request: Request) {
  try {
    const { admin } = await requireModulePermission(request, "settings", "view");
    const now = Date.now();
    const since = new Date(now - 24 * 3600_000).toISOString();
    const [worker, events, schedule, email, failure] = await Promise.all([
      admin.from("compliance_sync_workers").select("*").eq("worker_key", "nj-pwc").maybeSingle(),
      admin.from("compliance_sync_worker_events").select("event, received_at").eq("worker_key", "nj-pwc")
        .eq("event", "start").gte("received_at", since).order("id", { ascending: false }).limit(50),
      admin.from("compliance_sync_settings").select("daily_sync_enabled, daily_sync_time, daily_sync_timezone")
        .eq("compliance_name", "NJ PWC").maybeSingle(),
      admin.from("communication_email_worker_settings").select("enabled, last_polled_at, stale_claim_seconds")
        .eq("singleton", true).maybeSingle(),
      admin.from("communication_email_schedule_attempts").select("finished_at, outcome, reason")
        .in("outcome", ["pre_dispatch_failed", "failed", "outcome_unknown"])
        .order("finished_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    for (const result of [worker, events, schedule]) if (result.error) throw result.error;
    for (const result of [email, failure]) if (result.error && !missingTable(result.error.code)) throw result.error;
    return Response.json({
      generated_at: new Date(now).toISOString(),
      services: [
        summarizeNjPwc(worker.data as WorkerHealthRow | null, (events.data ?? []) as WorkerEventRow[],
          schedule.data as NjPwcScheduleRow | null, now),
        summarizeScheduledEmail(email.error ? null : email.data as EmailWorkerRow | null,
          failure.error ? null : failure.data as EmailFailureRow | null, now),
      ],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
