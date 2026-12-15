"use client";

import Link from "next/link";
import FollowupEmailSent from "@/components/FollowupEmailSent";
import FollowupReminders from "@/components/FollowupReminders";
import FollowupNotes from "@/components/FollowupNotes";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createFollowup, followupMethods, followupStatuses, getFollowupHistory, searchFollowupContractors, updateFollowup, updateFollowupStatus, type DashboardFollowup, type FollowupHistoryEntry } from "@/services/followups";
import { getComplianceHistoryForContractor, getComplianceTypes } from "@/services/compliance";
import { getMycoiPolicies, type MycoiCoveragePolicy } from "@/services/insurance";
import { followupRecordLabel, insuranceRelatedItems } from "@/lib/followup-related-item";
import { readJson } from "@/lib/communication-compose-client";
import type { ComplianceHistoryRecord, ComplianceType, FollowupMethod, FollowupPriority, FollowupStatus } from "@/types/database";
import { localCalendarDate, matchesFollowupFilter, type FollowupQueueFilter } from "@/services/followup-queue";
import Style3SummaryCards from "./Style3SummaryCards";
import shared from "./style3.module.css";
import styles from "./operations.module.css";

const subscribeDate = (notify: () => void) => {
  const timer = window.setInterval(notify, 60_000);
  window.addEventListener("focus", notify);
  return () => { window.clearInterval(timer); window.removeEventListener("focus", notify); };
};
const serverDate = () => "";
const currentDate = () => localCalendarDate();
const relatedLabel = (row: DashboardFollowup) => row.insurance_item_key
  ? insuranceRelatedItems.find(item => item.key === row.insurance_item_key)?.label ?? "Insurance item unavailable"
  : row.related_type?.compliance_name ?? row.related_record?.compliance_types?.compliance_name
    ?? (row.compliance_type_id ? `Compliance type #${row.compliance_type_id}` : row.compliance_record_id ? `Compliance record #${row.compliance_record_id}` : "General Follow-Up");
const filterLabels: Record<FollowupQueueFilter, string> = {
  open: "All open follow-ups", overdue: "Overdue follow-ups", today: "Follow-ups due today", upcoming: "Upcoming follow-ups",
};
const cards: readonly { key: FollowupQueueFilter; label: string; note: string; icon: string }[] = [
  { key: "open", label: "Open", note: "Open + Waiting Response", icon: "Follow-Ups" },
  { key: "overdue", label: "Overdue", note: "Before today", icon: "Compliance" },
  { key: "today", label: "Due Today", note: "Today's follow-up date", icon: "Calendar" },
  { key: "upcoming", label: "Upcoming", note: "After today", icon: "Calendar" },
];

