"use client";

import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-client";
import type { ServiceHealth, ServiceState } from "@/lib/service-health";

const tones: Record<ServiceState, string> = {
  healthy: "bg-emerald-500", degraded: "bg-amber-500", offline: "bg-red-500", not_configured: "bg-slate-400",
};
const labels: Record<ServiceState, string> = {
  healthy: "Healthy", degraded: "Degraded", offline: "Offline", not_configured: "Not configured",
};
const date = (value: string | null) => value ? new Date(value).toLocaleString() : "None";

export default function ServiceHealthPanel() {
  const [services, setServices] = useState<ServiceHealth[] | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await adminFetch("/api/admin/service-health", { signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Unable to load service health.");
      if (signal?.aborted) return;
      setServices(result.services); setGeneratedAt(result.generated_at); setError(null);
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Unable to load service health.");
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const initial = window.setTimeout(() => { void refresh(controller.signal); }, 0);
    const interval = window.setInterval(() => { void refresh(controller.signal); }, 30000);
    return () => { controller.abort(); window.clearTimeout(initial); window.clearInterval(interval); };
  }, [refresh]);

  return <main className="min-h-screen bg-[#f5f7fb] p-4 text-slate-800 sm:p-8">
    <div className="mx-auto max-w-5xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-400">Administration</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Service Health</h1>
        <button type="button" onClick={() => void refresh()} className="text-sm font-medium text-indigo-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2">Refresh Status</button>
      </div>
      {error ? <p role="alert" className="mt-4 text-sm text-red-700">Service health unavailable: {error}</p> : null}
      {!services && !error ? <p role="status" className="mt-4 text-sm text-slate-600">Loading service health...</p> : null}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {services?.map((service) => <article key={service.key} aria-label={service.name} className="rounded-xl border border-slate-200 p-4">
          <h2 className="text-lg font-semibold text-slate-900">{service.name}</h2>
          <p role="status" className="mt-2 flex items-center gap-2 text-sm font-semibold">
            <span aria-hidden="true" className={`h-3 w-3 rounded-full ${tones[service.state]}`} />
            {labels[service.state]} - {service.status}
          </p>
          <dl className="mt-3 space-y-2 text-sm text-slate-700">
            <div><dt className="font-medium">Last successful execution</dt><dd>{date(service.last_success_at)} <span className="text-slate-500">({service.last_success_label})</span></dd></div>
            <div><dt className="font-medium">Last failure</dt><dd>{service.last_failure_at || service.last_error ? `${date(service.last_failure_at)} - ${service.last_error ?? "No message recorded"}` : "None reported"}</dd></div>
            <div><dt className="font-medium">Next scheduled execution</dt><dd>{service.next_run_at ? `${date(service.next_run_at)} ` : ""}<span className="text-slate-500">({service.next_run_label})</span></dd></div>
            <div><dt className="font-medium">Restart / recovery</dt><dd>{service.recovery}</dd></div>
          </dl>
        </article>)}
      </div>
      <p className="mt-6 text-xs text-slate-500">Status is derived from check-ins recorded in SubTracker{generatedAt ? ` as of ${date(generatedAt)}` : ""}. Historical failures remain visible after recovery. Windows task state is not visible to the web app; verify it on the server with Get-ScheduledTask.</p>
    </div>
  </main>;
}
