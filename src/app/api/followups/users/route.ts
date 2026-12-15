import { jsonError, requireModulePermission } from "@/lib/server-admin";

export async function GET(request: Request) {
  try {
    const { admin, actor } = await requireModulePermission(request, "followups", "view");
    const users: { id: string; name: string; eligible: boolean }[] = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await admin.from("user_profiles")
        .select("auth_user_id,name,status")
        .not("auth_user_id", "is", null)
        .order("auth_user_id").range(start, start + 499);
      if (error) throw error;
      if (!data) throw new Error("Unable to load Follow-Up users.");
      users.push(...data.map(row => ({ id: row.auth_user_id, name: row.name,
        eligible: row.status === "Active" })));
      if (data.length < 500) break;
    }
    return Response.json({ users, current_user_id: actor.id }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}