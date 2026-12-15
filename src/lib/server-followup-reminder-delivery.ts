import "server-only";
import { AdminApiError, type AdminContext } from "@/lib/server-admin";
import { assertEmailDeliveryReady, savedEmailSettings } from "@/lib/server-communication-email-delivery";
import { MicrosoftEmailError, sendMicrosoftEmail, type MicrosoftDiagnostic } from "@/lib/server-email-provider";

type Admin = AdminContext["admin"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);

function reminderOrigin(value: string | undefined): string {
  let url: URL;
  try { url = new URL(value ?? ""); } catch { throw new AdminApiError("Follow-Up reminder application origin is not configured.", 503); }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new AdminApiError("Follow-Up reminder application origin must be an HTTPS origin.", 503);
  }
  return url.origin;
}

export async function processFollowupReminders(admin: Admin) {
  if (process.env.FOLLOWUP_REMINDER_ENABLED !== "true") return { enabled: false, accepted: 0, failed: 0, outcome_unknown: 0, cancelled: 0 };
  const origin = reminderOrigin(process.env.FOLLOWUP_REMINDER_APP_ORIGIN);
  const settings = await savedEmailSettings(admin);
  assertEmailDeliveryReady(settings);
  const result = { enabled: true, accepted: 0, failed: 0, outcome_unknown: 0, cancelled: 0 };
  for (let attempt = 0; attempt < 10; attempt++) {
    const claimed = await admin.rpc("claim_followup_internal_reminders", { p_settings_revision: settings.revision, p_limit: 1 });
    if (claimed.error) throw new AdminApiError("Unable to reserve Follow-Up reminders.", 503);
    if (!Array.isArray(claimed.data) || claimed.data.length > 1) throw new AdminApiError("Invalid Follow-Up reminder reservation.", 503);
    if (!claimed.data.length) break;
    const item = claimed.data[0] as Record<string, unknown>;
    const token = item?.token;
    if (typeof token !== "string" || !uuid.test(token)) throw new AdminApiError("Invalid Follow-Up reminder token; review the reservation before retrying.", 503);
    let outcome: "accepted" | MicrosoftDiagnostic = "accepted";
    if (typeof item.recipient !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.recipient)
      || typeof item.followup_id !== "number" || !Number.isSafeInteger(item.followup_id) || item.followup_id <= 0
      || typeof item.contractor !== "string" || typeof item.subject !== "string"
      || typeof item.due_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.due_date)
      || typeof item.status !== "string" || !["Open", "Waiting Response"].includes(item.status)) {
      outcome = "identity_configuration";
    } else {
      const confirmed = await admin.rpc("confirm_followup_internal_reminder", { p_token: token, p_recipient: item.recipient, p_settings_revision: settings.revision });
      if (confirmed.error || typeof confirmed.data !== "boolean") throw new AdminApiError("Reminder eligibility could not be verified. Review the reservation before retrying.", 503);
      if (!confirmed.data) { result.cancelled++; continue; }
      const link = `${origin}/followups?followup=${item.followup_id}`;
      try {
        await sendMicrosoftEmail(settings, {
          subject: `Follow-Up: ${item.subject}`,
          body: `<p>Contractor: ${escapeHtml(item.contractor)}</p><p>Subject: ${escapeHtml(item.subject)}</p><p>Due date: ${escapeHtml(item.due_date)}</p><p>Status: ${escapeHtml(item.status)}</p><p><a href="${escapeHtml(link)}">Open Follow-Up</a></p>`,
          contentType: "HTML", recipients: [item.recipient],
        });
      } catch (error) { outcome = error instanceof MicrosoftEmailError ? error.category : "outcome_unknown"; }
    }
    const finished = await admin.rpc("finish_followup_internal_reminder", { p_token: token, p_outcome: outcome });
    if (finished.error) throw new AdminApiError("Reminder outcome could not be recorded. Review the reservation before retrying.", 503);
    if (outcome === "accepted") result.accepted++;
    else if (outcome === "outcome_unknown") result.outcome_unknown++;
    else result.failed++;
  }
  return result;
}