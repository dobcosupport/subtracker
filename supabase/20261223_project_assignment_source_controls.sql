BEGIN;

SELECT pg_advisory_xact_lock(hashtext('contractor_project_ownership'));

CREATE TABLE public.project_assignment_source_controls (
    contractor_id INTEGER NOT NULL REFERENCES public.contractors(id) ON DELETE RESTRICT,
    project_id INTEGER NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
    source TEXT NOT NULL REFERENCES public.relationship_sources(source),
    present BOOLEAN NOT NULL DEFAULT true,
    excluded BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (contractor_id, project_id, source)
);

INSERT INTO public.project_assignment_source_controls(contractor_id,project_id,source)
SELECT cp.contractor_id,cp.project_id,source
FROM public.contractor_projects cp CROSS JOIN LATERAL unnest(cp.ownership_sources) source
WHERE cp.active;

ALTER TABLE public.project_assignment_source_controls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_assignment_source_controls FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.guard_project_assignment_merge_exclusions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM project_assignment_source_controls c
        WHERE c.contractor_id IN (NEW.primary_id,NEW.secondary_id) AND c.excluded) THEN
        RAISE EXCEPTION 'Company Merge has excluded project sources; review the exclusions before merging' USING ERRCODE='PT409';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_project_assignment_merge_exclusions() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER project_assignment_merge_exclusions BEFORE INSERT ON public.company_merges
    FOR EACH ROW EXECUTE FUNCTION public.guard_project_assignment_merge_exclusions();

CREATE FUNCTION public.track_project_assignment_sources() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE item TEXT; was_owned BOOLEAN; is_owned BOOLEAN;
BEGIN
    FOR item IN SELECT DISTINCT unnest(NEW.ownership_sources ||
        CASE WHEN TG_OP='UPDATE' THEN OLD.ownership_sources ELSE '{}'::text[] END) LOOP
        was_owned := CASE WHEN TG_OP='UPDATE' THEN item=ANY(OLD.ownership_sources) ELSE false END;
        is_owned := item=ANY(NEW.ownership_sources);
        IF was_owned IS DISTINCT FROM is_owned THEN
            INSERT INTO project_assignment_source_controls(contractor_id,project_id,source,present)
                VALUES(NEW.contractor_id,NEW.project_id,item,is_owned)
            ON CONFLICT(contractor_id,project_id,source) DO UPDATE SET present=
                CASE WHEN project_assignment_source_controls.excluded AND NOT is_owned
                    THEN project_assignment_source_controls.present ELSE is_owned END;
        END IF;
    END LOOP;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.track_project_assignment_sources() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER project_assignment_source_tracking AFTER INSERT OR UPDATE OF ownership_sources
    ON public.contractor_projects FOR EACH ROW EXECUTE FUNCTION public.track_project_assignment_sources();

ALTER FUNCTION public.set_project_assignment_source(INTEGER,INTEGER,TEXT,BOOLEAN,DATE)
    RENAME TO set_project_assignment_source_uncontrolled;
REVOKE ALL ON FUNCTION public.set_project_assignment_source_uncontrolled(INTEGER,INTEGER,TEXT,BOOLEAN,DATE)
    FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.set_project_assignment_source(
    p_contractor INTEGER,p_project INTEGER,p_source TEXT,p_owned BOOLEAN,p_assigned DATE DEFAULT CURRENT_DATE
) RETURNS public.contractor_projects
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE assignment public.contractor_projects; is_excluded BOOLEAN;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('contractor_project_ownership'));
    SELECT excluded INTO is_excluded FROM project_assignment_source_controls
        WHERE contractor_id=p_contractor AND project_id=p_project AND source=p_source FOR UPDATE;
    IF coalesce(is_excluded,false) THEN
        UPDATE project_assignment_source_controls SET present=p_owned
            WHERE contractor_id=p_contractor AND project_id=p_project AND source=p_source;
        SELECT * INTO assignment FROM contractor_projects
            WHERE contractor_id=p_contractor AND project_id=p_project AND active;
        RETURN assignment;
    END IF;
    RETURN set_project_assignment_source_uncontrolled(p_contractor,p_project,p_source,p_owned,p_assigned);
