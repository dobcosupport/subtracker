import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const db = new PGlite();
try {
  await db.exec(`CREATE TABLE role_permissions (
    role text, module text, can_view boolean NOT NULL, can_manage boolean NOT NULL,
    can_add boolean NOT NULL, can_edit boolean NOT NULL, can_delete boolean NOT NULL,
    PRIMARY KEY(role,module));
    INSERT INTO role_permissions VALUES ('Existing Role','company_merge',false,false,false,false,false),
      ('Existing Role','contractors',true,false,false,false,false),
      ('Administrator','projects',true,false,false,false,false);`);
  const constraint = read("supabase/20261121_company_merge.sql")
    .match(/ALTER TABLE public\.role_permissions ADD CONSTRAINT role_permissions_check1 CHECK \([\s\S]*?END\);/);
  assert(constraint, "Use the existing production Company Merge constraint unchanged");
  await db.exec(constraint[0]);
  await assert.rejects(db.query(`INSERT INTO role_permissions
    VALUES ('Administrator','company_merge',true,true,true,true,true)`),
  (error) => error.code === "23514", "The old bootstrap values reproduce the established constraint failure");
  const profiles = new Map(), audits = [], authUpdates = [];
  let authUser, invitations = 0, seedCalls = 0, profileInserts = 0, failPermissions = false, simulateRace = false;
  const admin = {
    auth: { admin: {
      listUsers: async () => ({ data: { users: authUser ? [authUser] : [] }, error: null }),
      inviteUserByEmail: async (email, options) => {
        invitations++;
        authUser = { id: "00000000-0000-0000-0000-000000000009", email, user_metadata: options.data };
        return { data: { user: authUser }, error: null };
      },
      updateUserById: async (id, values) => { authUpdates.push({ id, values }); return { error: null }; },
    } },
    from(table) {
      let payload, filter;
      const query = {
        select() { return query; },
        eq(key, value) { filter = [key, value]; return query; },
        upsert(values, options) {
          assert.equal(table, "role_permissions");
          assert.equal(options.onConflict, "role,module");
          assert.equal(options.ignoreDuplicates, true, "Existing role configurations must never be overwritten");
          payload = values; return query;
        },
        insert(values) { assert.equal(table, "user_profiles"); payload = values; return query; },
        limit: async count => ({ data: [...profiles.values()].slice(0, count), error: null }),
        maybeSingle: async () => ({ data: [...profiles.values()].find((profile) => profile[filter[0]] === filter[1]) ?? null, error: null }),
        single: async () => {
          profileInserts++;
          if (simulateRace) {
            profiles.set(payload.auth_user_id, { ...payload });
            return { data: null, error: { code: "23505", message: "Synthetic concurrent insert" } };
          }
          if (profiles.has(payload.auth_user_id)) return { data: null, error: { code: "23505", message: "Duplicate profile" } };
          profiles.set(payload.auth_user_id, { ...payload });
          return { data: profiles.get(payload.auth_user_id), error: null };
        },
        async then(resolve, reject) {
          try {
            assert.equal(table, "role_permissions");
            seedCalls++;
            if (failPermissions) return resolve({ error: { code: "23514", message: "Synthetic constraint rejection" } });
            await db.transaction(async (tx) => {
              for (const permission of payload) {
                await tx.query(`INSERT INTO role_permissions VALUES ($1,$2,$3,$4,$5,$6,$7)
                  ON CONFLICT(role,module) DO NOTHING`,
                ["role", "module", "can_view", "can_manage", "can_add", "can_edit", "can_delete"].map((key) => permission[key]));
              }
            });
            resolve({ error: null });
          } catch (error) { reject(error); }
        },
      };
      return query;
    },
  };
  const modules = {};
  const types = { exports: {} };
  vm.runInNewContext(ts.transpileModule(read("types/user-management.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports: types.exports });
  modules["@/types/user-management"] = types.exports;
  modules["@/lib/server-admin"] = {
    createAdminClient: () => admin,
    getInviteRedirect: () => "http://localhost/invite",
    writeAdministrationAudit: async (...args) => audits.push(args),
    jsonError: (error) => Response.json({ error: error.message }, { status: 500 }),
  };
  const mod = { exports: {} };
  const sandbox = vm.createContext({ exports: mod.exports, Request, Response, console, process: { env: {} },
    require: (id) => { assert(Object.hasOwn(modules, id), `Unexpected dependency ${id}`); return modules[id]; } });
  vm.runInContext(ts.transpileModule(read("src/app/api/admin/bootstrap/route.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, sandbox);
  const identity = vm.runInContext("SYSTEM_ADMIN", sandbox);
  authUser = { id: "00000000-0000-0000-0000-000000000001", email: identity.email,
    user_metadata: { existing_preference: "preserved" }, last_sign_in_at: "2026-01-01T00:00:00Z" };
  profiles.set("other", { auth_user_id: "other", name: "Existing user", role: "Existing Role", status: "Active" });
  const otherProfile = JSON.stringify(profiles.get("other"));
  const otherPermissions = (await db.query("SELECT * FROM role_permissions WHERE role='Existing Role' ORDER BY module")).rows;
  const request = () => new Request("http://localhost/api/admin/bootstrap", { method: "POST" });
  let response = await mod.exports.POST(request());
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  const initializedProfile = JSON.stringify(profiles.get(authUser.id));
  const initializedPermissions = (await db.query("SELECT * FROM role_permissions ORDER BY role,module")).rows;
  for (let attempt = 0; attempt < 2; attempt++) assert.equal((await mod.exports.POST(request())).status, 200);
  assert.equal(invitations, 0);
  assert.equal(seedCalls, 1, "Existing administrator setup does not rewrite permissions");
  assert.equal(profileInserts, 1, "Existing administrator setup does not rewrite the profile");
  assert.equal(authUpdates.length, 0, "Existing Auth metadata and ban status are never reset");
  assert.equal(JSON.stringify(profiles.get(authUser.id)), initializedProfile);
  assert.deepEqual((await db.query("SELECT * FROM role_permissions ORDER BY role,module")).rows, initializedPermissions);
  assert.equal(audits.length, 1, "Only initial creation is audited; repeated setup is read-only");
  assert.equal(profiles.size, 2, "Repeated initialization does not duplicate users");
  assert.equal(JSON.stringify(profiles.get("other")), otherProfile);
  assert.deepEqual((await db.query("SELECT * FROM role_permissions WHERE role='Existing Role' ORDER BY module")).rows, otherPermissions);
  const permissions = (await db.query("SELECT * FROM role_permissions WHERE role='Administrator'")).rows;
  assert.equal(permissions.length, types.exports.APP_MODULES.length);
  for (const permission of permissions) {
    if (permission.module === "projects") {
      assert.equal(permission.can_manage, false, "Existing Administrator role configuration is preserved");
      continue;
    }
    assert.equal(permission.can_view, true);
    assert.equal(permission.can_manage, true);
    for (const key of ["can_add", "can_edit", "can_delete"]) assert.equal(permission[key], permission.module !== "company_merge");
  }
  assert.equal(authUser.user_metadata.existing_preference, "preserved");
  const profile = profiles.get(authUser.id);
  assert.equal(profile.last_login, authUser.last_sign_in_at);
  assert.equal(profile.invitation_count, 0);
  profiles.set(authUser.id, { ...profile, status: "Inactive" });
  const beforeInactive = JSON.stringify(profiles.get(authUser.id));
  assert.equal((await mod.exports.POST(request())).status, 409);
  assert.equal(JSON.stringify(profiles.get(authUser.id)), beforeInactive, "Setup does not reactivate an existing account");
  profiles.set(authUser.id, profile);
  authUser.banned_until = "2999-01-01T00:00:00Z";
  assert.equal((await mod.exports.POST(request())).status, 409);
  delete authUser.banned_until;
  profiles.delete(authUser.id);
  failPermissions = true;
  const before = seedCalls;
  assert.equal((await mod.exports.POST(request())).status, 500);
  assert.equal(seedCalls, before + 1, "A database failure surfaces once without an automatic retry");
  assert.equal(profiles.has(authUser.id), false, "A failed permission seed does not create the profile");
  failPermissions = false;
  response = await mod.exports.POST(request());
  assert.equal(response.status, 200, "Explicit setup recovers a missing profile without resetting the Auth account");
  assert.equal(authUpdates.length, 0);
  profiles.delete(authUser.id);
  simulateRace = true;
  assert.equal((await mod.exports.POST(request())).status, 200, "Concurrent profile creation is handled without overwriting it");
  simulateRace = false;
  profiles.delete(authUser.id);
  authUser = null;
  profiles.set("existing-email", { auth_user_id: "existing-email", email: identity.email, status: "Active" });
  assert.equal((await mod.exports.POST(request())).status, 409, "An existing profile prevents a duplicate Auth invitation");
  assert.equal(invitations, 0);
  profiles.delete("existing-email");
  assert.equal((await mod.exports.POST(request())).status, 409, "An existing installation cannot silently recreate a missing administrator");
  assert.equal(invitations, 0);
  profiles.clear();
  response = await mod.exports.POST(request());
  assert.equal(response.status, 201, `First-time setup still sends the initial invitation: ${JSON.stringify(await response.json())}`);
  assert.equal(invitations, 1);
  assert.equal(authUpdates.length, 0);
  console.log("PASS: explicit first-time setup and missing-profile recovery; repeated calls are read-only; existing role settings, Auth metadata, bans and other users are preserved; concurrent creation and failure paths remain safe.");
} finally { await db.close(); }
