"use strict";

/* eslint-disable @typescript-eslint/no-require-imports -- This synthetic test exercises CommonJS worker code. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { resolveEndpoint, createWorkerFetch, verifyProductionEndpoint } = require("../worker/nj-pwc/endpoint");

const production = {
  NJ_PWC_ENVIRONMENT: "production",
  NJ_PWC_PRODUCTION_BASE_URL: "https://subtracker-one-pied.vercel.app",
  SUBTRACKER_BASE_URL: "http://localhost:3000",
};
const database = "https://llqbdswpqqalacvaztoy.supabase.co";

test("production pins the approved host and never falls back to localhost", () => {
  const endpoint = resolveEndpoint(production);
  assert.equal(endpoint.baseUrl, production.NJ_PWC_PRODUCTION_BASE_URL);
  for (const value of ["", "http://localhost:3000", "https://localhost", "https://subtracker-one-pied.vercel.app.evil.test",
    "https://subtracker-one-pied.vercel.app:444", "https://user@subtracker-one-pied.vercel.app",
    "https://subtracker-one-pied.vercel.app/path", "https://subtracker-one-pied.vercel.app/?x=1"]) {
    assert.throws(() => resolveEndpoint({ ...production, NJ_PWC_PRODUCTION_BASE_URL: value }));
  }
  assert.throws(() => resolveEndpoint({ ...production, NJ_PWC_ENVIRONMENT: "" }));
  assert.throws(() => resolveEndpoint({ ...production, NJ_PWC_ENVIRONMENT: "development", SUBTRACKER_BASE_URL: production.NJ_PWC_PRODUCTION_BASE_URL }));
});

test("production identity authenticates before use and rejects missing, invalid and redirected responses", async () => {
  const endpoint = resolveEndpoint(production);
  const calls = [];
  const good = async (url, init) => {
    calls.push({ url, init });
    return Response.json({ service: "nj-pwc-production", version: 1 });
  };
  await verifyProductionEndpoint(endpoint, "synthetic-key", good);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers["x-subtracker-rpa-key"], "synthetic-key");
  assert.equal(calls[0].init.redirect, "manual");
  assert.match(calls[0].url, /\/nj-pwc-production\/identity$/);
  for (const response of [
    new Response(null, { status: 404 }),
    new Response(null, { status: 401 }),
    Response.json({ service: "wrong", version: 1 }),
    new Response(null, { status: 302, headers: { Location: "https://other.invalid" } }),
  ]) {
    await assert.rejects(verifyProductionEndpoint(endpoint, "synthetic-key", async () => response));
  }
});

test("all operations reject unexpected hosts, paths and redirects without forwarding the key", async () => {
  const endpoint = resolveEndpoint(production);
  const calls = [];
  const safe = createWorkerFetch(endpoint, async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: 307, headers: { Location: "https://attacker.invalid" } });
  });
  for (const operation of ["search-requests", "nj-pwc-daily", "worker-health"]) {
    await assert.rejects(safe(`${endpoint.baseUrl}${endpoint.apiRoot}/${operation}`, {
      method: "POST", headers: { "x-subtracker-rpa-key": "synthetic-key" },
    }), /unexpected redirect/);
  }
  assert.equal(calls.length, 3);
  assert.ok(calls.every(({ options }) => options.redirect === "manual"));
  for (const url of [
    `https://attacker.invalid${endpoint.apiRoot}/search-requests`,
    `${endpoint.baseUrl}${endpoint.apiRoot}/other`,
    `${endpoint.baseUrl}${endpoint.apiRoot}/search-requests?next=1`,
    `${endpoint.baseUrl}/api/integrations/compliance-sync/search-requests`,
  ]) await assert.rejects(safe(url), /unexpected host or endpoint/);
  assert.equal(calls.length, 3);
});

test("real fetch does not follow a loopback redirect or transmit credentials to its target", async () => {
  let destinationCalls = 0;
  const destination = http.createServer((_req, res) => { destinationCalls++; res.end(); });
  await new Promise((resolve) => destination.listen(0, "127.0.0.1", resolve));
  const source = http.createServer((_req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${destination.address().port}/stolen` }); res.end();
  });
  await new Promise((resolve) => source.listen(0, "127.0.0.1", resolve));
  try {
    const endpoint = resolveEndpoint({ NJ_PWC_ENVIRONMENT: "development", SUBTRACKER_BASE_URL: `http://127.0.0.1:${source.address().port}` });
    await assert.rejects(createWorkerFetch(endpoint)(`${endpoint.baseUrl}${endpoint.apiRoot}/search-requests`, {
      method: "POST", headers: { "x-subtracker-rpa-key": "synthetic-key" },
    }), /unexpected redirect/);
    assert.equal(destinationCalls, 0);
  } finally {
    await Promise.all([new Promise((resolve) => source.close(resolve)), new Promise((resolve) => destination.close(resolve))]);
  }
});

function loadRoute(env, calls) {
  const file = path.join(__dirname, "..", "src", "app", "api", "integrations", "compliance-sync", "nj-pwc-production", "[operation]", "route.ts");
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded = { exports: {} };
  const handlers = {
    "@/lib/server-compliance-sync": {
      async requireRpaKey(request) {
        calls.push("auth");
        return request.headers.get("x-subtracker-rpa-key") === "synthetic-key"
          ? { admin: {} } : Response.json({ error: "Unauthorized." }, { status: 401 });
      },
      jsonError: () => new Response(null, { status: 500 }),
    },
  };
  for (const operation of ["search-requests", "nj-pwc-daily", "worker-health"]) {
    handlers[`../../${operation}/route`] = { POST: async (request) => {
      calls.push(operation);
      return request.headers.get("x-subtracker-rpa-key") === "synthetic-key"
        ? Response.json({ ok: true }) : new Response(null, { status: 401 });
    } };
  }
  vm.runInNewContext(js, {
    module: loaded, exports: loaded.exports, process: { env }, Response,
    require(name) { assert.ok(handlers[name], `unexpected import ${name}`); return handlers[name]; },
  });
  return loaded.exports;
}

test("gateway fails before authentication or mutations on dev, preview, or mismatched database", async () => {
  for (const env of [
    {}, { VERCEL_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: database },
    { VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: database },
    { VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" },
    { VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: `${database}.evil.test` },
  ]) {
    const calls = [];
    const route = loadRoute(env, calls);
    for (const operation of ["identity", "search-requests", "nj-pwc-daily", "worker-health"]) {
      const request = new Request("https://example.test", { method: operation === "identity" ? "GET" : "POST" });
      const response = await route[operation === "identity" ? "GET" : "POST"](request, { params: Promise.resolve({ operation }) });
      assert.equal(response.status, 503);
    }
    assert.deepEqual(calls, []);
  }
});

test("gateway preserves RPA authentication and dispatches only approved production handlers", async () => {
  const calls = [];
  const route = loadRoute({ VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: database }, calls);
  const context = (operation) => ({ params: Promise.resolve({ operation }) });
  const request = (key, method) => new Request("https://example.test", {
    method, headers: key ? { "x-subtracker-rpa-key": key } : {},
  });
  assert.equal((await route.GET(request(null, "GET"), context("identity"))).status, 401);
  const identity = await route.GET(request("synthetic-key", "GET"), context("identity"));
  assert.equal(identity.headers.get("cache-control"), "no-store");
  assert.deepEqual(await identity.json(), { service: "nj-pwc-production", version: 1 });
  for (const operation of ["search-requests", "nj-pwc-daily", "worker-health"]) {
    assert.equal((await route.POST(request(null, "POST"), context(operation))).status, 401);
    assert.equal((await route.POST(request("synthetic-key", "POST"), context(operation))).status, 200);
  }
  assert.equal((await route.POST(request("synthetic-key", "POST"), context("other"))).status, 404);
});

test("existing RPA helper accepts only the configured key and audits rejected attempts", async () => {
  const file = path.join(__dirname, "..", "src", "lib", "server-compliance-sync.ts");
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded = { exports: {} };
  const audit = [];
  const admin = {};
  vm.runInNewContext(js, {
    module: loaded, exports: loaded.exports, Response, URL,
    process: { env: { COMPLIANCE_SYNC_RPA_KEY: "synthetic-key" } },
    require(name) {
      assert.equal(name, "@/lib/server-admin");
      return { createAdminClient: () => admin, jsonError: () => new Response(null, { status: 500 }),
        writeAdministrationAudit: async (...args) => { audit.push(args); } };
    },
  });
  const request = (key) => new Request("https://example.test/identity", { headers: key ? { "x-subtracker-rpa-key": key } : {} });
  const accepted = await loaded.exports.requireRpaKey(request("synthetic-key"));
  assert.equal(accepted.admin, admin);
  assert.equal(audit.length, 0);
  assert.equal((await loaded.exports.requireRpaKey(request("wrong"))).status, 401);
  assert.equal((await loaded.exports.requireRpaKey(request(null))).status, 401);
  assert.equal(audit.length, 2);
  assert.ok(audit.every((entry) => !JSON.stringify(entry).includes("synthetic-key")));
});
