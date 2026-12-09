"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Assignment, Project } from "@/types/database";
import type { AssignmentSource, AssignmentSourceControl } from "@/services/assignments";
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

export default function ContractorProjectAssignments({ contractorName, projects, assignments, canAdd, canEdit, onLoadControls, onToggle }: {
  contractorName: string;
  projects: Project[];
  assignments: Assignment[];
  canAdd: boolean;
  canEdit: boolean;
  onLoadControls: () => Promise<AssignmentSourceControl[]>;
  onToggle: (project: Project, source: AssignmentSource, included: boolean, expectedSources: string[], confirmLast: boolean) => Promise<AssignmentSourceControl[]>;
}) {
  const [managementOpen, setManagementOpen] = useState(false);
  const [assignedSearch, setAssignedSearch] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "manual" | "not-manual" | "excluded">("all");
  const [page, setPage] = useState(1);
  const [controls, setControls] = useState<AssignmentSourceControl[] | null>(null);
  const [controlsLoading, setControlsLoading] = useState(false);
  const [controlsError, setControlsError] = useState("");
  const [savingIds, setSavingIds] = useState<Set<number>>(new Set());
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const inFlight = useRef(new Set<number>());
  const dialog = useRef<HTMLDialogElement>(null);
  const manageButton = useRef<HTMLButtonElement>(null);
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

  const sortedProjects = [...projects].sort((left, right) =>
    left.project_number.localeCompare(right.project_number, "en", { numeric: true, sensitivity: "base" }));
  const byProject = new Map(assignments.map((assignment) => [assignment.project_id, assignment]));
  const matches = (number: string | null | undefined, name: string | null | undefined, term: string) =>
    `${number ?? ""} ${name ?? ""}`.toLowerCase().includes(term.trim().toLowerCase());
  const visibleAssignments = [...assignments].sort((left, right) => (left.projects?.project_number ?? "").localeCompare(right.projects?.project_number ?? "", "en", { numeric: true }))
    .filter((assignment) => matches(assignment.projects?.project_number, assignment.projects?.project_name, assignedSearch));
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
    try { setControls(await onLoadControls()); setRowErrors({}); }
    catch (reason) {
      setControls(null);
      setControlsError(reason instanceof Error ? reason.message : "Unable to load assignment sources.");
    } finally { setControlsLoading(false); }
  };
  const toggle = async (project: Project, source: AssignmentSource) => {
    if (inFlight.current.has(project.id)) return;
    const assignment = byProject.get(project.id);
    const expectedSources = assignment?.ownership_sources ?? [];
    const included = !expectedSources.includes(source);
    const confirmLast = !included && expectedSources.length === 1;
    if (confirmLast && !window.confirm(`Remove assignment to ${project.project_number} — ${project.project_name}? ${sourceLabels[source]} is the last ownership source. Continuing will remove this contractor's assignment to this project.`)) return;
    const control = controls?.find((item) => item.project_id === project.id && item.source === source);
    if (included && control?.excluded && !control.present && !window.confirm(`${sourceLabels[source]} is not currently reported for ${project.project_number}. Clear the exclusion and allow future imports to add this source? No assignment will be created now.`)) return;
    inFlight.current.add(project.id);
    setSavingIds(new Set(inFlight.current));
    setRowErrors((previous) => ({ ...previous, [project.id]: "" }));
    try {
      const updated = await onToggle(project, source, included, expectedSources, confirmLast);
      setControls((previous) => previous ? [...previous.filter((control) => control.project_id !== project.id), ...updated.filter((control) => control.project_id === project.id)] : null);
    } catch (reason) {
      setControls(null);
      setRowErrors((previous) => ({ ...previous, [project.id]: reason instanceof Error ? reason.message : "Unable to update assignment source." }));
      setControlsError("Reload assignment sources before making further changes.");
    } finally {
      inFlight.current.delete(project.id);
      setSavingIds(new Set(inFlight.current));
    }
  };

  return <div className={styles.container}>
    <div className={styles.heading}>
      <div><h2>Project Assignments</h2><p>Current relationships and their authoritative assignment sources.</p></div>
      <span className={styles.activeTotal}>{assignments.length} Active Projects</span>
    </div>
    <div className={styles.controls}>
      <input type="search" aria-label="Search assigned projects" placeholder="Search assigned projects..." value={assignedSearch} onChange={(event) => setAssignedSearch(event.target.value)} />
      <button ref={manageButton} type="button" onClick={() => { setManagementOpen(true); void loadControls(); }} className={styles.button}>Manage Project Assignments</button>
    </div>
    <div className={styles.assignmentList}>
      <div className={styles.assignmentColumns} aria-hidden="true"><span>Project Number / Name</span><span>Source</span><span>Assignment Status</span></div>
      {visibleAssignments.map((assignment) => <div key={assignment.id} className={styles.assignmentRow}>
        <strong>{assignment.projects?.project_number || "—"} · {assignment.projects?.project_name || "—"}</strong>
        <Sources sources={assignment.ownership_sources} /><span className={styles.active}>{assignment.active ? "Active" : "Ended"}</span>
      </div>)}
      {!visibleAssignments.length ? <p className="py-5 text-xs text-slate-500">{assignments.length ? "No assigned projects match your search." : "No active project assignments."}</p> : null}
    </div>
    {managementOpen ? createPortal(<dialog ref={dialog} aria-modal="true" aria-labelledby="manage-projects-heading" aria-describedby="assignment-source-notice" onCancel={(event) => { event.preventDefault(); setManagementOpen(false); }} className={styles.dialog}>
      <header className={styles.modalHeader}><h2 id="manage-projects-heading">Manage Project Assignments</h2><p>Assignment sources for {contractorName}</p></header>
      <div className={styles.modalBody}>
        <div id="assignment-source-notice" className={styles.notice}><strong>Assignment sources</strong><p>Changes are saved immediately. Excluded sources remain excluded during imports; source history is retained.</p></div>
        {controlsLoading ? <p role="status" className={styles.saving}>Loading assignment sources...</p> : null}
        {controlsError ? <div role="alert" className={styles.error}>{controlsError} <button type="button" className={styles.button} onClick={() => void loadControls()}>Reload sources</button></div> : null}
        <div className={styles.controls}>
          <input type="search" aria-label="Search projects" placeholder="Search projects..." value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
          <div className={styles.filters} role="group" aria-label="Assignment filters">{([
            ["all", "All", projects.length], ["manual", "Assigned Manually", manualCount], ["not-manual", "Not Manually Assigned", projects.length - manualCount], ["excluded", "Excluded Sources", excludedCount],
          ] as const).map(([key, label, count]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(1); }}>{label} ({count})</button>)}</div>
        </div>
        <div className={styles.tableScroll}><table className={styles.table}><thead><tr>{["Project Number / Name", "Manual", "Procore", "myCOI", "Merge", "Project Status"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>
          {pageProjects.map((project) => {
            const assignment = byProject.get(project.id);
            return <tr key={project.id}>
              <td><strong>{project.project_number} · {project.project_name}</strong>{savingIds.has(project.id) ? <span role="status" className={styles.saving}>Saving...</span> : null}{rowErrors[project.id] ? <p role="alert" className={styles.error}>{rowErrors[project.id]}</p> : null}</td>
              {managedSources.map((source) => {
                const active = assignment?.ownership_sources.includes(source) ?? false;
                const control = controls?.find((item) => item.project_id === project.id && item.source === source);
                const canRestore = source === "MANUAL" || Boolean(control?.excluded);
                const description = active ? "Active" : control?.excluded ? control.present ? "Excluded" : "Excluded; no current source evidence" : "Not present";
                const permitted = active ? canEdit : canAdd;
                return <td key={source} data-label={sourceLabels[source]}><label className={styles.sourceControl} title={permitted ? description : `Project ${active ? "Edit" : "Add"} permission required`}><input type="checkbox" aria-label={`${source} ${project.project_number}`} checked={active} disabled={!controls || controlsLoading || savingIds.has(project.id) || !permitted || (!active && !canRestore)} onChange={() => void toggle(project, source)} /><span>{description}</span></label></td>;
              })}
              <td data-label="Project Status">{project.status}</td>
            </tr>;
          })}
        </tbody></table>{!pageProjects.length ? <p className="p-4 text-xs text-slate-500">No projects match your search and filter.</p> : null}</div>
        <div className={styles.pagination}><span>{filteredProjects.length ? `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, filteredProjects.length)} of ${filteredProjects.length}` : "0 projects"} · Page {currentPage} of {totalPages}</span><div><button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</button></div></div>
      </div>
      <footer className={styles.modalFooter}><p>Changes are saved immediately.</p><button type="button" className={styles.button} onClick={() => setManagementOpen(false)}>Close</button></footer>
    </dialog>, document.body) : null}
  </div>;
}
