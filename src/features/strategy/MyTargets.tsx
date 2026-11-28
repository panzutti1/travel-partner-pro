// «أهدافي» (P7, owner 2026-11-29: «في نفس الخطوة»): an employee sees only his own targets from the approved
// plan and his achievement so far (public.my_strategy_targets — the server returns his allocations only).
import { useQuery } from "@tanstack/react-query";
import { Target } from "lucide-react";
import { cn } from "@/lib/utils";
import { myTargetsQuery } from "./api";
import { METRIC, fmtTarget, pctTone } from "./plan";

export function MyTargets() {
  const q = useQuery(myTargetsQuery);
  const plans = q.data?.plans ?? [];
  if (!plans.length) return null;
  return (
    <section className="mb-5 space-y-3 rounded-2xl border bg-card p-4 shadow-sm" dir="rtl">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <Target className="size-5 text-primary" aria-hidden /> أهدافي في الخطة
      </h2>
      {plans.map((p) => (
        <div key={p.plan_id} className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {p.name} · لحد <span dir="ltr">{q.data?.as_of}</span>
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {p.objectives.flatMap((o) =>
              o.allocations.map((a) => {
                const t = pctTone(a.pct);
                return (
                  <div key={`${o.metric}:${a.ref}`} className="space-y-1 rounded-xl border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{o.title || METRIC[o.metric].label}</span>
                      <span
                        dir="ltr"
                        className={cn(
                          "font-bold tabular-nums",
                          t === "good" && "text-emerald-600",
                          t === "warn" && "text-amber-600",
                          t === "bad" && "text-red-600",
                        )}
                      >
                        {a.state === "measured" ? `${a.pct}%` : "—"}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.min(a.pct ?? 0, 100)}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {a.state === "hidden"
                        ? `هدفك لحد النهارده ${fmtTarget(a.target_cum, o.metric)} — الفعلي بيظهر للمدير`
                        : `عملت ${fmtTarget(a.actual, o.metric)} من ${fmtTarget(a.target_cum, o.metric)} لحد النهارده`}
                      {o.kind === "sum" && a.target_total != null
                        ? ` · هدف الفترة ${fmtTarget(a.target_total, o.metric)}`
                        : ""}
                    </p>
                  </div>
                );
              }),
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
