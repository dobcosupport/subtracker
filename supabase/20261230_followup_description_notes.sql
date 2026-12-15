BEGIN;

ALTER TABLE public.contractor_followups ADD COLUMN description TEXT;
ALTER TABLE public.contractor_followups DROP CONSTRAINT contractor_followups_status_check;
ALTER TABLE public.contractor_followups ADD CONSTRAINT contractor_followups_status_check
    CHECK (status IN ('Open', 'Waiting Response', 'Resolved', 'Closed', 'Cancelled'));

CREATE TABLE public.contractor_followup_notes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    followup_id INTEGER REFERENCES public.contractor_followups(id) ON DELETE SET NULL,
    original_followup_id INTEGER NOT NULL,
    body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 10000),
    created_by UUID REFERENCES public.user_profiles(auth_user_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX contractor_followup_notes_followup_id_idx ON public.contractor_followup_notes(followup_id, id DESC);

ALTER TABLE public.contractor_followup_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contractor_followup_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.contractor_followup_notes TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.contractor_followup_notes_id_seq TO authenticated;
CREATE POLICY contractor_followup_notes_view ON public.contractor_followup_notes
    FOR SELECT TO authenticated USING (public.user_has_module_permission('followups', 'view'));
CREATE POLICY contractor_followup_notes_add ON public.contractor_followup_notes
    FOR INSERT TO authenticated WITH CHECK (public.user_has_module_permission('followups', 'edit')
        AND EXISTS (SELECT 1 FROM public.contractor_followups f WHERE f.id = contractor_followup_notes.followup_id));

CREATE FUNCTION public.prepare_followup_note()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.followup_id IS NULL OR auth.uid() IS NULL THEN
        RAISE EXCEPTION 'A follow-up and authenticated author are required' USING ERRCODE = '23514';
    END IF;
    NEW.original_followup_id := NEW.followup_id;
    NEW.created_by := auth.uid();
    NEW.created_at := now();
    RETURN NEW;
END;
$$;
CREATE TRIGGER prepare_followup_note BEFORE INSERT ON public.contractor_followup_notes
    FOR EACH ROW EXECUTE FUNCTION public.prepare_followup_note();
REVOKE ALL ON FUNCTION public.prepare_followup_note() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;