import { supabase } from "@/lib/supabase";
import type { Assignment, ContractorProject } from "@/types/database";

export type AssignmentSource = "MANUAL" | "PROCORE" | "MYCOI" | "MERGE";
export type AssignmentSourceControl = { project_id: number; source: AssignmentSource; present: boolean; excluded: boolean; revision: number };
export type AssignmentControlSnapshot = { assignments: Assignment[]; controls: AssignmentSourceControl[] };
export type AssignmentProjectChange = {
  project_id: number;
  expected_assignment_id: number | null;
  expected_sources: string[];
  expected_controls: Omit<AssignmentSourceControl, "project_id">[];
  changes: { source: AssignmentSource; included: boolean }[];
};

export async function getAssignmentSourceControls(contractorId: number): Promise<{
  data: AssignmentSourceControl[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await supabase.rpc("get_project_assignment_source_controls", { p_contractor: contractorId });
  return { data: (data as AssignmentSourceControl[] | null) ?? null, error: error ? { message: error.message } : null };
}

export async function setAssignmentSourceControl(
  contractorId: number, projectId: number, source: AssignmentSource, included: boolean,
  expectedSources: string[], confirmLast: boolean,
): Promise<{ error: { message: string } | null }> {
  const { error } = await supabase.rpc("set_project_assignment_control", {
    p_contractor: contractorId, p_project: projectId, p_source: source, p_included: included,
    p_expected_sources: expectedSources, p_confirm_last: confirmLast,
  });
  return { error: error ? { message: error.message } : null };
}

export async function saveAssignmentSourceControls(
  contractorId: number, projects: AssignmentProjectChange[], confirmLast: boolean,
): Promise<{ error: { message: string } | null }> {
  const { error } = await supabase.rpc("save_project_assignment_controls", {
    p_contractor: contractorId, p_projects: projects, p_confirm_last: confirmLast,
  });
  return { error: error ? { message: error.message } : null };
}

const assignmentSelect =
  "id, contractor_id, project_id, assigned_date, removed_date, ended_at, ended_by, end_reason, active, ownership_sources, manual_owned, mycoi_owned, created_at, contractors(company_name), projects(project_number, project_name, status, completed_at, completed_by, cancelled_at, cancelled_by)";
const currentAssignmentSelect = assignmentSelect.replace("projects(", "projects!inner(");

// Sort assignments by project number in ascending numeric order.
// Numeric collation makes "24-101" sort after "24-015" (natural sort).
export function sortAssignmentsByProjectNumber(assignments: Assignment[]): Assignment[] {
  return [...assignments].sort((left, right) =>
    (left.projects?.project_number ?? "").localeCompare(right.projects?.project_number ?? "", undefined, { numeric: true, sensitivity: "base" })
  );
}

type AssignmentInput = Omit<ContractorProject, "id" | "created_at" | "removed_date" | "manual_owned" | "mycoi_owned" | "ownership_sources"> & {
  removed_date?: string | null;
};

export async function getAssignments(): Promise<{
  data: Assignment[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await supabase
    .from("contractor_projects")
    .select(currentAssignmentSelect)
    .eq("active", true)
    .in("projects.status", ["Active", "Pending", "On Hold"])
    .order("assigned_date", { ascending: false });

  return {
    data: (data as Assignment[] | null) ?? null,
    error: error ? { message: error.message } : null,
  };
}

export async function createAssignment(
  assignment: AssignmentInput
): Promise<{
  data: ContractorProject[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await supabase.rpc("set_manual_project_assignment", {
    p_contractor: assignment.contractor_id, p_project: assignment.project_id,
    p_owned: assignment.active, p_assigned: assignment.assigned_date,
  });

  return {
    data: (data as ContractorProject[] | null) ?? null,
    error: error ? { message: error.message } : null,
  };
}

export async function getAssignmentsForContractor(contractorId: number): Promise<{
  data: Assignment[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await supabase
    .from("contractor_projects")
    .select(currentAssignmentSelect)
    .eq("contractor_id", contractorId)
    .eq("active", true)
    .in("projects.status", ["Active", "Pending", "On Hold"])
    .order("assigned_date", { ascending: false });

  return {
    data: sortAssignmentsByProjectNumber((data as Assignment[] | null) ?? []),
    error: error ? { message: error.message } : null,
  };
}

export async function getAssignmentsForContractors(contractorIds: number[]): Promise<{
  data: Assignment[] | null;
  error: { message: string } | null;
}> {
  const ids = [...new Set(contractorIds)];
  const assignments: Assignment[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase
        .from("contractor_projects")
        .select(currentAssignmentSelect)
        .in("contractor_id", batch)
        .eq("active", true)
        .in("projects.status", ["Active", "Pending", "On Hold"])
        .order("id")
        .range(offset, offset + 999)
        .returns<Assignment[]>();
      if (error) return { data: null, error: { message: error.message } };
      const rows = data ?? [];
      assignments.push(...rows);
      if (rows.length < 1000) break;
    }
  }
  return { data: sortAssignmentsByProjectNumber(assignments), error: null };
}

export async function getAssignmentHistoryForContractor(contractorId: number): Promise<{
  data: Assignment[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await supabase
    .from("contractor_projects")
    .select(assignmentSelect)
    .eq("contractor_id", contractorId)
    .order("assigned_date", { ascending: false });

  return {
    data: sortAssignmentsByProjectNumber((data as Assignment[] | null) ?? []),
    error: error ? { message: error.message } : null,
  };
}

export async function deactivateAssignment(id: number): Promise<{
  error: { message: string } | null;
}> {
  const { data: assignment, error: readError } = await supabase.from("contractor_projects")
    .select("contractor_id, project_id").eq("id", id).single();
  if (readError) return { error: { message: readError.message } };
  const { error } = await supabase.rpc("set_manual_project_assignment", {
    p_contractor: assignment.contractor_id, p_project: assignment.project_id, p_owned: false,
  });

  return { error: error ? { message: error.message } : null };
}