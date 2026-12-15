"use client";

import { useEffect, useRef, useState } from "react";
import { addFollowupNote, getFollowupNotes, type FollowupNote } from "@/services/followups";
import shared from "@/components/style3/style3.module.css";
import styles from "@/components/style3/operations.module.css";

export default function FollowupNotes({ followupId, canEdit, users, onClose }: {
  followupId: number;
  canEdit: boolean;
  users: { id: string; name: string }[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [notes, setNotes] = useState<FollowupNote[] | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    const element = dialog.current;
    element?.showModal();
    void getFollowupNotes(followupId).then(result => {
      if (active) { setNotes(result.data); setError(result.error?.message ?? null); }
    }).catch(() => { if (active) setError("Unable to load Follow-Up notes."); });
    return () => { active = false; element?.close(); };
  }, [followupId]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canEdit || saving || !body.trim()) return;
    setSaving(true); setError(null);
    try {
      const saved = await addFollowupNote(followupId, body.trim());
      if (saved.error) throw new Error(saved.error.message);
      setBody("");
      const result = await getFollowupNotes(followupId);
      if (result.error) { setError("Note saved, but notes could not be refreshed. Close and reopen to retry."); return; }
      setNotes(result.data);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to save Follow-Up note."); }
    finally { setSaving(false); }
  };

  return <dialog ref={dialog} aria-labelledby="followup-notes-title" onCancel={event => { if (saving) event.preventDefault(); else onClose(); }} className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-slate-200 p-0 shadow-xl backdrop:bg-slate-900/40">
    <div className="space-y-4 p-5"><h2 id="followup-notes-title" className={shared.heading}>Follow-Up Notes</h2>
      <p className={shared.description}>Most recent 100 notes.</p>
      {error ? <p role="alert" className={shared.error}>{error}</p> : null}
      {notes === null && !error ? <p role="status">Loading notes...</p> : notes?.length ? <ol className="max-h-64 space-y-3 overflow-auto">{notes.map(note => <li key={note.id} className="border-b border-slate-200 pb-2 text-sm"><p className="font-semibold">{users.find(user => user.id === note.created_by)?.name ?? "Unavailable user"} - {new Date(note.created_at).toLocaleString()}</p><p className="whitespace-pre-wrap break-words">{note.body}</p></li>)}</ol> : notes ? <p>No notes recorded.</p> : null}
      {canEdit && notes ? <form onSubmit={save} className="space-y-2"><label className="block text-sm">Add note<textarea className={`${shared.input} mt-1 w-full`} maxLength={10000} required rows={3} value={body} onChange={event => setBody(event.target.value)} /></label><button className={styles.compactButton} type="submit" disabled={saving}>{saving ? "Saving..." : "Add Note"}</button></form> : null}
      <div className="flex justify-end"><button className={styles.compactButton} type="button" disabled={saving} onClick={onClose}>Close</button></div>
    </div>
  </dialog>;
}