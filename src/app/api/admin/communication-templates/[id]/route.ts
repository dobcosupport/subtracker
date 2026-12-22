import { requireModulePermission, writeAdministrationAudit } from "@/lib/server-admin";
import { communicationId } from "@/lib/communications";
import { parseMessageTemplate } from "@/lib/communication-templates";
import { checkDatabaseError, communicationError } from "@/lib/server-communications";
import { sanitizeEmailBodyInput } from "@/lib/server-email-rich-text";

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { admin, profile } = await requireModulePermission(request, "communications_templates", "delete");
    const id = communicationId((await context.params).id);
    const { error } = await admin.rpc("delete_communication_template", { p_actor: profile.auth_user_id, p_id: id });
    checkDatabaseError(error);
    await writeAdministrationAudit(admin, profile, "COMMUNICATION_TEMPLATE_DELETED", "communication_template", id, "Communication template", {});
    return Response.json({ id, deleted: true });
  } catch (error) { return communicationError(error); }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { admin, profile } = await requireModulePermission(request, "communications_templates", "view");
    const id = communicationId((await context.params).id);
    const input = parseMessageTemplate(sanitizeEmailBodyInput(await request.json()), true);
    const { data: existing, error: existingError } = await admin.from("communication_templates").select("is_active").eq("id", id).maybeSingle();
    if (existingError) throw existingError;
    if (!existing) throw new Error("Template not found.");
    if (existing.is_active !== input.is_active) {
      await requireModulePermission(request, "communications_templates", "manage");
    } else {
      await requireModulePermission(request, "communications_templates", "edit");
    }
    const { error } = await admin.rpc("save_communication_template", { p_actor: profile.auth_user_id, p_id: id, p_input: input });
    checkDatabaseError(error);
    await writeAdministrationAudit(admin, profile, "COMMUNICATION_TEMPLATE_UPDATED", "communication_template", id, input.name, { changed_fields: Object.keys(input).filter((key) => key !== "revision") });
    return Response.json({ id, revision: input.revision! + 1 });
  } catch (error) { return communicationError(error); }
}
