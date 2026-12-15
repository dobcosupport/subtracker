BEGIN;

ALTER TABLE public.contractor_followups
    ADD COLUMN insurance_policy_id INTEGER REFERENCES public.mycoi_policies(id) ON DELETE RESTRICT;

CREATE FUNCTION public.validate_followup_insurance_policy()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.insurance_policy_id IS NULL THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND NEW.insurance_policy_id IS NOT DISTINCT FROM OLD.insurance_policy_id
       AND NEW.insurance_item_key IS NOT DISTINCT FROM OLD.insurance_item_key
       AND NEW.contractor_id IS NOT DISTINCT FROM OLD.contractor_id THEN RETURN NEW; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.mycoi_policies p
        WHERE p.id = NEW.insurance_policy_id AND p.contractor_id = NEW.contractor_id
          AND ((NEW.insurance_item_key = 'general_liability' AND p.policy_line_key = 'general liability')
            OR (NEW.insurance_item_key = 'workers_compensation' AND p.policy_line_key = 'workers compensation'))) THEN
        RAISE EXCEPTION 'Insurance policy does not match the contractor and related item' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER validate_followup_insurance_policy BEFORE INSERT OR UPDATE ON public.contractor_followups
    FOR EACH ROW EXECUTE FUNCTION public.validate_followup_insurance_policy();
REVOKE ALL ON FUNCTION public.validate_followup_insurance_policy() FROM PUBLIC, anon, authenticated;

CREATE TABLE public.followup_expiration_generation_control (
    singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
    enabled BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO public.followup_expiration_generation_control(singleton) VALUES (true);

CREATE TABLE public.followup_expiration_generation_history (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    followup_id INTEGER REFERENCES public.contractor_followups(id) ON DELETE SET NULL,
    compliance_record_id INTEGER REFERENCES public.compliance_records(id) ON DELETE RESTRICT,
    insurance_policy_id INTEGER REFERENCES public.mycoi_policies(id) ON DELETE RESTRICT,
    expiration_date DATE NOT NULL,
    interval_days INTEGER NOT NULL CHECK (interval_days IN (90, 60, 30)),
    generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    superseded_at TIMESTAMPTZ,
    CHECK ((compliance_record_id IS NOT NULL)::integer + (insurance_policy_id IS NOT NULL)::integer = 1),
    UNIQUE (compliance_record_id, expiration_date, interval_days),
    UNIQUE (insurance_policy_id, expiration_date, interval_days)
);

ALTER TABLE public.followup_expiration_generation_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followup_expiration_generation_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.followup_expiration_generation_control, public.followup_expiration_generation_history
    FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.followup_expiration_generation_control, public.followup_expiration_generation_history TO authenticated;
CREATE POLICY followup_expiration_control_view ON public.followup_expiration_generation_control
    FOR SELECT TO authenticated USING (public.user_has_module_permission('followups', 'view'));
CREATE POLICY followup_expiration_history_view ON public.followup_expiration_generation_history
    FOR SELECT TO authenticated USING (public.user_has_module_permission('followups', 'view'));

CREATE FUNCTION public.followup_expiration_source_current(p_followup INTEGER)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT NOT EXISTS (
        SELECT 1 FROM public.followup_expiration_generation_history h WHERE h.followup_id = p_followup AND (
            h.superseded_at IS NOT NULL
                        OR NOT EXISTS (SELECT 1 FROM public.contractor_followups f WHERE f.id = h.followup_id
                                AND ((h.compliance_record_id IS NOT NULL AND f.compliance_record_id = h.compliance_record_id AND f.insurance_policy_id IS NULL)
                                    OR (h.insurance_policy_id IS NOT NULL AND f.insurance_policy_id = h.insurance_policy_id AND f.compliance_record_id IS NULL)))
            OR (h.compliance_record_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.compliance_records r JOIN public.contractors c ON c.id = r.contractor_id
                JOIN public.compliance_types ct ON ct.id = r.compliance_type_id
                WHERE r.id = h.compliance_record_id AND r.active AND r.is_current AND r.expiration_date = h.expiration_date
                  AND c.active AND c.material_vendor_only IS FALSE AND ct.active AND ct.requires_expiration
                  AND upper(btrim(ct.compliance_name)) NOT IN ('NJ BRC', 'NY BRC')
                  AND (upper(btrim(ct.compliance_name)) <> 'NJ PWC' OR public.nj_pwc_daily_contractor_eligible(c.id))))
            OR (h.insurance_policy_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.mycoi_policies p JOIN public.contractors c ON c.id = p.contractor_id
                JOIN public.mycoi_vendor_mappings v ON v.id = p.vendor_mapping_id AND v.contractor_id = c.id
                WHERE p.id = h.insurance_policy_id AND p.active AND p.is_current AND p.expiration_date = h.expiration_date
                  AND c.active AND c.material_vendor_only IS FALSE AND v.active
                  AND p.policy_line_key IN ('general liability', 'workers compensation')))
        )
    );
