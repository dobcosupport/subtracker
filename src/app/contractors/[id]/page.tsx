/*

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { getActivityForContractor } from "@/services/activity";
import { createAssignment, deactivateAssignment, getAssignmentHistoryForContractor, getAssignmentsForContractor } from "@/services/assignments";
import { getComplianceHistoryForContractor } from "@/services/compliance";
import { getContractorById, updateContractor } from "@/services/contractors";
import { adminFetch } from "@/lib/admin-client";
import { normalizeCompanyName } from "@/lib/contractor-matching";
import { getProjects } from "@/services/projects";
import type { ActivityLog, Assignment, ComplianceStatus, ComplianceStatusRecord, Contractor, Project } from "@/types/database";

const complianceNames = [
  "Public Works Registration",
  "Insurance Certificate",
  "W9",
  "Business Registration",
  "Safety Certification",
];

const statusStyles: Record<ComplianceStatus, string> = {
  Active: "bg-emerald-100 text-emerald-700",
  "90 Day": "bg-amber-100 text-amber-700",
  "60 Day": "bg-orange-100 text-orange-700",
  "30 Day": "bg-red-100 text-red-700",
  Expired: "bg-[#7f1d1d] text-white",
  "Missing Information": "bg-sky-100 text-sky-700",
};

const getOverallStatus = (records: ComplianceStatusRecord[]) => {
  if (records.some((record) => record.calculated_status === "Expired")) return "Expired";
  if (records.some((record) => record.calculated_status === "Missing Information")) return "Missing Information";
  if (records.some((record) => ["90 Day", "60 Day", "30 Day"].includes(record.calculated_status))) return "Expiring Soon";
  return "Compliant";
};

export default function ContractorDetailPage() {
  const params = useParams<{ id: string }>();
  const contractorId = Number(params.id);
  const [contractor, setContractor] = useState<Contractor | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [complianceRecords, setComplianceRecords] = useState<ComplianceStatusRecord[]>([]);
  const [activity, setActivity] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeactivateOpen, setIsDeactivateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    company_name: "",
    trade: "",
    contact_name: "",
    email: "",
    phone: "",
    notes: "",
    active: true,
  });

  useEffect(() => {
    if (!Number.isFinite(contractorId)) {
      setError("Invalid contractor ID.");
      setLoading(false);
      return;
    }

    const loadDetails = async () => {
      setLoading(true);
      setError(null);
  const [assignmentModalOpen, setAssignmentModalOpen] = useState(false);
  const [assignmentForm, setAssignmentForm] = useState({
    project_id: "",
    assigned_date: new Date().toISOString().slice(0, 10),
  });
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
      const [{ data: contractorData, error: contractorError }, { data: assignmentData, error: assignmentsError }, { data: complianceData, error: complianceError }, { data: activityData, error: activityError }] = await Promise.all([
        getContractorById(contractorId),
        getAssignmentsForContractor(contractorId),
        getComplianceRecordsForContractor(contractorId),
        getActivityForContractor(contractorId),
      ]);

      const loadError = contractorError || assignmentsError || complianceError || activityError;
      if (loadError || !contractorData) {
        setError(loadError?.message || "Contractor not found.");
        setLoading(false);
        return;
      }

      setContractor(contractorData);
      setAssignments(assignmentData ?? []);
      setComplianceRecords(complianceData ?? []);
      setActivity(activityData ?? []);
      setLoading(false);
    };

    void loadDetails();
  }, [contractorId]);

  const complianceByName = useMemo(
    () => new Map(complianceRecords.map((record) => [record.compliance_name, record])),
    [complianceRecords]
  );

  const openEdit = () => {
    if (!contractor) return;
    setForm({
      company_name: contractor.company_name,
      dba_name: contractor.dba_name ?? "",
      trade: contractor.trade ?? "",
      contact_name: contractor.contact_name ?? "",
      email: contractor.email ?? "",
      phone: contractor.phone ?? "",
      notes: contractor.notes ?? "",
      active: contractor.active,
    });
    setFormError(null);
    setSuccessMessage(null);
    setIsEditOpen(true);
  };

  const handleUpdate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.company_name.trim()) {
      setFormError("Company Name is required.");
      return;
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setFormError("Enter a valid email address.");
      return;
    }

    setSaving(true);
    setFormError(null);
    const { data, error: updateError } = await updateContractor(contractorId, {
      company_name: form.company_name.trim(),
      trade: form.trade.trim() || null,
      contact_name: form.contact_name.trim() || null,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      notes: form.notes.trim() || null,
      active: form.active,
    });

    if (updateError) {
      setFormError(updateError.message || "Unable to update contractor.");
      setSaving(false);
      return;
    }

    const { data: refreshedContractor } = await getContractorById(contractorId);
    setContractor(refreshedContractor ?? data?.[0] ?? null);
    setIsEditOpen(false);
    setSaving(false);
    setSuccessMessage("Contractor updated successfully.");
  };

  const handleDeactivate = async () => {
    setSaving(true);
    const { data, error: deactivateError } = await updateContractor(contractorId, { active: false });

    if (deactivateError) {
      setError(deactivateError.message || "Unable to deactivate contractor.");
      setSaving(false);
      return;
    }

    const { data: refreshedContractor } = await getContractorById(contractorId);
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 px-5 py-4"><h2 className="text-xl font-semibold text-slate-900">Recent Activity</h2></div>{activity.length === 0 ? <p className="p-5 text-sm text-slate-500">No recent activity found.</p> : <div className="divide-y divide-slate-100">{activity.map((item) => <div key={item.id} className="grid gap-2 px-5 py-4 sm:grid-cols-[140px_160px_1fr]"><span className="text-sm text-slate-500">{item.activity_date}</span><span className="text-sm font-medium text-slate-700">{item.activity_type}</span><span className="text-sm text-slate-600">{item.notes || "—"}</span></div>)}</div>}</section>
        {isEditOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"><div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"><div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-semibold text-slate-900">Edit Contractor</h2><button type="button" onClick={() => setIsEditOpen(false)} className="text-sm text-slate-500">Close</button></div><form onSubmit={handleUpdate} className="space-y-4"><input aria-label="Company Name" placeholder="Company Name" value={form.company_name} onChange={(event) => setForm((current) => ({ ...current, company_name: event.target.value }))} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><input aria-label="Trade" placeholder="Trade" value={form.trade} onChange={(event) => setForm((current) => ({ ...current, trade: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><input aria-label="Contact Name" placeholder="Contact Name" value={form.contact_name} onChange={(event) => setForm((current) => ({ ...current, contact_name: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></div><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><input aria-label="Email" type="email" placeholder="Email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><input aria-label="Phone" placeholder="Phone" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></div><textarea aria-label="Notes" placeholder="Notes" rows={4} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><label className="flex items-center gap-3 text-sm font-medium text-slate-700"><input type="checkbox" checked={form.active} onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))} />Active</label>{formError ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div> : null}<div className="flex justify-end gap-3"><button type="button" onClick={() => setIsEditOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white disabled:opacity-70">{saving ? "Saving..." : "Save Changes"}</button></div></form></div></div> : null}
        {assignmentModalOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"><div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl"><h2 className="text-xl font-semibold">Assign Project</h2><form onSubmit={saveAssignment} className="mt-5 space-y-4"><select aria-label="Project" value={assignmentForm.project_id} onChange={(event) => setAssignmentForm((current) => ({ ...current, project_id: event.target.value }))} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"><option value="">Select project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.project_number} - {project.project_name}</option>)}</select><input aria-label="Assigned Date" type="date" value={assignmentForm.assigned_date} onChange={(event) => setAssignmentForm((current) => ({ ...current, assigned_date: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={assignmentForm.active} onChange={(event) => setAssignmentForm((current) => ({ ...current, active: event.target.checked }))} />Active</label>{assignmentError ? <p className="text-sm text-red-600">{assignmentError}</p> : null}<div className="flex justify-end gap-3"><button type="button" onClick={() => setAssignmentModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white">{saving ? "Saving..." : "Assign Project"}</button></div></form></div></div> : null}
          {assignmentModalOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"><div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl"><h2 className="text-xl font-semibold">Assign Project</h2><form onSubmit={saveAssignment} className="mt-5 space-y-4"><select aria-label="Project" value={assignmentForm.project_id} onChange={(event) => setAssignmentForm((current) => ({ ...current, project_id: event.target.value }))} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"><option value="">Select project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.project_number} - {project.project_name}</option>)}</select><input aria-label="Assigned Date" type="date" value={assignmentForm.assigned_date} onChange={(event) => setAssignmentForm((current) => ({ ...current, assigned_date: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={assignmentForm.active} onChange={(event) => setAssignmentForm((current) => ({ ...current, active: event.target.checked }))} />Active</label>{assignmentError ? <p className="text-sm text-red-600">{assignmentError}</p> : null}<div className="flex justify-end gap-3"><button type="button" onClick={() => setAssignmentModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white">{saving ? "Saving..." : "Assign Project"}</button></div></form></div></div> : null}
        {isDeactivateOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"><div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"><h2 className="text-xl font-semibold text-slate-900">Deactivate Contractor?</h2><p className="mt-3 text-sm leading-6 text-slate-600">This will mark {contractor.company_name} inactive without deleting the record.</p><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setIsDeactivateOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button><button type="button" onClick={() => void handleDeactivate()} disabled={saving} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm text-white disabled:opacity-70">{saving ? "Deactivating..." : "Deactivate"}</button></div></div></div> : null}
        {assignmentModalOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"><div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl"><h2 className="text-xl font-semibold">Assign Project</h2><form onSubmit={saveAssignment} className="mt-5 space-y-4"><select aria-label="Project" value={assignmentForm.project_id} onChange={(event) => setAssignmentForm((current) => ({ ...current, project_id: event.target.value }))} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"><option value="">Select project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.project_number} - {project.project_name}</option>)}</select><input aria-label="Assigned Date" type="date" value={assignmentForm.assigned_date} onChange={(event) => setAssignmentForm((current) => ({ ...current, assigned_date: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={assignmentForm.active} onChange={(event) => setAssignmentForm((current) => ({ ...current, active: event.target.checked }))} />Active</label>{assignmentError ? <p className="text-sm text-red-600">{assignmentError}</p> : null}<div className="flex justify-end gap-3"><button type="button" onClick={() => setAssignmentModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white">{saving ? "Saving..." : "Assign Project"}</button></div></form></div></div> : null}
    setSaving(false);
    setSuccessMessage("Contractor deactivated successfully.");
  };

  if (loading) {
    return <main className="min-h-screen bg-[#f5f7fb] p-8 text-sm text-slate-500">Loading contractor...</main>;
  }

  if (error || !contractor) {
    return <main className="min-h-screen bg-[#f5f7fb] p-8"><div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">{error || "Contractor not found."}</div></main>;
  }

  const overallStatus = getOverallStatus(complianceRecords);
  const overallStyle = overallStatus === "Compliant" ? "bg-emerald-100 text-emerald-700" : overallStatus === "Expiring Soon" ? "bg-amber-100 text-amber-700" : overallStatus === "Expired" ? "bg-[#7f1d1d] text-white" : "bg-sky-100 text-sky-700";

  return (
    <main className="min-h-screen bg-[#f5f7fb] p-8 text-slate-800">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><Link href="/contractors" className="text-sm font-medium text-indigo-600 hover:text-indigo-800">Back to Contractors</Link><p className="mt-4 text-xs font-semibold uppercase tracking-[0.24em] text-slate-400">Contractor Profile</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{contractor.company_name}</h1></div><div className="flex items-center gap-3"><button type="button" onClick={openEdit} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800">Edit Contractor</button>{contractor.active ? <button type="button" onClick={() => setIsDeactivateOpen(true)} className="rounded-xl border border-red-200 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50">Deactivate</button> : null}<span className={`inline-flex w-fit rounded-full px-3 py-1.5 text-sm font-semibold ${overallStyle}`}>{overallStatus}</span></div></div>
        {successMessage ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{successMessage}</div> : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><h2 className="text-xl font-semibold text-slate-900">Company Information</h2><div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Company Name</p><p className="mt-1 text-sm text-slate-700">{contractor.company_name}</p></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Trade</p><p className="mt-1 text-sm text-slate-700">{contractor.trade || "—"}</p></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Contact Name</p><p className="mt-1 text-sm text-slate-700">{contractor.contact_name || "—"}</p></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Email</p><p className="mt-1 text-sm text-slate-700">{contractor.email || "—"}</p></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Phone</p><p className="mt-1 text-sm text-slate-700">{contractor.phone || "—"}</p></div><div className="sm:col-span-2 lg:col-span-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Notes</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{contractor.notes || "—"}</p></div></div></section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 px-5 py-4"><h2 className="text-xl font-semibold text-slate-900">Project Assignments</h2></div>{assignments.length === 0 ? <p className="p-5 text-sm text-slate-500">No project assignments found.</p> : <div className="overflow-x-auto"><table className="min-w-[650px] border-collapse text-left"><thead className="bg-slate-50"><tr><th className="border border-slate-200 px-4 py-3 text-sm font-semibold">Project Number</th><th className="border border-slate-200 px-4 py-3 text-sm font-semibold">Project Name</th><th className="border border-slate-200 px-4 py-3 text-sm font-semibold">Assigned Date</th><th className="border border-slate-200 px-4 py-3 text-sm font-semibold">Active</th></tr></thead><tbody>{assignments.map((assignment) => <tr key={assignment.id}><td className="border border-slate-200 px-4 py-3 text-sm">{assignment.projects?.project_number || "—"}</td><td className="border border-slate-200 px-4 py-3 text-sm">{assignment.projects?.project_name || "—"}</td><td className="border border-slate-200 px-4 py-3 text-sm">{assignment.assigned_date}</td><td className="border border-slate-200 px-4 py-3 text-sm">{assignment.active ? "Active" : "Inactive"}</td></tr>)}</tbody></table></div>}</section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 px-5 py-4"><h2 className="text-xl font-semibold text-slate-900">Compliance Summary</h2></div><div className="overflow-x-auto"><table className="min-w-[780px] border-collapse text-left"><thead className="bg-slate-50"><tr><th className="border border-slate-200 px-4 py-3 text-sm font-semibold">Requirement</th><th className="border border-slate-200 px-4 py-3 text-sm font-semibold">Expiration Date</th><th className="border border-slate-200 px-4 py-3 text-sm font-semibold">Days Remaining</th><th className="border border-slate-200 px-4 py-3 text-sm font-semibold">Current Status</th></tr></thead><tbody>{complianceNames.map((name) => { const record = complianceByName.get(name); const status = record?.calculated_status || "Missing Information"; return <tr key={name}><td className="border border-slate-200 px-4 py-3 text-sm font-medium">{name}</td><td className="border border-slate-200 px-4 py-3 text-sm">{record?.expiration_date || "—"}</td><td className="border border-slate-200 px-4 py-3 text-sm">{record?.days_remaining ?? "—"}</td><td className="border border-slate-200 px-4 py-3 text-sm"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[status]}`}>{status}</span></td></tr>; })}</tbody></table></div></section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 px-5 py-4"><h2 className="text-xl font-semibold text-slate-900">Recent Activity</h2></div>{activity.length === 0 ? <p className="p-5 text-sm text-slate-500">No recent activity found.</p> : <div className="divide-y divide-slate-100">{activity.map((item) => <div key={item.id} className="grid gap-2 px-5 py-4 sm:grid-cols-[140px_160px_1fr]"><span className="text-sm text-slate-500">{item.activity_date}</span><span className="text-sm font-medium text-slate-700">{item.activity_type}</span><span className="text-sm text-slate-600">{item.notes || "—"}</span></div>)}</div>}</section>
      </div>
    </main>
  );
} */

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./contractor-detail.module.css";
import Style3Icon from "@/components/style3/Style3Icon";
import Style3Chevron from "@/components/style3/Style3Chevron";
import CompanyMergeHistory from "@/components/CompanyMergeHistory";
import TieredSubRelationshipsPanel from "@/components/contractors/TieredSubRelationshipsPanel";
import DeactivateContractorDialog from "@/components/contractors/DeactivateContractorDialog";
import ContractorContactsSection from "@/components/contractors/ContractorContactsSection";
import { useSessionProfile } from "@/components/SessionContext";
import { getActivityForContractor, logContractorStatusChange } from "@/services/activity";
import { getAssignmentHistoryForContractor, getAssignmentsForContractor, getAssignmentSourceControls, saveAssignmentSourceControls, type AssignmentProjectChange } from "@/services/assignments";
import { archiveComplianceRecord, createComplianceRecord, getComplianceHistoryForContractor, getComplianceTypes, getSyncedComplianceRecordsForContractor, updateComplianceRecord, type SyncedComplianceRecord } from "@/services/compliance";
import { getContractorById, updateContractor } from "@/services/contractors";
import { getContractorContacts } from "@/services/contractorContacts";
import { adminFetch } from "@/lib/admin-client";
import { checkNjPwcWorker } from "@/lib/worker-health-client";
import { attachNjPwcSearchProvenance, getNjPwcSearchNames, type NjPwcCandidate } from "@/lib/nj-pwc-contractor-search";
import { getInsuranceVerificationHistory, getMycoiPolicies, type MycoiCoveragePolicy } from "@/services/insurance";
import MycoiInsurancePanel from "@/components/contractors/MycoiInsurancePanel";
import ComplianceHistory from "@/components/contractors/ComplianceHistory";
import ContractorProjectAssignments, { projectOwnership } from "@/components/contractors/ContractorProjectAssignments";
import { createFollowup, followupMethods, followupStatuses, getFollowupCapabilities, getFollowupsForContractor, updateFollowup } from "@/services/followups";
import FollowupEmailSent from "@/components/FollowupEmailSent";
import FollowupNotes from "@/components/FollowupNotes";
import { followupRecordLabel, followupRelationshipPayload, getFollowupRelatedLabel, getFollowupRelatedValue, insuranceRelatedItems } from "@/lib/followup-related-item";
import { getProjects } from "@/services/projects";
import { assignTieredSub, deactivateTieredSub, getAvailableTieredSubContractors, getTieredParentsForContractor, getTieredSubHistoryForContractor, getTieredSubsForContractor } from "@/services/tieredSubs";
import type { ActivityLog, Assignment, ComplianceHistoryRecord, ComplianceStatus, ComplianceType, Contractor, ContractorFollowup, FollowupStatus, InsuranceVerificationHistory, Project, TieredSubRecord } from "@/types/database";

