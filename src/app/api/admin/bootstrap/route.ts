import { createAdminClient, getInviteRedirect, jsonError, writeAdministrationAudit } from "@/lib/server-admin";
import { APP_MODULES, type UserProfile } from "@/types/user-management";

const SYSTEM_ADMIN = {
  name: "Rich Gulino",
  email: "richg@dobcogroup.com",
  role: "Administrator",
  status: "Active",
  authentication_source: "Local",
  system_administrator: true,
  protected_user: true,
} as const;

async function findAuthUserByEmail(admin: ReturnType<typeof createAdminClient>) {
  const perPage = 1000;
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const match = data.users.find((user) => user.email?.toLowerCase() === SYSTEM_ADMIN.email);
    if (match) return match;
    if (data.users.length < perPage) return null;
  }
}

export async function POST() {
  try {
    const admin = createAdminClient();
    let authUser = await findAuthUserByEmail(admin);
    let invitationSent = false;

    if (!authUser) {
      const { data: existingByEmail, error: existingByEmailError } = await admin.from("user_profiles")
        .select("auth_user_id").eq("email", SYSTEM_ADMIN.email).maybeSingle();
      if (existingByEmailError) throw existingByEmailError;
      if (existingByEmail) {
        return Response.json({ error: "The system administrator email is already attached to another profile. Authorized recovery is required." }, { status: 409 });
      }
      const { data: existingProfiles, error: existingProfilesError } = await admin.from("user_profiles")
        .select("auth_user_id").limit(1);
      if (existingProfilesError) throw existingProfilesError;
      if (existingProfiles?.length) {
        return Response.json({ error: "This installation already has users. Authorized administrator recovery is required." }, { status: 409 });
      }
      console.log("APP_URL =", process.env.APP_URL);
      console.log("INVITE_REDIRECT =", getInviteRedirect());
      const { data: invitation, error: invitationError } = await admin.auth.admin.inviteUserByEmail(SYSTEM_ADMIN.email, {
        data: {
          name: SYSTEM_ADMIN.name,
          role: SYSTEM_ADMIN.role,
          authentication_source: SYSTEM_ADMIN.authentication_source,
          system_administrator: SYSTEM_ADMIN.system_administrator,
          protected_user: SYSTEM_ADMIN.protected_user,
        },
        redirectTo: getInviteRedirect(),
      });
      if (invitationError) {
        authUser = await findAuthUserByEmail(admin);
        if (!authUser) throw invitationError;
      } else {
        authUser = invitation.user;
        invitationSent = true;
      }
    }
    if (!authUser) throw new Error("Supabase Auth did not return the system administrator account.");

    const { data: existingProfile, error: profileLookupError } = await admin
      .from("user_profiles")
      .select("*")
      .eq("auth_user_id", authUser.id)
      .maybeSingle();
    if (profileLookupError) throw profileLookupError;

    if (existingProfile) {
      const banned = authUser.banned_until && Date.parse(authUser.banned_until) > Date.now();
      if (banned || existingProfile.status !== "Active" || existingProfile.role !== "Administrator"
        || !existingProfile.system_administrator || !existingProfile.protected_user) {
        return Response.json({ error: "The existing administrator account requires authorized recovery. No account or permission settings were changed." }, { status: 409 });
      }
      return Response.json({ message: "System administrator account is already initialized.", invitationSent: false });
    }

    const { data: profileByEmail, error: emailLookupError } = await admin
      .from("user_profiles")
      .select("auth_user_id")
      .eq("email", SYSTEM_ADMIN.email)
      .maybeSingle();
    if (emailLookupError) throw emailLookupError;
    if (profileByEmail && profileByEmail.auth_user_id !== authUser.id) {
      return Response.json({ error: "The system administrator email is already attached to another profile." }, { status: 409 });
    }
    if (authUser.banned_until && Date.parse(authUser.banned_until) > Date.now()) {
      return Response.json({ error: "The existing administrator account requires authorized recovery. No account or permission settings were changed." }, { status: 409 });
    }

    const fullPermissions = APP_MODULES.map((module) => ({
      role: SYSTEM_ADMIN.role,
      module,
      can_view: true,
      can_manage: true,
      can_add: module !== "company_merge",
      can_edit: module !== "company_merge",
      can_delete: module !== "company_merge",
    }));
    const { error: permissionsError } = await admin
      .from("role_permissions")
      .upsert(fullPermissions, { onConflict: "role,module", ignoreDuplicates: true });
    if (permissionsError) throw permissionsError;

    const profilePayload = {
      ...SYSTEM_ADMIN,
      auth_user_id: authUser.id,
      last_login: authUser.last_sign_in_at ?? null,
      last_invitation_sent: invitationSent ? new Date().toISOString() : authUser.confirmation_sent_at ?? authUser.invited_at ?? null,
      invitation_count: invitationSent ? 1 : 0,
      updated_at: new Date().toISOString(),
    };
    const { data: profile, error: profileError } = await admin
      .from("user_profiles")
      .insert(profilePayload)
      .select("*")
      .single();
    if (profileError) {
      if (profileError.code === "23505") {
        const { data: concurrent, error: concurrentError } = await admin.from("user_profiles")
          .select("*").eq("auth_user_id", authUser.id).maybeSingle();
        if (concurrentError) throw concurrentError;
        if (concurrent?.status === "Active" && concurrent.role === "Administrator"
          && concurrent.system_administrator && concurrent.protected_user) {
          return Response.json({ message: "System administrator account is already initialized.", invitationSent: false });
        }
      }
      throw profileError;
    }
    await writeAdministrationAudit(
      admin,
      profile as UserProfile,
      "SYSTEM_ADMIN_CREATED",
      "user",
      authUser.id,
      `${SYSTEM_ADMIN.name} (${SYSTEM_ADMIN.email})`,
      { role: SYSTEM_ADMIN.role, system_administrator: true, protected_user: true }
    );

    return Response.json({
      message: invitationSent
        ? `Administrator invitation sent to ${SYSTEM_ADMIN.email}.`
        : "System administrator account verified and protected.",
      invitationSent,
    }, { status: invitationSent ? 201 : 200 });
  } catch (error) {
    return jsonError(error);
  }
}
