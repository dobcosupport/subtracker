BEGIN;

ALTER TABLE public.contractor_followup_reminder_deliveries
    ADD COLUMN delivery_token UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE;

CREATE FUNCTION public.claim_followup_internal_reminders(p_settings_revision INTEGER, p_limit INTEGER DEFAULT 1)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE settings public.communication_channel_settings; item RECORD; locked_followup public.contractor_followups;
    recipient public.user_profiles; token UUID; result JSONB := '[]'::jsonb; control_enabled BOOLEAN;
BEGIN
    IF p_limit IS DISTINCT FROM 1 OR p_settings_revision IS NULL THEN
        RAISE EXCEPTION 'Invalid reminder batch configuration' USING ERRCODE = '22023';
    END IF;
    SELECT enabled INTO control_enabled FROM public.contractor_followup_reminder_delivery_control WHERE singleton FOR SHARE;
    IF NOT coalesce(control_enabled, false) THEN RETURN result; END IF;
    SELECT * INTO settings FROM public.communication_channel_settings WHERE channel = 'email' FOR SHARE;
    IF NOT FOUND OR settings.revision IS DISTINCT FROM p_settings_revision OR NOT settings.enabled
       OR NOT settings.automated_enabled OR NOT settings.internal_email_enabled
       OR settings.provider IS DISTINCT FROM 'microsoft_365' OR settings.from_address IS NULL THEN RETURN result; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.microsoft_email_connection_state WHERE channel = 'email'
        AND settings_revision = settings.revision AND authentication_status = 'Verified' AND delivery_status = 'Accepted by Graph') THEN RETURN result; END IF;

    FOR item IN
        SELECT f.id AS followup_id, f.followup_date AS due_date, candidate.scheduled_date, candidate.recipient_id
        FROM public.contractor_followups f
        CROSS JOIN LATERAL public.preview_followup_internal_reminders(f.id) candidate
        JOIN public.user_profiles u ON u.auth_user_id = candidate.recipient_id
                WHERE candidate.scheduled_date = (now() AT TIME ZONE 'America/New_York')::date AND f.status IN ('Open', 'Waiting Response')
                    AND public.followup_expiration_source_current(f.id)
          AND u.status = 'Active' AND u.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
                    AND (u.system_administrator OR (EXISTS (SELECT 1 FROM public.role_permissions r
                        WHERE r.role = u.role AND r.module = 'followups' AND r.can_view)
                        AND EXISTS (SELECT 1 FROM public.role_permissions r WHERE r.role = u.role AND r.module = 'contractors' AND r.can_view)))
                    AND NOT EXISTS (SELECT 1 FROM public.dobco_contacts d WHERE lower(d.email) = lower(u.email)
                        AND (NOT d.is_active OR NOT d.receives_internal_email))
                    AND NOT EXISTS (SELECT 1 FROM public.contractor_contacts c WHERE lower(c.email) = lower(u.email)
                        AND (NOT c.is_active OR NOT c.receives_compliance_email))
          AND NOT EXISTS (SELECT 1 FROM public.contractor_followup_reminder_deliveries d
            WHERE d.followup_id = f.id AND d.recipient_id = candidate.recipient_id
              AND d.due_date_snapshot = f.followup_date AND d.scheduled_date = candidate.scheduled_date)
        ORDER BY candidate.scheduled_date, f.id, candidate.recipient_id LIMIT p_limit
    LOOP
        SELECT * INTO locked_followup FROM public.contractor_followups WHERE id = item.followup_id FOR UPDATE;
        IF NOT FOUND OR locked_followup.followup_date IS DISTINCT FROM item.due_date
           OR locked_followup.status NOT IN ('Open', 'Waiting Response') THEN CONTINUE; END IF;
        PERFORM 1 FROM public.contractor_followup_reminder_settings WHERE followup_id = item.followup_id FOR SHARE;
        IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.preview_followup_internal_reminders(item.followup_id) x
            WHERE x.recipient_id = item.recipient_id AND x.scheduled_date = item.scheduled_date) THEN CONTINUE; END IF;
        SELECT * INTO recipient FROM public.user_profiles WHERE auth_user_id = item.recipient_id FOR SHARE;
        PERFORM 1 FROM public.role_permissions WHERE role = recipient.role AND module IN ('followups', 'contractors') FOR SHARE;
        IF recipient.auth_user_id IS NULL OR recipient.status <> 'Active' OR recipient.email IS NULL
           OR recipient.email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
                     OR NOT (recipient.system_administrator OR (EXISTS (SELECT 1 FROM public.role_permissions r
                         WHERE r.role = recipient.role AND r.module = 'followups' AND r.can_view)
                         AND EXISTS (SELECT 1 FROM public.role_permissions r WHERE r.role = recipient.role AND r.module = 'contractors' AND r.can_view))) THEN CONTINUE; END IF;
        PERFORM 1 FROM public.dobco_contacts WHERE lower(email) = lower(recipient.email) FOR SHARE;
        PERFORM 1 FROM public.contractor_contacts WHERE lower(email) = lower(recipient.email) FOR SHARE;
        IF EXISTS (SELECT 1 FROM public.dobco_contacts WHERE lower(email) = lower(recipient.email)
              AND (NOT is_active OR NOT receives_internal_email))
           OR EXISTS (SELECT 1 FROM public.contractor_contacts WHERE lower(email) = lower(recipient.email)
              AND (NOT is_active OR NOT receives_compliance_email)) THEN CONTINUE; END IF;
        INSERT INTO public.contractor_followup_reminder_deliveries(followup_id,recipient_id,due_date_snapshot,scheduled_date,state)
        VALUES(item.followup_id,item.recipient_id,item.due_date,item.scheduled_date,'reserved')
        ON CONFLICT (followup_id,recipient_id,due_date_snapshot,scheduled_date) DO NOTHING RETURNING delivery_token INTO token;
        IF token IS NULL THEN CONTINUE; END IF;
        result := result || jsonb_build_array(jsonb_build_object('token',token,'recipient',recipient.email,
            'followup_id',locked_followup.id,'contractor',(SELECT company_name FROM public.contractors WHERE id=locked_followup.contractor_id),
            'subject',locked_followup.subject,'due_date',locked_followup.followup_date,'status',locked_followup.status));
        token := NULL;
    END LOOP;
    RETURN result;
