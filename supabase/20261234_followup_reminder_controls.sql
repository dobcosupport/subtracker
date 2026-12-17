BEGIN;

ALTER TABLE public.contractor_followup_reminder_delivery_control
    ALTER COLUMN enabled SET DEFAULT true,
    ADD COLUMN in_app_enabled BOOLEAN NOT NULL DEFAULT true;

CREATE FUNCTION public.save_followup_reminder_control(p_actor UUID, p_control TEXT, p_enabled BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE actor public.user_profiles; result public.contractor_followup_reminder_delivery_control;
BEGIN
    SELECT * INTO actor FROM public.user_profiles WHERE auth_user_id = p_actor AND status = 'Active';
    IF NOT FOUND OR NOT (actor.system_administrator OR (actor.role = 'Administrator' AND EXISTS (
        SELECT 1 FROM public.role_permissions WHERE role = actor.role AND module = 'settings' AND can_manage))) THEN
        RAISE EXCEPTION 'Administrator permission required' USING ERRCODE = '42501';
    END IF;
    IF p_control NOT IN ('email', 'in_app') OR p_control IS NULL OR p_enabled IS NULL THEN
        RAISE EXCEPTION 'Invalid reminder control' USING ERRCODE = '22023';
    END IF;
    UPDATE public.contractor_followup_reminder_delivery_control SET
        enabled = CASE WHEN p_control = 'email' THEN p_enabled ELSE enabled END,
        in_app_enabled = CASE WHEN p_control = 'in_app' THEN p_enabled ELSE in_app_enabled END
    WHERE singleton RETURNING * INTO result;
    IF NOT FOUND THEN RAISE EXCEPTION 'Reminder controls are missing'; END IF;
    INSERT INTO public.administration_audit_log(user_id,user_name,user_email,action,object_type,object_id,object_label,details)
    VALUES(actor.auth_user_id,actor.name,actor.email,'Follow-Up Reminder Setting Updated',
        'followup_reminder_control',p_control,'Follow-Up Reminder Settings',jsonb_build_object('enabled',p_enabled));
    RETURN jsonb_build_object('email_enabled',result.enabled,'in_app_enabled',result.in_app_enabled);
END;
$$;

REVOKE ALL ON FUNCTION public.save_followup_reminder_control(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_followup_reminder_control(UUID, TEXT, BOOLEAN) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;