const statusStyles: Record<ComplianceStatus, string> = { Active: "bg-emerald-100 text-emerald-700", "90 Day": "bg-amber-100 text-amber-700", "60 Day": "bg-orange-100 text-orange-700", "30 Day": "bg-red-100 text-red-700", Expired: "bg-[#7f1d1d] text-white", "Missing Information": "bg-sky-100 text-sky-700" };
const emptyForm = { company_name: "", dba_name: "", trade: "", material_vendor_only: false, phone: "", address_1: "", address_2: "", city: "", state: "", zip_code: "", county: "", nj_pwc_number: "", nj_brc_number: "", federal_tax_id: "", ny_pwc_number: "", ny_brc_number: "", sage_erp_id: "", brc_name_control: "", notes: "", active: true };
const workspaceSections = [
  ["overview", "Overview"], ["insurance", "Insurance (myCOI)"],
  ["projects", "Projects"], ["follow-up-history", "Follow-Ups"], ["company-history", "Company History"],
] as const;
type WorkspaceSection = typeof workspaceSections[number][0];

function getBrcNameControl(companyName: string) {
  return companyName.replace(/[^\p{L}]/gu, "").slice(0, 4).toUpperCase();
}
function CompanyField({ label, value }: { label: string; value: string | null | undefined }) {
  return <div className={styles.companyField}><p className={styles.fieldLabel}>{label}</p><p className={`${styles.fieldValue} ${!value ? styles.emptyValue : ""}`}>{value || "—"}</p></div>;
}
function ContractorTextInput({ label, value, onChange, maxLength, type = "text" }: { label: string; value: string; onChange: (value: string) => void; maxLength?: number; type?: "text" | "email" }) {
  return <label className="block min-w-0"><span className="mb-1 block text-xs font-medium text-slate-500">{label}</span><input aria-label={label} type={type} value={value} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></label>;
}

function overallStatus(records: ComplianceHistoryRecord[]) {
  const activeRecords = records.filter((record) => record.active);
  if (activeRecords.length === 0) return "Non-Compliant";
  if (activeRecords.some((record) => record.calculated_status === "Expired")) return "Expired";
  if (activeRecords.some((record) => record.calculated_status === "Missing Information")) return "Missing Information";
  if (activeRecords.some((record) => ["90 Day", "60 Day", "30 Day"].includes(record.calculated_status))) return "Expiring Soon";
  return "Compliant";
}

function ExpandIcon({ isOpen }: { isOpen: boolean }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`inline-block h-[1em] w-[1em] align-middle transition-transform ${isOpen ? "rotate-90" : ""}`}><path d="m9 6 6 6-6 6" /></svg>;
}

function CollapsibleSection({ title, isOpen, onToggle, children, id }: { title: string; isOpen: boolean; onToggle: () => void; children: React.ReactNode; id?: string }) {
  return <section id={id} className={`overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${styles.panel}`}><button type="button" onClick={onToggle} aria-expanded={isOpen} className="flex w-full items-center justify-between px-5 py-4 text-left text-base font-semibold text-slate-900"><span><ExpandIcon isOpen={isOpen} /> {title}</span></button>{isOpen ? <div className="border-t border-slate-200">{children}</div> : null}</section>;
}

