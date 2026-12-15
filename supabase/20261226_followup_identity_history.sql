BEGIN;

ALTER TABLE public.contractor_followups
    ADD COLUMN priority TEXT NOT NULL DEFAULT 'Normal'
        CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
    ADD COLUMN created_by UUID REFERENCES public.user_profiles(auth_user_id) ON DELETE SET NULL,
    ADD COLUMN assigned_to UUID REFERENCES public.user_profiles(auth_user_id) ON DELETE SET NULL;

CREATE TABLE public.contractor_followup_history (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    followup_id INTEGER REFERENCES public.contractor_followups(id) ON DELETE SET NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_id UUID REFERENCES public.user_profiles(auth_user_id) ON DELETE SET NULL,
    action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE')),
    previous_values JSONB,
    current_values JSONB NOT NULL
);

CREATE INDEX contractor_followup_history_followup_id_idx
    ON public.contractor_followup_history (followup_id, id DESC);

ALTER TABLE public.contractor_followup_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contractor_followup_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contractor_followup_history TO authenticated;
CREATE POLICY contractor_followup_history_view ON public.contractor_followup_history
    FOR SELECT TO authenticated USING (public.user_has_module_permission('followups', 'view'));

CREATE FUNCTION public.validate_followup_identity()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.created_by := auth.uid();
        IF NEW.created_by IS NULL AND NEW.origin_communication_id IS NOT NULL THEN
            SELECT created_by INTO NEW.created_by FROM public.communication_messages WHERE id = NEW.origin_communication_id;
        END IF;
        ELSIF NEW.created_by IS DISTINCT FROM OLD.created_by
            AND NOT (NEW.created_by IS NULL AND OLD.created_by IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE auth_user_id = OLD.created_by)) THEN
        RAISE EXCEPTION 'Follow-up creator cannot be changed' USING ERRCODE = '23514';
    END IF;
    IF NEW.assigned_to IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
             AND NOT EXISTS (SELECT 1 FROM public.user_profiles p
                 LEFT JOIN public.role_permissions r ON r.role = p.role AND r.module = 'followups'
                 LEFT JOIN public.role_permissions c ON c.role = p.role AND c.module = 'contractors'
                 WHERE p.auth_user_id = NEW.assigned_to AND p.status = 'Active'
                     AND (p.system_administrator OR (r.can_view AND c.can_view))) THEN
                RAISE EXCEPTION 'Assigned user must be active and able to view Follow-Ups and Contractors' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER validate_followup_identity BEFORE INSERT OR UPDATE ON public.contractor_followups
    FOR EACH ROW EXECUTE FUNCTION public.validate_followup_identity();

CREATE FUNCTION public.record_followup_history()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
    INSERT INTO public.contractor_followup_history (followup_id, actor_id, action, previous_values, current_values)
    VALUES (NEW.id, CASE WHEN TG_OP = 'INSERT' THEN coalesce(auth.uid(), NEW.created_by) ELSE auth.uid() END,
        TG_OP, CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END, to_jsonb(NEW));
    RETURN NEW;
END;
$$;

CREATE TRIGGER record_followup_history AFTER INSERT OR UPDATE ON public.contractor_followups
    FOR EACH ROW EXECUTE FUNCTION public.record_followup_history();

REVOKE ALL ON FUNCTION public.validate_followup_identity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_followup_history() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;