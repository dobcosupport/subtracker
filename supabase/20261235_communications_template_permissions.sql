BEGIN;

ALTER TABLE public.role_permissions DROP CONSTRAINT IF EXISTS role_permissions_module_check;
ALTER TABLE public.role_permissions ADD CONSTRAINT role_permissions_module_check CHECK (module IN (
    'dashboard', 'contractors', 'compliance', 'insurance', 'followups', 'projects',
    'tiered_subs', 'reports', 'imports', 'documents', 'activity', 'users', 'roles',
    'audit', 'settings', 'compliance_sync', 'compliance_review',
    'communications_summary', 'communications_content', 'communications_delivery',
    'communications_templates', 'company_merge'
));

CREATE OR REPLACE FUNCTION public.communication_template_permission_allowed(p_actor UUID, p_action TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.user_profiles u
        JOIN public.role_permissions r ON r.role=u.role AND r.module='communications_templates'
        WHERE u.auth_user_id=p_actor AND u.status='Active'
          AND CASE p_action
            WHEN 'view' THEN r.can_view
            WHEN 'add' THEN r.can_add
            WHEN 'edit' THEN r.can_edit
            WHEN 'delete' THEN r.can_delete
            WHEN 'manage' THEN r.can_manage
            ELSE FALSE END
    ) OR EXISTS (
        SELECT 1 FROM public.user_profiles
        WHERE auth_user_id=p_actor AND status='Active' AND system_administrator
    );
$$;
REVOKE ALL ON FUNCTION public.communication_template_permission_allowed(UUID,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.communication_template_permission_allowed(UUID,TEXT) TO service_role;

DROP FUNCTION IF EXISTS public.save_communication_template_before_actions(UUID,UUID,JSONB);
CREATE FUNCTION public.save_communication_template_before_actions(p_actor UUID,p_id UUID,p_input JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result_id UUID; current_revision INTEGER;
BEGIN
    IF p_input IS NULL OR jsonb_typeof(p_input) <> 'object'
      OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_input) k WHERE k NOT IN ('name','category','channel','subject','body','is_active','revision'))
      OR jsonb_typeof(p_input->'name') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_input->'body') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_input->'is_active') IS DISTINCT FROM 'boolean'
      OR p_input->>'category' IS NULL OR p_input->>'channel' IS NULL THEN
        RAISE EXCEPTION 'Invalid template configuration' USING ERRCODE='22023';
    END IF;
    IF p_id IS NOT NULL THEN
        SELECT revision INTO current_revision FROM public.communication_templates WHERE id=p_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Template not found' USING ERRCODE='P0002'; END IF;
        IF current_revision IS DISTINCT FROM (p_input->>'revision')::INTEGER THEN
            RAISE EXCEPTION 'Template changed; reload before saving' USING ERRCODE='40001';
        END IF;
        IF EXISTS(SELECT 1 FROM public.notification_reminder_rules WHERE
            (email_template_id=p_id AND p_input->>'channel'<>'email') OR (sms_template_id=p_id AND p_input->>'channel'<>'sms'))
            OR EXISTS(SELECT 1 FROM public.communication_messages WHERE template_id=p_id AND channel<>p_input->>'channel') THEN
            RAISE EXCEPTION 'A referenced template cannot change channel' USING ERRCODE='22023';
        END IF;
        UPDATE public.communication_templates SET name=btrim(p_input->>'name'), category=p_input->>'category',
            channel=p_input->>'channel', subject=nullif(p_input->>'subject',''), body=p_input->>'body',
            is_active=(p_input->>'is_active')::BOOLEAN, revision=revision+1, updated_at=now(), updated_by=p_actor
        WHERE id=p_id RETURNING id INTO result_id;
    ELSE
        INSERT INTO public.communication_templates(name,category,channel,subject,body,is_active,updated_by)
        VALUES(btrim(p_input->>'name'),p_input->>'category',p_input->>'channel',nullif(p_input->>'subject',''),
            p_input->>'body',(p_input->>'is_active')::BOOLEAN,p_actor) RETURNING id INTO result_id;
    END IF;
    RETURN result_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_communication_template_before_actions(UUID,UUID,JSONB) FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.save_communication_template(UUID,UUID,JSONB)
    RENAME TO save_communication_template_before_template_permissions;
