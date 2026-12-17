import { AdminApiError, jsonError, requireModulePermission } from "@/lib/server-admin";

function easternDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export async function GET(request: Request) {
  try {
    const { admin, actor } = await requireModulePermission(request, "followups", "view");
    const control = await admin.from("contractor_followup_reminder_delivery_control")
      .select("in_app_enabled").eq("singleton", true).single();
    if (control.error || typeof control.data?.in_app_enabled !== "boolean") {
      throw new AdminApiError("Unable to load Follow-Up reminder settings.", 503);
    }
    if (!control.data.in_app_enabled) {
      return Response.json({ due: [] }, { headers: { "Cache-Control": "no-store" } });
    }
    const today = easternDate();
    const [followups, settings] = await Promise.all([
      admin.from("contractor_followups")
        .select("id,contractor_id,followup_date,subject,status,created_by,assigned_to,contractor:contractors(company_name)")
        .in("status", ["Open", "Waiting Response"]),
      admin.from("contractor_followup_reminder_settings")
        .select("followup_id,enabled,recipients,before_7_days,before_3_days,before_1_day,on_due_date,custom_date"),
    ]);
    if (followups.error) throw new AdminApiError(followups.error.message, 503);
    if (settings.error) throw new AdminApiError(settings.error.message, 503);

    const settingsById = new Map((settings.data ?? []).map(row => [row.followup_id, row]));
    const due: { id: number; contractor: string; subject: string; due_date: string; scheduled_date: string }[] = [];
    for (const row of followups.data ?? []) {
      if (!["Open", "Waiting Response"].includes(row.status)) continue;
      const config = settingsById.get(row.id);
      if (!config?.enabled) continue;
      const recipient = config.recipients;
      if (recipient !== "both" && recipient !== "creator" && recipient !== "assignee") continue;
      if (recipient === "creator" && row.created_by !== actor.id) continue;
      if (recipient === "assignee" && row.assigned_to !== actor.id) continue;
      if (recipient === "both" && row.created_by !== actor.id && row.assigned_to !== actor.id) continue;

      const candidates: { date: string; label: string }[] = [];
      if (config.before_7_days && row.followup_date) candidates.push({ date: addDays(row.followup_date, -7), label: "7 days before" });
      if (config.before_3_days && row.followup_date) candidates.push({ date: addDays(row.followup_date, -3), label: "3 days before" });
      if (config.before_1_day && row.followup_date) candidates.push({ date: addDays(row.followup_date, -1), label: "1 day before" });
      if (config.on_due_date && row.followup_date) candidates.push({ date: row.followup_date.slice(0, 10), label: "Due today" });
      if (config.custom_date) candidates.push({ date: config.custom_date, label: "Custom reminder" });

      for (const candidate of candidates) {
        if (candidate.date === today) {
          const contractorRelation = row.contractor as unknown;
          const contractor = Array.isArray(contractorRelation)
            ? (contractorRelation[0] as { company_name?: string } | undefined)?.company_name
            : (contractorRelation as { company_name?: string } | null)?.company_name;
          due.push({ id: row.id, contractor: contractor ?? "Unknown contractor", subject: row.subject, due_date: row.followup_date ?? today, scheduled_date: candidate.date });
          break;
        }
      }
    }

    due.sort((left, right) => left.subject.localeCompare(right.subject) || left.id - right.id);
    return Response.json({ due }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}

function addDays(value: string, days: number) {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
