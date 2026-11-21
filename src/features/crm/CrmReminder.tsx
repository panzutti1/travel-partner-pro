// The call reminder (owner 2026-11-21: «عشان السيستم يفكره بتنبيه إنه يكلم تاني»): while the system is open,
// when a lead's «نكلمه إمتى تاني» comes, a toast (and the browser's own notification when allowed) says who to
// call, with «افتح». Reads `crm_due().soon` every minute; each lead + time is announced once per browser tab.
import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { crmDueQuery, type CrmDue } from "./api";

const KEY = "vx.crm.reminded";

function seen(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
function remember(s: Set<string>) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...s].slice(-200)));
  } catch {
    /* private mode: remind again next time, that's fine */
  }
}

/** The soon-list items whose time has come (≤ 1 minute ahead) and weren't announced yet. */
export function dueNow(soon: CrmDue["soon"], done: ReadonlySet<string>, now = Date.now()) {
  return soon.filter(
    (x) =>
      new Date(x.next_call_at).getTime() <= now + 60_000 && !done.has(`${x.id}|${x.next_call_at}`),
  );
}

export function CrmReminder() {
  const { allows } = useAuth();
  const on = allows("crm.use") || allows("crm.manage");
  const q = useQuery({ ...crmDueQuery, enabled: on });
  const navigate = useNavigate();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, [on]);
  useEffect(() => {
    const soon = q.data?.soon;
    if (!on || !soon?.length) return;
    const done = seen();
    const now = dueNow(soon, done);
    now.forEach((x) => done.add(`${x.id}|${x.next_call_at}`));
    if (now.length > 3)
      toast.warning(`وفيه ${now.length - 3} مكالمات تانية جه ميعادها`, {
        duration: 120_000,
        action: { label: "افتح القائمة", onClick: () => void navigate({ to: "/crm" }) },
      });
    for (const x of now.slice(0, 3)) {
      const open = () => void navigate({ to: "/crm", search: { open: x.id } });
      toast.warning(`ميعاد مكالمة: ${x.company}`, {
        description: x.phone,
        duration: 120_000,
        action: { label: "افتح", onClick: open },
      });
      try {
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          const n = new Notification(`ميعاد مكالمة: ${x.company}`, { body: x.phone, tag: x.id });
          n.onclick = () => {
            window.focus();
            open();
          };
        }
      } catch {
        /* some browsers refuse notifications outside a service worker */
      }
    }
    remember(done);
  }, [q.data, tick, on, navigate]);
  return null;
}