REVOKE ALL ON FUNCTION public.save_communication_template_before_template_permissions(UUID,UUID,JSONB)
    FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.save_communication_template(p_actor UUID,p_id UUID,p_input JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE template communication_templates; result UUID;
BEGIN
    IF p_id IS NULL THEN
        IF NOT public.communication_template_permission_allowed(p_actor,'add') THEN
            RAISE EXCEPTION 'Communications Templates Add permission required' USING ERRCODE='42501';
        END IF;
    ELSE
        SELECT * INTO template FROM public.communication_templates WHERE id=p_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Template not found' USING ERRCODE='P0002'; END IF;
        IF jsonb_typeof(p_input->'is_active')='boolean'
           AND template.is_active IS DISTINCT FROM (p_input->>'is_active')::boolean THEN
            IF NOT public.communication_template_permission_allowed(p_actor,'manage') THEN
                RAISE EXCEPTION 'Communications Templates Manage permission required to activate or deactivate' USING ERRCODE='42501';
            END IF;
        END IF;
        IF template.name IS DISTINCT FROM nullif(p_input->>'name', '')
           OR template.category IS DISTINCT FROM p_input->>'category'
           OR template.channel IS DISTINCT FROM p_input->>'channel'
           OR template.subject IS DISTINCT FROM nullif(p_input->>'subject','')
           OR template.body IS DISTINCT FROM p_input->>'body'
           OR template.purpose IS DISTINCT FROM coalesce(p_input->>'purpose','')
           OR template.default_importance IS DISTINCT FROM coalesce(p_input->>'default_importance','normal')
           OR template.followup_enabled IS DISTINCT FROM coalesce((p_input->>'followup_enabled')::boolean,FALSE)
           OR template.followup_status IS DISTINCT FROM coalesce(p_input->>'followup_status','Open')
           OR template.followup_delay_days IS DISTINCT FROM coalesce((p_input->>'followup_delay_days')::integer,30)
           OR template.followup_subject IS DISTINCT FROM coalesce(p_input->>'followup_subject','')
           OR template.followup_related_item IS DISTINCT FROM coalesce(p_input->>'followup_related_item','originating_compliance_record') THEN
            IF NOT public.communication_template_permission_allowed(p_actor,'edit') THEN
                RAISE EXCEPTION 'Communications Templates Edit permission required' USING ERRCODE='42501';
            END IF;
        END IF;
    END IF;
    result:=save_communication_template_before_template_permissions(p_actor,p_id,p_input);
    RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.save_communication_template(UUID,UUID,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_communication_template(UUID,UUID,JSONB) TO service_role;

CREATE FUNCTION public.delete_communication_template(p_actor UUID,p_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
    IF NOT public.communication_template_permission_allowed(p_actor,'delete') THEN
        RAISE EXCEPTION 'Communications Templates Delete permission required' USING ERRCODE='42501';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.communication_templates WHERE id=p_id) THEN
        RAISE EXCEPTION 'Template not found' USING ERRCODE='P0002';
    END IF;
    IF EXISTS(SELECT 1 FROM public.communication_messages WHERE template_id=p_id)
       OR EXISTS(SELECT 1 FROM public.notification_reminder_rules WHERE email_template_id=p_id OR sms_template_id=p_id)
       OR EXISTS(SELECT 1 FROM public.requirement_notification_rules WHERE template_id=p_id)
       OR EXISTS(SELECT 1 FROM public.requirement_notice_communications WHERE template_id=p_id) THEN
        RAISE EXCEPTION 'A referenced template cannot be deleted; deactivate it instead' USING ERRCODE='23503';
    END IF;
    DELETE FROM public.communication_templates WHERE id=p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_communication_template(UUID,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_communication_template(UUID,UUID) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