export default function Style3FollowupsQueue({ followups, loading, error, reload, canAdd, canEdit, identityAvailable, insurancePolicyAvailable, notesAvailable, canViewInsurance }: {
  followups: DashboardFollowup[];
  loading: boolean;
  error: string | null;
  reload: () => void;
  canAdd: boolean;
  canEdit: boolean;
  identityAvailable: boolean;
  insurancePolicyAvailable: boolean;
  notesAvailable: boolean;
  canViewInsurance: boolean;
}) {
  const [filter, setFilter] = useState<FollowupQueueFilter>("open");
  const [showClosed, setShowClosed] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"date-asc" | "date-desc" | "company" | "subject">("date-asc");
  const [editing, setEditing] = useState<DashboardFollowup | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState<number | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [contractorSearch, setContractorSearch] = useState("");
  const [contractors, setContractors] = useState<{ id: number; company_name: string }[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [relatedTypes, setRelatedTypes] = useState<ComplianceType[]>([]);
  const [relatedRecords, setRelatedRecords] = useState<ComplianceHistoryRecord[]>([]);
  const [relatedError, setRelatedError] = useState<string | null>(null);
  const [relatedLoadedFor, setRelatedLoadedFor] = useState<number | null>(null);
  const [policies, setPolicies] = useState<MycoiCoveragePolicy[]>([]);
  const [policyLoadedFor, setPolicyLoadedFor] = useState<number | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [users, setUsers] = useState<{ id: string; name: string; eligible: boolean }[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [reminderId, setReminderId] = useState<number | null>(null);
  const [notesId, setNotesId] = useState<number | null>(null);
  const [history, setHistory] = useState<FollowupHistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [linkedFollowup, setLinkedFollowup] = useState<number | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const linkHandled = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const historyDialog = useRef<HTMLDialogElement>(null);
  const editingId = editing?.id;
  const contractorId = editing?.contractor_id;
  useEffect(() => {
    if (loading || error || linkHandled.current) return;
    const value = new URLSearchParams(window.location.search).get("followup");
    if (!value) { linkHandled.current = true; return; }
    const id = /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
    const row = Number.isSafeInteger(id) ? followups.find(item => item.id === id) : undefined;
    const timer = window.setTimeout(() => {
      linkHandled.current = true;
      if (!row) { setLinkError("The requested Follow-Up is unavailable."); return; }
      setFilter("open");
      setSearch("");
      setShowClosed(row.status === "Resolved" || row.status === "Closed" || row.status === "Cancelled");
      setLinkedFollowup(row.id);
    }, 0);
    return () => { window.clearTimeout(timer); };
  }, [followups, loading, error]);
  useEffect(() => {
    if (linkedFollowup === null || loading) return;
    const element = document.getElementById(`followup-${linkedFollowup}`);
    element?.scrollIntoView({ block: "center" });
    element?.focus({ preventScroll: true });
  }, [linkedFollowup, loading, showClosed]);
  useEffect(() => {
    if (!identityAvailable) return;
    let active = true;
    void readJson<{ users: { id: string; name: string; eligible: boolean }[]; current_user_id: string }>("/api/followups/users")
      .then(result => {
        if (!Array.isArray(result.users)) throw new Error("Invalid Follow-Up user directory.");
        if (active) { setUsers(result.users); setCurrentUserId(result.current_user_id); setUsersError(null); }
      })
      .catch(() => { if (active) setUsersError("Unable to load Follow-Up users."); });
    return () => { active = false; };
  }, [identityAvailable]);
  useEffect(() => {
    if (editingId === undefined) return;
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, [editingId]);
  useEffect(() => {
    if (historyId === null) return;
    let active = true;
    const element = historyDialog.current;
    element?.showModal();
    void getFollowupHistory(historyId).then(result => {
      if (active) { setHistory(result.data); setHistoryError(result.error?.message ?? null); }
    }).catch(() => { if (active) setHistoryError("Unable to load Follow-Up history."); });
    return () => { active = false; element?.close(); };
  }, [historyId]);
  useEffect(() => {
    if (editingId !== 0) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void searchFollowupContractors(contractorSearch).then((result) => {
        if (!active) return;
        setContractors(result.data ?? []);
        setSearchError(result.error?.message ?? null);
      }).catch(() => { if (active) setSearchError("Unable to search contractors."); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [contractorSearch, editingId]);
  useEffect(() => {
    if (!contractorId) return;
    let active = true;
    void Promise.all([getComplianceTypes(), getComplianceHistoryForContractor(contractorId)]).then(([types, records]) => {
      if (!active) return;
      setRelatedTypes(types.data ?? []);
      setRelatedRecords(records.data ?? []);
      setRelatedError(types.error?.message ?? records.error?.message ?? null);
      setRelatedLoadedFor(contractorId);
    }).catch(() => { if (active) { setRelatedError("Unable to load related items."); setRelatedLoadedFor(contractorId); } });
    return () => { active = false; };
  }, [contractorId]);
  useEffect(() => {
    if (!contractorId || !canViewInsurance || !insurancePolicyAvailable) return;
    let active = true;
    void getMycoiPolicies([contractorId]).then(result => {
      if (!active) return;
      setPolicies(result.data ?? []); setPolicyError(result.error?.message ?? null); setPolicyLoadedFor(contractorId);
    }).catch(() => { if (active) { setPolicyError("Unable to load insurance policies."); setPolicyLoadedFor(contractorId); } });
    return () => { active = false; };
  }, [contractorId, canViewInsurance, insurancePolicyAvailable]);
  const today = useSyncExternalStore(subscribeDate, currentDate, serverDate);
  const unavailable = loading || error !== null || !today;
  const items = cards.map(item => ({ ...item, value: followups.filter(row => matchesFollowupFilter(row, item.key, today)).length }));
  const term = search.trim().toLocaleLowerCase();
  const rows = followups.filter(row => (showClosed ? row.status === "Resolved" || row.status === "Closed" || row.status === "Cancelled" : matchesFollowupFilter(row, filter, today))
    && (!term || [row.contractor.company_name, row.subject, row.description ?? "", row.notes ?? "", relatedLabel(row), row.status,
      users.find(user => user.id === row.assigned_to)?.name ?? "", users.find(user => user.id === row.created_by)?.name ?? ""]
      .some(value => value.toLocaleLowerCase().includes(term)))).sort((left, right) => {
    if (sort === "company") return left.contractor.company_name.localeCompare(right.contractor.company_name) || left.id - right.id;
    if (sort === "subject") return left.subject.localeCompare(right.subject) || left.id - right.id;
    if (!left.followup_date || !right.followup_date) return left.followup_date ? -1 : right.followup_date ? 1 : left.id - right.id;
    const order = left.followup_date.localeCompare(right.followup_date);
    return (sort === "date-desc" ? -order : order) || left.id - right.id;
  });
  const undated = followups.filter(row => matchesFollowupFilter(row, "open", today) && !row.followup_date).length;
  const linkedTypeId = editing?.compliance_type_id ?? (relatedLoadedFor === contractorId ? relatedRecords.find(record => record.id === editing?.compliance_record_id)?.compliance_type_id : undefined);
  const relatedValue = editing?.insurance_item_key ? `insurance:${editing.insurance_item_key}`
    : linkedTypeId ? `compliance:${linkedTypeId}` : editing?.compliance_record_id ? `legacy:${editing.compliance_record_id}` : "";
  const matchingPolicies = policies.filter(policy => policy.contractor_id === contractorId
    && policy.policy_line.trim().toLowerCase().replace(/\s+/g, " ") === (editing?.insurance_item_key === "general_liability" ? "general liability" : "workers compensation"));
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing || (editing.id === 0 ? !canAdd : !canEdit) || saving) return;
    if (!editing.subject.trim()) { setSaveError("Subject is required."); return; }
    if (!editing.contractor_id) { setSaveError("Select a contractor."); return; }
    setSaving(true);
    setSaveError(null);
    try {
      const payload = {
        followup_date: editing.followup_date, followup_method: editing.followup_method,
        compliance_record_id: editing.compliance_record_id, compliance_type_id: editing.compliance_type_id,
        insurance_item_key: editing.insurance_item_key, subject: editing.subject.trim(),
        notes: editing.notes?.trim() || null, status: editing.status,
        ...(identityAvailable ? { priority: editing.priority ?? "Normal" as const, assigned_to: editing.assigned_to ?? null } : {}),
        ...(insurancePolicyAvailable ? { insurance_policy_id: editing.insurance_policy_id ?? null } : {}),
        ...(notesAvailable ? { description: editing.description?.trim() || null } : {}),
      };
      const { error: updateError } = editing.id === 0
        ? await createFollowup({ contractor_id: editing.contractor_id, ...payload })
        : await updateFollowup(editing.id, payload);
      if (updateError) throw new Error(updateError.message);
      setEditing(null);
      reload();
    } catch (reason) { setSaveError(reason instanceof Error ? reason.message : "Unable to save follow-up."); }
    finally { setSaving(false); }
  };
  const changeStatus = async (row: DashboardFollowup) => {
    if (!canEdit || statusSaving !== null) return;
    setStatusSaving(row.id); setStatusError(null);
    try {
      const result = await updateFollowupStatus(row.id, row.status === "Resolved" || row.status === "Closed" || row.status === "Cancelled" ? "Open" : "Resolved");
      if (result.error) throw new Error(result.error.message);
      reload();
    } catch (reason) { setStatusError(reason instanceof Error ? reason.message : "Unable to update Follow-Up status."); }
    finally { setStatusSaving(null); }
  };
  return <>
    <Style3SummaryCards label="Follow-up overview" items={items} selected={filter} onSelect={(value) => { setShowClosed(false); setFilter(value); }} unavailable={unavailable} />
    <section className={shared.surface} aria-labelledby="followups-queue-heading">
      <div className={styles.directoryHeader}><div>
        <h2 id="followups-queue-heading" className={shared.heading}>{showClosed ? "Completed Follow-Ups" : "Open Follow-Ups"}</h2>
        <p className={shared.description}>{showClosed ? "Resolved, closed and cancelled items." : "Open and Waiting Response items, oldest follow-up date first."}</p>
      </div><div className="flex flex-wrap gap-2">{canAdd ? <button type="button" className={styles.compactButton} onClick={() => {
        setSaveError(null); setSearchError(null); setContractorSearch(""); setContractors([]);
        setEditing({ id: 0, contractor_id: 0, contractor: { company_name: "" }, followup_date: localCalendarDate(), followup_method: "Email", compliance_record_id: null, compliance_type_id: null, insurance_item_key: null, subject: "", notes: null, status: "Open", created_at: "", ...(identityAvailable ? { priority: "Normal", assigned_to: users.find(user => user.id === currentUserId && user.eligible)?.id ?? null } : {}) });
      }}>Add Follow-Up</button> : null}<button type="button" className={styles.compactButton} disabled={loading} onClick={reload}>Refresh Follow-Ups</button></div></div>
      <div className={styles.filterBar}><span aria-live="polite">{showClosed ? "Completed follow-ups" : filterLabels[filter]}{!unavailable ? ` \u00b7 ${rows.length.toLocaleString()} items` : ""}</span>
        <input type="search" aria-label="Search Follow-Ups" className={styles.search} style={{ maxWidth: 240 }} value={search} onChange={event => setSearch(event.target.value)} placeholder="Search Follow-Ups" />
        <label>Sort by <select aria-label="Sort Follow-Ups" className={shared.input} value={sort} onChange={event => setSort(event.target.value as typeof sort)}><option value="date-asc">Due date: earliest</option><option value="date-desc">Due date: latest</option><option value="company">Company</option><option value="subject">Subject</option></select></label>
        <button type="button" className={styles.compactButton} onClick={() => { setShowClosed(!showClosed); setFilter("open"); }}>{showClosed ? "Show open" : "Show completed"}</button>
        {!showClosed && filter !== "open" ? <button type="button" className={styles.compactButton} onClick={() => setFilter("open")}>Show all open</button> : null}
      </div>
      {!loading && !error && !identityAvailable ? <p className={shared.description}>Priority and assignment are unavailable until the Follow-Up identity migration is applied.</p> : null}
      {linkError ? <p role="alert" className={shared.error}>{linkError}</p> : null}
      {statusError ? <p role="alert" className={shared.error}>{statusError}</p> : null}
      {error ? <p role="alert" className={`${shared.empty} ${shared.error}`}>{error}</p>
        : loading ? <p role="status" className={shared.empty}>Loading open follow-ups...</p>
        : !rows.length ? <p className={shared.empty}>{showClosed ? "No completed follow-ups." : filter === "open" ? "No open follow-ups." : "No follow-ups in this view."}</p>
        : <div className={styles.tableScroll}><table className={`${shared.operationalTable} ${styles.table} ${styles.queue}`} aria-label="Follow-up work queue">
          <thead><tr>{["Company Name", "Follow-Up Item", "Related Item", "Follow-Up Date", "Email Sent", "Reminders", "Priority", "Assigned To", "Created By", "Status", "Actions"].map(label =>
            <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.id} id={`followup-${row.id}`} tabIndex={-1} className={linkedFollowup === row.id ? "bg-blue-50" : undefined}><td><Link prefetch={false} href={`/contractors/${row.contractor_id}`} className="font-medium text-blue-700 hover:underline">{row.contractor.company_name}</Link></td><td>
            {row.subject.length > 160 ? <details className={styles.details}><summary>{row.subject.slice(0, 157)}...</summary><p className={styles.subject}>{row.subject}</p></details>
              : <p className={styles.subject}>{row.subject}</p>}
            {row.notes ? row.notes.length > 180 || row.notes.split("\n").length > 3
              ? <details className={styles.details}><summary>View follow-up details</summary><p className={styles.notes}>{row.notes}</p></details>
              : <p className={styles.notes}>{row.notes}</p> : null}
            {row.description ? <p className={styles.notes}>{row.description}</p> : null}
          </td><td>{relatedLabel(row)}</td><td className={styles.nowrap}>{row.followup_date || "No date"}</td>
            <td><FollowupEmailSent origin={row.email_origin} /></td>
            <td>{row.reminder_status === "Unavailable" || row.reminder_status == null ? "—" : row.reminder_status}</td>
            <td>{identityAvailable ? row.priority ?? "—" : "—"}</td>
            <td>{identityAvailable ? row.assigned_to ? users.find(user => user.id === row.assigned_to)?.name ?? "—" : "—" : "—"}</td>
            <td>{identityAvailable ? users.find(user => user.id === row.created_by)?.name ?? "—" : "—"}</td>
            <td><span className={`${shared.badge} ${row.status === "Waiting Response" ? shared.yellow : shared.blue}`}>{row.status}</span></td>
            <td><div className={styles.queueActions}>{canEdit ? <><button type="button" className={styles.compactButton} onClick={() => { setSaveError(null); setEditing(row); }}>Edit</button><button type="button" className={styles.compactButton} disabled={statusSaving !== null} onClick={() => void changeStatus(row)}>{row.status === "Resolved" || row.status === "Closed" || row.status === "Cancelled" ? "Reopen" : "Complete"}</button></> : null}<details className={styles.queueMore}><summary className={styles.compactButton}>More</summary><div className={styles.queueMoreContent}>{identityAvailable ? <><button type="button" className={styles.compactButton} onClick={() => { setHistory(null); setHistoryError(null); setHistoryId(row.id); }}>History</button><button type="button" className={styles.compactButton} onClick={() => setReminderId(row.id)}>Reminders</button></> : null}{notesAvailable ? <button type="button" className={styles.compactButton} onClick={() => setNotesId(row.id)}>Notes</button> : null}</div></details></div></td>
          </tr>)}</tbody>
        </table></div>}
      {!unavailable && !showClosed ? <footer className={styles.queueFooter}><span>{undated ? `${undated} undated items remain in Open.` : "Dates use your local calendar day."}</span>
      </footer> : null}
    </section>
    {editing ? <dialog ref={dialog} aria-labelledby="followup-edit-title" onCancel={(event) => { if (saving) event.preventDefault(); else setEditing(null); }} className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border border-slate-200 p-0 shadow-xl backdrop:bg-slate-900/40">
      <form onSubmit={save} className="space-y-4 p-5">
        <h2 id="followup-edit-title" className={shared.heading}>{editing.id === 0 ? "Add Follow-Up" : "Edit Follow-Up"}</h2>
        {editing.id === 0 ? <>
          <label className="block text-sm">Search contractors<input className={`${shared.input} mt-1 w-full`} value={contractorSearch} onChange={(event) => { setContractorSearch(event.target.value); setEditing({ ...editing, contractor_id: 0, contractor: { company_name: "" } }); }} /></label>
          <label className="block text-sm">Contractor<select aria-label="Contractor" className={`${shared.input} mt-1 w-full`} required value={editing.contractor_id || ""} onChange={(event) => { const selected = contractors.find(item => item.id === Number(event.target.value)); setEditing({ ...editing, contractor_id: selected?.id ?? 0, contractor: { company_name: selected?.company_name ?? "" } }); }}><option value="">Select a contractor</option>{contractors.map(item => <option key={item.id} value={item.id}>{item.company_name}</option>)}</select></label>
          {searchError ? <p role="alert" className={shared.error}>{searchError}</p> : null}
        </> : <p className={shared.description}>{editing.contractor.company_name}</p>}
        {saveError ? <p role="alert" className={shared.error}>{saveError}</p> : null}
        <label className="block text-sm">Subject<input className={`${shared.input} mt-1 w-full`} required maxLength={200} value={editing.subject} onChange={(event) => setEditing({ ...editing, subject: event.target.value })} /></label>
        {notesAvailable ? <label className="block text-sm">Description<textarea className={`${shared.input} mt-1 w-full`} rows={3} value={editing.description ?? ""} onChange={event => setEditing({ ...editing, description: event.target.value })} /></label> : null}
        <label className="block text-sm">Follow-Up Date<input className={`${shared.input} mt-1 w-full`} required type="date" value={editing.followup_date} onChange={(event) => setEditing({ ...editing, followup_date: event.target.value })} /></label>
        <label className="block text-sm">Method<select className={`${shared.input} mt-1 w-full`} value={editing.followup_method} onChange={(event) => setEditing({ ...editing, followup_method: event.target.value as FollowupMethod })}>{followupMethods.map(method => <option key={method}>{method}</option>)}</select></label>
        <label className="block text-sm">Status<select className={`${shared.input} mt-1 w-full`} value={editing.status} onChange={(event) => setEditing({ ...editing, status: event.target.value as FollowupStatus })}>{followupStatuses.filter(status => status !== "Cancelled" || notesAvailable).map(status => <option key={status}>{status}</option>)}</select></label>
        {identityAvailable ? <>
          <label className="block text-sm">Priority<select className={`${shared.input} mt-1 w-full`} value={editing.priority ?? "Normal"} onChange={(event) => setEditing({ ...editing, priority: event.target.value as FollowupPriority })}>{["Low", "Normal", "High", "Urgent"].map(priority => <option key={priority}>{priority}</option>)}</select></label>
          <label className="block text-sm">Assigned To<select aria-label="Assigned To" className={`${shared.input} mt-1 w-full`} disabled={Boolean(usersError)} value={editing.assigned_to ?? ""} onChange={(event) => setEditing({ ...editing, assigned_to: event.target.value || null })}><option value="">Unassigned</option>
            {editing.assigned_to && !users.some(user => user.id === editing.assigned_to && user.eligible) ? <option value={editing.assigned_to}>Previously assigned user (unavailable)</option> : null}
            {users.filter(user => user.eligible).map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
          </select></label>
          {usersError ? <p role="alert" className={shared.error}>{usersError}</p> : null}
        </> : null}
        {editing.contractor_id ? <>
          <label className="block text-sm">Related Item<select aria-label="Related Item" className={`${shared.input} mt-1 w-full`} disabled={relatedLoadedFor !== contractorId || Boolean(relatedError)} value={relatedValue} onChange={(event) => {
            const value = event.target.value;
            if (value === relatedValue) return;
            if ((editing.compliance_record_id || editing.insurance_policy_id) && !window.confirm("Changing Related Item will clear the selected specific record. Continue?")) return;
            const insurance = insuranceRelatedItems.find(item => value === `insurance:${item.key}`);
            setEditing({ ...editing, compliance_record_id: null, compliance_type_id: value.startsWith("compliance:") ? Number(value.slice(11)) : null, insurance_item_key: insurance?.key ?? null, ...(insurancePolicyAvailable ? { insurance_policy_id: null } : {}) });
          }}><option value="">None / General Follow-Up</option>
            {relatedValue && !relatedTypes.some(type => relatedValue === `compliance:${type.id}`) && !insuranceRelatedItems.some(item => relatedValue === `insurance:${item.key}`) ? <option value={relatedValue}>Previously linked item (historical / unavailable)</option> : null}
            <optgroup label="Compliance">{relatedTypes.map(type => <option key={type.id} value={`compliance:${type.id}`}>{type.compliance_name}</option>)}</optgroup>
            <optgroup label="Insurance">{insuranceRelatedItems.map(item => <option key={item.key} value={`insurance:${item.key}`}>{item.label}</option>)}</optgroup>
          </select></label>
          {relatedValue.startsWith("compliance:") || relatedValue.startsWith("legacy:") ? <label className="block text-sm">Specific Compliance Record (Optional)<select aria-label="Specific Compliance Record (Optional)" className={`${shared.input} mt-1 w-full`} disabled={relatedLoadedFor !== contractorId || Boolean(relatedError)} value={editing.compliance_record_id ?? ""} onChange={(event) => setEditing({ ...editing, compliance_record_id: event.target.value ? Number(event.target.value) : null })}><option value="">No specific record</option>
            {editing.compliance_record_id && !relatedRecords.some(record => record.id === editing.compliance_record_id && record.compliance_type_id === linkedTypeId) ? <option value={editing.compliance_record_id}>Previously linked compliance record #{editing.compliance_record_id} (unavailable)</option> : null}
            {relatedRecords.filter(record => record.compliance_type_id === linkedTypeId).map(record => <option key={record.id} value={record.id}>{followupRecordLabel(record)}</option>)}
          </select></label> : null}
          {insurancePolicyAvailable && (editing.insurance_item_key === "general_liability" || editing.insurance_item_key === "workers_compensation") ? <label className="block text-sm">Specific Insurance Policy (Optional)<select aria-label="Specific Insurance Policy (Optional)" className={`${shared.input} mt-1 w-full`} disabled={!canViewInsurance || policyLoadedFor !== contractorId || Boolean(policyError)} value={editing.insurance_policy_id ?? ""} onChange={(event) => setEditing({ ...editing, insurance_policy_id: event.target.value ? Number(event.target.value) : null })}><option value="">No specific policy</option>
            {editing.insurance_policy_id && !matchingPolicies.some(policy => policy.id === editing.insurance_policy_id) ? <option value={editing.insurance_policy_id}>Previously linked insurance policy #{editing.insurance_policy_id} (unavailable)</option> : null}
            {matchingPolicies.map(policy => <option key={policy.id} value={policy.id}>Policy #{policy.id}{policy.expiration_date ? ` - Expires ${policy.expiration_date}` : ""}</option>)}
          </select></label> : null}
          {insurancePolicyAvailable && policyError && policyLoadedFor === contractorId ? <p role="alert" className={shared.error}>{policyError}</p> : null}
          {relatedError ? <p role="alert" className={shared.error}>Unable to load related items: {relatedError}. Existing links are preserved.</p> : null}
        </> : null}
        <label className="block text-sm">Notes<textarea className={`${shared.input} mt-1 w-full`} rows={4} value={editing.notes ?? ""} onChange={(event) => setEditing({ ...editing, notes: event.target.value })} /></label>
        <div className="sticky bottom-0 flex justify-end gap-2 border-t border-slate-200 bg-white py-3"><button className={styles.compactButton} type="button" disabled={saving} onClick={() => setEditing(null)}>Cancel</button><button className={styles.compactButton} type="submit" disabled={saving}>{saving ? "Saving..." : editing.id === 0 ? "Create Follow-Up" : "Save Changes"}</button></div>
      </form>
    </dialog> : null}
    {historyId !== null ? <dialog ref={historyDialog} aria-labelledby="followup-history-title" onCancel={() => setHistoryId(null)} className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-slate-200 p-0 shadow-xl backdrop:bg-slate-900/40">
      <div className="space-y-4 p-5"><h2 id="followup-history-title" className={shared.heading}>Follow-Up History</h2><p className={shared.description}>Most recent 100 changes.</p>
        {historyError ? <p role="alert" className={shared.error}>{historyError}</p> : history === null ? <p role="status">Loading history...</p> : history.length === 0 ? <p>No recorded changes.</p> : <ol className="max-h-96 space-y-3 overflow-auto">{history.map(entry => {
          const fields = Object.keys(entry.current_values).filter(key => key !== "updated_at" && (entry.action === "INSERT" || JSON.stringify(entry.current_values[key]) !== JSON.stringify(entry.previous_values?.[key])));
          return <li key={entry.id} className="border-b border-slate-200 pb-2 text-sm"><p>{new Date(entry.recorded_at).toLocaleString()} - {users.find(user => user.id === entry.actor_id)?.name ?? "System or unavailable user"}</p><p>{entry.action === "INSERT" ? "Created" : `Changed: ${fields.join(", ") || "No fields"}`}</p><details><summary>View values</summary><dl>{fields.map(field => <div key={field} className="break-words"><dt className="font-semibold">{field}</dt><dd>{entry.action === "UPDATE" ? `${JSON.stringify(entry.previous_values?.[field] ?? null)} -> ` : ""}{JSON.stringify(entry.current_values[field] ?? null)}</dd></div>)}</dl></details></li>;
        })}</ol>}
        <div className="flex justify-end"><button className={styles.compactButton} type="button" onClick={() => setHistoryId(null)}>Close</button></div>
      </div>
    </dialog> : null}
    {reminderId !== null ? <FollowupReminders followupId={reminderId} canEdit={canEdit} users={users} onClose={() => { setReminderId(null); reload(); }} /> : null}
    {notesId !== null ? <FollowupNotes followupId={notesId} canEdit={canEdit} users={users} onClose={() => setNotesId(null)} /> : null}
  </>;
}
