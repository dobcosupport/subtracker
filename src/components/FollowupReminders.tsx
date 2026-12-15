"use client";

import { useEffect, useRef, useState } from "react";
import { getFollowupReminders, saveFollowupReminders, type FollowupReminderDelivery, type FollowupReminderSettings } from "@/services/followups";
import shared from "@/components/style3/style3.module.css";
import styles from "@/components/style3/operations.module.css";

export default function FollowupReminders({ followupId, canEdit, users, onClose }: {
  followupId: number;
  canEdit: boolean;
  users: { id: string; name: string }[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [settings, setSettings] = useState<FollowupReminderSettings | null>(null);
  const [deliveries, setDeliveries] = useState<FollowupReminderDelivery[]>([]);
  const [deliveryEnabled, setDeliveryEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const element = dialog.current;
    element?.showModal();
    void getFollowupReminders(followupId).then(result => {
      if (!active) return;
      if (result.error || !result.data) { setError(result.error?.message ?? "Unable to load reminders."); return; }
      setSettings(result.data.settings ?? { followup_id: followupId, enabled: false, recipients: "creator", before_7_days: false,
        before_3_days: false, before_1_day: false, on_due_date: false, custom_date: null });
      setDeliveries(result.data.deliveries);
      setDeliveryEnabled(result.data.deliveryEnabled);
    }).catch(() => { if (active) setError("Unable to load reminders."); });
    return () => { active = false; element?.close(); };
  }, [followupId]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!settings || !canEdit || saving) return;
    if (settings.enabled && !settings.before_7_days && !settings.before_3_days && !settings.before_1_day && !settings.on_due_date && !settings.custom_date) {
      setError("Select at least one reminder date."); return;
    }
    setSaving(true); setError(null); setMessage(null);
    try {
      const result = await saveFollowupReminders(settings);
      if (result.error) throw new Error(result.error.message);
      setMessage("Reminder settings saved.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to save reminder settings."); }
    finally { setSaving(false); }
  };

  return <dialog ref={dialog} aria-labelledby="followup-reminders-title" onCancel={(event) => { if (saving) event.preventDefault(); else onClose(); }} className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-slate-200 p-0 shadow-xl backdrop:bg-slate-900/40">
    <form onSubmit={save} className="space-y-4 p-5">
      <h2 id="followup-reminders-title" className={shared.heading}>Follow-Up Reminders</h2>
      {error ? <p role="alert" className={shared.error}>{error}</p> : null}
      {message ? <p role="status">{message}</p> : null}
      {settings ? <>
        <p className={shared.description}>{deliveryEnabled ? "Reminder delivery is enabled in configuration; an approved trigger and email controls are also required." : "Automatic reminder delivery is disabled."}</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!canEdit} checked={settings.enabled} onChange={event => setSettings({ ...settings, enabled: event.target.checked })} />Enable reminders</label>
        <label className="block text-sm">Recipients<select aria-label="Recipients" disabled={!canEdit} className={`${shared.input} mt-1 w-full`} value={settings.recipients} onChange={event => setSettings({ ...settings, recipients: event.target.value as FollowupReminderSettings["recipients"] })}><option value="creator">Creator</option><option value="assignee">Assigned user</option><option value="both">Both</option></select></label>
        <fieldset className="space-y-2 text-sm" disabled={!canEdit}><legend className="font-medium">Reminder dates</legend>
          {([ ["before_7_days", "7 days before"], ["before_3_days", "3 days before"], ["before_1_day", "1 day before"], ["on_due_date", "On due date"] ] as const).map(([field, label]) => <label key={field} className="flex items-center gap-2"><input type="checkbox" checked={settings[field]} onChange={event => setSettings({ ...settings, [field]: event.target.checked })} />{label}</label>)}
          <label className="block">Custom date<input className={`${shared.input} mt-1 w-full`} type="date" value={settings.custom_date ?? ""} onChange={event => setSettings({ ...settings, custom_date: event.target.value || null })} /></label>
        </fieldset>
        <details><summary className="cursor-pointer text-sm font-medium">Delivery history</summary>{deliveries.length ? <ul className="mt-2 space-y-2 text-sm">{deliveries.map(delivery => <li key={delivery.id}>{delivery.scheduled_date} - {users.find(user => user.id === delivery.recipient_id)?.name ?? "Unavailable user"} - {delivery.state}{delivery.error_message ? `: ${delivery.error_message}` : ""}</li>)}</ul> : <p className="mt-2 text-sm">No deliveries recorded.</p>}</details>
      </> : !error ? <p role="status">Loading reminders...</p> : null}
      <div className="flex justify-end gap-2"><button className={styles.compactButton} type="button" disabled={saving} onClick={onClose}>Close</button>{settings && canEdit ? <button className={styles.compactButton} type="submit" disabled={saving}>{saving ? "Saving..." : "Save Reminders"}</button> : null}</div>
    </form>
  </dialog>;
}