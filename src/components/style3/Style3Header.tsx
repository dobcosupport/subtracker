"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useSessionProfile } from "@/components/SessionContext";
import { supabase } from "@/lib/supabase";
import { adminFetch } from "@/lib/admin-client";
import Style3Icon from "./Style3Icon";
import styles from "./header.module.css";

export default function Style3Header({ children, pageName, help = "Use the navigation to open each module." }: {
  children?: ReactNode; pageName?: string; help?: string;
}) {
  const profile = useSessionProfile();
  const [due, setDue] = useState<{ id: number; contractor: string; subject: string; due_date: string; scheduled_date: string }[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await adminFetch("/api/followups/reminders/due", { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json() as { due?: typeof due };
        if (!active || !Array.isArray(result.due)) return;
        const dismissed = new Set(JSON.parse(localStorage.getItem("subtracker-followup-reminder-dismissed") ?? "[]") as string[]);
        setDue(result.due.filter(item => !dismissed.has(`${item.id}:${item.scheduled_date}`)));
      } catch { /* Notification polling will retry. */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const dismiss = (item: { id: number; scheduled_date: string }) => {
    const key = "subtracker-followup-reminder-dismissed";
    const dismissed = new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
    dismissed.add(`${item.id}:${item.scheduled_date}`);
    localStorage.setItem(key, JSON.stringify([...dismissed]));
    setDue(current => current.filter(currentItem => !(currentItem.id === item.id && currentItem.scheduled_date === item.scheduled_date)));
  };
  return <header className={styles.topbar}><strong>Sub<span>Tracker</span></strong>
    {children ?? <span className={styles.pageName}>{pageName}</span>}
    <details className={styles.headerDetail}><summary aria-label="Help">?</summary><div>{help}</div></details>
    <details className={styles.headerDetail}><summary aria-label="Notifications"><span className={due.length ? styles.notificationIconActive : undefined}><Style3Icon name="Follow-Ups" /></span>{due.length ? <span className={styles.notificationBadge}>{due.length}</span> : null}</summary><div className={styles.notificationPopover}><strong>Follow-Up reminders</strong>{due.length ? <ul>{due.map(item => <li key={item.id} className={styles.notificationItem}><a href={`/followups?followup=${item.id}`}><b>{item.contractor}</b><br />{item.subject}<br /><small>Due {item.due_date}</small></a><button type="button" onClick={() => dismiss(item)}>Dismiss</button></li>)}</ul> : <p>No reminders due for you.</p>}</div></details>
    <details className={styles.headerDetail}><summary aria-label="Account menu"><span className={styles.headerAvatar}>{profile.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}</span><span aria-hidden="true">⌄</span></summary>
      <div>{profile.name}<br />{profile.role}<br /><button type="button" className={styles.headerSignOut}
        onClick={() => void supabase.auth.signOut()}>Sign Out</button></div></details>
  </header>;
}
