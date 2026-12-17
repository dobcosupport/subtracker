"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import AppSidebar from "@/components/AppSidebar";
import { canAccessCommunications, canAccessEmailCommunications, canAccessLogs, canAccessModule, moduleForPath } from "@/lib/permissions";
import { supabase } from "@/lib/supabase";
import type { RolePermission, UserProfile } from "@/types/user-management";
import { SessionContext, type SessionProfile } from "./SessionContext";
import Style3Shell from "./style3/Style3Shell";
import Style3Header from "./style3/Style3Header";
import shellStyles from "./style3/shell.module.css";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  // Invitation and recovery pages validate their own link/session without application access.
  const isPublicPage = ["/login", "/setup", "/invite", "/reset-password"].includes(pathname);
  const [profile, setProfile] = useState<SessionProfile | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);

  useEffect(() => {
    if (isPublicPage) return;

    let active = true;
    const loadProfile = async (accessToken: string) => {
      const response = await fetch("/api/auth/session", {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      const body = await response.json() as { profile?: UserProfile; permissions?: RolePermission[]; error?: string };
      if (!active) return;
      if (!response.ok || !body.profile) {
        setProfile(null);
        setAccessError(body.error ?? "Unable to verify account access.");
        await supabase.auth.signOut();
        router.replace("/login");
        return;
      }
      setProfile({ ...body.profile, permissions: body.permissions ?? [] });
      setAccessError(null);
    };

    const restoreSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!active) return;
      if (!session) {
        router.replace(`/login?next=${encodeURIComponent(pathname)}`);
        return;
      }
      await loadProfile(session.access_token);
    };

    void restoreSession();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        setProfile(null);
        router.replace("/login");
      } else if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        void loadProfile(session.access_token);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [isPublicPage, pathname, router]);

  if (isPublicPage) return <>{children}</>;
  if (!profile && !accessError) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Checking account access...</div>;
  if (!profile) return <div className="flex min-h-screen items-center justify-center px-6 text-center text-sm text-red-700">{accessError}</div>;

  const currentModule = moduleForPath(pathname);
  if (!(pathname.startsWith("/email-communications")
    ? canAccessEmailCommunications(profile.permissions)
    : pathname.startsWith("/followups")
    ? canAccessModule(profile.permissions, "followups") && canAccessModule(profile.permissions, "contractors")
    : pathname.startsWith("/communications")
    ? canAccessCommunications(profile.permissions)
    : pathname.startsWith("/admin/audit")
    ? canAccessLogs(profile.permissions)
    : canAccessModule(profile.permissions, currentModule, "view"))) {
    const moduleName = currentModule === "imports" ? "Import / Export" : "this";
    return (
      <div className="ml-72 flex min-h-screen items-center justify-center p-8">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-slate-900">Access Denied</h1>
          <p className="mt-2 text-sm text-slate-600">You do not have permission to access the {moduleName} module.</p>
          <Link href="/" className="mt-4 inline-block rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800">Return to Dashboard</Link>
        </div>
      </div>
    );
  }

  return (
    <SessionContext.Provider value={profile}>
      {pathname === "/" || pathname === "/contractors" || pathname.startsWith("/contractors/") || pathname === "/projects" || pathname === "/reports" || pathname === "/email-communications" || pathname === "/documents" || pathname === "/compliance" || pathname === "/followups" || pathname === "/settings" || pathname === "/admin/service-health" ? <Style3Shell>
        {pathname !== "/" && !pathname.startsWith("/contractors/") ? <>
          <Style3Header pageName={pathname === "/projects" ? "Projects" : pathname === "/reports" ? "Reports" : pathname === "/email-communications" ? "Email Communications" : pathname === "/documents" ? "Documents" : pathname === "/compliance" ? "Compliance" : pathname === "/followups" ? "Follow-Ups" : pathname === "/settings" ? "Settings" : pathname === "/admin/service-health" ? "Service Health" : "Contractors"} help={pathname === "/projects"
            ? "Manage active projects or review completed projects and their retained contractor assignments and history."
            : pathname === "/reports"
            ? "Choose a report, filter its results, or export authorized contractor data using custom fields and saved templates."
            : pathname === "/email-communications" ? "Compose messages and browse drafts, scheduled plans, sent messages, contacts and templates."
            : pathname === "/documents" ? "Compliance documents remain associated with their authoritative contractor and compliance records."
            : pathname === "/compliance" ? "Review current compliance records and filter the directory by calculated status or expiration window."
            : pathname === "/followups" ? "Review open and waiting-response items. Manage each follow-up on its company card."
            : pathname === "/settings" ? "Manage application settings and reminder controls."
            : pathname === "/admin/service-health" ? "Monitor the NJ PWC worker and Scheduled Email wake-up from recorded check-ins."
            : "Search and manage contractors using the controls below. Use the navigation to open each module."} />
          <div className={shellStyles.workspace}>{children}</div>
        </> : children}
      </Style3Shell> : <>
        <AppSidebar profile={profile} permissions={profile.permissions} />
        <div className="ml-72 min-h-screen">{children}</div>
      </>}
    </SessionContext.Provider>
  );
}
