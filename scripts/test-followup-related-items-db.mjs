import fs from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(`${root}\\${file}`, "utf8");
const functionSql = (source, name) => {
  const start = source.indexOf(`CREATE OR REPLACE FUNCTION public.${name}`);
  assert.ok(start >= 0);
  return source.slice(start, source.indexOf("$$;", start) + 3);
};
(async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      CREATE ROLE authenticated; CREATE ROLE anon;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      GRANT USAGE ON SCHEMA auth TO authenticated, anon;
      CREATE TABLE user_profiles(auth_user_id uuid PRIMARY KEY, role text, status text, name text, email text);
      CREATE TABLE role_permissions(role text,module text,can_view boolean,can_manage boolean,can_add boolean,can_edit boolean,can_delete boolean);
      INSERT INTO user_profiles VALUES
        ('00000000-0000-0000-0000-000000000001','Editor','Active','Editor','editor@example.invalid'),
        ('00000000-0000-0000-0000-000000000002','Viewer','Active','Viewer','viewer@example.invalid'),
        ('00000000-0000-0000-0000-000000000003','Editor','Inactive','Inactive','inactive@example.invalid'),
        ('00000000-0000-0000-0000-000000000004','NoContractors','Active','Restricted','restricted@example.invalid'),
        ('00000000-0000-0000-0000-000000000005','SystemAdmin','Active','System Admin','admin@example.invalid');
      INSERT INTO role_permissions VALUES
        ('Editor','followups',true,true,true,true,false),
        ('Viewer','followups',true,true,true,false,false),
        ('Editor','contractors',true,true,true,true,false),
        ('Viewer','contractors',true,false,false,false,false);
      INSERT INTO role_permissions VALUES ('NoContractors','followups',true,false,false,false,false);
      CREATE TABLE contractors(id integer PRIMARY KEY);
      INSERT INTO contractors VALUES(8),(9);
      CREATE TABLE compliance_types(id integer PRIMARY KEY, compliance_name text, active boolean);
      INSERT INTO compliance_types VALUES (6,'NJ PWC',true),(7,'NJ BRC',true),(8,'NY PWC',true),(9,'NY BRC',true),(3,'W9',true),(5,'Safety Certification',true);
      CREATE TABLE compliance_records(id integer PRIMARY KEY,contractor_id integer,compliance_type_id integer,active boolean);
      INSERT INTO compliance_records VALUES(100,8,6,false),(101,8,6,true),(200,9,7,true);
      CREATE TABLE administration_audit_log(
        user_id uuid,user_name text,user_email text,action text,object_type text,object_id text,object_label text,details jsonb);
    `);
    await db.exec(functionSql(read("supabase\\20260929_user_management_enhancements.sql"), "user_has_module_permission"));
    await db.exec(read("supabase\\20260924_contractor_followups.sql"));
    await db.exec(read("supabase\\20261008_contractor_followups_update_policy.sql"));
    await db.exec(functionSql(read("supabase\\20260929_user_management.sql"), "audit_application_change"));
    await db.exec(`
      CREATE TRIGGER audit_followup_changes AFTER INSERT OR UPDATE OR DELETE ON contractor_followups
        FOR EACH ROW EXECUTE FUNCTION audit_application_change();
      INSERT INTO contractor_followups(id,contractor_id,compliance_record_id,followup_date,followup_method,subject,status)
        VALUES(5,8,100,'2026-10-08','Email','Legacy record','Open');
      SELECT setval('contractor_followups_id_seq',5);
      GRANT SELECT,INSERT,UPDATE ON contractor_followups TO authenticated;
      GRANT SELECT,UPDATE ON contractor_followups TO anon;
      GRANT USAGE ON SEQUENCE contractor_followups_id_seq TO authenticated;
      GRANT SELECT ON compliance_records,compliance_types TO authenticated;
      CREATE TEMP TABLE before_related_items AS SELECT
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY policyname) FROM pg_policies p WHERE schemaname='public' AND tablename='contractor_followups') AS policies,
        (SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname='audit_followup_changes') AS audit_trigger;
    `);
    const before = (await db.query("SELECT * FROM contractor_followups WHERE id=5")).rows[0];
    await db.exec(read("supabase\\20261008_followup_related_items.sql"));
    const after = (await db.query("SELECT * FROM contractor_followups WHERE id=5")).rows[0];
    assert.deepEqual(after, { ...before, compliance_type_id: null, insurance_item_key: null });
    await db.exec(read("supabase\\tests\\followup_related_items.sql"));
    console.log("PASS: production migration, no backfill, all categories, legacy derivation, historical/current links, clearing links, constraints, foreign key RESTRICT");
    console.log("PASS: granular RLS blocks non-editors, inactive users, anonymous; policy catalog and audit trigger identical");
    console.log("PASS: unchanged production audit function records INSERT/UPDATE and new relationship field names");
    await db.exec(`
      ALTER TABLE compliance_records ENABLE ROW LEVEL SECURITY;
      CREATE POLICY visible_records ON compliance_records FOR SELECT TO authenticated USING (id <> 100);
      BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
    `);
    const result = await db.query("UPDATE contractor_followups SET status='Closed' WHERE id=5 RETURNING compliance_record_id,compliance_type_id");
    assert.deepEqual(result.rows, [{ compliance_record_id: 100, compliance_type_id: null }]);
    await db.exec(`
      DO $$
      BEGIN
        BEGIN
          UPDATE contractor_followups SET compliance_type_id = 6 WHERE id = 5;
          RAISE EXCEPTION 'New inaccessible relationship accepted';
        EXCEPTION WHEN check_violation THEN NULL;
        END;
      END;
      $$;
    `);
    await db.exec("ROLLBACK");
    console.log("PASS: unchanged invisible legacy record remains editable; new inaccessible links fail explicitly");
    const auditCount = (await db.query("SELECT count(*)::integer AS count FROM administration_audit_log")).rows[0].count;
    assert.equal(auditCount, 0, "SQL acceptance transaction rolls back all writes and audit rows");
    await db.exec(`
      ALTER TABLE user_profiles ADD COLUMN system_administrator boolean NOT NULL DEFAULT false;
      UPDATE user_profiles SET system_administrator=true WHERE auth_user_id='00000000-0000-0000-0000-000000000005';
      CREATE TABLE communication_messages(id uuid PRIMARY KEY, created_by uuid REFERENCES user_profiles(auth_user_id));
      ALTER TABLE contractor_followups ADD COLUMN origin_communication_id uuid REFERENCES communication_messages(id);
    `);
    await db.exec(read("supabase\\20261226_followup_identity_history.sql"));
    await db.exec(read("supabase\\20261231_followup_identity_assignment_corrections.sql"));
    const legacy = (await db.query("SELECT priority,created_by,assigned_to FROM contractor_followups WHERE id=5")).rows[0];
    assert.deepEqual(legacy, { priority: "Normal", created_by: null, assigned_to: null });
    assert.equal((await db.query("SELECT count(*)::integer AS count FROM contractor_followup_history")).rows[0].count, 0);
    await db.exec(`
      BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject,created_by,assigned_to)
      VALUES(11,8,'2026-12-30','Email','Synthetic identity',
        '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002');
      UPDATE contractor_followups SET priority='High', notes='Synthetic note' WHERE id=11;
      DO $$ BEGIN
        BEGIN UPDATE contractor_followups SET created_by='00000000-0000-0000-0000-000000000002' WHERE id=11;
          RAISE EXCEPTION 'Creator was changed'; EXCEPTION WHEN check_violation THEN NULL; END;
        BEGIN UPDATE contractor_followups SET assigned_to='00000000-0000-0000-0000-000000000003' WHERE id=11;
          RAISE EXCEPTION 'Inactive user was assigned'; EXCEPTION WHEN check_violation THEN NULL; END;
        UPDATE contractor_followups SET assigned_to='00000000-0000-0000-0000-000000000004' WHERE id=11;
      END $$;
    `);
    const identity = (await db.query("SELECT created_by,assigned_to,priority FROM contractor_followups WHERE id=11")).rows[0];
    assert.deepEqual(identity, { created_by: "00000000-0000-0000-0000-000000000001", assigned_to: "00000000-0000-0000-0000-000000000004", priority: "High" });
    await db.exec("INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject) VALUES(14,8,'2026-12-30','Email','Self-assigned');");
    const selfAssigned = (await db.query("SELECT created_by,assigned_to FROM contractor_followups WHERE id=14")).rows[0];
    assert.deepEqual(selfAssigned, { created_by: "00000000-0000-0000-0000-000000000001", assigned_to: "00000000-0000-0000-0000-000000000001" });
    await db.exec("SELECT set_config('request.jwt.claim.sub','',true)");
    await db.exec("INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject,created_by,assigned_to) VALUES(15,8,'2026-12-30','Email','Service-role creator','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');");
    const serviceCreator = (await db.query("SELECT created_by,assigned_to FROM contractor_followups WHERE id=15")).rows[0];
    assert.deepEqual(serviceCreator, { created_by: "00000000-0000-0000-0000-000000000001", assigned_to: "00000000-0000-0000-0000-000000000001" });
    await db.exec("SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true)");
    const history = (await db.query("SELECT action,actor_id FROM contractor_followup_history WHERE followup_id=11 ORDER BY id")).rows;
    assert.deepEqual(history.map(row => row.action), ["INSERT", "UPDATE", "UPDATE"]);
    assert.ok(history.every(row => row.actor_id === identity.created_by));
    await db.exec("SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true)");
    assert.equal((await db.query("SELECT count(*)::integer AS count FROM contractor_followup_history")).rows[0].count, 0, "inactive users cannot read history");
    await db.exec("SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true)");
    assert.equal((await db.query("SELECT count(*)::integer AS count FROM contractor_followup_history")).rows[0].count, 5, "viewers can read authorized history");
    await assert.rejects(db.exec("INSERT INTO contractor_followup_history(followup_id,action,current_values) VALUES(11,'UPDATE','{}')"), /permission denied/);
    await db.exec("ROLLBACK");
    await db.exec(`
      BEGIN;
      SELECT set_config('request.jwt.claim.sub','',true);
      INSERT INTO communication_messages VALUES('00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000001');
      INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject,origin_communication_id)
      VALUES(13,8,'2026-12-30','Email','Synthetic email follow-up','00000000-0000-0000-0000-000000000020');
    `);
    assert.equal((await db.query("SELECT created_by FROM contractor_followups WHERE id=13")).rows[0].created_by, "00000000-0000-0000-0000-000000000001");
    assert.equal((await db.query("SELECT actor_id FROM contractor_followup_history WHERE followup_id=13")).rows[0].actor_id, "00000000-0000-0000-0000-000000000001");
    await db.exec("ROLLBACK");
    console.log("PASS: identity migration preserves legacy attribution, validates assignees and records protected history");
    await db.exec(read("supabase\\20261227_followup_internal_reminders.sql"));
    await db.exec(read("supabase\\20261232_followup_due_reminder_defaults.sql"));
    assert.equal((await db.query("SELECT enabled FROM contractor_followup_reminder_delivery_control")).rows[0].enabled, false);
    await db.exec(`
      BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject,assigned_to)
      VALUES(12,8,'2026-12-30','Email','Synthetic reminder','00000000-0000-0000-0000-000000000002');
    `);
    const defaults = (await db.query("SELECT enabled,on_due_date,recipients FROM contractor_followup_reminder_settings WHERE followup_id=12")).rows;
    assert.deepEqual(defaults, [{ enabled: true, on_due_date: true, recipients: "both" }], "new reminder defaults to due date and both existing identities");
    await db.query("UPDATE contractor_followup_reminder_settings SET enabled=false,on_due_date=false WHERE followup_id=12");
    await db.exec("UPDATE contractor_followups SET followup_date='2027-01-15' WHERE id=12");
    assert.deepEqual((await db.query("SELECT enabled,on_due_date,followup_id FROM contractor_followup_reminder_settings WHERE followup_id=12")).rows, [{ enabled: false, on_due_date: false, followup_id: 12 }], "date changes preserve explicit opt-out");
    await db.query("UPDATE contractor_followup_reminder_settings SET enabled=true,on_due_date=true,recipients='both',before_7_days=true,before_3_days=true,before_1_day=true,custom_date='2026-12-23' WHERE followup_id=12");
    const preview = (await db.query("SELECT scheduled_date,recipient_id FROM preview_followup_internal_reminders(12)")).rows;
    assert.equal(preview.length, 10, "overlapping custom dates and identical recipients are deduplicated");
    assert.equal(new Set(preview.map(row => `${row.scheduled_date}:${row.recipient_id}`)).size, 10);
    await db.exec("UPDATE contractor_followups SET status='Closed' WHERE id=12");
    assert.equal((await db.query("SELECT * FROM preview_followup_internal_reminders(12)")).rows.length, 0, "closed follow-ups have no future reminders");
    await db.exec("UPDATE contractor_followups SET status='Open',assigned_to=created_by WHERE id=12");
    assert.equal((await db.query("SELECT * FROM preview_followup_internal_reminders(12)")).rows.length, 5, "creator and assignee are deduplicated when identical");
    await db.exec("SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true)");
    assert.equal((await db.query("UPDATE contractor_followup_reminder_settings SET enabled=false WHERE followup_id=12 RETURNING followup_id")).rows.length, 0, "view-only users cannot modify reminder settings");
    await db.exec("ROLLBACK");
    await db.exec(`
      BEGIN;
      INSERT INTO contractor_followup_reminder_deliveries(followup_id,recipient_id,due_date_snapshot,scheduled_date,state)
      VALUES(5,'00000000-0000-0000-0000-000000000001','2026-12-30','2026-12-23','reserved');
      DO $$ BEGIN
        BEGIN
          INSERT INTO contractor_followup_reminder_deliveries(followup_id,recipient_id,due_date_snapshot,scheduled_date,state)
          VALUES(5,'00000000-0000-0000-0000-000000000001','2026-12-30','2026-12-23','reserved');
          RAISE EXCEPTION 'Duplicate reminder reservation accepted';
        EXCEPTION WHEN unique_violation THEN NULL; END;
      END $$;
      ROLLBACK;
    `);
    console.log("PASS: reminder configuration defaults off, previews distinct recipients and dates, and respects completion and edit permissions");
    await db.exec(`
      CREATE ROLE service_role;
      CREATE TABLE communication_channel_settings(channel text,revision integer,enabled boolean,automated_enabled boolean,
        internal_email_enabled boolean,provider text,from_address text);
      CREATE TABLE microsoft_email_connection_state(channel text,settings_revision integer,authentication_status text,delivery_status text);
      CREATE TABLE dobco_contacts(email text,is_active boolean,receives_internal_email boolean);
      CREATE TABLE contractor_contacts(email text,is_active boolean,receives_compliance_email boolean);
      ALTER TABLE contractors ADD COLUMN active boolean NOT NULL DEFAULT true,
        ADD COLUMN material_vendor_only boolean NOT NULL DEFAULT false, ADD COLUMN company_name text NOT NULL DEFAULT 'Synthetic';
      ALTER TABLE compliance_types ADD COLUMN requires_expiration boolean NOT NULL DEFAULT true;
      ALTER TABLE compliance_records ADD COLUMN is_current boolean NOT NULL DEFAULT true, ADD COLUMN expiration_date date;
      CREATE TABLE mycoi_vendor_mappings(id integer PRIMARY KEY,contractor_id integer,active boolean);
      CREATE TABLE projects(id integer PRIMARY KEY,status text,public_works boolean);
      CREATE TABLE contractor_projects(contractor_id integer,project_id integer,active boolean);
      INSERT INTO projects VALUES(1,'Active',true);
      INSERT INTO contractor_projects VALUES(8,1,true);
      CREATE TABLE mycoi_policies(id integer PRIMARY KEY,contractor_id integer,vendor_mapping_id integer,
        policy_line_key text,expiration_date date,active boolean,is_current boolean);
      CREATE FUNCTION nj_pwc_daily_contractor_eligible(integer) RETURNS boolean LANGUAGE sql AS $$ SELECT $1=8 $$;
      CREATE FUNCTION nj_pwc_assignment_qualifies(boolean,text,boolean,boolean,text,boolean) RETURNS boolean LANGUAGE sql
        AS $$ SELECT $1 AND NOT $3 AND $4 AND $5='Active' AND $6 $$;
      INSERT INTO contractors(id,material_vendor_only) VALUES(10,true);
      INSERT INTO compliance_records(id,contractor_id,compliance_type_id,active,expiration_date)
      VALUES(201,9,6,true,'2027-03-31'),(202,10,6,true,'2027-03-31');
      UPDATE compliance_records SET expiration_date='2027-03-31' WHERE id IN (101,200);
      INSERT INTO mycoi_vendor_mappings VALUES(1,8,true),(2,10,true);
      INSERT INTO mycoi_policies VALUES(501,8,1,'workers compensation','2027-03-31',true,true),
        (502,10,2,'general liability','2027-03-31',true,true);
      INSERT INTO communication_channel_settings VALUES('email',1,true,true,true,'microsoft_365','sender@example.invalid');
      INSERT INTO microsoft_email_connection_state VALUES('email',1,'Verified','Accepted by Graph');
    `);
    await db.exec(read("supabase\\20261228_followup_expiration_generation.sql"));
    await db.exec(read("supabase\\20261229_followup_internal_reminder_delivery.sql"));
    await db.exec(read("supabase\\20261233_followup_internal_user_recipients.sql"));
    await db.exec(read("supabase\\20261234_followup_reminder_controls.sql"));
    assert.deepEqual((await db.query("SELECT enabled,in_app_enabled FROM contractor_followup_reminder_delivery_control")).rows[0],
      { enabled: false, in_app_enabled: true }, "migration preserves the existing email gate and enables in-app by default");
    await assert.rejects(db.query("SELECT save_followup_reminder_control($1,'email',true)", ["00000000-0000-0000-0000-000000000001"]), /Administrator permission required/);
    const adminId = "00000000-0000-0000-0000-000000000005";
    await db.query("SELECT save_followup_reminder_control($1,'in_app',false)", [adminId]);
    await db.query("SELECT save_followup_reminder_control($1,'email',true)", [adminId]);
    assert.deepEqual((await db.query("SELECT enabled,in_app_enabled FROM contractor_followup_reminder_delivery_control")).rows[0],
      { enabled: true, in_app_enabled: false }, "controls persist independently");
    await db.query("SELECT save_followup_reminder_control($1,'email',false)", [adminId]);
    await db.query("SELECT save_followup_reminder_control($1,'in_app',true)", [adminId]);
    const claim = async () => (await db.query("SELECT claim_followup_internal_reminders(1,1) AS reservations")).rows[0].reservations;
    assert.deepEqual(await claim(), [], "disabled delivery never reserves reminders");
    await db.exec(`
      BEGIN;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject,assigned_to)
      VALUES(14,8,(now() AT TIME ZONE 'America/New_York')::date+7,'Email','Synthetic delivery','00000000-0000-0000-0000-000000000002');
      UPDATE contractor_followup_reminder_settings SET enabled=true,recipients='both',before_7_days=true WHERE followup_id=14;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
      INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject)
      VALUES(15,8,(now() AT TIME ZONE 'America/New_York')::date+7,'Email','Restricted recipient');
      UPDATE contractor_followup_reminder_settings SET enabled=true,recipients='creator',before_7_days=true WHERE followup_id=15;
      INSERT INTO dobco_contacts VALUES('editor@example.invalid',true,false);
      INSERT INTO contractor_contacts VALUES('viewer@example.invalid',true,false);
      UPDATE contractor_followup_reminder_delivery_control SET enabled=true;
      SELECT set_config('request.jwt.claim.sub','',true);
    `);
    await db.exec("UPDATE communication_channel_settings SET automated_enabled=false");
    assert.deepEqual(await claim(), [], "the existing automated-email switch remains authoritative");
    await db.exec("UPDATE communication_channel_settings SET automated_enabled=true,internal_email_enabled=false");
    assert.deepEqual(await claim(), [], "the existing internal-email switch remains authoritative");
    await db.exec("UPDATE communication_channel_settings SET internal_email_enabled=true");
    let reservations = await claim();
    assert.equal(reservations.length, 1, "one eligible user is reserved at a time");
    assert.equal(reservations[0].recipient, "editor@example.invalid", "active user remains eligible despite matching Dobco contact opt-out");
    assert.notEqual(reservations[0].recipient, "restricted@example.invalid", "users without contractor access are not recipients");
    assert.equal((await db.query("SELECT confirm_followup_internal_reminder($1,$2,1) AS allowed", [reservations[0].token, reservations[0].recipient])).rows[0].allowed, true);
    await db.query("SELECT finish_followup_internal_reminder($1,'accepted')", [reservations[0].token]);
    reservations = await claim();
    assert.equal(reservations.length, 1);
    assert.equal(reservations[0].recipient, "viewer@example.invalid", "active user remains eligible despite matching contractor contact opt-out");
    assert.equal((await db.query("SELECT confirm_followup_internal_reminder($1,$2,1) AS allowed", [reservations[0].token, reservations[0].recipient])).rows[0].allowed, true);
    await db.exec(`DO $$ BEGIN
      BEGIN PERFORM finish_followup_internal_reminder(NULL,NULL); RAISE EXCEPTION 'Null outcome accepted';
      EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    END $$`);
    await db.query("SELECT finish_followup_internal_reminder($1,'outcome_unknown')", [reservations[0].token]);
    assert.deepEqual(await claim(), [], "accepted and uncertain outcomes are never reserved twice");
    assert.deepEqual((await db.query("SELECT state FROM contractor_followup_reminder_deliveries WHERE followup_id=14 ORDER BY id")).rows.map(row => row.state), ["accepted", "outcome_unknown"]);
    await db.exec("UPDATE contractor_followups SET status='Closed' WHERE id=14");
    assert.deepEqual(await claim(), [], "closed follow-ups are not reserved");
    await db.exec(`
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject)
      VALUES(16,8,(now() AT TIME ZONE 'America/New_York')::date+7,'Email','Cancelled before delivery');
      UPDATE contractor_followup_reminder_settings SET enabled=true,recipients='creator',before_7_days=true WHERE followup_id=16;
      SELECT set_config('request.jwt.claim.sub','',true);
    `);
    reservations = await claim();
    assert.equal(reservations.length, 1);
    await db.exec("UPDATE contractor_followups SET status='Closed' WHERE id=16");
    assert.equal((await db.query("SELECT confirm_followup_internal_reminder($1,$2,1) AS allowed", [reservations[0].token, reservations[0].recipient])).rows[0].allowed, false);
    assert.equal((await db.query("SELECT state FROM contractor_followup_reminder_deliveries WHERE followup_id=16")).rows[0].state, "cancelled");
    await db.exec(`
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',true);
      INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject)
      VALUES(18,8,(now() AT TIME ZONE 'America/New_York')::date+7,'Email','Administrator reminder');
      UPDATE contractor_followup_reminder_settings SET enabled=true,recipients='creator',before_7_days=true WHERE followup_id=18;
      SELECT set_config('request.jwt.claim.sub','',true);
    `);
    reservations = await claim();
    assert.equal(reservations[0].recipient, "admin@example.invalid", "system administrators need no role-permission row");
    assert.equal((await db.query("SELECT confirm_followup_internal_reminder($1,$2,1) AS allowed", [reservations[0].token, reservations[0].recipient])).rows[0].allowed, true);
    await db.exec("SET LOCAL ROLE authenticated");
    await assert.rejects(db.query("SELECT claim_followup_internal_reminders(1,1)"), /permission denied/);
    await db.exec("ROLLBACK");
    console.log("PASS: disabled reminder delivery, user-account eligibility, opt-outs, reservations and terminal outcomes");
    const generate = async date => (await db.query("SELECT generate_expiration_followups($1::date) AS count", [date])).rows[0].count;
    assert.equal(await generate("2026-12-31"), 0, "generation is disabled by default");
    await db.exec("UPDATE followup_expiration_generation_control SET enabled=true");
    assert.equal(await generate("2026-12-31"), 2, "only eligible compliance and insurance create 90-day follow-ups");
    assert.equal(await generate("2026-12-31"), 0, "repeated runs do not duplicate follow-ups");
    assert.equal(await generate("2027-01-30"), 2);
    assert.equal(await generate("2027-03-01"), 2);
    let generated = (await db.query("SELECT compliance_record_id,insurance_policy_id,interval_days,superseded_at FROM followup_expiration_generation_history ORDER BY id")).rows;
    assert.deepEqual(generated.map(row => row.interval_days), [90, 90, 60, 60, 30, 30]);
    assert.ok(generated.every(row => row.compliance_record_id === 101 || row.insurance_policy_id === 501));
    const generatedId = (await db.query("SELECT followup_id FROM followup_expiration_generation_history WHERE compliance_record_id=101 AND interval_days=90")).rows[0].followup_id;
    await db.exec("BEGIN");
    await db.query("UPDATE contractor_followups SET assigned_to=$1 WHERE id=$2", ["00000000-0000-0000-0000-000000000001", generatedId]);
    await db.query("UPDATE contractor_followup_reminder_settings SET enabled=true,recipients='assignee',custom_date=(now() AT TIME ZONE 'America/New_York')::date WHERE followup_id=$1", [generatedId]);
    await db.exec("UPDATE contractor_followup_reminder_delivery_control SET enabled=true");
    reservations = await claim();
    assert.equal(reservations.length, 1);
    await db.exec("UPDATE compliance_records SET expiration_date='2027-04-30' WHERE id=101");
    assert.equal((await db.query("SELECT confirm_followup_internal_reminder($1,$2,1) AS allowed", [reservations[0].token, reservations[0].recipient])).rows[0].allowed, false, "changed expiration cancels a reserved reminder before delivery");
    assert.deepEqual(await claim(), [], "changed expiration prevents new stale reminders before regeneration");
    await db.exec("ROLLBACK");
    await db.exec("BEGIN");
    await db.query("UPDATE contractor_followups SET compliance_record_id=NULL,compliance_type_id=NULL WHERE id=$1", [generatedId]);
    assert.equal((await db.query("SELECT followup_expiration_source_current($1) AS current", [generatedId])).rows[0].current, false, "changed associations invalidate generated-source reminders");
    await db.exec("ROLLBACK");
    await db.exec("UPDATE compliance_records SET expiration_date='2027-04-30' WHERE id=101");
    assert.equal(await generate("2027-01-30"), 1, "a changed expiration starts a new eligible cycle");
    generated = (await db.query("SELECT compliance_record_id,expiration_date,superseded_at FROM followup_expiration_generation_history ORDER BY id")).rows;
    assert.equal(generated.filter(row => row.compliance_record_id === 101 && row.superseded_at !== null).length, 3);
    assert.equal((await db.query("SELECT count(*)::integer AS count FROM contractor_followups WHERE status <> 'Open'")).rows[0].count, 0, "generation does not modify existing follow-up status");
    await db.exec(`
      DO $$ BEGIN
        BEGIN
          INSERT INTO contractor_followups(contractor_id,insurance_item_key,insurance_policy_id,followup_date,followup_method,subject)
          VALUES(9,'workers_compensation',501,'2027-01-01','Other','Mismatched policy');
          RAISE EXCEPTION 'Cross-contractor insurance link accepted';
        EXCEPTION WHEN check_violation THEN NULL; END;
      END $$;
      ALTER TABLE mycoi_policies ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON mycoi_policies TO authenticated;
      CREATE POLICY visible_policies ON mycoi_policies FOR SELECT TO authenticated USING (id <> 501);
      BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      DO $$ BEGIN
        BEGIN
          INSERT INTO contractor_followups(contractor_id,insurance_item_key,insurance_policy_id,followup_date,followup_method,subject)
          VALUES(8,'workers_compensation',501,'2027-01-01','Other','Invisible policy');
          RAISE EXCEPTION 'Invisible insurance policy link accepted';
        EXCEPTION WHEN check_violation THEN NULL; END;
      END $$;
    `);
    await assert.rejects(db.query("SELECT generate_expiration_followups('2027-01-30')"), /permission denied/);
    await db.exec("ROLLBACK");
    console.log("PASS: expiration generation is gated, idempotent and source-linked, honors eligibility and marks changed expirations superseded");
    await db.exec(read("supabase\\20261230_followup_description_notes.sql"));
    assert.equal((await db.query("SELECT description FROM contractor_followups WHERE id=5")).rows[0].description, null, "existing records are not rewritten");
    await db.exec(`
      BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      INSERT INTO contractor_followup_notes(followup_id,original_followup_id,body,created_by)
      VALUES(5,999,'Synthetic note','00000000-0000-0000-0000-000000000002');
    `);
    const note = (await db.query("SELECT original_followup_id,created_by,body FROM contractor_followup_notes WHERE followup_id=5")).rows[0];
    assert.deepEqual(note, { original_followup_id: 5, created_by: "00000000-0000-0000-0000-000000000001", body: "Synthetic note" });
    await assert.rejects(db.exec("UPDATE contractor_followup_notes SET body='changed'"), /permission denied/);
    await db.exec("ROLLBACK");
    await db.exec(`
      BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
    `);
    await assert.rejects(db.exec("INSERT INTO contractor_followup_notes(followup_id,body) VALUES(5,'Viewer note')"), /row-level security/);
    await db.exec("ROLLBACK");
    await db.exec(`
      BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      INSERT INTO contractor_followups(id,contractor_id,followup_date,followup_method,subject)
      VALUES(90001,8,CURRENT_DATE+7,'Email','Cancelled reminder test');
      UPDATE contractor_followup_reminder_settings SET enabled=true,recipients='creator',before_7_days=true WHERE followup_id=90001;
      UPDATE contractor_followups SET status='Cancelled' WHERE id=90001;
    `);
    assert.equal((await db.query("SELECT * FROM preview_followup_internal_reminders(90001)")).rows.length, 0, "cancelled follow-ups have no reminders");
    await db.exec("UPDATE contractor_followups SET status='Open' WHERE id=90001");
    assert.equal((await db.query("SELECT * FROM preview_followup_internal_reminders(90001)")).rows.length, 2, "reopening restores configured 7-day and due-date reminder dates");
    await db.exec("ROLLBACK");
    console.log("PASS: descriptions preserve legacy data and notes are authored, append-only and permission-checked");
  } finally { await db.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
