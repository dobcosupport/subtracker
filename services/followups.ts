import { supabase } from "@/lib/supabase";
import { readJson } from "@/lib/communication-compose-client";
import type { FollowupEmailOrigin } from "@/lib/followup-email";
import type { ContractorFollowup, FollowupMethod, FollowupStatus } from "@/types/database";

export type DashboardFollowup = Pick<ContractorFollowup,
  "id" | "contractor_id" | "followup_date" | "followup_method" | "compliance_record_id" | "compliance_type_id" | "insurance_item_key" | "insurance_policy_id" | "subject" | "description" | "notes" | "status" | "created_at" | "email_origin" | "priority" | "created_by" | "assigned_to"
> & { contractor: { company_name: string }; related_type?: { compliance_name: string } | null;
  related_record?: { compliance_types: { compliance_name: string } | null } | null;
  reminder_status?: "Configured" | "Off" | "Unavailable" };

async function withEmailOrigins<T extends { id: number }>(rows: T[]) {
  try {
    const enriched: (T & { email_origin: FollowupEmailOrigin | null })[] = [];
    for (let start = 0; start < rows.length; start += 200) {
      const batch = rows.slice(start, start + 200);
      const { origins } = await readJson<{ origins: Record<number, FollowupEmailOrigin | null> }>(
        `/api/followups/email-origins?${new URLSearchParams({ ids: batch.map(row => row.id).join(",") })}`);
      if (!origins || batch.some(row => !Object.hasOwn(origins, row.id))) throw new Error("Follow-Up Email Sent could not be verified. Refresh to reload.");
      enriched.push(...batch.map(row => ({ ...row, email_origin: origins[row.id] })));
    }
    return { data: enriched, error: null };
  } catch (error) {
    return { data: null, error: { message: error instanceof Error ? error.message : "Unable to load Follow-Up Email Sent." } };
  }
}

async function withReminderStatus(rows: DashboardFollowup[]) {
  const statuses = new Map<number, boolean>();
  for (let start = 0; start < rows.length; start += 200) {
    const batch = rows.slice(start, start + 200);
    const { data, error } = await supabase.from("contractor_followup_reminder_settings")
      .select("followup_id,enabled").in("followup_id", batch.map(row => row.id));
    if (error && ["42P01", "PGRST205"].includes(error.code)) {
      return { data: rows.map(row => ({ ...row, reminder_status: "Unavailable" as const })), error: null };
    }
    if (error || !data) return { data: null, error: { message: error?.message ?? "Unable to load Follow-Up reminder status." } };
    for (const setting of data) {
      if (typeof setting.followup_id !== "number" || typeof setting.enabled !== "boolean") return { data: null, error: { message: "Invalid Follow-Up reminder status." } };
      statuses.set(setting.followup_id, setting.enabled);
    }
  }
  return { data: rows.map(row => ({ ...row, reminder_status: statuses.get(row.id) ? "Configured" as const : "Off" as const })), error: null };
}