export default function ContractorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const profile = useSessionProfile();
  const projectPermission = profile.permissions.find((permission) => permission.module === "projects");
  const followupPermission = profile.permissions.find((permission) => permission.module === "followups");
  const canAddFollowup = profile.system_administrator || Boolean(followupPermission?.can_view && followupPermission.can_add);
  const canEditFollowup = profile.system_administrator || Boolean(followupPermission?.can_view && followupPermission.can_edit);
  const contractorId = Number(id);
  const [contractor, setContractor] = useState<Contractor | null>(null);
  const [legacyEmailReviewStatus, setLegacyEmailReviewStatus] = useState<"not-needed" | "checking" | "review-required" | "represented" | "check-failed">("not-needed");
  const [legacyEmailReviewError, setLegacyEmailReviewError] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [assignmentHistory, setAssignmentHistory] = useState<Assignment[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [records, setRecords] = useState<ComplianceHistoryRecord[]>([]);
  const [syncedRecords, setSyncedRecords] = useState<SyncedComplianceRecord[]>([]);
  const [insuranceHistory, setInsuranceHistory] = useState<InsuranceVerificationHistory[]>([]);
  const [followups, setFollowups] = useState<ContractorFollowup[]>([]);
  const [followupUsers, setFollowupUsers] = useState<{ id: string; name: string; eligible: boolean }[]>([]);
  const [followupCurrentUserId, setFollowupCurrentUserId] = useState<string | null>(null);
  const [followupUsersReady, setFollowupUsersReady] = useState(false);
  const canViewFollowupUsers = profile.system_administrator || Boolean(profile.permissions.find(permission => permission.module === "followups")?.can_view);
  useEffect(() => {
    if (!canViewFollowupUsers) return;
    let active = true;
    void adminFetch("/api/followups/users").then(async response => {
      if (!response.ok) throw new Error("Unable to load Follow-Up users.");
      const result = await response.json() as { users?: { id: string; name: string; eligible: boolean }[]; current_user_id?: string };
      if (!Array.isArray(result.users)) throw new Error("Invalid Follow-Up user directory.");
      if (active) { setFollowupUsers(result.users); setFollowupCurrentUserId(result.current_user_id ?? null); setFollowupUsersReady(true); }
    }).catch(() => { if (active) { setFollowupUsers([]); setFollowupUsersReady(false); } });
    return () => { active = false; };
  }, [canViewFollowupUsers]);
  const [complianceTypes, setComplianceTypes] = useState<ComplianceType[]>([]);
  const [complianceTypesLoading, setComplianceTypesLoading] = useState(true);
  const [complianceTypesError, setComplianceTypesError] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmingDeactivate, setConfirmingDeactivate] = useState(false);
  const [deactivationMode, setDeactivationMode] = useState<"status" | "edit" | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [brcNameControlManuallyEdited, setBrcNameControlManuallyEdited] = useState(false);
  const [complianceModalOpen, setComplianceModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<ComplianceHistoryRecord | null>(null);
  const [complianceForm, setComplianceForm] = useState({ compliance_type_id: "", registration_number: "", effective_date: "", expiration_date: "" });
  const [complianceError, setComplianceError] = useState<string | null>(null);
  const [followupModalOpen, setFollowupModalOpen] = useState(false);
  const [followupForm, setFollowupForm] = useState({ followup_date: new Date().toISOString().slice(0, 10), followup_method: "Email", related_item: "", compliance_record_id: "", insurance_policy_id: "", subject: "", description: "", notes: "", status: "Open", priority: "Normal", assigned_to: "" });
  const [followupError, setFollowupError] = useState<string | null>(null);
  const [editingFollowup, setEditingFollowup] = useState<ContractorFollowup | null>(null);
  const [followupCapabilities, setFollowupCapabilities] = useState<{ identity: boolean; description: boolean; policy: boolean } | null>(null);
  const followupCapabilityRequest = useRef(0);
  const [followupPolicies, setFollowupPolicies] = useState<MycoiCoveragePolicy[]>([]);
  const [followupPoliciesReady, setFollowupPoliciesReady] = useState(false);
  const [followupPoliciesFor, setFollowupPoliciesFor] = useState<number | null>(null);
  const [followupPolicyError, setFollowupPolicyError] = useState<string | null>(null);
  const canViewFollowupInsurance = profile.system_administrator || Boolean(profile.permissions.find(permission => permission.module === "insurance")?.can_view);
  const followupPolicyAvailable = editingFollowup ? "insurance_policy_id" in editingFollowup : Boolean(followupCapabilities?.policy);
  useEffect(() => {
    if (!followupModalOpen || !followupPolicyAvailable || !canViewFollowupInsurance || !Number.isSafeInteger(contractorId)) return;
    let active = true;
    void getMycoiPolicies([contractorId]).then(result => {
      if (!active) return;
      setFollowupPolicies(result.data ?? []); setFollowupPolicyError(result.error?.message ?? null); setFollowupPoliciesReady(!result.error); setFollowupPoliciesFor(contractorId);
    }).catch(() => { if (active) { setFollowupPolicyError("Unable to load insurance policies."); setFollowupPoliciesReady(false); setFollowupPoliciesFor(contractorId); } });
    return () => { active = false; };
  }, [followupModalOpen, followupPolicyAvailable, canViewFollowupInsurance, contractorId]);
  const [followupNotesId, setFollowupNotesId] = useState<number | null>(null);
  const [followupStatusFilter, setFollowupStatusFilter] = useState<FollowupStatus | null>(null);
  const [availableCompanies, setAvailableCompanies] = useState<Contractor[]>([]);
  const [tieredSubs, setTieredSubs] = useState<TieredSubRecord[]>([]);
  const [tieredParents, setTieredParents] = useState<TieredSubRecord[]>([]);
  const [tieredSubHistory, setTieredSubHistory] = useState<TieredSubRecord[]>([]);
  const [tieredSubsLoading, setTieredSubsLoading] = useState(true);
  const [tieredSubsError, setTieredSubsError] = useState<string | null>(null);
  const [togglingTieredSubId, setTogglingTieredSubId] = useState<number | null>(null);
  const [tieredSubSearch, setTieredSubSearch] = useState("");
  const [openSections, setOpenSections] = useState({ companyHistory: false, companyMergeHistory: false, mycoiHistory: false, projectHistory: false, complianceHistory: false, insuranceHistory: false, followupHistory: false, tieredSubHistory: false, activity: false });
  const [tieredSubsOpenForContractorId, setTieredSubsOpenForContractorId] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>("overview");
  const [complianceScrollRequest, setComplianceScrollRequest] = useState(0);
  const [contactsExpanded, setContactsExpanded] = useState(false);
  const tieredSubsOpen = tieredSubsOpenForContractorId === contractorId;
  const toggleSection = (key: keyof typeof openSections) => setOpenSections((current) => ({ ...current, [key]: !current[key] }));

  useEffect(() => {
    const syncWorkspace = () => {
      const url = new URL(window.location.href);
      const requested = url.searchParams.get("view") ?? url.hash.slice(1);
      const section = workspaceSections.find(([key]) => key === requested)?.[0] ?? "overview";
      setActiveSection(section);
      if (requested === "compliance" || url.hash === "#compliance") setComplianceScrollRequest((current) => current + 1);
    };
    syncWorkspace();
    window.addEventListener("popstate", syncWorkspace);
    window.addEventListener("hashchange", syncWorkspace);
    return () => {
      window.removeEventListener("popstate", syncWorkspace);
      window.removeEventListener("hashchange", syncWorkspace);
    };
  }, [contractorId]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!loading && activeSection === "overview" && (url.hash === "#compliance" || url.searchParams.get("view") === "compliance")) {
      document.getElementById("compliance")?.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [activeSection, loading, complianceScrollRequest]);

  const navigateToSection = (section: WorkspaceSection | "compliance") => {
    const workspace = section === "compliance" ? "overview" : section;
    setActiveSection(workspace);
    const url = new URL(window.location.href);
    url.searchParams.set("view", workspace);
    url.hash = section === "compliance" ? "compliance" : "";
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
    if (section === "compliance") setComplianceScrollRequest((current) => current + 1);
    else window.scrollTo({ top: 0, behavior: "instant" });
  };

  const refreshLegacyEmailReview = useCallback(async (legacyEmail: string | null | undefined) => {
    const email = legacyEmail?.trim();
    if (!email) {
      setLegacyEmailReviewStatus("not-needed");
      setLegacyEmailReviewError(null);
      return;
    }

    setLegacyEmailReviewStatus("checking");
    try {
      const { data: contacts, error: contactsError } = await getContractorContacts(contractorId);
      if (contactsError) {
        setLegacyEmailReviewStatus("check-failed");
        setLegacyEmailReviewError(contactsError.message);
        return;
      }

      const normalizedLegacyEmail = email.toLowerCase();
      const isRepresented = (contacts ?? []).some(
        (contact) => contact.email?.trim().toLowerCase() === normalizedLegacyEmail
      );
      setLegacyEmailReviewStatus(isRepresented ? "represented" : "review-required");
      setLegacyEmailReviewError(null);
    } catch (error) {
      setLegacyEmailReviewStatus("check-failed");
      setLegacyEmailReviewError(error instanceof Error ? error.message : "Contact lookup failed.");
    }
  }, [contractorId]);

  const loadDetails = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    setComplianceTypesLoading(true);
    setComplianceTypesError(null);
    const { data: contractorData, error: contractorError } = await getContractorById(contractorId);
    if (contractorData?.merged_into_contractor_id && !contractorError) {
      setContractor(contractorData);
      setError(null);
      setComplianceTypesLoading(false);
      setLoading(false);
      return;
    }
    const [{ data: assignmentData, error: assignmentsError }, { data: assignmentHistoryData, error: assignmentHistoryError }, { data: recordData, error: recordError }, { data: typeData, error: typesError }, { data: insuranceHistoryData, error: insuranceHistoryLoadError }, { data: followupData, error: followupLoadError }, { data: activityData, error: activityError }, { data: projectData, error: projectsError }, { data: syncedData, error: syncedError }] = await Promise.all([getAssignmentsForContractor(contractorId), getAssignmentHistoryForContractor(contractorId), getComplianceHistoryForContractor(contractorId), getComplianceTypes(), getInsuranceVerificationHistory(contractorId), getFollowupsForContractor(contractorId), getActivityForContractor(contractorId), getProjects(), getSyncedComplianceRecordsForContractor(contractorId)]);
    const loadError = contractorError || assignmentsError || assignmentHistoryError || recordError || insuranceHistoryLoadError || followupLoadError || activityError || projectsError || syncedError;
    setComplianceTypesLoading(false);
    if (typesError) {
      setComplianceTypes([]);
      setComplianceTypesError(typesError.message || "Unable to load compliance types.");
    }
    if (loadError || !contractorData) {
      setError(loadError?.message || "Contractor not found.");
    } else {
      setContractor(contractorData);
      void refreshLegacyEmailReview(contractorData.email);
      setAssignments(assignmentData ?? []);
      setAssignmentHistory(assignmentHistoryData ?? []);
      setProjects(projectData ?? []);
      setRecords(recordData ?? []);
      setSyncedRecords(syncedData ?? []);
      setComplianceTypes(typeData ?? []);
      setInsuranceHistory(insuranceHistoryData ?? []);
      setFollowups(followupData ?? []);
      setActivity(activityData ?? []);
    }
    setLoading(false);
  }, [contractorId, refreshLegacyEmailReview]);

  const loadTieredSubs = useCallback(async () => {
    setTieredSubsLoading(true);
    setTieredSubsError(null);
    const [{ data: availableData, error: availableError }, { data: activeData, error: activeError }, { data: historyData, error: historyError }, { data: parentData, error: parentError }] = await Promise.all([
      getAvailableTieredSubContractors(contractorId),
      getTieredSubsForContractor(contractorId),
      getTieredSubHistoryForContractor(contractorId),
      getTieredParentsForContractor(contractorId),
    ]);
    const tieredSubsLoadError = availableError || activeError || historyError || parentError;
    if (tieredSubsLoadError) {
      setTieredSubsError(tieredSubsLoadError.message || "Unable to load Tiered Subs.");
    } else {
      setAvailableCompanies(availableData ?? []);
      setTieredSubs(activeData ?? []);
      setTieredParents(parentData ?? []);
      setTieredSubHistory(historyData ?? []);
    }
    setTieredSubsLoading(false);
  }, [contractorId]);

  useEffect(() => {
    if (!Number.isFinite(contractorId)) return;
    const timeout = window.setTimeout(() => {
      void loadDetails();
      void loadTieredSubs();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [contractorId, loadDetails, loadTieredSubs]);

  const activeRecords = useMemo(() => records.filter((record) => record.active), [records]);
  const followupSummary = useMemo(() => {
    const counts: Record<FollowupStatus, number> = { Open: 0, "Waiting Response": 0, Resolved: 0, Closed: 0, Cancelled: 0 };
    followups.forEach((followup) => { counts[followup.status] += 1; });
    return counts;
  }, [followups]);
  const lastFollowup = useMemo(() => followups[0] ?? null, [followups]);
  const activeFollowups = useMemo(() => followups.filter((followup) => followup.status === "Open" || followup.status === "Waiting Response"), [followups]);
  const filteredFollowups = useMemo(() => followupStatusFilter ? followups.filter((followup) => followup.status === followupStatusFilter) : followups, [followups, followupStatusFilter]);
  // Sort project lists by project number in ascending numeric order (natural sort, so 24-101 follows 24-015).
  const sortByProjectNumber = <T extends { project_number?: string | null }>(list: T[]): T[] =>
    [...list].sort((left, right) => (left.project_number ?? "").localeCompare(right.project_number ?? "", undefined, { numeric: true, sensitivity: "base" }));
  const activeProjects = useMemo(() => sortByProjectNumber(projects.filter((project) => ["Active", "Pending", "On Hold"].includes(project.status))), [projects]);
  const sortedAssignmentHistory = useMemo(() =>
    [...assignmentHistory].sort((left, right) => (left.projects?.project_number ?? "").localeCompare(right.projects?.project_number ?? "", undefined, { numeric: true, sensitivity: "base" }))
  , [assignmentHistory]);
  const assignedTieredSubIds = useMemo(() => new Set(tieredSubs.map((sub) => sub.tiered_sub_contractor_id)), [tieredSubs]);
  const filteredAvailableCompanies = useMemo(() => {
    const term = tieredSubSearch.trim().toLowerCase();
    if (!term) return availableCompanies;
    return availableCompanies.filter((company) => company.company_name.toLowerCase().includes(term)
      || company.dba_name?.toLowerCase().includes(term));
  }, [availableCompanies, tieredSubSearch]);
  const summary = useMemo(() => ({
    activeProjects: assignments.length,
    activeCompliance: activeRecords.length,
    expiringCompliance: activeRecords.filter((record) => ["90 Day", "60 Day", "30 Day"].includes(record.calculated_status)).length,
    expiredCompliance: activeRecords.filter((record) => record.calculated_status === "Expired").length,
  }), [activeRecords, assignments.length]);
  const openEdit = () => { if (!contractor) return; setForm({ company_name: contractor.company_name, dba_name: contractor.dba_name ?? "", trade: contractor.trade ?? "", material_vendor_only: contractor.material_vendor_only ?? false, phone: contractor.phone ?? "", address_1: contractor.address_1 ?? "", address_2: contractor.address_2 ?? "", city: contractor.city ?? "", state: contractor.state ?? "", zip_code: contractor.zip_code ?? "", county: contractor.county ?? "", nj_pwc_number: contractor.nj_pwc_number ?? "", nj_brc_number: contractor.nj_brc_number ?? "", federal_tax_id: contractor.federal_tax_id ?? "", ny_pwc_number: contractor.ny_pwc_number ?? "", ny_brc_number: contractor.ny_brc_number ?? "", sage_erp_id: contractor.sage_erp_id ?? "", brc_name_control: contractor.brc_name_control ?? getBrcNameControl(contractor.company_name), notes: contractor.notes ?? "", active: contractor.active }); setBrcNameControlManuallyEdited(contractor.brc_name_control_is_manual ?? false); setFormError(null); setSuccess(null); setEditing(true); };
  const handleCompanyNameChange = (companyName: string) => { setForm((current) => ({ ...current, company_name: companyName, brc_name_control: brcNameControlManuallyEdited ? current.brc_name_control : getBrcNameControl(companyName) })); };
  const handleBrcNameControlChange = (value: string) => { setBrcNameControlManuallyEdited(true); setForm((current) => ({ ...current, brc_name_control: value.toUpperCase().slice(0, 4) })); };
  const [njPwcSearching, setNjPwcSearching] = useState(false);
  const [njPwcRequestId, setNjPwcRequestId] = useState<number | null>(null);
  const [njPwcAdditionalRequestIds, setNjPwcAdditionalRequestIds] = useState<number[]>([]);
  const [njPwcSelectedRequestId, setNjPwcSelectedRequestId] = useState<number | null>(null);
  const [njPwcPollVersion, setNjPwcPollVersion] = useState(0);
  const [njPwcCandidates, setNjPwcCandidates] = useState<NjPwcCandidate[]>([]);
  const [njPwcResultsOpen, setNjPwcResultsOpen] = useState(false);
  const [njPwcSelected, setNjPwcSelected] = useState<NjPwcCandidate | null>(null);
  const [njPwcImportOpen, setNjPwcImportOpen] = useState(false);
  const [njPwcMessage, setNjPwcMessage] = useState<string | null>(null);
  const [njPwcNoMatch, setNjPwcNoMatch] = useState(false);
  const [njPwcTrackingError, setNjPwcTrackingError] = useState<string | null>(null);
  const [njPwcImportChoices, setNjPwcImportChoices] = useState({ companyName: false, pwcNumber: false, address: false, city: false, state: false, zip: false, county: false, syncedRecord: true });

  // Search both legal and DBA names while preserving each request's provenance.
  const handleNjPwcSearch = async (startNew = false) => {
    if (!contractor) return;
    if (!startNew && (njPwcRequestId !== null || njPwcAdditionalRequestIds.length > 0)) {
      setNjPwcSearching(true);
      setNjPwcPollVersion((version) => version + 1);
      return;
    }
    setNjPwcMessage(null);
    setNjPwcNoMatch(false);
    setNjPwcCandidates([]);
    setNjPwcSelectedRequestId(null);
    setNjPwcSelected(null);
    setNjPwcSearching(true);
    const searchNames = getNjPwcSearchNames(contractor.company_name, contractor.dba_name);
    try {
      const requestIds: number[] = [];
      for (const companyName of searchNames) {
        const latestResponse = await adminFetch(`/api/contractors/nj-pwc-search/latest?company_name=${encodeURIComponent(companyName)}`);
        const latest = latestResponse.ok ? await latestResponse.json() as { found?: boolean; search_request_id?: number } : null;
        if (latest?.found && latest.search_request_id) {
          requestIds.push(latest.search_request_id);
          continue;
        }
        const response = await adminFetch("/api/contractors/nj-pwc-search", {
          method: "POST",
          body: JSON.stringify({ company_name: companyName, zip_code: contractor.zip_code || undefined,
            city: contractor.city || undefined, state: contractor.state || undefined }),
        });
        const result = await response.json() as { search_request_id?: number; error?: string };
        if (!response.ok || !result.search_request_id) throw new Error(result.error ?? `Unable to search ${companyName} in NJ PWC.`);
        requestIds.push(result.search_request_id);
      }
      const workerWarning = await checkNjPwcWorker();
      setNjPwcRequestId(requestIds[0] ?? null);
      setNjPwcAdditionalRequestIds(requestIds.slice(1));
      setNjPwcMessage(workerWarning ?? `NJ PWC search queued for ${searchNames.length > 1 ? "the legal name and DBA" : "the legal name"}. Waiting for registry results.`);
    } catch (reason) {
      setNjPwcSearching(false);
      setNjPwcMessage(reason instanceof Error ? reason.message : "Unable to start NJ PWC search.");
    }
  };

  // Abandon the current pending request and start a fresh search (confirmed).
  const handleNjPwcStartNew = async () => {
    const confirmed = window.confirm("Start a new NJ PWC search? This abandons the existing pending request.");
    if (!confirmed) return;
    setNjPwcRequestId(null);
    setNjPwcAdditionalRequestIds([]);
    setNjPwcSearching(false);
    await handleNjPwcSearch(true);
  };

  // Poll the search request until the worker posts results back.
  useEffect(() => {
    const requestIds = [...new Set([njPwcRequestId, ...njPwcAdditionalRequestIds]
      .filter((id): id is number => id !== null))];
    if (!requestIds.length) return;
    let cancelled = false;
    let attempts = 0;
    const poll = async () => {
      attempts += 1;
      try {
        const results = await Promise.all(requestIds.map(async (requestId) => {
          const response = await adminFetch(`/api/contractors/nj-pwc-search/${requestId}`);
          const result = await response.json() as { status?: string; candidates?: NjPwcCandidate[]; searched_company_name?: string; error_message?: string | null };
          if (!response.ok) throw new Error("Unable to read NJ PWC search status.");
          return { ...result, requestId };
        }));
        if (cancelled) return;
        if (results.some((result) => ["pending", "claimed", "processing"].includes(result.status ?? ""))) {
          if (attempts < 60) { window.setTimeout(poll, 3000); return; }
          setNjPwcSearching(false);
          setNjPwcMessage("The NJ PWC search is still pending. The RPA worker may not be running. Use Check NJ PWC Search Status to poll again.");
          return;
        }
        const candidates = attachNjPwcSearchProvenance(results);
        setNjPwcSearching(false);
        if (candidates.length > 0) {
          setNjPwcCandidates(candidates);
          setNjPwcResultsOpen(true);
          const failures = results.filter((result) => !["completed", "no_match"].includes(result.status ?? ""));
          setNjPwcMessage(failures.map((result) => result.error_message).filter(Boolean).join(" ") || null);
        } else if (results.every((result) => ["no_match", "completed"].includes(result.status ?? ""))) {
          setNjPwcNoMatch(true);
          setNjPwcMessage(null);
        } else {
          setNjPwcMessage(results.map((result) => result.error_message).filter(Boolean).join(" ") || "NJ PWC search did not complete.");
        }
      } catch (reason) {
        if (cancelled) return;
        setNjPwcSearching(false);
        setNjPwcMessage(reason instanceof Error ? reason.message : "Unable to read NJ PWC search status.");
      }
    };
    void poll();
    return () => { cancelled = true; };
  }, [njPwcRequestId, njPwcAdditionalRequestIds, njPwcPollVersion]);

  // Candidate selected: build import choices (never auto-rename an existing
  // contractor; companyName opt-in only) and open the import comparison modal.
  const handleNjPwcSelect = (candidate: NjPwcCandidate) => {
    setNjPwcSelected(candidate);
    setNjPwcSelectedRequestId(candidate.search_request_id ?? njPwcRequestId);
    setNjPwcResultsOpen(false);
    setNjPwcImportChoices({
      companyName: false,
      pwcNumber: !contractor?.nj_pwc_number,
      address: !contractor?.address_1,
      city: !contractor?.city,
      state: !contractor?.state,
      zip: !contractor?.zip_code,
      county: !contractor?.county,
      syncedRecord: true,
    });
    setNjPwcImportOpen(true);
  };

  // Apply the chosen registry values to the edit form, save the existing
  // contractor, then create the synced record + review queue entry.
  const handleNjPwcImport = async () => {
    if (!njPwcSelected || !contractor) return;
    setNjPwcImportOpen(false);
    const updates: Record<string, string | null> = {};
    if (njPwcImportChoices.companyName && njPwcSelected.business_name) updates.company_name = njPwcSelected.business_name;
    if (njPwcImportChoices.pwcNumber && njPwcSelected.certificate_number) updates.nj_pwc_number = njPwcSelected.certificate_number;
    if (njPwcImportChoices.address && njPwcSelected.address) updates.address_1 = njPwcSelected.address;
    if (njPwcImportChoices.city && njPwcSelected.city) updates.city = njPwcSelected.city;
    if (njPwcImportChoices.state && njPwcSelected.state) updates.state = njPwcSelected.state;
    if (njPwcImportChoices.zip && njPwcSelected.zip_code) updates.zip_code = njPwcSelected.zip_code;
    if (njPwcImportChoices.county && njPwcSelected.county) updates.county = njPwcSelected.county;

    if (Object.keys(updates).length > 0) {
      const { error: updateError } = await updateContractor(contractorId, updates);
      if (updateError) { setNjPwcTrackingError(`Contractor update failed: ${updateError.message}`); return; }
    }

    // Create the synced compliance record + review queue entry for THIS contractor.
    try {
      const response = await adminFetch("/api/contractors/nj-pwc-import", {
        method: "POST",
        body: JSON.stringify({ contractor_id: contractorId, candidate: njPwcSelected, create_synced_record: njPwcImportChoices.syncedRecord, search_request_id: njPwcSelectedRequestId, import_choices: njPwcImportChoices }),
      });
      const body = await response.json() as { ok?: boolean; message?: string; error?: string };
      if (!response.ok) throw new Error(body.error ?? "NJ PWC tracking failed.");
      setNjPwcTrackingError(null);
      setNjPwcMessage(`NJ PWC information imported. ${body.message ?? ""}`.trim());
      await loadDetails();
    } catch (reason) {
      setNjPwcTrackingError(`Contractor updated, but NJ PWC tracking could not be created. ${reason instanceof Error ? reason.message : "NJ PWC tracking failed."}`);
    }
  };

  const saveEdit = async (event?: React.FormEvent, confirmedDeactivation = false) => {
    event?.preventDefault();
    if (!form.company_name.trim()) { setFormError("Company Name is required."); return; }
    if (contractor?.active && !form.active && !confirmedDeactivation) { setDeactivationMode("edit"); return; }
    setSaving(true);
    try {
      const { error: updateError } = await updateContractor(contractorId, {
        company_name: form.company_name.trim(), dba_name: form.dba_name.trim() || null, trade: form.trade.trim() || null,
        material_vendor_only: form.material_vendor_only, phone: form.phone.trim() || null,
        address_1: form.address_1.trim() || null, address_2: form.address_2.trim() || null, city: form.city.trim() || null,
        state: form.state.trim() || null, zip_code: form.zip_code.trim() || null, county: form.county.trim() || null,
        nj_pwc_number: form.nj_pwc_number.trim() || null, nj_brc_number: form.nj_brc_number.trim() || null,
        federal_tax_id: form.federal_tax_id.trim() || null, ny_pwc_number: form.ny_pwc_number.trim() || null,
        ny_brc_number: form.ny_brc_number.trim() || null, sage_erp_id: form.sage_erp_id.trim() || null,
        brc_name_control: form.brc_name_control.trim(), brc_name_control_is_manual: brcNameControlManuallyEdited,
        notes: form.notes.trim() || null, active: form.active,
      });
      if (updateError) {
        setFormError(updateError.message);
        if (confirmedDeactivation) throw new Error(updateError.message);
        return;
      }
      await loadDetails(true);
      setEditing(false);
      setSuccess("Contractor updated successfully.");
    } finally { setSaving(false); }
  };
  const deactivate = async () => {
    setSaving(true);
    try {
      const { error: updateError } = await updateContractor(contractorId, { active: false });
      if (updateError) throw new Error(updateError.message || "Unable to deactivate contractor.");
      const { error: auditError } = await logContractorStatusChange(contractorId, contractor?.company_name ?? "Contractor", "Active", "Inactive");
      await loadDetails(true);
      setSuccess(auditError
        ? `Contractor deactivated, but the status-change activity could not be recorded: ${auditError.message}`
        : "Contractor deactivated successfully. All history and records preserved.");
    } finally { setSaving(false); }
  };
  const activate = async () => { setSaving(true); const { error: updateError } = await updateContractor(contractorId, { active: true }); if (updateError) { setError(updateError.message); setSaving(false); return; } await logContractorStatusChange(contractorId, contractor?.company_name ?? "Contractor", "Inactive", "Active"); await loadDetails(); setConfirmingDeactivate(false); setSaving(false); setSuccess("Contractor activated successfully. All history and records preserved."); };
  const openComplianceCreate = () => { setEditingRecord(null); setComplianceForm({ compliance_type_id: "", registration_number: "", effective_date: "", expiration_date: "" }); setComplianceError(null); setComplianceModalOpen(true); };
  const refreshProjectAssignments = async () => {
    const [current, history, controls] = await Promise.all([
      getAssignmentsForContractor(contractorId), getAssignmentHistoryForContractor(contractorId), getAssignmentSourceControls(contractorId),
    ]);
    if (current.error || history.error || controls.error || !controls.data) {
      throw new Error(`Unable to refresh assignment sources. ${current.error?.message || history.error?.message || controls.error?.message || "Reload and try again."}`);
    }
    setAssignments(current.data ?? []);
    setAssignmentHistory(history.data ?? []);
    return { assignments: current.data ?? [], controls: controls.data };
  };
  const saveProjectAssignments = async (changes: AssignmentProjectChange[], confirmLast: boolean) => {
    const { error: saveError } = await saveAssignmentSourceControls(contractorId, changes, confirmLast);
    if (saveError) throw new Error(saveError.message);
  };
  const toggleTieredSub = async (company: Contractor) => {
    setTieredSubsError(null);
    setTogglingTieredSubId(company.id);
    const existingActive = tieredSubs.find((sub) => sub.tiered_sub_contractor_id === company.id);
    const { error: toggleError } = existingActive
      ? await deactivateTieredSub(existingActive.id)
      : await assignTieredSub(contractorId, company.id);

    if (toggleError) {
      setTieredSubsError(toggleError.message);
      setTogglingTieredSubId(null);
      return;
    }

    await loadTieredSubs();
    setTogglingTieredSubId(null);
    setSuccess(existingActive ? "Tiered Sub moved to history successfully." : "Tiered Sub assigned successfully.");
  };
  const openComplianceEdit = (record: ComplianceHistoryRecord) => { setEditingRecord(record); setComplianceForm({ compliance_type_id: String(record.compliance_type_id), registration_number: record.registration_number ?? "", effective_date: record.effective_date ?? "", expiration_date: record.expiration_date ?? "" }); setComplianceError(null); setComplianceModalOpen(true); };
  const saveCompliance = async (event: React.FormEvent) => { event.preventDefault(); if (!complianceForm.compliance_type_id) { setComplianceError("Compliance Type is required."); return; } setSaving(true); setComplianceError(null); const payload = { compliance_type_id: Number(complianceForm.compliance_type_id), registration_number: complianceForm.registration_number.trim() || null, effective_date: complianceForm.effective_date || null, expiration_date: complianceForm.expiration_date || null, verified_date: null, verified_by: null, verification_source: null, is_current: true, active: true, notes: null }; const result = editingRecord ? await updateComplianceRecord(editingRecord.id, payload) : await createComplianceRecord({ contractor_id: contractorId, ...payload }); if (result.error) { setComplianceError(result.error.message); setSaving(false); return; } await loadDetails(); setComplianceModalOpen(false); setSaving(false); setSuccess(editingRecord ? "Compliance record updated successfully." : "Compliance record added successfully."); };
  const archiveCompliance = async (recordId: number) => { setSaving(true); const { error: archiveError } = await archiveComplianceRecord(recordId); if (archiveError) { setError(archiveError.message); setSaving(false); return; } await loadDetails(); setSaving(false); setSuccess("Compliance record archived successfully."); };
  const saveFollowup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (editingFollowup ? !canEditFollowup : !canAddFollowup) { setFollowupError("You do not have permission to save this Follow-Up."); return; }
    if (!followupForm.subject.trim()) {
      setFollowupError("Subject is required.");
      return;
    }
    setSaving(true);
    setFollowupError(null);
    let relationship: ReturnType<typeof followupRelationshipPayload>;
    try {
      relationship = followupRelationshipPayload(followupForm.related_item, followupForm.compliance_record_id);
    } catch (error) {
      setFollowupError(error instanceof Error ? error.message : "Invalid related item.");
      setSaving(false);
      return;
    }
    const hasDescription = editingFollowup ? "description" in editingFollowup : followupCapabilities?.description;
    const hasIdentity = editingFollowup ? "priority" in editingFollowup : followupCapabilities?.identity;
    const defaultAssignedTo = followupUsers.find(user => user.id === followupCurrentUserId && user.eligible)?.id ?? null;
    const payload = { ...relationship, ...(followupPolicyAvailable ? { insurance_policy_id: followupForm.insurance_policy_id ? Number(followupForm.insurance_policy_id) : null } : {}), ...(hasDescription ? { description: followupForm.description.trim() || null } : {}), ...(hasIdentity ? { priority: followupForm.priority as NonNullable<ContractorFollowup["priority"]>, assigned_to: followupForm.assigned_to || defaultAssignedTo } : {}), followup_date: followupForm.followup_date, followup_method: followupForm.followup_method as ContractorFollowup["followup_method"], subject: followupForm.subject.trim(), notes: followupForm.notes.trim() || null, status: followupForm.status as ContractorFollowup["status"] };
    const { data: savedFollowups, error: saveError } = editingFollowup
      ? await updateFollowup(editingFollowup.id, payload)
      : await createFollowup({ contractor_id: contractorId, ...payload });
    if (saveError) {
      setFollowupError(saveError.message);
      setSaving(false);
      return;
    }
    const savedFollowup = savedFollowups?.[0] ? { ...savedFollowups[0], email_origin: editingFollowup?.email_origin }
      : editingFollowup ? { ...editingFollowup, ...payload } : null;
    if (savedFollowup) {
      setFollowups((current) => [savedFollowup, ...current.filter((followup) => followup.id !== savedFollowup.id)]
        .sort((left, right) => right.followup_date.localeCompare(left.followup_date) || right.created_at.localeCompare(left.created_at)));
    }
    setFollowupForm({ followup_date: new Date().toISOString().slice(0, 10), followup_method: "Email", related_item: "", compliance_record_id: "", insurance_policy_id: "", subject: "", description: "", notes: "", status: "Open", priority: "Normal", assigned_to: followupUsers.find(user => user.id === followupCurrentUserId && user.eligible)?.id ?? "" });
    setEditingFollowup(null);
    setFollowupModalOpen(false);
    setSuccess(editingFollowup ? "Follow-up updated successfully." : "Follow-up added successfully.");
    await loadDetails(true);
    setSaving(false);
  };
  const openFollowupEdit = (followup: ContractorFollowup) => { followupCapabilityRequest.current++; setEditingFollowup(followup); setFollowupForm({ followup_date: followup.followup_date, followup_method: followup.followup_method, related_item: getFollowupRelatedValue(followup, records), compliance_record_id: followup.compliance_record_id ? String(followup.compliance_record_id) : "", insurance_policy_id: followup.insurance_policy_id ? String(followup.insurance_policy_id) : "", subject: followup.subject, description: followup.description ?? "", notes: followup.notes ?? "", status: followup.status, priority: followup.priority ?? "Normal", assigned_to: followup.assigned_to ?? "" }); setFollowupError(null); setFollowupModalOpen(true); };
  const changeFollowupRelatedItem = (value: string) => {
    if (value === followupForm.related_item) return;
    if ((followupForm.compliance_record_id || followupForm.insurance_policy_id) && !window.confirm("Changing Related Item will clear the selected specific record. Continue?")) return;
    setFollowupForm((current) => ({ ...current, related_item: value, compliance_record_id: "", insurance_policy_id: "" }));
  };
  const matchingFollowupRecords = records.filter((record) => followupForm.related_item === `compliance:${record.compliance_type_id}`);
  const activeFollowupRecords = matchingFollowupRecords.filter((record) => record.active && record.is_current);
  const historicalFollowupRecords = matchingFollowupRecords.filter((record) => !record.active || !record.is_current);
  const matchingFollowupPolicies = followupPolicies.filter(policy => policy.contractor_id === contractorId
    && policy.policy_line.trim().toLowerCase().replace(/\s+/g, " ") === (followupForm.related_item === "insurance:general_liability" ? "general liability" : "workers compensation"));
  const followupRelatedFields = <div className="space-y-4">
    <div>
      <label htmlFor="followup_related_item" className="mb-1 block text-sm font-medium text-slate-700">Related Item</label>
      <select id="followup_related_item" value={followupForm.related_item} onChange={(event) => changeFollowupRelatedItem(event.target.value)} disabled={complianceTypesLoading} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
        <option value="">None / General Follow-Up</option>
        {followupForm.related_item.startsWith("legacy:") || (followupForm.related_item.startsWith("compliance:") && !complianceTypes.some((type) => followupForm.related_item === `compliance:${type.id}`)) ? <option value={followupForm.related_item}>{editingFollowup ? getFollowupRelatedLabel(editingFollowup, records, complianceTypes) : "Previously linked compliance item"} (Historical / unavailable)</option> : null}
        {complianceTypes.length > 0 ? <optgroup label="Compliance">
          {complianceTypes.filter((type) => type.active).map((type) => <option key={type.id} value={`compliance:${type.id}`}>{type.compliance_name}</option>)}
        </optgroup> : null}
        <optgroup label="Insurance">{insuranceRelatedItems.map((item) => <option key={item.key} value={`insurance:${item.key}`}>{item.label}</option>)}</optgroup>
      </select>
      {complianceTypesError ? <p role="alert" className="mt-1 text-xs text-red-600">Unable to load compliance types: {complianceTypesError}. Existing relationships are preserved.</p> : null}
    </div>
    {followupForm.related_item.startsWith("compliance:") || followupForm.related_item.startsWith("legacy:") ? <div>
      <label htmlFor="related_compliance_record" className="mb-1 block text-sm font-medium text-slate-700">Specific Compliance Record (Optional)</label>
      <select id="related_compliance_record" value={followupForm.compliance_record_id} onChange={(event) => setFollowupForm((current) => ({ ...current, compliance_record_id: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
        <option value="">No specific record</option>
        {followupForm.compliance_record_id && !matchingFollowupRecords.some((record) => String(record.id) === followupForm.compliance_record_id) ? <option value={followupForm.compliance_record_id}>Previously linked compliance record #{followupForm.compliance_record_id} (unavailable)</option> : null}
        {activeFollowupRecords.length > 0 ? <optgroup label="Active Compliance Records">{activeFollowupRecords.map((record) => <option key={record.id} value={record.id}>{followupRecordLabel(record)}</option>)}</optgroup> : null}
        {historicalFollowupRecords.length > 0 ? <optgroup label="Historical Compliance Records">{historicalFollowupRecords.map((record) => <option key={record.id} value={record.id}>{followupRecordLabel(record)}</option>)}</optgroup> : null}
      </select>
      {matchingFollowupRecords.length === 0 ? <p className="mt-1 text-xs text-slate-500">No matching saved compliance records. You can save a follow-up for this type without a specific record.</p> : null}
    </div> : null}
    {followupPolicyAvailable && ["insurance:general_liability", "insurance:workers_compensation"].includes(followupForm.related_item) ? <div>
      <label htmlFor="followup_insurance_policy" className="mb-1 block text-sm font-medium text-slate-700">Specific Insurance Policy (Optional)</label>
      <select id="followup_insurance_policy" value={followupForm.insurance_policy_id} disabled={!canViewFollowupInsurance || !followupPoliciesReady || followupPoliciesFor !== contractorId} onChange={event => setFollowupForm(current => ({ ...current, insurance_policy_id: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"><option value="">No specific policy</option>
        {followupForm.insurance_policy_id && !matchingFollowupPolicies.some(policy => String(policy.id) === followupForm.insurance_policy_id) ? <option value={followupForm.insurance_policy_id}>Previously linked insurance policy #{followupForm.insurance_policy_id} (unavailable)</option> : null}
        {matchingFollowupPolicies.map(policy => <option key={policy.id} value={policy.id}>Policy #{policy.id}{policy.expiration_date ? ` - Expires ${policy.expiration_date}` : ""}</option>)}
      </select>
      {followupPolicyError ? <p role="alert" className="mt-1 text-xs text-red-600">{followupPolicyError}</p> : null}
    </div> : null}
  </div>;
  const handleFollowupStatusClick = (status: FollowupStatus) => {
    setFollowupStatusFilter(status);
    navigateToSection("follow-up-history");
  };

  if (!Number.isFinite(contractorId)) return <main className={styles.page}><div className={styles.content}><p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">Invalid contractor ID.</p></div></main>;
  if (loading) return <main className={styles.page}><div className={`${styles.content} text-sm text-slate-500`} role="status">Loading contractor...</div></main>;
  if (error || !contractor) return <main className={styles.page}><div className={styles.content}><div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error || "Contractor not found."}</div></div></main>;
  const banner = overallStatus(records);
  if (contractor.merged_into_contractor_id) return <main className={styles.page}><div className={`${styles.content} space-y-4`}>
    <header><Link href="/contractors" className={styles.backLink}>‹ Back to Contractors</Link><h1 className={styles.title}>{contractor.company_name}</h1></header>
    <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4"><h2 className="font-semibold">Archived merged Company Card — read-only</h2><p className="mt-2 text-sm">This original identity is preserved for history. Editing, activation, assignments, compliance changes, contacts and follow-up actions are unavailable here. Continue on <Link href={`/contractors/${contractor.merged_into_contractor_id}`} className="font-semibold text-blue-700 underline">successor Company Card #{contractor.merged_into_contractor_id}</Link>.</p></div>
   <CollapsibleSection title="Company History" isOpen={openSections.companyHistory} onToggle={() => toggleSection("companyHistory")}><div className="space-y-4 p-4">
     <CollapsibleSection title="Company Merge History" isOpen={openSections.companyMergeHistory} onToggle={() => toggleSection("companyMergeHistory")}><CompanyMergeHistory key={contractor.id} contractorId={contractor.id} /></CollapsibleSection>
   </div></CollapsibleSection>
  </div></main>;
  const followupModal = followupModalOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"><div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
    <h2 className="text-xl font-semibold">{editingFollowup ? "Edit Follow-Up" : "Add Follow-Up"}</h2>
    <form onSubmit={saveFollowup} className="mt-5 space-y-4">
      {editingFollowup ? <FollowupEmailSent origin={editingFollowup.email_origin} label /> : null}
      <fieldset disabled={editingFollowup ? !canEditFollowup : !canAddFollowup} className="space-y-4">
      <div><label htmlFor="followup_date" className="mb-1 block text-sm font-medium text-slate-700">Follow-Up Date</label><input id="followup_date" type="date" value={followupForm.followup_date} onChange={(event) => setFollowupForm((current) => ({ ...current, followup_date: event.target.value }))} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="followup_method" className="mb-1 block text-sm font-medium text-slate-700">Method</label><select id="followup_method" value={followupForm.followup_method} onChange={(event) => setFollowupForm((current) => ({ ...current, followup_method: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">{followupMethods.map((method) => <option key={method} value={method}>{method}</option>)}</select></div>
        <div><label htmlFor="followup_status" className="mb-1 block text-sm font-medium text-slate-700">Status</label><select id="followup_status" value={followupForm.status} onChange={(event) => setFollowupForm((current) => ({ ...current, status: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">{followupStatuses.filter(status => status !== "Cancelled" || (editingFollowup ? "description" in editingFollowup : followupCapabilities?.description)).map((status) => <option key={status} value={status}>{status}</option>)}</select></div>
      </div>
      {followupRelatedFields}
      <div><label htmlFor="followup_subject" className="mb-1 block text-sm font-medium text-slate-700">Subject</label><input id="followup_subject" value={followupForm.subject} onChange={(event) => setFollowupForm((current) => ({ ...current, subject: event.target.value }))} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></div>
      {(editingFollowup ? "description" in editingFollowup : followupCapabilities?.description) ? <div><label htmlFor="followup_description" className="mb-1 block text-sm font-medium text-slate-700">Description</label><textarea id="followup_description" rows={3} value={followupForm.description} onChange={(event) => setFollowupForm((current) => ({ ...current, description: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></div> : null}
      {(editingFollowup ? "priority" in editingFollowup : followupCapabilities?.identity) ? <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm">Priority<select aria-label="Priority" value={followupForm.priority} onChange={event => setFollowupForm(current => ({ ...current, priority: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">{["Low", "Normal", "High", "Urgent"].map(priority => <option key={priority}>{priority}</option>)}</select></label><label className="block text-sm">Assigned To<select aria-label="Assigned To" disabled={!followupUsersReady} value={followupForm.assigned_to} onChange={event => setFollowupForm(current => ({ ...current, assigned_to: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"><option value="">Unassigned</option>{followupForm.assigned_to && !followupUsers.some(user => user.id === followupForm.assigned_to && user.eligible) ? <option value={followupForm.assigned_to}>Previously assigned user (unavailable)</option> : null}{followupUsers.filter(user => user.eligible).map(user => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label></div> : null}
      <div><label htmlFor="followup_notes" className="mb-1 block text-sm font-medium text-slate-700">Notes</label><textarea id="followup_notes" rows={4} value={followupForm.notes} onChange={(event) => setFollowupForm((current) => ({ ...current, notes: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></div>
      </fieldset>
      {followupError ? <p role="alert" className="text-sm text-red-600">{followupError}</p> : null}
      <div className="flex justify-end gap-3"><button type="button" onClick={() => { followupCapabilityRequest.current++; setFollowupModalOpen(false); setEditingFollowup(null); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button>{(editingFollowup ? canEditFollowup : canAddFollowup) ? <button type="submit" disabled={saving || complianceTypesLoading || (!editingFollowup && !followupCapabilities)} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white">{saving ? "Saving..." : editingFollowup ? "Save Changes" : "Save Follow-Up"}</button> : null}</div>
    </form>
  </div></div> : null;
  const complianceTypeField = complianceTypesLoading ? <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-500">Loading compliance types...</p> : complianceTypesError ? <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{complianceTypesError}</p> : complianceTypes.length === 0 ? <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-700">No active compliance types available.</p> : <select aria-label="Compliance Type" value={complianceForm.compliance_type_id} onChange={(event) => setComplianceForm((current) => ({ ...current, compliance_type_id: event.target.value }))} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"><option value="">Select compliance type</option>{complianceTypes.map((type) => <option key={type.id} value={type.id}>{type.compliance_name}</option>)}</select>;
  const complianceModal = complianceModalOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"><div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl"><h2 className="text-xl font-semibold">{editingRecord ? "Edit Compliance Record" : "Add Compliance Record"}</h2><form onSubmit={saveCompliance} className="mt-5 space-y-4">{complianceTypeField}<input aria-label="Registration Number" placeholder="Registration Number" value={complianceForm.registration_number} onChange={(event) => setComplianceForm((current) => ({ ...current, registration_number: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><div className="grid gap-4 sm:grid-cols-2"><input aria-label="Effective Date" type="date" value={complianceForm.effective_date} onChange={(event) => setComplianceForm((current) => ({ ...current, effective_date: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /><input aria-label="Expiration Date" type="date" value={complianceForm.expiration_date} onChange={(event) => setComplianceForm((current) => ({ ...current, expiration_date: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></div>{complianceError ? <p className="text-sm text-red-600">{complianceError}</p> : null}<div className="flex justify-end gap-3"><button type="button" onClick={() => setComplianceModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button><button type="submit" disabled={saving || complianceTypesLoading || Boolean(complianceTypesError) || complianceTypes.length === 0} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white">{saving ? "Saving..." : editingRecord ? "Save Changes" : "Add Record"}</button></div></form></div></div> : null;
  const bannerStyle = banner === "Compliant" ? "bg-emerald-100 text-emerald-700" : banner === "Expiring Soon" ? "bg-amber-100 text-amber-700" : banner === "Expired" ? "bg-[#7f1d1d] text-white" : banner === "Non-Compliant" ? "bg-red-100 text-red-700" : "bg-sky-100 text-sky-700";

  const followupAction = () => {
    if (!canAddFollowup) return;
    const request = ++followupCapabilityRequest.current;
    setFollowupCapabilities(null);
    void getFollowupCapabilities().then(result => {
      if (request !== followupCapabilityRequest.current) return;
      if (result.error || !result.data) setFollowupError(result.error?.message ?? "Unable to verify Follow-Up fields.");
      else setFollowupCapabilities(result.data);
    }).catch(() => { if (request === followupCapabilityRequest.current) setFollowupError("Unable to verify Follow-Up fields."); });
    setFollowupError(null);
    setEditingFollowup(null);
    setFollowupForm({ followup_date: new Date().toISOString().slice(0, 10), followup_method: "Email", related_item: "", compliance_record_id: "", insurance_policy_id: "", subject: "", description: "", notes: "", status: "Open", priority: "Normal", assigned_to: followupUsers.find(user => user.id === followupCurrentUserId && user.eligible)?.id ?? "" });
    setFollowupModalOpen(true);
  };
  return <main className={styles.page}><div className={styles.content}>
    <header className={styles.header}>
      <div>
        <Link href="/contractors" className={styles.backLink}><span aria-hidden="true">‹</span> Back to Contractors</Link>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{contractor.company_name}</h1>
          <span className={`${styles.statusBadge} ${bannerStyle}`}>{banner}</span>
          <span className={styles.badge}>{contractor.active ? "Active" : "Inactive"}</span>
        </div>
        <p className={styles.subtitle}>Contractor operations center</p>
      </div>
    </header>
    {success ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">{success}</div> : null}
    <section className={styles.summary} aria-label="Contractor operational summary">
      {[
        { label: "Active Projects", value: summary.activeProjects, href: "#projects", icon: "Company Merge", tone: "blue", link: "View projects" },
        { label: "Active Compliance Records", value: summary.activeCompliance, href: "#compliance", icon: "Compliance", tone: "green", link: "View compliance" },
        { label: "Expiring Compliance Records", value: summary.expiringCompliance, href: "#compliance", icon: "clock", tone: "orange", link: "View expiring" },
        { label: "Expired Compliance Records", value: summary.expiredCompliance, href: "#compliance", icon: "warning", tone: "red", link: "View expired" },
      ].map((card) => <a key={card.label} className={styles.summaryCard} href={card.href === "#projects" ? "?view=projects" : "?view=overview#compliance"} onClick={(event) => { event.preventDefault(); navigateToSection(card.href === "#projects" ? "projects" : "compliance"); }}>
        <span className={`${styles.summaryIcon} ${styles[card.tone]}`}>
          {card.icon === "clock" ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 6v6l4 2" /></svg>
            : card.icon === "warning" ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3 10 18H2zM12 9v5M12 17h.01" /></svg>
            : <Style3Icon name={card.icon} />}
        </span>
        <span className={styles.summaryText}><span className={styles.summaryLabel}>{card.label}</span><strong className={`${styles.summaryValue} ${styles[card.tone]}`}>{card.value}</strong><span className={styles.summaryLink}>{card.link} →</span></span>
      </a>)}
    </section>
    <div className={styles.workspace}>
      <div className={styles.primaryColumn}>
      <nav className={styles.sectionNavigation} aria-label="Contractor detail sections" role="tablist">
      {workspaceSections.map(([id, label], index) => <button key={id} type="button" role="tab" id={`tab-${id}`} aria-controls={`view-${id}`} onClick={() => navigateToSection(id)}
        aria-selected={activeSection === id} tabIndex={activeSection === id ? 0 : -1}
        onKeyDown={(event) => {
          const next = event.key === "ArrowRight" ? (index + 1) % workspaceSections.length : event.key === "ArrowLeft" ? (index + workspaceSections.length - 1) % workspaceSections.length : event.key === "Home" ? 0 : event.key === "End" ? workspaceSections.length - 1 : null;
          if (next === null) return;
          event.preventDefault();
          const section = workspaceSections[next][0];
          navigateToSection(section);
          document.getElementById(`tab-${section}`)?.focus();
        }}
        className={`${styles.sectionTab} ${activeSection === id ? styles.sectionTabActive : ""}`}>{label}</button>)}
    </nav>
    <div id="view-overview" role="tabpanel" aria-labelledby="tab-overview" hidden={activeSection !== "overview"} className={styles.workspaceView}>
    <section id="overview" className={`${styles.panel} ${styles.sectionAnchor} rounded-xl border p-4 shadow-sm sm:p-5`}>
      <div className={styles.panelHeading}><div className={styles.headingWithIcon}><span className={styles.headingIcon}><Style3Icon name="Company Merge" /></span><h2>Company Information</h2></div><button type="button" onClick={openEdit} className={styles.outlineButton}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m15 4 5 5-10 10-6 1 1-6zM13 6l5 5M3 22h19" /></svg>Edit Contractor</button></div>
      <div className={styles.companyGrid}>
        <CompanyField label="Company Name" value={contractor.company_name} /><CompanyField label="Trade" value={contractor.trade} /><CompanyField label="Material Vendor Only" value={contractor.material_vendor_only ? "Yes" : "No"} />
        <CompanyField label="Phone" value={contractor.phone} /><CompanyField label="Address 1" value={contractor.address_1} /><CompanyField label="Address 2" value={contractor.address_2} />
        <CompanyField label="City" value={contractor.city} /><CompanyField label="State" value={contractor.state} /><CompanyField label="ZIP Code" value={contractor.zip_code} />
        <CompanyField label="County" value={contractor.county} /><CompanyField label="DBA" value={contractor.dba_name} />
      </div>
      <div className={styles.registrationGrid}>
        <CompanyField label="NJ PWC #" value={contractor.nj_pwc_number} /><CompanyField label="NY PWC #" value={contractor.ny_pwc_number} /><CompanyField label="NJ BRC #" value={contractor.nj_brc_number} /><CompanyField label="NY BRC #" value={contractor.ny_brc_number} />
        <CompanyField label="BRC Name Control" value={contractor.brc_name_control ?? getBrcNameControl(contractor.company_name)} /><CompanyField label="Taxpayer ID / FEIN" value={contractor.federal_tax_id} /><CompanyField label="SAGE ERP ID" value={contractor.sage_erp_id} /><CompanyField label="Active Status" value={contractor.active ? "Active" : "Inactive"} />
      </div>
      <div className={styles.notes}><CompanyField label="Notes" value={contractor.notes} /></div>
    </section>
        <section id="compliance" aria-labelledby="compliance-records-heading" className={`${styles.panel} ${styles.sectionAnchor} overflow-hidden rounded-xl border p-4 sm:p-5`}>
          <div className={styles.panelHeading}>
            <div className={styles.headingWithIcon}><span className={styles.headingIcon}><Style3Icon name="Compliance" /></span><div><h2 id="compliance-records-heading">Compliance Records</h2><p className={styles.muted}>Compliance records associated with this contractor.</p></div></div>
            <div className={styles.complianceActions}>
              <button type="button" onClick={() => void handleNjPwcSearch()} disabled={njPwcSearching || njPwcRequestId !== null || njPwcAdditionalRequestIds.length > 0} className={`${styles.outlineButton} ${styles.searchButton}`}><Style3Icon name="Search" />{njPwcSearching ? "Searching NJ PWC..." : "Search NJ PWC"}</button>
              <button type="button" onClick={openComplianceCreate} className={styles.primaryButton}><span aria-hidden="true">+</span> Add Compliance Record</button>
            </div>
          </div>
          {njPwcRequestId !== null || njPwcAdditionalRequestIds.length > 0 ? <div className={styles.complianceActions}>
            <button type="button" onClick={() => void handleNjPwcSearch()} disabled={njPwcSearching} className={styles.outlineButton}>Check NJ PWC Search Status</button>
            {njPwcCandidates.length > 0 ? <button type="button" onClick={() => setNjPwcResultsOpen(true)} className={styles.outlineButton}>View NJ PWC Search Results</button> : null}
            <button type="button" onClick={() => void handleNjPwcStartNew()} disabled={njPwcSearching} className={styles.outlineButton}>Start New NJ PWC Search</button>
          </div> : null}
          {njPwcMessage ? <p role="status" className="mt-2 text-xs text-slate-600">{njPwcMessage}</p> : null}{njPwcNoMatch ? <p role="status" className="mt-2 text-xs text-slate-600">No NJ PWC match was found for this contractor.</p> : null}{njPwcTrackingError ? <p role="alert" className="mt-2 text-xs text-red-600">{njPwcTrackingError}</p> : null}
          <div className="mt-3 overflow-x-auto"><table className={styles.complianceTable}>
            <thead><tr>{["Compliance Type", "Registration Number", "Effective Date", "Expiration Date", "Current Status", "Actions"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>{activeRecords.map((record) => <tr key={record.id}>
              <td className="font-semibold">{record.compliance_name}</td><td>{record.registration_number || "—"}</td><td>{record.effective_date || "—"}</td><td>{record.expiration_date || (record.compliance_name === "NJ BRC" ? "Non-expiring" : "—")}</td>
              <td><span className={`rounded-md px-2 py-1 text-[11px] font-semibold ${statusStyles[record.calculated_status]}`}>{record.calculated_status}</span></td>
              <td><div className="flex gap-3"><button type="button" onClick={() => openComplianceEdit(record)} className="text-xs font-semibold text-blue-700">Edit</button><button type="button" disabled={saving} onClick={() => void archiveCompliance(record.id)} className="text-xs font-semibold text-red-700 disabled:opacity-50">Archive</button></div></td>
            </tr>)}</tbody>
          </table>{activeRecords.length === 0 ? <div className={styles.emptyState}><Style3Icon name="Documents" /><p>No compliance records found.</p><p className={styles.muted}>Add a compliance record to get started.</p></div> : null}</div>
          <details className={styles.complianceReference}>
            <summary className="cursor-pointer text-xs font-semibold text-slate-600">Synced / external compliance reference ({syncedRecords.length})</summary>
            <p className="mt-2 text-xs text-slate-500">External verification is reference information and does not change the authoritative compliance status or dashboard counts.</p>
            <div className="mt-3 overflow-x-auto"><table className={styles.historyTable}><thead><tr>{["Compliance Type", "Registration Number", "Status", "Effective Date", "Expiration Date", "Last Verified", "Last Sync", "Sync Source", "Sync Status"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>
              {syncedRecords.map((record) => <tr key={record.id}><td className="font-semibold">{record.compliance_name}</td><td>{record.registration_number || "—"}</td><td>{record.synced_status || "—"}</td><td>{record.synced_effective_date || "—"}</td><td>{record.synced_expiration_date || (record.compliance_name === "NJ BRC" ? "Non-expiring" : "—")}</td><td>{record.synced_last_verified_at ? new Date(record.synced_last_verified_at).toLocaleDateString() : "—"}</td><td>{record.last_sync_at ? new Date(record.last_sync_at).toLocaleString() : "—"}</td><td>{record.sync_source || "—"}</td><td>{record.sync_status || "Never Synced"}</td></tr>)}
            </tbody></table>{syncedRecords.length === 0 ? <p className="py-4 text-xs text-slate-500">No synced compliance records found.</p> : null}</div>
          </details>
        </section>
    </div>

        <div id="view-insurance" role="tabpanel" aria-labelledby="tab-insurance" hidden={activeSection !== "insurance"} className={styles.workspaceView}><div id="insurance" className={styles.sectionAnchor}><MycoiInsurancePanel contractorId={contractorId} /></div></div>

        <div id="view-projects" role="tabpanel" aria-labelledby="tab-projects" hidden={activeSection !== "projects"} className={styles.workspaceView}>
        <section id="projects" className={`${styles.panel} ${styles.sectionAnchor} rounded-xl border p-4 sm:p-5`}>
          <ContractorProjectAssignments key={contractorId} contractorName={contractor.company_name} projects={activeProjects} assignments={assignments} canAdd={profile.system_administrator || Boolean(projectPermission?.can_add)} canEdit={profile.system_administrator || Boolean(projectPermission?.can_edit)} onLoadControls={refreshProjectAssignments} onSave={saveProjectAssignments} />
        </section>
        </div>

        <div id="view-follow-up-history" role="tabpanel" aria-labelledby="tab-follow-up-history" hidden={activeSection !== "follow-up-history"} className={styles.workspaceView}>
          <section aria-labelledby="followups-heading" className={`${styles.panel} overflow-hidden rounded-xl border p-4`}>
            <div className={styles.panelHeading}><div><h2 id="followups-heading">Contractor Follow-Ups</h2><p className={styles.muted}>Follow-up records for this contractor.</p></div>{canAddFollowup ? <button type="button" onClick={followupAction} className={styles.primaryButton}>+ Add Follow-Up</button> : null}</div>
            <div className="my-3 flex flex-wrap gap-2"><button type="button" aria-pressed={!followupStatusFilter} className={styles.outlineButton} onClick={() => setFollowupStatusFilter(null)}>All ({followups.length})</button>{followupStatuses.map((status) => <button key={status} type="button" aria-pressed={followupStatusFilter === status} className={styles.outlineButton} onClick={() => setFollowupStatusFilter(status)}>{status} ({followupSummary[status]})</button>)}</div>
            <div className="overflow-x-auto"><table className={styles.historyTable}><thead><tr>{["Follow-Up Date", "Email Sent", "Method", "Subject", "Related Item", "Priority", "Assigned To", "Created By", "Status", "Notes", "Actions"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{filteredFollowups.map((followup) => <tr key={followup.id}>
              <td className="whitespace-nowrap">{followup.followup_date}</td><td><FollowupEmailSent origin={followup.email_origin} /></td><td>{followup.followup_method}</td><td className="font-semibold">{followup.subject}{followup.description ? <p className="font-normal">{followup.description}</p> : null}</td><td>{getFollowupRelatedLabel(followup, records, complianceTypes)}</td><td>{followup.priority ?? "—"}</td><td>{followup.assigned_to ? followupUsers.find(user => user.id === followup.assigned_to)?.name ?? "—" : "—"}</td><td>{followupUsers.find(user => user.id === followup.created_by)?.name ?? "—"}</td><td>{followup.status}</td><td>{followup.notes || "—"}</td><td><button type="button" onClick={() => openFollowupEdit(followup)} className="text-xs font-semibold text-blue-700">View/Edit</button>{"description" in followup ? <button type="button" onClick={() => setFollowupNotesId(followup.id)} className="ml-2 text-xs font-semibold text-blue-700">Notes</button> : null}</td>
            </tr>)}</tbody></table>{filteredFollowups.length === 0 ? <p className="py-5 text-center text-xs text-slate-500">No follow-ups found.</p> : null}</div>
          </section>
        </div>

        <div id="view-company-history" role="tabpanel" aria-labelledby="tab-company-history" hidden={activeSection !== "company-history"} className={styles.workspaceView}>
        <section id="company-history" aria-labelledby="history-heading" className={`${styles.panel} rounded-xl border p-4`}><h2 id="history-heading" className="mb-3 text-base font-semibold">Company History</h2><div className="space-y-3">
          <CollapsibleSection title="Company Merge History" isOpen={openSections.companyMergeHistory} onToggle={() => toggleSection("companyMergeHistory")}><CompanyMergeHistory key={contractor.id} contractorId={contractor.id} /></CollapsibleSection>
          <CollapsibleSection title="Project History" isOpen={openSections.projectHistory} onToggle={() => toggleSection("projectHistory")}><div className="overflow-x-auto"><table className={styles.historyTable}><thead><tr>{["Project Number", "Project Name", "Project Status", "Assignment Date", "End Date", "Assignment Status", "Ended By"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{sortedAssignmentHistory.map((assignment) => <tr key={assignment.id}><td>{assignment.projects?.project_number || "—"}</td><td>{assignment.projects?.project_name || "—"}</td><td>{assignment.projects?.status || "—"}</td><td>{assignment.assigned_date}</td><td>{assignment.ended_at ? new Date(assignment.ended_at).toLocaleString() : assignment.removed_date || "—"}</td><td>{assignment.active ? `Active (${projectOwnership(assignment)})` : assignment.end_reason || "Ended"}</td><td>{assignment.ended_by || "—"}</td></tr>)}</tbody></table>{assignmentHistory.length === 0 ? <p className="p-4 text-xs text-slate-500">No project history found.</p> : null}</div></CollapsibleSection>
          <CollapsibleSection title="Compliance History" isOpen={openSections.complianceHistory} onToggle={() => toggleSection("complianceHistory")}><ComplianceHistory key={contractor.id} contractorId={contractor.id} records={records} /></CollapsibleSection>
          <CollapsibleSection title="myCOI Import History" isOpen={openSections.mycoiHistory} onToggle={() => toggleSection("mycoiHistory")}><MycoiInsurancePanel contractorId={contractor.id} historyOnly /></CollapsibleSection>
          <CollapsibleSection title="Archived Manual Insurance Verification History" isOpen={openSections.insuranceHistory} onToggle={() => toggleSection("insuranceHistory")}><div className="overflow-x-auto"><table className={styles.historyTable}><thead><tr>{["COI On File", "General Liability", "GL Expiration Date", "Worker's Comp", "WC Expiration Date", "Recorded Date"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{insuranceHistory.map((entry) => <tr key={entry.id}><td>{entry.coi_on_file ? "Yes" : "No"}</td><td>{entry.general_liability_on_file ? "Yes" : "No"}</td><td>{entry.general_liability_expiration_date || "—"}</td><td>{entry.workers_comp_on_file ? "Yes" : "No"}</td><td>{entry.workers_comp_expiration_date || "—"}</td><td>{new Date(entry.created_at).toLocaleString()}</td></tr>)}</tbody></table>{insuranceHistory.length === 0 ? <p className="p-4 text-xs text-slate-500">No insurance verification history found.</p> : null}</div></CollapsibleSection>
          <CollapsibleSection title="Compliance Follow-Up History" isOpen={openSections.followupHistory} onToggle={() => toggleSection("followupHistory")}><div className="p-4"><button type="button" onClick={() => { setFollowupStatusFilter(null); navigateToSection("follow-up-history"); }} className={styles.outlineButton}>View all {followups.length} contractor follow-ups</button></div></CollapsibleSection>
          <CollapsibleSection title="Tiered Subs History" isOpen={openSections.tieredSubHistory} onToggle={() => toggleSection("tieredSubHistory")}><div className="overflow-x-auto"><table className={styles.historyTable}><thead><tr>{["Company Name", "Assigned Date", "Removed Date", "Status"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{tieredSubHistory.map((sub) => <tr key={sub.id}><td className="font-semibold"><Link href={`/contractors/${sub.tiered_sub_contractor_id}`} className="text-blue-700 hover:text-blue-900">{sub.tiered_sub_contractor?.company_name ?? "Unknown Company"}</Link></td><td>{sub.assigned_date}</td><td>{sub.removed_date || "—"}</td><td>{sub.active ? "Active" : "Removed"}</td></tr>)}</tbody></table>{tieredSubHistory.length === 0 ? <p className="p-4 text-xs text-slate-500">No Tiered Subs history found.</p> : null}</div></CollapsibleSection>
          <CollapsibleSection title="Recent Activity" isOpen={openSections.activity} onToggle={() => toggleSection("activity")}><div>{activity.length === 0 ? <p className="p-4 text-xs text-slate-500">No recent activity found.</p> : activity.map((item) => <div key={item.id} className="grid gap-2 border-b border-slate-100 px-4 py-3 sm:grid-cols-[120px_150px_1fr_150px]"><span className="text-xs text-slate-500">{item.activity_date}</span><span className="text-xs font-semibold">{item.activity_type}</span><span className="text-xs text-slate-600">{item.notes || "—"}</span><span className="text-xs text-slate-500">{item.created_by ? `by ${item.created_by}` : "—"}</span></div>)}</div></CollapsibleSection>
        </div></section>
        </div>
      </div>
      <aside className={styles.rail}>
        <section className={`${styles.panel} ${styles.actionPanel} rounded-xl border p-4`}><h2 className={styles.railHeading}><Style3Icon name="Reports" />Contractor Actions</h2><div className="mt-3 grid gap-2">
          {canAddFollowup ? <button type="button" onClick={followupAction} className="inline-flex min-h-8 items-center justify-center rounded-md bg-[#0864ff] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0755d8]">+ Add Follow-Up</button> : null}
          <button type="button" onClick={openEdit} className="inline-flex min-h-8 items-center justify-center gap-2 rounded-md border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m15 4 5 5-10 10-6 1 1-6zM13 6l5 5M3 22h19" /></svg>Edit Contractor</button>
          {contractor.active ? <button type="button" onClick={() => setDeactivationMode("status")} className={`inline-flex min-h-8 items-center justify-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold ${styles.dangerButton}`}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 2v10M6 5a9 9 0 1 0 12 0" /></svg>Deactivate Contractor</button> : <button type="button" onClick={() => setConfirmingDeactivate(true)} className="inline-flex min-h-8 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">Activate Contractor</button>}
        </div></section>
        <section className={`${styles.panel} rounded-xl border p-4`}><h2 className={styles.railHeading}><Style3Icon name="Documents" />Quick Links</h2><div className={`${styles.quickLinks} mt-2`} role="group" aria-label="Contractor quick links">
          <div>
            <ContractorContactsSection key={contractorId} contractorId={contractorId} onContactsChanged={() => void refreshLegacyEmailReview(contractor.email)} expanded={contactsExpanded} onExpandedChange={setContactsExpanded} />
            {contactsExpanded && contractor.email?.trim() && legacyEmailReviewStatus !== "not-needed" ? <div role={legacyEmailReviewStatus === "check-failed" ? "alert" : "status"} className="mb-3 rounded-md border border-slate-200 bg-slate-50 px-2 py-2 text-xs text-slate-600">
              {legacyEmailReviewStatus === "checking" ? "Checking whether the contractor email is represented in Contractor Contacts..." : null}
              {legacyEmailReviewStatus === "represented" ? "The contractor email is represented in Contractor Contacts." : null}
              {legacyEmailReviewStatus === "review-required" ? "The contractor email is not represented in Contractor Contacts. Review the contact records before using it for communications." : null}
              {legacyEmailReviewStatus === "check-failed" ? `Unable to verify the contractor email against Contractor Contacts: ${legacyEmailReviewError || "Contact lookup failed."}` : null}
            </div> : null}
          </div>
          <div>
            <button type="button" className={styles.quickLink} aria-expanded={tieredSubsOpen} aria-controls="rail-tiered-sub-management" onClick={() => setTieredSubsOpenForContractorId(tieredSubsOpen ? null : contractorId)}><Style3Icon name="Contractors" /><span>Manage Tiered Subs</span><Style3Chevron expanded={tieredSubsOpen} /></button>
            <div id="rail-tiered-sub-management" hidden={!tieredSubsOpen} className={styles.railExpanded}>
              <input type="search" aria-label="Search tiered-sub companies" value={tieredSubSearch} onChange={(event) => setTieredSubSearch(event.target.value)} placeholder="Search companies" className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
              {tieredSubsError ? <p role="alert" className="mt-2 text-xs text-red-600">{tieredSubsError}</p> : null}
              <div className="mt-2 max-h-56 space-y-2 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-2">{tieredSubsLoading ? <p className="text-xs text-slate-500">Loading companies...</p> : filteredAvailableCompanies.length === 0 ? <p className="text-xs text-slate-500">No contractor companies available.</p> : filteredAvailableCompanies.map((company) => <label key={company.id} className="flex items-start gap-2 break-words text-xs text-slate-700"><input type="checkbox" checked={assignedTieredSubIds.has(company.id)} disabled={togglingTieredSubId === company.id} onChange={() => void toggleTieredSub(company)} className="mt-0.5 shrink-0" /><span className="min-w-0">{company.company_name}{company.dba_name ? ` · DBA: ${company.dba_name}` : ""}</span></label>)}</div>
            </div>
          </div>
          <TieredSubRelationshipsPanel key={contractorId} contractorId={contractorId} relationships={tieredSubs} parentRelationships={tieredParents} assignments={assignments} loading={tieredSubsLoading} error={tieredSubsError} />
          <details className={`${styles.railDisclosure} group/rail`}>
            <summary className={styles.quickLink}><Style3Icon name="Follow-Ups" /><span>Active Follow-Ups ({activeFollowups.length})</span><Style3Chevron /></summary>
            <div className={styles.railExpanded}>{activeFollowups.slice(0, 3).map((followup) => <div key={followup.id} className={styles.railEntry}>
              <p className="break-words text-xs font-semibold">{followup.subject}</p>
              <p className={styles.muted}>{followup.followup_date} · {followup.status}</p>
              <FollowupEmailSent origin={followup.email_origin} label />
              <button type="button" onClick={() => openFollowupEdit(followup)} className="mt-2 text-xs font-semibold text-blue-700">View/Edit Follow-Up</button>
            </div>)}{activeFollowups.length === 0 ? <p className={styles.muted}>No active follow-ups.</p> : <button type="button" className="mt-2 text-xs font-semibold text-blue-700" onClick={() => { setFollowupStatusFilter(null); navigateToSection("follow-up-history"); }}>View all contractor follow-ups</button>}</div>
          </details>
        </div></section>
        <section className={`${styles.panel} rounded-xl border p-4`}><h2 className={styles.railHeading}><Style3Icon name="Reports" />Follow-Up Summary</h2><div className={styles.followupCounts}>{followupStatuses.map((status) => <button key={status} type="button" onClick={() => handleFollowupStatusClick(status)} aria-pressed={followupStatusFilter === status} className="flex items-center justify-between rounded-md px-1 py-1 text-xs text-slate-700 hover:bg-blue-50 aria-pressed:bg-blue-50 aria-pressed:text-blue-800"><span>{status}</span><strong>{followupSummary[status]}</strong></button>)}</div></section>
        <section className={`${styles.panel} rounded-xl border p-4`}><h2 className={styles.railHeading}><Style3Icon name="Calendar" />Last Follow-Up</h2>{lastFollowup ? <div className={styles.lastFollowup}><p>Date: {lastFollowup.followup_date}</p><FollowupEmailSent origin={lastFollowup.email_origin} label /><p>Method: {lastFollowup.followup_method}</p><p className="break-words">Subject: {lastFollowup.subject}</p><button type="button" onClick={() => openFollowupEdit(lastFollowup)} className="pt-2 text-xs font-semibold text-blue-700">View/Edit Follow-Up →</button></div> : <p className={`${styles.muted} mt-3`}>No follow-ups recorded.</p>}</section>
      </aside>
    </div>    {followupModal}
    {followupNotesId !== null ? <FollowupNotes followupId={followupNotesId} canEdit={canEditFollowup} users={followupUsers} onClose={() => setFollowupNotesId(null)} /> : null}
    {complianceModal}
    {editing ?
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
        <div className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
          <h2 className="text-xl font-semibold">Edit Contractor</h2>
          <form onSubmit={saveEdit} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <ContractorTextInput label="Company Name" value={form.company_name} onChange={handleCompanyNameChange} />
              <ContractorTextInput label="DBA" value={form.dba_name} maxLength={250} onChange={(value) => setForm((current) => ({ ...current, dba_name: value }))} />
              <ContractorTextInput label="Trade" value={form.trade} onChange={(value) => setForm((current) => ({ ...current, trade: value }))} />
              <label className="flex items-center gap-3 text-sm font-medium text-slate-700">
                <input type="checkbox" checked={form.material_vendor_only} onChange={(event) => setForm((current) => ({ ...current, material_vendor_only: event.target.checked }))} />
                Material Vendor Only
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <ContractorTextInput label="Phone" value={form.phone} onChange={(value) => setForm((current) => ({ ...current, phone: value }))} />
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2">
              <ContractorTextInput label="Address 1" value={form.address_1} onChange={(value) => setForm((current) => ({ ...current, address_1: value }))} />
              <ContractorTextInput label="Address 2" value={form.address_2} onChange={(value) => setForm((current) => ({ ...current, address_2: value }))} />
            </div>
            <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 lg:grid-cols-4">
              <ContractorTextInput label="City" value={form.city} onChange={(value) => setForm((current) => ({ ...current, city: value }))} />
              <ContractorTextInput label="State" value={form.state} onChange={(value) => setForm((current) => ({ ...current, state: value }))} />
              <ContractorTextInput label="Zip Code" value={form.zip_code} onChange={(value) => setForm((current) => ({ ...current, zip_code: value }))} />
              <ContractorTextInput label="County" value={form.county} onChange={(value) => setForm((current) => ({ ...current, county: value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <ContractorTextInput label="NJ PWC #" value={form.nj_pwc_number} onChange={(value) => setForm((current) => ({ ...current, nj_pwc_number: value }))} />
              <ContractorTextInput label="NY PWC #" value={form.ny_pwc_number} onChange={(value) => setForm((current) => ({ ...current, ny_pwc_number: value }))} />
              <ContractorTextInput label="NJ BRC #" value={form.nj_brc_number} onChange={(value) => setForm((current) => ({ ...current, nj_brc_number: value }))} />
              <ContractorTextInput label="NY BRC #" value={form.ny_brc_number} onChange={(value) => setForm((current) => ({ ...current, ny_brc_number: value }))} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <ContractorTextInput label="BRC Name Control" value={form.brc_name_control} maxLength={4} onChange={handleBrcNameControlChange} />
              <ContractorTextInput label="Taxpayer ID (FEIN)" value={form.federal_tax_id} onChange={(value) => setForm((current) => ({ ...current, federal_tax_id: value }))} />
              <ContractorTextInput label="Sage ERP ID" value={form.sage_erp_id} onChange={(value) => setForm((current) => ({ ...current, sage_erp_id: value }))} />
            </div>
            <textarea aria-label="Notes" placeholder="Notes" rows={3} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" />
            <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={form.active} onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))} />Active</label>
            {formError ? <p className="text-sm text-red-600">{formError}</p> : null}
            <div className="flex justify-end gap-3"><button type="button" onClick={() => setEditing(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white">{saving ? "Saving..." : "Save Changes"}</button></div>
          </form>
        </div>
      </div> : null}
    {deactivationMode ? <DeactivateContractorDialog companyName={contractor.company_name}
      onCancel={() => setDeactivationMode(null)}
      onConfirm={() => deactivationMode === "edit" ? saveEdit(undefined, true) : deactivate()} /> : null}
    {confirmingDeactivate && !contractor.active && !deactivationMode ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"><div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"><h2 className="text-xl font-semibold">Activate Contractor?</h2><p className="mt-3 text-sm text-slate-600">This will mark {contractor.company_name} active again. All historical records are preserved.</p><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setConfirmingDeactivate(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button><button type="button" onClick={() => void activate()} disabled={saving} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm text-white">{saving ? "Saving..." : "Activate"}</button></div></div></div> : null}
    {njPwcResultsOpen ? (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 px-4">
        <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-semibold">NJ PWC Registry Matches</h2>
            <button type="button" onClick={() => setNjPwcResultsOpen(false)} className="text-sm text-slate-500">Cancel</button>
          </div>
          <p className="text-sm text-slate-500">Select the correct company. {njPwcCandidates.length > 1 ? "Multiple matches were found — choose one to continue." : "Review the match to continue."}</p>
          <div className="mt-4 space-y-3">
            {njPwcCandidates.map((candidate, index) => (
              <div key={index} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-indigo-700">Search name: {candidate.searched_company_name ?? "Unknown"}</p>
                    <p className="text-sm font-semibold text-slate-900">{candidate.business_name ?? "—"}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-600 sm:grid-cols-3">
                      <div><dt className="font-semibold text-slate-400">Certificate #</dt><dd>{candidate.certificate_number ?? "—"}</dd></div>
                      <div><dt className="font-semibold text-slate-400">Registration Date</dt><dd>{candidate.registration_date ?? "—"}</dd></div>
                      <div><dt className="font-semibold text-slate-400">Expiration Date</dt><dd>{candidate.expiration_date ?? "—"}</dd></div>
                      <div><dt className="font-semibold text-slate-400">County</dt><dd>{candidate.county ?? "—"}</dd></div>
                      <div className="col-span-2 sm:col-span-3"><dt className="font-semibold text-slate-400">Address</dt><dd>{[candidate.address, candidate.city, candidate.state, candidate.zip_code, candidate.county].filter(Boolean).join(", ") || "—"}</dd></div>
                    </dl>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => handleNjPwcSelect(candidate)} className="whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2 text-sm text-white">Select Match</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 flex justify-end"><button type="button" onClick={() => setNjPwcResultsOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button></div>
        </div>
      </div>
    ) : null}
    {njPwcImportOpen && njPwcSelected ? (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 px-4">
        <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
          <h2 className="text-xl font-semibold">Import NJ PWC Information</h2>
          <p className="mt-1 text-sm text-slate-500">Compare the registry values against the current contractor values and choose what to import. Fields already populated are unchecked by default. Company Name is never changed unless explicitly selected.</p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-slate-50"><tr><th className="border border-slate-200 px-3 py-2">Field</th><th className="border border-slate-200 px-3 py-2">Registry Value</th><th className="border border-slate-200 px-3 py-2">Current Value</th><th className="border border-slate-200 px-3 py-2">Import</th></tr></thead>
              <tbody>
                {([
                  { key: "companyName", label: "Company Name", registry: njPwcSelected.business_name, current: contractor?.company_name ?? "" },
                  { key: "pwcNumber", label: "NJ PWC #", registry: njPwcSelected.certificate_number, current: contractor?.nj_pwc_number ?? "" },
                  { key: "address", label: "Address 1", registry: njPwcSelected.address, current: contractor?.address_1 ?? "" },
                  { key: "city", label: "City", registry: njPwcSelected.city, current: contractor?.city ?? "" },
                  { key: "state", label: "State", registry: njPwcSelected.state, current: contractor?.state ?? "" },
                  { key: "zip", label: "ZIP Code", registry: njPwcSelected.zip_code, current: contractor?.zip_code ?? "" },
                  { key: "county", label: "County", registry: njPwcSelected.county, current: contractor?.county ?? "" },
                ] as const).map((row) => (
                  <tr key={row.key}>
                    <td className="border border-slate-200 px-3 py-2 font-medium">{row.label}</td>
                    <td className="border border-slate-200 px-3 py-2">{row.registry ?? "—"}</td>
                    <td className="border border-slate-200 px-3 py-2">{(row.current ?? "").trim() || "—"}</td>
                    <td className="border border-slate-200 px-3 py-2"><input type="checkbox" aria-label={`Import ${row.label}`} checked={njPwcImportChoices[row.key]} disabled={!row.registry} onChange={(event) => setNjPwcImportChoices((current) => ({ ...current, [row.key]: event.target.checked }))} /></td>
                  </tr>
                ))}
                <tr>
                  <td className="border border-slate-200 px-3 py-2 font-medium">Registration Date</td>
                  <td className="border border-slate-200 px-3 py-2">{njPwcSelected.registration_date ?? "—"}</td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-400">Synced record</td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-400">—</td>
                </tr>
                <tr>
                  <td className="border border-slate-200 px-3 py-2 font-medium">Expiration Date</td>
                  <td className="border border-slate-200 px-3 py-2">{njPwcSelected.expiration_date ?? "—"}</td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-400">Synced record</td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-400">—</td>
                </tr>
              </tbody>
            </table>
          </div>
          <label className="mt-4 flex items-center gap-3 text-sm font-medium text-slate-700"><input type="checkbox" checked={njPwcImportChoices.syncedRecord} onChange={(event) => setNjPwcImportChoices((current) => ({ ...current, syncedRecord: event.target.checked }))} />Create NJ PWC Synced Compliance Record</label>
          <div className="mt-5 flex justify-end gap-3">
            <button type="button" onClick={() => setNjPwcImportOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancel</button>
            <button type="button" onClick={() => void handleNjPwcImport()} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white">Import Selected Information</button>
          </div>
        </div>
      </div>
    ) : null}
  </div></main>;
}
