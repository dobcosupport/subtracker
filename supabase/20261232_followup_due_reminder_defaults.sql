BEGIN;

INSERT INTO public.contractor_followup_reminder_settings
    (followup_id, enabled, recipients, before_7_days, before_3_days, before_1_day, on_due_date, custom_date)
SELECT f.id, true,
       CASE
           WHEN f.created_by IS NOT NULL AND f.assigned_to IS NOT NULL THEN 'both'
           WHEN f.assigned_to IS NOT NULL THEN 'assignee'
           WHEN f.created_by IS NOT NULL THEN 'creator'
           ELSE 'assignee'
       END,
       false, false, false, true, NULL
FROM public.contractor_followups f
WHERE f.followup_date IS NOT NULL
  AND f.status IN ('Open', 'Waiting Response')
ON CONFLICT (followup_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.ensure_followup_due_reminder()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.followup_date IS NOT NULL AND NEW.status IN ('Open', 'Waiting Response') THEN
            INSERT INTO public.contractor_followup_reminder_settings
                (followup_id, enabled, recipients, before_7_days, before_3_days, before_1_day, on_due_date, custom_date)
            VALUES (
                NEW.id, true,
                CASE
                    WHEN NEW.created_by IS NOT NULL AND NEW.assigned_to IS NOT NULL THEN 'both'
                    WHEN NEW.assigned_to IS NOT NULL THEN 'assignee'
                    WHEN NEW.created_by IS NOT NULL THEN 'creator'
                    ELSE 'assignee'
                END,
                false, false, false, true, NULL
            )
            ON CONFLICT (followup_id) DO NOTHING;
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.followup_date IS DISTINCT FROM OLD.followup_date
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
        IF NEW.followup_date IS NOT NULL AND NEW.status IN ('Open', 'Waiting Response') THEN
            INSERT INTO public.contractor_followup_reminder_settings
                (followup_id, enabled, recipients, before_7_days, before_3_days, before_1_day, on_due_date, custom_date)
            VALUES (
                NEW.id, true,
                CASE
                    WHEN NEW.created_by IS NOT NULL AND NEW.assigned_to IS NOT NULL THEN 'both'
                    WHEN NEW.assigned_to IS NOT NULL THEN 'assignee'
                    WHEN NEW.created_by IS NOT NULL THEN 'creator'
                    ELSE 'assignee'
                END,
                false, false, false, true, NULL
            )
            ON CONFLICT (followup_id) DO NOTHING;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ensure_followup_due_reminder ON public.contractor_followups;
CREATE TRIGGER ensure_followup_due_reminder AFTER INSERT OR UPDATE ON public.contractor_followups
    FOR EACH ROW EXECUTE FUNCTION public.ensure_followup_due_reminder();

REVOKE ALL ON FUNCTION public.ensure_followup_due_reminder() FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
