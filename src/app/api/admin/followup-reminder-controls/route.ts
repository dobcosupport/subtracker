import { AdminApiError, jsonError, requireModulePermission } from "@/lib/server-admin";
import { assertEmailDeliveryReady, savedEmailSettings } from "@/lib/server-communication-email-delivery";

export async function GET(request: Request) {
  try {
    const { admin } = await requireModulePermission(request, "settings", "view");
    const [control, connection, emailPolicy] = await Promise.all([
      admin.from("contractor_followup_reminder_delivery_control").select("enabled,in_app_enabled").eq("singleton", true).single(),
      admin.from("microsoft_email_connection_state").select("settings_revision,authentication_status,delivery_status").eq("channel", "email").maybeSingle(),
      admin.from("communication_channel_settings").select("enabled,automated_enabled,internal_email_enabled,revision").eq("channel", "email").single(),
    ]);
    if (control.error || !control.data || connection.error || emailPolicy.error || !emailPolicy.data) throw new AdminApiError("Unable to load Follow-Up reminder settings.", 503);
    let emailReady = false;
    try {
      const settings = await savedEmailSettings(admin);
      assertEmailDeliveryReady(settings);
      const origin = new URL(process.env.FOLLOWUP_REMINDER_APP_ORIGIN ?? "");
      emailReady = Boolean(process.env.FOLLOWUP_REMINDER_ENABLED === "true"
        && (process.env.FOLLOWUP_REMINDER_SECRET?.length ?? 0) >= 32
        && origin.protocol === "https:" && !origin.username && !origin.password && origin.pathname === "/" && !origin.search && !origin.hash
        && emailPolicy.data.enabled && emailPolicy.data.automated_enabled && emailPolicy.data.internal_email_enabled
        && emailPolicy.data.revision === settings.revision
        && connection.data?.settings_revision === settings.revision
        && connection.data.authentication_status === "Verified" && connection.data.delivery_status === "Accepted by Graph");
    } catch { emailReady = false; }
    return Response.json({ email_enabled: control.data.enabled, in_app_enabled: control.data.in_app_enabled, email_ready: emailReady },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function PATCH(request: Request) {
  try {
    const { admin, profile } = await requireModulePermission(request, "settings", "manage");
    if (!profile.system_administrator && profile.role !== "Administrator") throw new AdminApiError("Administrator permission required.", 403);
    const input: unknown = await request.json();
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new AdminApiError("Invalid reminder setting.", 400);
    const { control, enabled } = input as Record<string, unknown>;
    if ((control !== "email" && control !== "in_app") || typeof enabled !== "boolean") throw new AdminApiError("Invalid reminder setting.", 400);
    const { data, error } = await admin.rpc("save_followup_reminder_control", { p_actor: profile.auth_user_id, p_control: control, p_enabled: enabled });
    if (error || !data) throw new AdminApiError("Unable to save Follow-Up reminder settings.", 503);
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}