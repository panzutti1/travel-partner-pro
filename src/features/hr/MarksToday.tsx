// «حضور النهارده» — the card on «الرئيسية» for whoever is responsible for employees without an account (owner 2026-12-02:
// «لو ما ردش يفضل حضور»). One tap: حاضر / غايب / إجازة. Hidden when he is responsible for nobody or today is no workday.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck2, Check, Plane, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { hrKeys, markDay, marksDueQuery } from "./api";
import { LEAVE_LABEL, type LeaveKind, type MarksDue } from "./model";
import { LeaveDialog } from "./LeaveDialog";

type Person = MarksDue["staff"][number];

export function MarksToday() {
  const q = useQuery(marksDueQuery);
  const qc = useQueryClient();
  const [busy, setBusy] = useState("");
  const [leaveFor, setLeaveFor] = useState<Person | null>(null);
  const d = q.data;
  if (!d || !d.workday || d.staff.length === 0) return null;
  const waiting = d.staff.filter((s) => !s.answered).length;

  async function mark(p: Person, status: "present" | "absent") {
    setBusy(p.user_id + status);
    try {
      await markDay(p.user_id, d!.day, status);
      toast.success(status === "present" ? `${p.name}: حاضر` : `${p.name}: غايب النهارده`);
      void qc.invalidateQueries({ queryKey: hrKeys.all });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر التسجيل");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="vx-card space-y-3 rounded-2xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <CalendarCheck2 className="size-5 text-primary" />
        <h3 className="font-display text-base font-semibold">حضور النهارده</h3>
        <span className="text-xs text-muted-foreground">
          {waiting > 0 ? `${waiting.toLocaleString("ar-EG")} مستنيين ردك — لو ما رديتش هيتحسبوا حاضرين` : "كله اتسجل"}
        </span>
      </div>
      <ul className="divide-y">
        {d.staff.map((p) => (
          <li key={p.user_id} className="flex flex-wrap items-center gap-3 py-2.5">
            <PersonAvatar name={p.name} path={p.avatar_path ?? undefined} size={36} />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-sm">{p.name}</b>
              <span className="block truncate text-xs text-muted-foreground">{p.job_title || "—"}</span>
            </span>
            {p.status === "leave" ? (
              <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs text-sky-700 dark:text-sky-300">
                إجازة{p.leave_kind ? ` ${LEAVE_LABEL[p.leave_kind as LeaveKind]}` : ""}
              </span>
            ) : (
              <span className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant={p.status === "present" ? "default" : "outline"}
                  disabled={!!busy}
                  onClick={() => void mark(p, "present")}
                >
                  <Check className="size-3.5" />
                  حاضر
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!busy}
                  className={cn(p.status === "absent" && "border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300")}
                  onClick={() => void mark(p, "absent")}
                >
                  <X className="size-3.5" />
                  غايب
                </Button>
                <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setLeaveFor(p)}>
                  <Plane className="size-3.5" />
                  إجازة
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {leaveFor && (
        <LeaveDialog
          onClose={() => setLeaveFor(null)}
          staff={[{ user_id: leaveFor.user_id, name: leaveFor.name }]}
        />
      )}
    </section>
  );
}
