BEGIN;

ALTER TABLE public.project_assignment_source_controls ADD COLUMN revision BIGINT NOT NULL DEFAULT 1;

CREATE FUNCTION public.version_project_assignment_source_control() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
    IF NEW.present IS DISTINCT FROM OLD.present OR NEW.excluded IS DISTINCT FROM OLD.excluded THEN
        NEW.revision := OLD.revision + 1;
    ELSE
        NEW.revision := OLD.revision;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.version_project_assignment_source_control() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER project_assignment_source_control_version BEFORE UPDATE ON public.project_assignment_source_controls
    FOR EACH ROW EXECUTE FUNCTION public.version_project_assignment_source_control();

DROP FUNCTION public.get_project_assignment_source_controls(INTEGER);
CREATE FUNCTION public.get_project_assignment_source_controls(p_contractor INTEGER)
RETURNS TABLE(project_id INTEGER,source TEXT,present BOOLEAN,excluded BOOLEAN,revision BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
    IF NOT (public.user_has_module_permission('projects','view') OR EXISTS (
        SELECT 1 FROM user_profiles WHERE auth_user_id=auth.uid() AND status='Active' AND system_administrator)) THEN
        RAISE EXCEPTION 'Project view permission required' USING ERRCODE='42501';
    END IF;
    RETURN QUERY SELECT c.project_id,c.source,c.present,c.excluded,c.revision
        FROM project_assignment_source_controls c WHERE c.contractor_id=p_contractor;
END $$;
REVOKE ALL ON FUNCTION public.get_project_assignment_source_controls(INTEGER) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_project_assignment_source_controls(INTEGER) TO authenticated;

CREATE FUNCTION public.save_project_assignment_controls(p_contractor INTEGER,p_projects JSONB,p_confirm_last BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE item JSONB; change JSONB; assignment public.contractor_projects; sources TEXT[];
    expected_sources TEXT[]; actual_controls JSONB; v_project_id INTEGER; include_phase BOOLEAN;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM user_profiles WHERE auth_user_id=auth.uid() AND status='Active')
        OR NOT (public.user_has_module_permission('projects','view') OR EXISTS (
            SELECT 1 FROM user_profiles WHERE auth_user_id=auth.uid() AND status='Active' AND system_administrator)) THEN
        RAISE EXCEPTION 'Project view permission required' USING ERRCODE='42501';
    END IF;
    IF p_contractor IS NULL OR p_confirm_last IS NULL OR jsonb_typeof(p_projects) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Invalid assignment changes' USING ERRCODE='22023';
    END IF;
    IF jsonb_array_length(p_projects) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'Save between 1 and 500 changed projects' USING ERRCODE='22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_projects) p
        WHERE jsonb_typeof(p) IS DISTINCT FROM 'object'
          OR p-ARRAY['project_id','expected_assignment_id','expected_sources','expected_controls','changes'] <> '{}'::jsonb
          OR coalesce(p->>'project_id','') !~ '^[1-9][0-9]*$'
          OR NOT p ? 'expected_assignment_id'
          OR jsonb_typeof(p->'expected_assignment_id') NOT IN ('number','null')
          OR jsonb_typeof(p->'expected_sources') IS DISTINCT FROM 'array'
          OR jsonb_typeof(p->'expected_controls') IS DISTINCT FROM 'array'
          OR jsonb_typeof(p->'changes') IS DISTINCT FROM 'array') THEN
        RAISE EXCEPTION 'Invalid project assignment change' USING ERRCODE='22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_projects) p GROUP BY p->>'project_id' HAVING count(*)>1) THEN
        RAISE EXCEPTION 'Duplicate changed project' USING ERRCODE='22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('contractor_project_ownership'));
    FOR item IN SELECT value FROM jsonb_array_elements(p_projects) ORDER BY (value->>'project_id')::integer LOOP
        v_project_id := (item->>'project_id')::integer;
        IF jsonb_array_length(item->'changes') NOT BETWEEN 1 AND 4 OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(item->'changes') c
            WHERE jsonb_typeof(c) IS DISTINCT FROM 'object'
              OR c-ARRAY['source','included'] <> '{}'::jsonb
              OR coalesce(c->>'source','') NOT IN ('MANUAL','PROCORE','MYCOI','MERGE')
              OR jsonb_typeof(c->'included') IS DISTINCT FROM 'boolean') OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(item->'changes') c GROUP BY c->>'source' HAVING count(*)>1) THEN
            RAISE EXCEPTION 'Invalid source changes' USING ERRCODE='22023';
        END IF;
        SELECT * INTO assignment FROM contractor_projects cp
            WHERE cp.contractor_id=p_contractor AND cp.project_id=v_project_id AND cp.active FOR UPDATE;
        SELECT coalesce(array_agg(s ORDER BY s),'{}') INTO sources FROM unnest(coalesce(assignment.ownership_sources,'{}')) s;
        SELECT coalesce(array_agg(s ORDER BY s),'{}') INTO expected_sources FROM jsonb_array_elements_text(item->'expected_sources') s;
        SELECT coalesce(jsonb_agg(jsonb_build_object('source',c.source,'present',c.present,'excluded',c.excluded,'revision',c.revision)
            ORDER BY c.source),'[]'::jsonb) INTO actual_controls FROM project_assignment_source_controls c
            WHERE c.contractor_id=p_contractor AND c.project_id=v_project_id;
        IF to_jsonb(assignment.id) IS DISTINCT FROM nullif(item->'expected_assignment_id','null'::jsonb)
            OR sources IS DISTINCT FROM expected_sources OR actual_controls IS DISTINCT FROM item->'expected_controls' THEN
            RAISE EXCEPTION 'Project assignment or source evidence changed; review before saving' USING ERRCODE='40001';
        END IF;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(item->'changes') c
            WHERE (c->>'included')::boolean = ((c->>'source')=ANY(sources))) THEN
            RAISE EXCEPTION 'Assignment changes must differ from the original state' USING ERRCODE='22023';
        END IF;
    END LOOP;
    FOREACH include_phase IN ARRAY ARRAY[true,false] LOOP
        FOR item IN SELECT value FROM jsonb_array_elements(p_projects) ORDER BY (value->>'project_id')::integer LOOP
            v_project_id := (item->>'project_id')::integer;
            FOR change IN SELECT value FROM jsonb_array_elements(item->'changes')
                WHERE (value->>'included')::boolean=include_phase ORDER BY value->>'source' LOOP
                SELECT coalesce(ownership_sources,'{}') INTO sources FROM contractor_projects cp
                    WHERE cp.contractor_id=p_contractor AND cp.project_id=v_project_id AND cp.active;
                PERFORM set_project_assignment_control(p_contractor,v_project_id,change->>'source',
                    include_phase,coalesce(sources,'{}'),p_confirm_last);
            END LOOP;
        END LOOP;
    END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.save_project_assignment_controls(INTEGER,JSONB,BOOLEAN) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.save_project_assignment_controls(INTEGER,JSONB,BOOLEAN) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;