async function getDashboardFollowups(includeClosed: boolean): Promise<{
  data: DashboardFollowup[] | null;
  error: { message: string } | null;
  identityAvailable?: boolean;
  insurancePolicyAvailable?: boolean;
  notesAvailable?: boolean;
}> {
  const followups: DashboardFollowup[] = [];
  let identityAvailable = true;
  let insurancePolicyAvailable = true;
  let notesAvailable = true;
  for (let start = 0; ; start += 500) {
    const { data, error } = await supabase
      .from("contractor_followups")
      .select(`id,contractor_id,followup_date,followup_method,compliance_record_id,compliance_type_id,insurance_item_key,subject,${notesAvailable ? "description," : ""}notes,status,created_at,${identityAvailable ? "priority,created_by,assigned_to," : ""}${insurancePolicyAvailable ? "insurance_policy_id," : ""}related_type:compliance_types(compliance_name),related_record:compliance_records(compliance_types(compliance_name)),contractor:contractors!inner(company_name)`)
      .in("status", includeClosed ? ["Open", "Waiting Response", "Resolved", "Closed", "Cancelled"] : ["Open", "Waiting Response"])
      .order("followup_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(start, start + 499)
      .returns<DashboardFollowup[]>();
    if (error && start === 0 && identityAvailable && ["42703", "PGRST204"].includes(error.code)
      && /priority|created_by|assigned_to/i.test(error.message)) {
      identityAvailable = false;
      start -= 500;
      continue;
    }
    if (error && start === 0 && insurancePolicyAvailable && ["42703", "PGRST204"].includes(error.code)
      && /insurance_policy_id/i.test(error.message)) {
      insurancePolicyAvailable = false;
      start -= 500;
      continue;
    }
    if (error && start === 0 && notesAvailable && ["42703", "PGRST204"].includes(error.code)
      && /description/i.test(error.message)) {
      notesAvailable = false;
      start -= 500;
      continue;
    }
    if (error) return { data: null, error: { message: error.message } };
    if (!data) return { data: null, error: { message: "Unable to load open follow-ups." } };
    followups.push(...data);
    if (data.length < 500) {
      const enriched = await withEmailOrigins(followups);
      if (enriched.error || !enriched.data || !includeClosed) return { ...enriched, identityAvailable, insurancePolicyAvailable, notesAvailable };
      return { ...await withReminderStatus(enriched.data), identityAvailable, insurancePolicyAvailable, notesAvailable };
    }
  }
}

export const getOpenFollowups = () => getDashboardFollowups(false);
export const getAllDashboardFollowups = () => getDashboardFollowups(true);

export async function getFollowupCapabilities() {
  const [identity, description, policy] = await Promise.all([
    supabase.from("contractor_followups").select("priority,assigned_to").limit(1),
    supabase.from("contractor_followups").select("description").limit(1),
    supabase.from("contractor_followups").select("insurance_policy_id").limit(1),
  ]);
  const missing = (error: { code?: string; message: string } | null, fields: RegExp) =>
    Boolean(error && ["42703", "PGRST204"].includes(error.code ?? "") && fields.test(error.message));
  if (identity.error && !missing(identity.error, /priority|assigned_to/i)) return { data: null, error: { message: identity.error.message } };
  if (description.error && !missing(description.error, /description/i)) return { data: null, error: { message: description.error.message } };
  if (policy.error && !missing(policy.error, /insurance_policy_id/i)) return { data: null, error: { message: policy.error.message } };
  return { data: { identity: !identity.error, description: !description.error, policy: !policy.error }, error: null };
}

export interface FollowupHistoryEntry {
  id: number;
  recorded_at: string;
  actor_id: string | null;
  action: "INSERT" | "UPDATE";
  previous_values: Record<string, unknown> | null;
  current_values: Record<string, unknown>;
}

export interface FollowupNote {
  id: number;
  body: string;
  created_by: string | null;
  created_at: string;
}

export async function getFollowupNotes(id: number) {
  const { data, error } = await supabase.from("contractor_followup_notes")
    .select("id,body,created_by,created_at").eq("followup_id", id).order("id", { ascending: false }).limit(100);
  return { data: data as FollowupNote[] | null, error: error ? { message: error.message } : null };
}

export async function addFollowupNote(id: number, body: string) {
  const { data, error } = await supabase.from("contractor_followup_notes")
    .insert({ followup_id: id, body }).select("id").single();
  return { error: error ? { message: error.message } : data ? null : { message: "Follow-Up note was not saved." } };
}

export interface FollowupReminderSettings {
  followup_id: number;
  enabled: boolean;
  recipients: "creator" | "assignee" | "both";
  before_7_days: boolean;
  before_3_days: boolean;
  before_1_day: boolean;
  on_due_date: boolean;
  custom_date: string | null;
}

export interface FollowupReminderDelivery {
  id: number;
  recipient_id: string | null;
  scheduled_date: string;
  state: string;
  recorded_at: string;
  error_message: string | null;
}

export async function getFollowupReminders(id: number) {
  const [settings, control, deliveries] = await Promise.all([
    supabase.from("contractor_followup_reminder_settings").select("followup_id,enabled,recipients,before_7_days,before_3_days,before_1_day,on_due_date,custom_date").eq("followup_id", id).maybeSingle(),
    supabase.from("contractor_followup_reminder_delivery_control").select("enabled").eq("singleton", true).single(),
    supabase.from("contractor_followup_reminder_deliveries").select("id,recipient_id,scheduled_date,state,recorded_at,error_message").eq("followup_id", id).order("id", { ascending: false }).limit(100),
  ]);
  const error = settings.error ?? control.error ?? deliveries.error;
  if (error || !control.data || typeof control.data.enabled !== "boolean" || !deliveries.data) return { data: null, error: { message: error?.message ?? "Unable to load reminder configuration." } };
  return { data: { settings: settings.data as FollowupReminderSettings | null, deliveryEnabled: control.data.enabled as boolean,
    deliveries: deliveries.data as FollowupReminderDelivery[] }, error: null };
}

export async function saveFollowupReminders(settings: FollowupReminderSettings) {
  const { data, error } = await supabase.from("contractor_followup_reminder_settings")
    .upsert(settings, { onConflict: "followup_id" }).select("followup_id").single();
  return { error: error ? { message: error.message } : data ? null : { message: "Reminder settings were not saved." } };
}

export async function getFollowupHistory(id: number): Promise<{
  data: FollowupHistoryEntry[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await supabase.from("contractor_followup_history")
    .select("id,recorded_at,actor_id,action,previous_values,current_values")
    .eq("followup_id", id).order("id", { ascending: false }).limit(100);
  return { data: data as FollowupHistoryEntry[] | null, error: error ? { message: error.message } : null };
}

export async function searchFollowupContractors(search: string): Promise<{
  data: { id: number; company_name: string }[] | null;
  error: { message: string } | null;
}> {
  const term = search.trim();
  if (term.length < 2) return { data: [], error: null };
  const { data, error } = await supabase.from("contractors")
    .select("id,company_name")
    .eq("active", true)
    .is("merged_into_contractor_id", null)
    .ilike("company_name", `%${term.replace(/[\\%_]/g, "\\$&")}%`)
    .order("company_name")
    .limit(25);
  return { data, error: error ? { message: error.message } : null };
}

export async function getFollowups(): Promise<{
  data: ContractorFollowup[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await supabase
    .from("contractor_followups")
    .select("*, related_type:compliance_types(compliance_name)")
    .order("followup_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error || !data) return { data: null, error: { message: error?.message ?? "Unable to load follow-ups." } };
  return withEmailOrigins(data as ContractorFollowup[]);
}

export async function getFollowupsForContractor(contractorId: number): Promise<{
  data: ContractorFollowup[] | null;
  error: { message: string } | null;
}> {
  const { data, error } = await supabase
    .from("contractor_followups")
    .select("*, related_type:compliance_types(compliance_name)")
    .eq("contractor_id", contractorId)
    .order("followup_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error || !data) return { data: null, error: { message: error?.message ?? "Unable to load contractor follow-ups." } };
  return withEmailOrigins(data as ContractorFollowup[]);
}

export async function createFollowup(
  followup: Omit<ContractorFollowup, "id" | "created_at" | "updated_at" | "related_type" | "email_origin">
): Promise<{
  data: ContractorFollowup[] | null;
  error: { message: string } | null;
}> {
  try {
    const result = await readJson<{ followup: ContractorFollowup }>("/api/followups", {
      method: "POST",
      body: JSON.stringify(followup),
    });
    return { data: [result.followup], error: null };
  } catch (error) {
    return { data: null, error: { message: error instanceof Error ? error.message : "Unable to create Follow-Up." } };
  }
}

export async function updateFollowup(
  id: number,
  updates: Pick<ContractorFollowup, "followup_date" | "followup_method" | "compliance_record_id" | "compliance_type_id" | "insurance_item_key" | "insurance_policy_id" | "subject" | "description" | "notes" | "status" | "priority" | "assigned_to">
): Promise<{
  data: ContractorFollowup[] | null;
  error: { message: string } | null;
}> {
  const { data, error, count } = await supabase
    .from("contractor_followups")
    .update(updates, { count: "exact" })
    .eq("id", id)
    .select();

  if (!error && count === 0) {
    return { data: null, error: { message: "Follow-up was not updated. It may no longer exist or you may not have permission to edit it." } };
  }

  return {
    data: (data as ContractorFollowup[] | null) ?? null,
    error: error ? { message: error.message } : null,
  };
}

export async function updateFollowupStatus(id: number, status: FollowupStatus): Promise<{ error: { message: string } | null }> {
  const { error, count } = await supabase.from("contractor_followups")
    .update({ status }, { count: "exact" }).eq("id", id).select("id");
  if (error) return { error: { message: error.message } };
  return { error: count === 1 ? null : { message: "Follow-up was not updated. It may no longer exist or you may not have permission to edit it." } };
}

export const followupMethods: FollowupMethod[] = ["Email", "Phone", "Meeting", "Text", "Other"];
export const followupStatuses: FollowupStatus[] = ["Open", "Waiting Response", "Resolved", "Closed", "Cancelled"];