END $$;
REVOKE ALL ON FUNCTION public.set_project_assignment_source(INTEGER,INTEGER,TEXT,BOOLEAN,DATE)
    FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.project_assignment_snapshot_controls() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
    IF NEW.source='MYCOI' THEN
        UPDATE project_assignment_source_controls c SET present=EXISTS (
            SELECT 1 FROM jsonb_array_elements(NEW.pairs) pair
            WHERE (pair->>'contractor_id')::integer=c.contractor_id
              AND (pair->>'project_id')::integer=c.project_id)
        WHERE c.source='MYCOI' AND c.excluded;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.project_assignment_snapshot_controls() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER project_assignment_snapshot_controls AFTER INSERT ON public.project_source_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.project_assignment_snapshot_controls();

CREATE FUNCTION public.get_project_assignment_source_controls(p_contractor INTEGER)
RETURNS TABLE(project_id INTEGER,source TEXT,present BOOLEAN,excluded BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
    IF NOT (public.user_has_module_permission('projects','view') OR EXISTS (
        SELECT 1 FROM user_profiles WHERE auth_user_id=auth.uid() AND status='Active' AND system_administrator)) THEN
        RAISE EXCEPTION 'Project view permission required' USING ERRCODE='42501';
    END IF;
    RETURN QUERY SELECT c.project_id,c.source,c.present,c.excluded
        FROM project_assignment_source_controls c WHERE c.contractor_id=p_contractor;
END $$;
REVOKE ALL ON FUNCTION public.get_project_assignment_source_controls(INTEGER) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_project_assignment_source_controls(INTEGER) TO authenticated;

CREATE FUNCTION public.set_project_assignment_control(
    p_contractor INTEGER,p_project INTEGER,p_source TEXT,p_included BOOLEAN,
    p_expected_sources TEXT[],p_confirm_last BOOLEAN DEFAULT false,p_assigned DATE DEFAULT CURRENT_DATE
) RETURNS public.contractor_projects
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE assignment public.contractor_projects; control project_assignment_source_controls;
    actor user_profiles; current_sources TEXT[]; expected_sources TEXT[];
BEGIN
    SELECT * INTO actor FROM user_profiles WHERE auth_user_id=auth.uid() AND status='Active';
    IF actor.auth_user_id IS NULL OR NOT (actor.system_administrator OR
        public.user_has_module_permission('projects',CASE WHEN p_included THEN 'add' ELSE 'edit' END)) THEN
        RAISE EXCEPTION 'Project assignment permission required' USING ERRCODE='42501';
    END IF;
    IF p_source NOT IN ('MANUAL','PROCORE','MYCOI','MERGE') OR p_source IS NULL
        OR p_included IS NULL OR p_expected_sources IS NULL OR p_confirm_last IS NULL OR p_assigned IS NULL THEN
        RAISE EXCEPTION 'Invalid assignment source request' USING ERRCODE='22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('contractor_project_ownership'));
    SELECT * INTO assignment FROM contractor_projects
        WHERE contractor_id=p_contractor AND project_id=p_project AND active FOR UPDATE;
    SELECT coalesce(array_agg(s ORDER BY s),'{}') INTO current_sources
        FROM unnest(coalesce(assignment.ownership_sources,'{}')) s;
    SELECT coalesce(array_agg(s ORDER BY s),'{}') INTO expected_sources FROM unnest(p_expected_sources) s;
    IF current_sources IS DISTINCT FROM expected_sources THEN
        RAISE EXCEPTION 'Project assignment changed; reload before continuing' USING ERRCODE='40001';
    END IF;
    SELECT * INTO control FROM project_assignment_source_controls
        WHERE contractor_id=p_contractor AND project_id=p_project AND source=p_source FOR UPDATE;
    IF p_included THEN
        IF p_source=ANY(current_sources) THEN RETURN assignment; END IF;
        IF p_source<>'MANUAL' AND (control.source IS NULL OR NOT control.excluded) THEN
            RAISE EXCEPTION 'This source has no exclusion to restore' USING ERRCODE='PT409';
        END IF;
        INSERT INTO project_assignment_source_controls(contractor_id,project_id,source,present,excluded)
            VALUES(p_contractor,p_project,p_source,CASE WHEN p_source='MANUAL' THEN true ELSE control.present END,false)
        ON CONFLICT(contractor_id,project_id,source) DO UPDATE SET excluded=false,
            present=CASE WHEN p_source='MANUAL' THEN true ELSE project_assignment_source_controls.present END;
    ELSE
        IF NOT p_source=ANY(current_sources) THEN
            RAISE EXCEPTION 'Source is not currently active; reload before continuing' USING ERRCODE='PT409';
        END IF;
        IF cardinality(current_sources)=1 AND NOT p_confirm_last THEN
            RAISE EXCEPTION 'Removing the last assignment source requires confirmation' USING ERRCODE='PT409';
        END IF;
        INSERT INTO project_assignment_source_controls(contractor_id,project_id,source,present,excluded)
            VALUES(p_contractor,p_project,p_source,true,true)
        ON CONFLICT(contractor_id,project_id,source) DO UPDATE SET excluded=true,present=true;
    END IF;
    PERFORM set_config('subtracker.assignment_actor',actor.auth_user_id::text,true);
    PERFORM set_config('subtracker.assignment_import','',true);
    IF NOT p_included OR p_source='MANUAL' OR control.present THEN
        assignment := set_project_assignment_source_uncontrolled(p_contractor,p_project,p_source,p_included,p_assigned);
    END IF;
    INSERT INTO administration_audit_log(user_id,user_name,user_email,action,object_type,object_id,object_label,details)
    VALUES(actor.auth_user_id,actor.name,actor.email,
        CASE WHEN p_included AND p_source<>'MANUAL' AND NOT control.present THEN 'PROJECT_SOURCE_EXCLUSION_CLEARED'
             WHEN p_included THEN 'PROJECT_SOURCE_RESTORED' ELSE 'PROJECT_SOURCE_EXCLUDED' END,
        'contractor_project',coalesce(assignment.id::text,''),p_source || ' project source',
        jsonb_build_object('contractor_id',p_contractor,'project_id',p_project,'source',p_source,
            'timestamp',clock_timestamp(),'excluded',NOT p_included,'source_present',coalesce(control.present,p_source='MANUAL')));
    INSERT INTO activity_log(contractor_id,project_id,activity_type,notes,created_by)
    VALUES(p_contractor,p_project,CASE WHEN p_included AND p_source<>'MANUAL' AND NOT control.present THEN 'Project Source Exclusion Cleared'
        WHEN p_included THEN 'Project Source Restored' ELSE 'Project Source Excluded' END,
        p_source || CASE WHEN p_included AND p_source<>'MANUAL' AND NOT control.present THEN ' exclusion cleared; no current evidence'
        WHEN p_included THEN ' source restored' ELSE ' source excluded' END,actor.email);
    IF to_regprocedure('public.nj_pwc_reconcile_monitoring_eligibility(integer,integer)') IS NOT NULL THEN
        EXECUTE 'SELECT public.nj_pwc_reconcile_monitoring_eligibility($1,NULL)' USING p_contractor;
    END IF;
    RETURN assignment;
END $$;
REVOKE ALL ON FUNCTION public.set_project_assignment_control(INTEGER,INTEGER,TEXT,BOOLEAN,TEXT[],BOOLEAN,DATE) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_project_assignment_control(INTEGER,INTEGER,TEXT,BOOLEAN,TEXT[],BOOLEAN,DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_manual_project_assignment(
    p_contractor INTEGER,p_project INTEGER,p_owned BOOLEAN,p_assigned DATE DEFAULT CURRENT_DATE
) RETURNS SETOF public.contractor_projects
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE sources TEXT[]; assignment public.contractor_projects;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('contractor_project_ownership'));
    IF p_owned AND EXISTS (SELECT 1 FROM project_assignment_source_controls
        WHERE contractor_id=p_contractor AND project_id=p_project AND source='MANUAL' AND excluded) THEN
        RAISE EXCEPTION 'Manual source is excluded; restore it explicitly in Manage Project Assignments' USING ERRCODE='PT409';
    END IF;
    SELECT ownership_sources INTO sources FROM contractor_projects
        WHERE contractor_id=p_contractor AND project_id=p_project AND active;
    assignment := set_project_assignment_control(p_contractor,p_project,'MANUAL',p_owned,coalesce(sources,'{}'),false,p_assigned);
    IF assignment.id IS NOT NULL THEN RETURN NEXT assignment; END IF;
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;