import fs from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migration = fs.readFileSync(path.join(root, "supabase", "20261235_communications_template_permissions.sql"), "utf8");

const db = await PGlite.create();
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    CREATE TABLE user_profiles(auth_user_id uuid PRIMARY KEY,name text,email text,role text,status text,system_administrator boolean NOT NULL DEFAULT false);
    CREATE TABLE role_permissions(role text,module text,can_view boolean NOT NULL DEFAULT false,can_manage boolean NOT NULL DEFAULT false,can_add boolean NOT NULL DEFAULT false,can_edit boolean NOT NULL DEFAULT false,can_delete boolean NOT NULL DEFAULT false,PRIMARY KEY(role,module),CHECK(module IN ('dashboard','contractors','compliance','insurance','followups','projects','tiered_subs','reports','imports','documents','activity','users','roles','audit','settings','compliance_sync','compliance_review','communications_summary','communications_content','communications_delivery','communications_templates','company_merge')));
    INSERT INTO role_permissions(role,module,can_view,can_manage,can_add,can_edit,can_delete) VALUES
      ('Existing Role','communications_delivery',true,false,false,false,false),
      ('Existing Role','communications_content',true,true,true,true,false);
    INSERT INTO user_profiles VALUES
      ('00000000-0000-0000-0000-000000000001','Template Viewer','viewer@example.invalid','Viewer','Active',false),
      ('00000000-0000-0000-0000-000000000002','Template Adder','adder@example.invalid','Adder','Active',false),
      ('00000000-0000-0000-0000-000000000003','Template Editor','editor@example.invalid','Editor','Active',false),
      ('00000000-0000-0000-0000-000000000004','Template Manager','manager@example.invalid','Manager','Active',false),
      ('00000000-0000-0000-0000-000000000005','Template Deleter','deleter@example.invalid','Deleter','Active',false),
      ('00000000-0000-0000-0000-000000000006','System Admin','admin@example.invalid','Administrator','Active',true);
    INSERT INTO role_permissions SELECT role,module,can_view,can_manage,can_add,can_edit,can_delete FROM (VALUES
      ('Viewer','communications_templates',true,false,false,false,false),
      ('Adder','communications_templates',true,false,true,false,false),
      ('Editor','communications_templates',true,false,false,true,false),
      ('Manager','communications_templates',true,true,false,false,false),
      ('Deleter','communications_templates',true,false,false,false,true)
    ) AS p(role,module,can_view,can_manage,can_add,can_edit,can_delete);
    CREATE TABLE communication_templates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,category text,channel text,subject text,body text,is_active boolean DEFAULT false,revision integer DEFAULT 1,updated_at timestamptz DEFAULT now(),updated_by uuid,purpose text DEFAULT '',default_importance text DEFAULT 'normal',followup_enabled boolean DEFAULT false,followup_status text DEFAULT 'Open',followup_delay_days integer DEFAULT 30,followup_subject text DEFAULT '',followup_related_item text DEFAULT 'originating_compliance_record');
    CREATE TABLE communication_messages(id uuid PRIMARY KEY,template_id uuid,channel text);
    CREATE TABLE notification_reminder_rules(id uuid PRIMARY KEY,email_template_id uuid,sms_template_id uuid);
    CREATE TABLE requirement_notification_rules(id uuid PRIMARY KEY,template_id uuid);
    CREATE TABLE requirement_notice_communications(id uuid PRIMARY KEY,template_id uuid);
    CREATE FUNCTION save_communication_template_before_actions(p_actor uuid,p_id uuid,p_input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$
    DECLARE result uuid;
    BEGIN
      IF p_id IS NULL THEN INSERT INTO communication_templates(name,category,channel,subject,body,is_active,updated_by)
        VALUES(p_input->>'name',p_input->>'category',p_input->>'channel',p_input->>'subject',p_input->>'body',(p_input->>'is_active')::boolean,p_actor)
        RETURNING id INTO result;
      ELSE UPDATE communication_templates SET name=p_input->>'name',category=p_input->>'category',channel=p_input->>'channel',
        subject=p_input->>'subject',body=p_input->>'body',is_active=(p_input->>'is_active')::boolean,revision=revision+1,updated_by=p_actor
        WHERE id=p_id RETURNING id INTO result;
      END IF;
      RETURN result;
    END $$;
    CREATE FUNCTION save_communication_template(p_actor uuid,p_id uuid,p_input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$
    BEGIN RETURN save_communication_template_before_actions(p_actor,p_id,p_input); END $$;
  `);
  await db.exec(migration);

  const existing = await db.query("SELECT count(*)::integer AS count FROM role_permissions WHERE role='Existing Role' AND module='communications_templates'");
  assert.equal(existing.rows[0].count, 0, "The migration did not backfill the existing role.");

  const base = { category: "General Contractor Communication", channel: "email", subject: "Synthetic Subject", body: "Synthetic Body", is_active: false, revision: 1 };
  const callSave = (actor, id, input) => db.query("SELECT save_communication_template($1,$2,$3) AS id", [actor, id, JSON.stringify(input)]);

  let adder = await callSave("00000000-0000-0000-0000-000000000002", null, { ...base, name: "Synthetic Added Template" });
  assert.ok(adder.rows[0].id);

  await assert.rejects(callSave("00000000-0000-0000-0000-000000000001", null, { ...base, name: "Unauthorized Viewer Add" }), /Add permission required/);
  await assert.rejects(callSave("00000000-0000-0000-0000-000000000002", adder.rows[0].id, { ...base, name: "Adder Must Not Edit", revision: 1 }), /Edit permission required/);
  await callSave("00000000-0000-0000-0000-000000000003", adder.rows[0].id, { ...base, name: "Synthetic Edited Template", revision: 1 });
  await assert.rejects(callSave("00000000-0000-0000-0000-000000000003", adder.rows[0].id, { ...base, name: "Synthetic Edited Template", revision: 2, is_active: true }), /Manage permission required/);
  await callSave("00000000-0000-0000-0000-000000000004", adder.rows[0].id, { ...base, name: "Synthetic Edited Template", revision: 2, is_active: true });
  await assert.rejects(db.query("SELECT delete_communication_template($1,$2)", ["00000000-0000-0000-0000-000000000004", adder.rows[0].id]), /Delete permission required/);
  await db.query("SELECT delete_communication_template($1,$2)", ["00000000-0000-0000-0000-000000000005", adder.rows[0].id]);

  console.log("PASS: template View/Add/Edit/Manage/Delete and the existing-role no-backfill rule are enforced in SQL.");
} finally {
  await db.close();
}
