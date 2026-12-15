import { AdminApiError, jsonError, requireModulePermission } from "@/lib/server-admin";

const methods = new Set(["Email", "Phone", "Meeting", "Text", "Other"]);
const statuses = new Set(["Open", "Waiting Response", "Resolved", "Closed", "Cancelled"]);
const priorities = new Set(["Low", "Normal", "High", "Urgent"]);

function text(value: unknown, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new AdminApiError(`${field} must be text.`, 400);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new AdminApiError(`${field} is too long.`, 400);
  return trimmed || null;
}

export async function POST(request: Request) {
  try {
    const { admin, actor, profile } = await requireModulePermission(request, "followups", "add");
    if (!profile.auth_user_id) throw new AdminApiError("The authenticated account is not linked to SubTracker User Management.", 403);

    const body = await request.json() as Record<string, unknown>;
    const contractorId = Number(body.contractor_id);
    if (!Number.isSafeInteger(contractorId) || contractorId < 1) throw new AdminApiError("Select a valid contractor.", 400);
    const subject = text(body.subject, "Subject", 200);
    if (!subject) throw new AdminApiError("Subject is required.", 400);
    if (typeof body.followup_method !== "string" || !methods.has(body.followup_method)) throw new AdminApiError("Invalid Follow-Up method.", 400);
    if (typeof body.status !== "string" || !statuses.has(body.status)) throw new AdminApiError("Invalid Follow-Up status.", 400);

    const assignedTo = typeof body.assigned_to === "string" && body.assigned_to
      ? body.assigned_to
      : actor.id;
    const { data: assignee, error: assigneeError } = await admin
      .from("user_profiles")
      .select("auth_user_id,status")
      .eq("auth_user_id", assignedTo)
      .maybeSingle();
    if (assigneeError) throw new AdminApiError(assigneeError.message, 503);
    if (!assignee || assignee.status !== "Active") throw new AdminApiError("Assigned To must be an active SubTracker user.", 400);

    const insert: Record<string, unknown> = {
      contractor_id: contractorId,
      followup_date: body.followup_date,
      followup_method: body.followup_method,
      compliance_record_id: body.compliance_record_id ?? null,
      compliance_type_id: body.compliance_type_id ?? null,
      insurance_item_key: body.insurance_item_key ?? null,
      subject,
      notes: text(body.notes, "Notes", 10000),
      status: body.status,
      created_by: actor.id,
      assigned_to: assignedTo,
    };
    if (typeof body.priority === "string" && priorities.has(body.priority)) insert.priority = body.priority;
    if (body.description !== undefined) insert.description = text(body.description, "Description", 10000);
    if (body.insurance_policy_id !== undefined) insert.insurance_policy_id = body.insurance_policy_id;

    const { data, error } = await admin.from("contractor_followups").insert(insert).select("*").single();
    if (error) throw new AdminApiError(error.message, 400);
    return Response.json({ followup: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function PATCH(request: Request) {
  try {
    const { admin } = await requireModulePermission(request, "followups", "edit");
    const id = Number(new URL(request.url).searchParams.get("id"));
    if (!Number.isSafeInteger(id) || id < 1) throw new AdminApiError("Invalid Follow-Up ID.", 400);

    const body = await request.json() as Record<string, unknown>;

    if (Object.prototype.hasOwnProperty.call(body, "assigned_to")) {
      const assignedTo = body.assigned_to === null ? null : body.assigned_to;
      if (assignedTo !== null) {
        if (typeof assignedTo !== "string") throw new AdminApiError("Assigned To must be a SubTracker user.", 400);
        const { data: assignee, error } = await admin.from("user_profiles").select("auth_user_id,status").eq("auth_user_id", assignedTo).maybeSingle();
        if (error) throw new AdminApiError(error.message, 503);
        if (!assignee || assignee.status !== "Active") throw new AdminApiError("Assigned To must be an active SubTracker user.", 400);
      }
      body.assigned_to = assignedTo;
    }

    const { data: existing, error: existingError } = await admin.from("contractor_followups").select("created_by").eq("id", id).maybeSingle();
    if (existingError) throw new AdminApiError(existingError.message, 503);
    if (!existing) throw new AdminApiError("Follow-Up was not found.", 404);

    const updates: Record<string, unknown> = { ...body };
    delete updates.created_by;
    if (existing.created_by) updates.created_by = existing.created_by;

    const { data, error } = await admin.from("contractor_followups").update(updates).eq("id", id).select("*");
    if (error) throw new AdminApiError(error.message, 400);
    if (!data?.length) throw new AdminApiError("Follow-Up was not updated.", 404);
    return Response.json({ followup: data[0] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
