BEGIN;

DO $$
DECLARE
    definition TEXT;
    old_guard CONSTANT TEXT := $old$    IF actor.auth_user_id IS NULL OR NOT(actor.system_administrator OR
        (actor.role='Administrator' AND EXISTS(SELECT 1 FROM role_permissions WHERE role=actor.role
            AND module='projects' AND can_view AND can_edit))) THEN
        RAISE EXCEPTION 'Administrator Project Edit permission required' USING ERRCODE='42501';
    END IF;$old$;
    new_guard CONSTANT TEXT := $new$    IF actor.auth_user_id IS NULL OR NOT(COALESCE(actor.system_administrator,false) OR
        (EXISTS(SELECT 1 FROM role_permissions WHERE role=actor.role
            AND module='projects' AND can_view AND can_edit)
            AND (COALESCE(p_action IN('end','detach'),false) OR actor.role='Administrator'))) THEN
        RAISE EXCEPTION 'Project Edit permission required for this action' USING ERRCODE='42501';
    END IF;$new$;
BEGIN
    SELECT pg_get_functiondef('public.project_lifecycle_action(integer,uuid,text,text,integer,text,text)'::regprocedure)
        INTO definition;
    IF length(definition)-length(replace(definition,old_guard,''))<>length(old_guard) THEN
        RAISE EXCEPTION 'Project lifecycle authorization differs from the reviewed definition';
    END IF;
    EXECUTE replace(definition,old_guard,new_guard);
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;