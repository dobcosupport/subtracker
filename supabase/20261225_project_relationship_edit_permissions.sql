BEGIN;

DO $$
DECLARE
    definition TEXT;
    normalized_definition TEXT;
    normalized_old_guard TEXT;
    normalized_new_guard TEXT;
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
    IF (SELECT md5(regexp_replace(prosrc,'\s+','','g')) FROM pg_proc
        WHERE oid='public.project_lifecycle_action(integer,uuid,text,text,integer,text,text)'::regprocedure)
        IS DISTINCT FROM 'a1f051c8bb62eb5d084c6d397ee055f4' THEN
        RAISE EXCEPTION 'Project lifecycle function differs from the reviewed production baseline';
    END IF;
    SELECT pg_get_functiondef('public.project_lifecycle_action(integer,uuid,text,text,integer,text,text)'::regprocedure)
        INTO definition;
    normalized_definition := replace(definition,E'\r\n',E'\n');
    normalized_old_guard := replace(old_guard,E'\r\n',E'\n');
    normalized_new_guard := replace(new_guard,E'\r\n',E'\n');
    IF length(normalized_definition)-length(replace(normalized_definition,normalized_old_guard,''))<>length(normalized_old_guard) THEN
        RAISE EXCEPTION 'Project lifecycle authorization differs from the reviewed definition';
    END IF;
    IF position(normalized_old_guard IN definition)>0 THEN
        EXECUTE replace(definition,normalized_old_guard,normalized_new_guard);
    ELSIF position(replace(normalized_old_guard,E'\n',E'\r\n') IN definition)>0 THEN
        EXECUTE replace(definition,replace(normalized_old_guard,E'\n',E'\r\n'),replace(normalized_new_guard,E'\n',E'\r\n'));
    ELSE
        RAISE EXCEPTION 'Project lifecycle authorization has unsupported line endings';
    END IF;
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;