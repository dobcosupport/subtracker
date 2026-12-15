BEGIN;

CREATE OR REPLACE FUNCTION public.validate_followup_identity()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF auth.uid() IS NOT NULL THEN
            NEW.created_by := auth.uid();
        ELSIF NEW.created_by IS NULL AND NEW.origin_communication_id IS NOT NULL THEN
            SELECT created_by INTO NEW.created_by
            FROM public.communication_messages
            WHERE id = NEW.origin_communication_id;
        END IF;

        IF NEW.assigned_to IS NULL THEN
            NEW.assigned_to := NEW.created_by;
        END IF;
    ELSIF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'Follow-up creator cannot be changed' USING ERRCODE = '23514';
    END IF;

    IF NEW.assigned_to IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
       AND NOT EXISTS (
           SELECT 1
           FROM public.user_profiles p
           WHERE p.auth_user_id = NEW.assigned_to
             AND p.auth_user_id IS NOT NULL
             AND p.status = 'Active'
       ) THEN
        RAISE EXCEPTION 'Assigned user must be an active SubTracker user' USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_followup_identity() FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
