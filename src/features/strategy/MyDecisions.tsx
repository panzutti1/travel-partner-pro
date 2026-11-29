// «المطلوب منك» (owner 2026-11-29): an employee sees the general manager's open decisions he is responsible for —
// the decision, what it is about and the review date, never the alert's amounts (public.my_strategy_decisions).
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { myDecisionsQuery } from "./api";
import { TOPIC_WORD } from "./alerts";

export function MyDecisions() {
  const q = useQuery(myDecisionsQuery);
  const list = q.data ?? [];
  if (!list.length) return null;
  return (
    <section className="mb-5 space-y-3 rounded-2xl border bg-card p-4 shadow-sm" dir="rtl">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <ClipboardCheck className="size-5 text-primary" aria-hidden /> المطلوب منك
        <span className="rounded-full bg-muted px-2 text-sm tabular-nums">{list.length}</span>
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((d) => (
          <div
            key={d.id}
            className={cn("space-y-1 rounded-xl border p-3", d.late && "border-red-500/60")}
          >
            <p className="text-xs text-muted-foreground">
              {TOPIC_WORD[d.topic] ?? "قرار"}
              {d.label ? ` · ${d.label}` : ""}
            </p>
            <p className="font-semibold">{d.decision}</p>
            <p className={cn("text-xs", d.late ? "text-red-600" : "text-muted-foreground")}>
              المراجعة <span dir="ltr">{d.review_on}</span>
              {d.late ? " · فات الموعد" : ""}
              {d.by ? ` · من ${d.by}` : ""}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
