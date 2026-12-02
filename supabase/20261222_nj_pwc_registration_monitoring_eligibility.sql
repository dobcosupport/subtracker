-- Add explicit New Jersey contractors to registration monitoring while retaining
-- existing active Public Works assignment coverage for contractors from any state.
BEGIN;

CREATE OR REPLACE FUNCTION public.nj_pwc_registration_monitoring_eligible(p_contractor_id INTEGER)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.contractors c
        WHERE c.id = p_contractor_id
          AND c.active
          AND nullif(btrim(c.company_name), '') IS NOT NULL
          AND c.material_vendor_only IS FALSE
          AND (
              upper(btrim(coalesce(c.state, ''))) IN ('NJ', 'NEW JERSEY')
              OR EXISTS (
                  SELECT 1
                  FROM public.contractor_projects cp
                  JOIN public.projects p ON p.id = cp.project_id
                  WHERE cp.contractor_id = c.id
                    AND public.nj_pwc_assignment_qualifies(
                        c.active, c.company_name, c.material_vendor_only,
                        cp.active, p.status, p.public_works
                    )
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.nj_pwc_registration_monitoring_eligible(INTEGER)
    FROM PUBLIC, anon, authenticated, service_role;

-- Retarget only registry-monitoring gates; leave the project-compliance predicate unchanged.
DO $$
DECLARE
    v_signature REGPROCEDURE;
    v_expected_calls INTEGER;
    v_definition TEXT;
    v_old_call CONSTANT TEXT := 'public.nj_pwc_daily_contractor_eligible(';
    v_new_call CONSTANT TEXT := 'public.nj_pwc_registration_monitoring_eligible(';
    v_old_count INTEGER;
    v_new_count INTEGER;
BEGIN
    FOR v_signature, v_expected_calls IN
        SELECT function_signature, expected_calls
        FROM (VALUES
            ('public.nj_pwc_reconcile_monitoring_eligibility(integer,integer)'::REGPROCEDURE, 3),
            ('public.enqueue_nj_pwc_daily_sync(date,text)'::REGPROCEDURE, 1),
            ('public.run_nj_pwc_daily_sync_now(uuid,uuid,text,text)'::REGPROCEDURE, 1),
            ('public.start_nj_pwc_request(integer,uuid)'::REGPROCEDURE, 1),
            ('public.complete_nj_pwc_request(integer,uuid,text,jsonb,text,text,text)'::REGPROCEDURE, 1)
        ) AS scanner_functions(function_signature, expected_calls)
    LOOP
        v_definition := pg_get_functiondef(v_signature);
        v_old_count := (
            length(v_definition) - length(replace(v_definition, v_old_call, ''))
        ) / length(v_old_call);
        v_new_count := (
            length(v_definition) - length(replace(v_definition, v_new_call, ''))
        ) / length(v_new_call);

        IF v_old_count = v_expected_calls AND v_new_count = 0 THEN
            EXECUTE replace(v_definition, v_old_call, v_new_call);
        ELSIF v_old_count <> 0 OR v_new_count <> v_expected_calls THEN
            RAISE EXCEPTION 'Unexpected NJ PWC monitoring predicate references in %.', v_signature;
        END IF;
    END LOOP;
END
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
