import { jsonError, requireModulePermission } from "@/lib/server-admin";

export async function GET(request: Request) {
  try {
    const { admin } = await requireModulePermission(request, "followups", "view");
    const [followups, contractors] = await Promise.all([
      admin.from("role_permissions").select("role").eq("module", "followups").eq("can_view", true),
      admin.from("role_permissions").select("role").eq("module", "contractors").eq("can_view", true),
    ]);
    if (followups.error) throw followups.error;
    if (contractors.error) throw contractors.error;
    const followupRoles = new Set((followups.data ?? []).map(row => row.role));
    const contractorRoles = new Set((contractors.data ?? []).map(row => row.role));
    const users: { id: string; name: string; eligible: boolean }[] = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await admin.from("user_profiles")
        .select("auth_user_id,name,role,status,system_administrator")
        .order("auth_user_id").range(start, start + 499);
      if (error) throw error;
      if (!data) throw new Error("Unable to load Follow-Up users.");
      users.push(...data.map(row => ({ id: row.auth_user_id, name: row.name,
        eligible: row.status === "Active" && (row.system_administrator || (followupRoles.has(row.role) && contractorRoles.has(row.role))) })));
      if (data.length < 500) break;
    }
    return Response.json({ users }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}