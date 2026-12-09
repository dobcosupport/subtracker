"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Assignment, Project } from "@/types/database";
import type { AssignmentControlSnapshot, AssignmentProjectChange, AssignmentSource } from "@/services/assignments";
import styles from "./ContractorProjectAssignments.module.css";

export function projectOwnership(assignment: Pick<Assignment, "ownership_sources">): string {
  const sources = [...assignment.ownership_sources].sort();
  return sources.length === 2 && sources.includes("MANUAL") && sources.includes("MYCOI")
    ? "BOTH" : sources.join(" + ") || "None";
}

const sourceLabels: Readonly<Record<string, string>> = { MANUAL: "Manual", MYCOI: "myCOI", PROCORE: "Procore", MERGE: "Merge" };
const managedSources: AssignmentSource[] = ["MANUAL", "PROCORE", "MYCOI", "MERGE"];

function Sources({ sources }: { sources: string[] }) {
  return sources.length ? <span className={styles.sources}>{[...managedSources, ...sources.filter((source) => !(source in sourceLabels))].filter((source) => sources.includes(source)).map((source) => <span key={source} className={styles.source}>{sourceLabels[source] ?? source}</span>)}</span> : <span className="text-slate-400">—</span>;
}

export default function ContractorProjectAssignments({ contractorName, projects, assignments, canAdd, canEdit, onLoadControls, onSave }: {
  contractorName: string;
  projects: Project[];
  assignments: Assignment[];
  canAdd: boolean;
  canEdit: boolean;
  onLoadControls: () => Promise<AssignmentControlSnapshot>;
  onSave: (changes: AssignmentProjectChange[], confirmLast: boolean) => Promise<void>;
}) {
  const [managementOpen, setManagementOpen] = useState(false);
  const [assignedSearch, setAssignedSearch] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "manual" | "not-manual" | "excluded">("all");
  const [page, setPage] = useState(1);
  const [snapshot, setSnapshot] = useState<AssignmentControlSnapshot | null>(null);
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [controlsLoading, setControlsLoading] = useState(false);
  const [controlsError, setControlsError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const manageButton = useRef<HTMLButtonElement>(null);
  const changedKeys = Object.keys(draft);
  useEffect(() => {
    if (!managementOpen) return;
    const element = dialog.current;
    const opener = manageButton.current;
    element?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, [managementOpen]);
  useEffect(() => {
    if (!managementOpen || changedKeys.length === 0) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [managementOpen, changedKeys.length]);

  const sortedProjects = [...projects].sort((left, right) =>
    left.project_number.localeCompare(right.project_number, "en", { numeric: true, sensitivity: "base" }));
  const byProject = new Map(assignments.map((assignment) => [assignment.project_id, assignment]));
  const matches = (number: string | null | undefined, name: string | null | undefined, term: string) =>
    `${number ?? ""} ${name ?? ""}`.toLowerCase().includes(term.trim().toLowerCase());
  const visibleAssignments = [...assignments].sort((left, right) => (left.projects?.project_number ?? "").localeCompare(right.projects?.project_number ?? "", "en", { numeric: true }))
    .filter((assignment) => matches(assignment.projects?.project_number, assignment.projects?.project_name, assignedSearch));
  const controls = snapshot?.controls;
  const baselineByProject = new Map((snapshot?.assignments ?? []).map((assignment) => [assignment.project_id, assignment]));
  const manualCount = projects.filter((project) => byProject.get(project.id)?.manual_owned).length;
  const excludedCount = projects.filter((project) => controls?.some((control) => control.project_id === project.id && control.excluded)).length;
  const filteredProjects = sortedProjects.filter((project) => matches(project.project_number, project.project_name, search)
    && (filter === "all" || (filter === "manual" ? Boolean(byProject.get(project.id)?.manual_owned)
      : filter === "not-manual" ? !byProject.get(project.id)?.manual_owned
        : controls?.some((control) => control.project_id === project.id && control.excluded))));
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(filteredProjects.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageProjects = filteredProjects.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const loadControls = async () => {
    setControlsLoading(true);
    setControlsError("");
    try { setSnapshot(await onLoadControls()); setDraft({}); }
    catch (reason) {
      setSnapshot(null);
      setControlsError(reason instanceof Error ? reason.message : "Unable to load assignment sources.");
    } finally { setControlsLoading(false); }
  };
  const closeManagement = () => {
    if (saving || (changedKeys.length > 0 && !window.confirm("Discard unsaved assignment changes?"))) return;
    setManagementOpen(false);
    setDraft({});
    setSaveMessage("");
  };
  const toggle = (project: Project, source: AssignmentSource) => {
    const key = `${project.id}:${source}`;
    const original = baselineByProject.get(project.id)?.ownership_sources.includes(source) ?? false;
    const next = !(draft[key] ?? original);
    setDraft((previous) => {
      const updated = { ...previous };
      if (next === original) delete updated[key];
      else updated[key] = next;
      return updated;
    });
    setControlsError("");
    setSaveMessage("");
  };
  const save = async () => {
    if (!snapshot || inFlight.current || changedKeys.length === 0) return;
    const changedProjectIds = [...new Set(changedKeys.map((key) => Number(key.split(":")[0])))];
    const changes: AssignmentProjectChange[] = changedProjectIds.map((projectId) => {
      const assignment = baselineByProject.get(projectId);
      return {
        project_id: projectId,
        expected_assignment_id: assignment?.id ?? null,
        expected_sources: assignment?.ownership_sources ?? [],
        expected_controls: snapshot.controls.filter((control) => control.project_id === projectId)
          .map(({ source, present, excluded, revision }) => ({ source, present, excluded, revision }))
          .sort((left, right) => left.source < right.source ? -1 : left.source > right.source ? 1 : 0),
        changes: managedSources.filter((source) => `${projectId}:${source}` in draft)
          .map((source) => ({ source, included: draft[`${projectId}:${source}`] })),
      };
    });
    const endingProjects = changes.filter((item) => {
      const effective = new Set(item.expected_sources);
      for (const change of item.changes) {
        if (!change.included) effective.delete(change.source);
        else if (change.source === "MANUAL" || item.expected_controls.find((control) => control.source === change.source)?.present) effective.add(change.source);
      }
      return item.expected_sources.length > 0 && effective.size === 0;
    });
    const confirmLast = endingProjects.length > 0;
    if (confirmLast && !window.confirm(`Remove the last assignment source from ${endingProjects.length} project${endingProjects.length === 1 ? "" : "s"}? The contractor will no longer be assigned to ${endingProjects.length === 1 ? "that project" : "those projects"}.`)) return;
    const noEvidence = changes.some((item) => item.changes.some((change) => change.included && change.source !== "MANUAL"
      && item.expected_controls.some((control) => control.source === change.source && control.excluded && !control.present)));
    if (noEvidence && !window.confirm("Some excluded sources have no current evidence. Clearing their exclusions allows future imports to add them; no assignment will be created for those sources now. Continue?")) return;
    inFlight.current = true;
    setSaving(true);
    setControlsError("");
    setSaveMessage("");
    try {
      await onSave(changes, confirmLast);
    } catch (reason) {
      setControlsError(`Save could not be confirmed. Your selections are unchanged. ${reason instanceof Error ? reason.message : "Review and try again."}`);
      inFlight.current = false;
      setSaving(false);
      return;
    }
    setDraft({});
    setSaveMessage("Assignment changes saved.");
    try { setSnapshot(await onLoadControls()); }
    catch (reason) {
      setSnapshot(null);
      setControlsError(`Changes were saved, but the latest assignments could not be loaded. ${reason instanceof Error ? reason.message : "Reload sources."}`);
    }
    inFlight.current = false;
    setSaving(false);
  };

  return <div className={styles.container}>
    <div className={styles.heading}>
      <div><h2>Project Assignments</h2><p>Current relationships and their authoritative assignment sources.</p></div>
      <span className={styles.activeTotal}>{assignments.length} Active Projects</span>
    </div>
    <div className={styles.controls}>
      <input type="search" aria-label="Search assigned projects" placeholder="Search assigned projects..." value={assignedSearch} onChange={(event) => setAssignedSearch(event.target.value)} />
      <button ref={manageButton} type="button" onClick={() => { setManagementOpen(true); setSaveMessage(""); void loadControls(); }} className={styles.button}>Manage Project Assignments</button>
    </div>
    <div className={styles.assignmentList}>
      <div className={styles.assignmentColumns} aria-hidden="true"><span>Project Number / Name</span><span>Source</span><span>Assignment Status</span></div>
      {visibleAssignments.map((assignment) => <div key={assignment.id} className={styles.assignmentRow}>
        <strong>{assignment.projects?.project_number || "—"} · {assignment.projects?.project_name || "—"}</strong>
        <Sources sources={assignment.ownership_sources} /><span className={styles.active}>{assignment.active ? "Active" : "Ended"}</span>
      </div>)}
      {!visibleAssignments.length ? <p className="py-5 text-xs text-slate-500">{assignments.length ? "No assigned projects match your search." : "No active project assignments."}</p> : null}
    </div>
    {managementOpen ? createPortal(<dialog ref={dialog} aria-modal="true" aria-labelledby="manage-projects-heading" aria-describedby="assignment-source-notice" onCancel={(event) => { event.preventDefault(); closeManagement(); }} className={styles.dialog}>
      <header className={styles.modalHeader}><h2 id="manage-projects-heading">Manage Project Assignments</h2><p>Assignment sources for {contractorName}</p></header>
      <div className={styles.modalBody}>
        <div id="assignment-source-notice" className={styles.notice}><strong>Assignment sources</strong><p>Excluded sources remain excluded during imports; source history is retained.</p></div>
        {controlsLoading ? <p role="status" className={styles.saving}>Loading assignment sources...</p> : null}
        {controlsError ? <div role="alert" className={styles.error}>{controlsError} <button type="button" disabled={saving} className={styles.button} onClick={() => { if (!changedKeys.length || window.confirm("Discard unsaved assignment changes and reload sources?")) void loadControls(); }}>Reload sources</button></div> : null}
        {saveMessage ? <p role="status" className={styles.success}>{saveMessage}</p> : null}
        <div className={styles.controls}>
          <input type="search" aria-label="Search projects" placeholder="Search projects..." value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
          <div className={styles.filters} role="group" aria-label="Assignment filters">{([
            ["all", "All", projects.length], ["manual", "Assigned Manually", manualCount], ["not-manual", "Not Manually Assigned", projects.length - manualCount], ["excluded", "Excluded Sources", excludedCount],
          ] as const).map(([key, label, count]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(1); }}>{label} ({count})</button>)}</div>
        </div>
        <div className={styles.tableScroll}><table className={styles.table}><thead><tr>{["Project Number / Name", "Manual", "Procore", "myCOI", "Merge", "Project Status"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>
          {pageProjects.map((project) => {
            const assignment = baselineByProject.get(project.id);
            return <tr key={project.id}>
              <td><strong>{project.project_number} · {project.project_name}</strong></td>
              {managedSources.map((source) => {
                const original = assignment?.ownership_sources.includes(source) ?? false;
                const active = draft[`${project.id}:${source}`] ?? original;
                const control = controls?.find((item) => item.project_id === project.id && item.source === source);
                const canRestore = source === "MANUAL" || Boolean(control?.excluded);
                const description = active !== original ? active ? "Pending restore" : "Pending exclusion" : active ? "Active" : control?.excluded ? control.present ? "Excluded" : "Excluded; no current source evidence" : "Not present";
                const permitted = original ? canEdit : canAdd;
                return <td key={source} data-label={sourceLabels[source]}><label className={styles.sourceControl} title={permitted ? description : `Project ${original ? "Edit" : "Add"} permission required`}><input type="checkbox" aria-label={`${source} ${project.project_number}`} checked={active} disabled={!snapshot || controlsLoading || saving || !permitted || (!original && !canRestore)} onChange={() => toggle(project, source)} /><span>{description}</span></label></td>;
              })}
              <td data-label="Project Status">{project.status}</td>
            </tr>;
          })}
        </tbody></table>{!pageProjects.length ? <p className="p-4 text-xs text-slate-500">No projects match your search and filter.</p> : null}</div>
        <div className={styles.pagination}><span>{filteredProjects.length ? `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, filteredProjects.length)} of ${filteredProjects.length}` : "0 projects"} · Page {currentPage} of {totalPages}</span><div><button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</button></div></div>
      </div>
      <footer className={styles.modalFooter}><p>{changedKeys.length ? `${changedKeys.length} unsaved source change${changedKeys.length === 1 ? "" : "s"}` : "No unsaved changes"}</p><div className={styles.footerActions}><button type="button" disabled={saving} className={styles.button} onClick={closeManagement}>Cancel</button><button type="button" disabled={saving || controlsLoading || !snapshot || changedKeys.length === 0} className={styles.button} onClick={() => void save()}>{saving ? "Saving..." : "Save Changes"}</button></div></footer>
    </dialog>, document.body) : null}
  </div>;
}
