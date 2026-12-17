"use client";

import { useEffect, useState } from "react";
import { useSessionProfile } from "@/components/SessionContext";
import { adminFetch } from "@/lib/admin-client";
import { canAccessModule } from "@/lib/permissions";

type Controls = { email_enabled: boolean; in_app_enabled: boolean; email_ready: boolean };

async function fetchControls(): Promise<Controls> {
  const response = await adminFetch("/api/admin/followup-reminder-controls", { cache: "no-store" });
  const result = await response.json() as Controls & { error?: string };
  if (!response.ok || typeof result.email_enabled !== "boolean" || typeof result.in_app_enabled !== "boolean" || typeof result.email_ready !== "boolean") {
    throw new Error(result.error ?? "Unable to load reminder settings.");
  }
  return result;
}

export default function FollowupReminderSettings() {
  const profile = useSessionProfile();
  const canManage = profile.system_administrator || (profile.role === "Administrator" && canAccessModule(profile.permissions, "settings", "manage"));
  const [controls, setControls] = useState<Controls | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setControls(await fetchControls());
  }

  useEffect(() => {
    let active = true;
    void fetchControls().then(result => { if (active) setControls(result); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load reminder settings."); });
    return () => { active = false; };
  }, []);

  async function change(control: "email" | "in_app", enabled: boolean) {
    if (!canManage || busy) return;
    setBusy(true); setError("");
    try {
      const response = await adminFetch("/api/admin/followup-reminder-controls", { method: "PATCH", body: JSON.stringify({ control, enabled }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Unable to save reminder settings.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save reminder settings.");
      try { await load(); } catch { setControls(null); }
    } finally { setBusy(false); }
  }

  const toggle = (label: string, key: "email" | "in_app", enabled: boolean) => <div className="flex items-center justify-between gap-4 py-3" key={key}>
    <span className="text-sm font-medium text-slate-800">{label}</span>
    <button type="button" role="switch" aria-label={label} aria-checked={enabled} disabled={!canManage || busy}
      onClick={() => void change(key, !enabled)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${enabled ? "bg-emerald-700" : "bg-slate-400"}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${enabled ? "left-0.5 translate-x-5" : "left-0.5"}`} />
    </button>
  </div>;

  return <section className="mt-6 max-w-xl border-t border-slate-200 pt-5" aria-labelledby="followup-reminder-settings-heading">
    <h3 id="followup-reminder-settings-heading" className="text-base font-semibold text-slate-900">Follow-Up Reminder Settings</h3>
    {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
    {!controls && !error ? <p className="mt-2 text-sm text-slate-500">Loading reminder settings...</p> : null}
    {controls ? <div className="mt-2 divide-y divide-slate-200">
      {toggle("Email Reminders", "email", controls.email_enabled)}
      {toggle("In-App Reminders", "in_app", controls.in_app_enabled)}
    </div> : null}
    {controls?.email_enabled && !controls.email_ready ? <p role="status" className="text-sm text-amber-800">Email reminders are enabled, but Microsoft 365 processing is unavailable.</p> : null}
  </section>;
}