$$;
REVOKE ALL ON FUNCTION public.followup_expiration_source_current(INTEGER) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.generate_expiration_followups(p_as_of DATE DEFAULT CURRENT_DATE)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE item RECORD; new_followup INTEGER; generated INTEGER := 0; is_enabled BOOLEAN;
BEGIN
    SELECT enabled INTO is_enabled FROM public.followup_expiration_generation_control WHERE singleton FOR UPDATE;
    IF NOT coalesce(is_enabled, false) THEN RETURN 0; END IF;
    IF p_as_of IS NULL THEN RAISE EXCEPTION 'Generation date is required' USING ERRCODE = '22023'; END IF;

    UPDATE public.followup_expiration_generation_history h SET superseded_at = CASE
                WHEN h.compliance_record_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.compliance_records r
                        JOIN public.contractors c ON c.id = r.contractor_id JOIN public.compliance_types ct ON ct.id = r.compliance_type_id
                        WHERE r.id = h.compliance_record_id AND r.active AND r.is_current AND r.expiration_date = h.expiration_date
                            AND c.active AND c.material_vendor_only IS FALSE AND ct.active AND ct.requires_expiration
                            AND upper(btrim(ct.compliance_name)) NOT IN ('NJ BRC', 'NY BRC')
                            AND (upper(btrim(ct.compliance_name)) <> 'NJ PWC' OR public.nj_pwc_daily_contractor_eligible(c.id)))
                    OR h.insurance_policy_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.mycoi_policies p
                        JOIN public.contractors c ON c.id = p.contractor_id
                        JOIN public.mycoi_vendor_mappings v ON v.id = p.vendor_mapping_id AND v.contractor_id = c.id
                        WHERE p.id = h.insurance_policy_id AND p.active AND p.is_current AND p.expiration_date = h.expiration_date
                            AND c.active AND c.material_vendor_only IS FALSE AND v.active
                            AND p.policy_line_key IN ('general liability', 'workers compensation'))
        THEN NULL ELSE coalesce(h.superseded_at, now()) END;

    FOR item IN
        SELECT c.id AS contractor_id, r.id AS compliance_id, NULL::INTEGER AS policy_id,
            ct.id AS compliance_type_id, NULL::TEXT AS insurance_key, ct.compliance_name AS requirement,
            r.expiration_date, stages.days
        FROM public.compliance_records r
        JOIN public.compliance_types ct ON ct.id = r.compliance_type_id
        JOIN public.contractors c ON c.id = r.contractor_id
        CROSS JOIN (VALUES (90), (60), (30)) AS stages(days)
        WHERE c.active AND c.material_vendor_only IS FALSE AND r.active AND r.is_current
          AND ct.active AND ct.requires_expiration AND upper(btrim(ct.compliance_name)) NOT IN ('NJ BRC', 'NY BRC')
          AND (upper(btrim(ct.compliance_name)) <> 'NJ PWC' OR public.nj_pwc_daily_contractor_eligible(c.id))
          AND r.expiration_date >= p_as_of AND r.expiration_date - stages.days <= p_as_of
        UNION ALL
        SELECT c.id, NULL::INTEGER, p.id, NULL::INTEGER,
            CASE p.policy_line_key WHEN 'general liability' THEN 'general_liability' ELSE 'workers_compensation' END,
            CASE p.policy_line_key WHEN 'general liability' THEN 'General Liability' ELSE 'Workers Compensation' END,
            p.expiration_date, stages.days
        FROM public.mycoi_policies p
        JOIN public.mycoi_vendor_mappings v ON v.id = p.vendor_mapping_id AND v.contractor_id = p.contractor_id
        JOIN public.contractors c ON c.id = p.contractor_id
        CROSS JOIN (VALUES (90), (60), (30)) AS stages(days)
        WHERE c.active AND c.material_vendor_only IS FALSE AND v.active AND p.active AND p.is_current
          AND p.policy_line_key IN ('general liability', 'workers compensation')
          AND p.expiration_date >= p_as_of AND p.expiration_date - stages.days <= p_as_of
    LOOP
                IF item.compliance_id IS NOT NULL THEN
                        PERFORM 1 FROM public.compliance_records r
                            JOIN public.compliance_types ct ON ct.id = r.compliance_type_id
                            JOIN public.contractors c ON c.id = r.contractor_id
                            WHERE r.id = item.compliance_id AND r.contractor_id = item.contractor_id
                                AND r.compliance_type_id = item.compliance_type_id AND ct.compliance_name = item.requirement
                                AND r.active AND r.is_current AND r.expiration_date = item.expiration_date
                                AND c.active AND c.material_vendor_only IS FALSE AND ct.active AND ct.requires_expiration
                                AND upper(btrim(ct.compliance_name)) NOT IN ('NJ BRC', 'NY BRC')
                            FOR SHARE OF r, ct, c;
                        IF NOT FOUND THEN CONTINUE; END IF;
                        IF upper(btrim(item.requirement)) = 'NJ PWC' THEN
                                PERFORM 1 FROM public.contractor_projects cp JOIN public.projects p ON p.id = cp.project_id
                                    JOIN public.contractors c ON c.id = cp.contractor_id
                                    WHERE cp.contractor_id = item.contractor_id AND public.nj_pwc_assignment_qualifies(
                                        c.active,c.company_name,c.material_vendor_only,cp.active,p.status,p.public_works)
                                    FOR SHARE OF cp, p;
                                IF NOT FOUND THEN CONTINUE; END IF;
                        END IF;
                ELSE
                        PERFORM 1 FROM public.mycoi_policies p
                            JOIN public.mycoi_vendor_mappings v ON v.id = p.vendor_mapping_id AND v.contractor_id = p.contractor_id
                            JOIN public.contractors c ON c.id = p.contractor_id
                            WHERE p.id = item.policy_id AND p.contractor_id = item.contractor_id
                                AND p.active AND p.is_current AND p.expiration_date = item.expiration_date
                                AND c.active AND c.material_vendor_only IS FALSE AND v.active
                                AND p.policy_line_key = CASE item.insurance_key WHEN 'general_liability' THEN 'general liability' ELSE 'workers compensation' END
                            FOR SHARE OF p, v, c;
                        IF NOT FOUND THEN CONTINUE; END IF;
                END IF;
        IF EXISTS (SELECT 1 FROM public.followup_expiration_generation_history h
            WHERE h.expiration_date = item.expiration_date AND h.interval_days = item.days
              AND (h.compliance_record_id = item.compliance_id OR h.insurance_policy_id = item.policy_id)) THEN CONTINUE; END IF;
        INSERT INTO public.contractor_followups(contractor_id,compliance_record_id,compliance_type_id,insurance_item_key,
            insurance_policy_id,followup_date,followup_method,subject,status)
        VALUES(item.contractor_id,item.compliance_id,item.compliance_type_id,item.insurance_key,item.policy_id,
            item.expiration_date - item.days,'Other',left(item.requirement || ' expires ' || item.expiration_date::TEXT,200),'Open')
        RETURNING id INTO new_followup;
        INSERT INTO public.followup_expiration_generation_history(followup_id,compliance_record_id,insurance_policy_id,expiration_date,interval_days)
        VALUES(new_followup,item.compliance_id,item.policy_id,item.expiration_date,item.days);
        generated := generated + 1;
    END LOOP;
    RETURN generated;
END;
$$;
REVOKE ALL ON FUNCTION public.generate_expiration_followups(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_expiration_followups(DATE) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;