END;
$$;

CREATE FUNCTION public.confirm_followup_internal_reminder(p_token UUID, p_recipient TEXT, p_settings_revision INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE delivery public.contractor_followup_reminder_deliveries; item public.contractor_followups;
        recipient public.user_profiles; settings public.communication_channel_settings; control_enabled BOOLEAN;
BEGIN
        SELECT * INTO delivery FROM public.contractor_followup_reminder_deliveries WHERE delivery_token = p_token FOR UPDATE;
        IF NOT FOUND OR delivery.state <> 'reserved' THEN RETURN false; END IF;
        SELECT enabled INTO control_enabled FROM public.contractor_followup_reminder_delivery_control WHERE singleton FOR SHARE;
        SELECT * INTO settings FROM public.communication_channel_settings WHERE channel = 'email' FOR SHARE;
        SELECT * INTO item FROM public.contractor_followups WHERE id = delivery.followup_id FOR UPDATE;
        PERFORM 1 FROM public.contractor_followup_reminder_settings WHERE followup_id = delivery.followup_id FOR SHARE;
        SELECT * INTO recipient FROM public.user_profiles WHERE auth_user_id = delivery.recipient_id FOR SHARE;
        PERFORM 1 FROM public.role_permissions WHERE role = recipient.role AND module IN ('followups', 'contractors') FOR SHARE;
        PERFORM 1 FROM public.dobco_contacts WHERE lower(email) = lower(p_recipient) FOR SHARE;
        PERFORM 1 FROM public.contractor_contacts WHERE lower(email) = lower(p_recipient) FOR SHARE;
        IF NOT coalesce(control_enabled, false) OR settings.revision IS DISTINCT FROM p_settings_revision
             OR NOT coalesce(settings.enabled AND settings.automated_enabled AND settings.internal_email_enabled, false)
             OR settings.provider IS DISTINCT FROM 'microsoft_365' OR settings.from_address IS NULL
             OR NOT EXISTS (SELECT 1 FROM public.microsoft_email_connection_state WHERE channel = 'email'
                 AND settings_revision = settings.revision AND authentication_status = 'Verified' AND delivery_status = 'Accepted by Graph')
             OR item.id IS NULL OR item.status NOT IN ('Open', 'Waiting Response') OR item.followup_date IS DISTINCT FROM delivery.due_date_snapshot
            OR NOT public.followup_expiration_source_current(item.id)
             OR delivery.scheduled_date IS DISTINCT FROM (now() AT TIME ZONE 'America/New_York')::date
             OR recipient.auth_user_id IS NULL OR recipient.status <> 'Active' OR recipient.email IS DISTINCT FROM p_recipient
             OR NOT (recipient.system_administrator OR (EXISTS (SELECT 1 FROM public.role_permissions r
                 WHERE r.role = recipient.role AND r.module = 'followups' AND r.can_view)
                 AND EXISTS (SELECT 1 FROM public.role_permissions r WHERE r.role = recipient.role AND r.module = 'contractors' AND r.can_view)))
             OR NOT EXISTS (SELECT 1 FROM public.preview_followup_internal_reminders(item.id) x
                 WHERE x.recipient_id = delivery.recipient_id AND x.scheduled_date = delivery.scheduled_date)
             OR EXISTS (SELECT 1 FROM public.dobco_contacts WHERE lower(email) = lower(p_recipient) AND (NOT is_active OR NOT receives_internal_email))
             OR EXISTS (SELECT 1 FROM public.contractor_contacts WHERE lower(email) = lower(p_recipient) AND (NOT is_active OR NOT receives_compliance_email)) THEN
                UPDATE public.contractor_followup_reminder_deliveries SET state = 'cancelled', error_message = 'Eligibility changed before delivery.', recorded_at = now()
                    WHERE id = delivery.id;
                RETURN false;
        END IF;
        RETURN true;
END;
$$;

CREATE FUNCTION public.finish_followup_internal_reminder(p_token UUID, p_outcome TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF p_outcome IS NULL OR p_outcome NOT IN ('accepted', 'authentication_failed', 'identity_configuration', 'graph_rejected', 'outcome_unknown') THEN
        RAISE EXCEPTION 'Invalid reminder outcome' USING ERRCODE = '22023';
    END IF;
    UPDATE public.contractor_followup_reminder_deliveries SET
        state = CASE p_outcome WHEN 'accepted' THEN 'accepted' WHEN 'outcome_unknown' THEN 'outcome_unknown' ELSE 'failed' END,
        error_message = CASE WHEN p_outcome = 'accepted' THEN NULL ELSE p_outcome END,
        recorded_at = now()
    WHERE delivery_token = p_token AND state = 'reserved';
    IF NOT FOUND THEN RAISE EXCEPTION 'Reminder reservation is unavailable' USING ERRCODE = 'PT409'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_followup_internal_reminders(INTEGER, INTEGER), public.confirm_followup_internal_reminder(UUID, TEXT, INTEGER), public.finish_followup_internal_reminder(UUID, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_followup_internal_reminders(INTEGER, INTEGER), public.confirm_followup_internal_reminder(UUID, TEXT, INTEGER), public.finish_followup_internal_reminder(UUID, TEXT) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;