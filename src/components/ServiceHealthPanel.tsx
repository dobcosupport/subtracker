"use client";

import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-client";
import type { ServiceHealth, ServiceState } from "@/lib/service-health";
import styles from "@/components/style3/style3.module.css";

const badges: Record<ServiceState, { label: string; className: string }> = {
  healthy: { label: "Healthy", className: styles.good },
  delayed: { label: "Delayed", className: styles.yellow },
  failed: { label: "Failed", className: styles.red },
  unknown: { label: "Unknown", className: styles.neutral },
};
const date = (value: string | null) => value ? new Date(value).toLocaleString() : "None";
const term = { fontWeight: 700 } as const;
const detail = { margin: 0 } as const;
const muted = { color: "#6580a6" } as const;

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

  return <div className={styles.page}>
    <div className={styles.content}>
      <div className={styles.contentHeader}>
        <div>
          <div className={styles.eyebrow}>Administration</div>
          <h1 className={styles.heading}>Service Health</h1>
          <p className={styles.description}>Status comes from check-ins recorded in SubTracker{generatedAt ? ` as of ${date(generatedAt)}` : ""}. Configuration alone never counts as healthy.</p>
        </div>
        <button type="button" onClick={() => void refresh()} className={styles.primary} style={{ padding: "8px 14px", borderRadius: 6, borderWidth: 1, borderStyle: "solid", fontSize: 13, fontWeight: 600 }}>Refresh Status</button>
      </div>
      {error ? <p role="alert" className={styles.error}>Service health unavailable: {error}. Displayed status is shown as unknown and may be outdated.</p> : null}
      {!services && !error ? <p role="status" className={styles.description}>Loading service health...</p> : null}
      <div style={{ display: "grid", gap: 16, marginTop: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
        {services?.map((service) => {
          const badge = error ? badges.unknown : badges[service.state];
          return <section key={service.key} aria-label={service.name} className={styles.surface} style={{ padding: 20 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <h2 className={styles.heading}>{service.name}</h2>
              <span role="status" className={`${styles.badge} ${badge.className}`}>{badge.label}</span>
            </div>
            <p className={styles.description}>{service.status}</p>
            <dl style={{ margin: "14px 0 0", display: "grid", gap: 12, fontSize: 13, color: "#294873" }}>
              <div><dt style={term}>Last successful execution</dt><dd style={detail}>{date(service.last_success_at)} <span style={muted}>({service.last_success_label})</span></dd></div>
              <div><dt style={term}>Last failure</dt><dd style={detail}>{service.last_failure_at || service.last_error ? `${date(service.last_failure_at)} - ${service.last_error ?? "No message recorded"}` : "None reported"}</dd></div>
              <div><dt style={term}>Next scheduled execution</dt><dd style={detail}>{service.next_run_at ? `${date(service.next_run_at)} ` : ""}<span style={muted}>({service.next_run_label})</span></dd></div>
              <div><dt style={term}>Restart / recovery</dt><dd style={detail}>{service.recovery}</dd></div>
            </dl>
          </section>;
        })}
      </div>
      <p className={styles.description} style={{ marginTop: 16 }}>Historical failures remain visible after recovery. Windows task state is not visible to the web app; verify it on the server with Get-ScheduledTask.</p>
    </div>
  </div>;
}
