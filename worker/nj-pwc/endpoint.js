"use strict";

const PRODUCTION_ORIGIN = "https://subtracker-one-pied.vercel.app";
const API_ROOT = "/api/integrations/compliance-sync";
const OPERATIONS = new Set(["search-requests", "nj-pwc-daily", "worker-health"]);

function resolveEndpoint(env) {
  const mode = env.NJ_PWC_ENVIRONMENT;
  if (mode !== "production" && mode !== "development") {
    throw new Error("NJ_PWC_ENVIRONMENT must be production or development.");
  }
  const value = mode === "production" ? env.NJ_PWC_PRODUCTION_BASE_URL : env.SUBTRACKER_BASE_URL;
  let url;
  try { url = new URL(value); } catch { throw new Error("The worker endpoint must be a valid origin."); }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("The worker endpoint must be an origin without credentials, path, query, or fragment.");
  }
  if (mode === "production" && url.origin !== PRODUCTION_ORIGIN) {
    throw new Error("Production worker endpoint is not the approved production origin.");
  }
  if (mode === "development" && (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new Error("Development worker endpoint must be HTTP on loopback.");
  }
  return { mode, baseUrl: url.origin, apiRoot: mode === "production" ? `${API_ROOT}/nj-pwc-production` : API_ROOT };
}

function createWorkerFetch(endpoint, transport = fetch) {
  return async (url, options = {}) => {
    const target = new URL(url);
    const operation = target.pathname.slice(endpoint.apiRoot.length + 1);
    const validOperation = OPERATIONS.has(operation) || (endpoint.mode === "production" && operation === "identity");
    if (target.origin !== endpoint.baseUrl || target.username || target.password || target.search || target.hash
      || target.pathname !== `${endpoint.apiRoot}/${operation}` || !validOperation) {
      throw Object.assign(new Error("Worker request rejected: unexpected host or endpoint."), { fatal: true });
    }
    const response = await transport(target.href, { ...options, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      throw Object.assign(new Error(`Worker request rejected: unexpected redirect (HTTP ${response.status}).`), { fatal: true });
    }
    return response;
  };
}

async function verifyProductionEndpoint(endpoint, key, transport) {
  if (endpoint.mode !== "production") return;
  const safeFetch = createWorkerFetch(endpoint, transport);
  const response = await safeFetch(`${endpoint.baseUrl}${endpoint.apiRoot}/identity`, {
    method: "GET", headers: { "x-subtracker-rpa-key": key }, cache: "no-store", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Production endpoint identity check failed: HTTP ${response.status}.`);
  const result = await response.json();
  if (!result || result.service !== "nj-pwc-production" || result.version !== 1) {
    throw new Error("Production endpoint identity check returned an unexpected response.");
  }
}

module.exports = { resolveEndpoint, createWorkerFetch, verifyProductionEndpoint };
