BEGIN;

CREATE TABLE public.contractor_followup_reminder_settings (
    followup_id INTEGER PRIMARY KEY REFERENCES public.contractor_followups(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    recipients TEXT NOT NULL DEFAULT 'creator' CHECK (recipients IN ('creator', 'assignee', 'both')),
    before_7_days BOOLEAN NOT NULL DEFAULT false,
    before_3_days BOOLEAN NOT NULL DEFAULT false,
    before_1_day BOOLEAN NOT NULL DEFAULT false,
    on_due_date BOOLEAN NOT NULL DEFAULT false,
    custom_date DATE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.contractor_followup_reminder_delivery_control (
    singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
    enabled BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO public.contractor_followup_reminder_delivery_control(singleton) VALUES (true);

CREATE TABLE public.contractor_followup_reminder_deliveries (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    followup_id INTEGER REFERENCES public.contractor_followups(id) ON DELETE SET NULL,
    recipient_id UUID REFERENCES public.user_profiles(auth_user_id) ON DELETE SET NULL,
    due_date_snapshot DATE NOT NULL,
    scheduled_date DATE NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('reserved', 'accepted', 'failed', 'outcome_unknown', 'cancelled')),
    message_id UUID REFERENCES public.communication_messages(id) ON DELETE RESTRICT,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    error_message TEXT,
    UNIQUE (followup_id, recipient_id, due_date_snapshot, scheduled_date)
);

ALTER TABLE public.contractor_followup_reminder_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_followup_reminder_delivery_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_followup_reminder_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contractor_followup_reminder_settings, public.contractor_followup_reminder_delivery_control,
    public.contractor_followup_reminder_deliveries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.contractor_followup_reminder_settings TO authenticated;
GRANT SELECT ON public.contractor_followup_reminder_delivery_control, public.contractor_followup_reminder_deliveries TO authenticated;
CREATE POLICY followup_reminder_settings_view ON public.contractor_followup_reminder_settings
    FOR SELECT TO authenticated USING (public.user_has_module_permission('followups', 'view'));
CREATE POLICY followup_reminder_settings_insert ON public.contractor_followup_reminder_settings
    FOR INSERT TO authenticated WITH CHECK (public.user_has_module_permission('followups', 'edit'));
CREATE POLICY followup_reminder_settings_update ON public.contractor_followup_reminder_settings
    FOR UPDATE TO authenticated USING (public.user_has_module_permission('followups', 'edit'))
    WITH CHECK (public.user_has_module_permission('followups', 'edit'));
CREATE POLICY followup_reminder_control_view ON public.contractor_followup_reminder_delivery_control
    FOR SELECT TO authenticated USING (public.user_has_module_permission('followups', 'view'));
CREATE POLICY followup_reminder_deliveries_view ON public.contractor_followup_reminder_deliveries
    FOR SELECT TO authenticated USING (public.user_has_module_permission('followups', 'view'));

CREATE FUNCTION public.preview_followup_internal_reminders(p_followup INTEGER)
RETURNS TABLE (scheduled_date DATE, recipient_id UUID)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
    SELECT DISTINCT dates.scheduled_date, recipients.recipient_id
    FROM public.contractor_followups f
    JOIN public.contractor_followup_reminder_settings s ON s.followup_id = f.id
    CROSS JOIN LATERAL (VALUES
        (s.before_7_days, f.followup_date - 7),
        (s.before_3_days, f.followup_date - 3),
        (s.before_1_day, f.followup_date - 1),
        (s.on_due_date, f.followup_date),
        (s.custom_date IS NOT NULL, s.custom_date)
    ) AS dates(selected, scheduled_date)
    CROSS JOIN LATERAL (VALUES
        (CASE WHEN s.recipients IN ('creator', 'both') THEN f.created_by END),
        (CASE WHEN s.recipients IN ('assignee', 'both') THEN f.assigned_to END)
    ) AS recipients(recipient_id)
    WHERE f.id = p_followup AND f.status IN ('Open', 'Waiting Response') AND s.enabled
      AND dates.selected AND dates.scheduled_date IS NOT NULL AND recipients.recipient_id IS NOT NULL
    ORDER BY dates.scheduled_date, recipients.recipient_id;
$$;

REVOKE ALL ON FUNCTION public.preview_followup_internal_reminders(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_followup_internal_reminders(INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;