// Check in / check out with the phone's location. Inside the company circle it's recorded at once; outside
// it asks for a reason and goes to the manager for approval.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LoaderCircle, LogIn, LogOut, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ActionDialog } from "@/features/operations/components";
import { currentPosition, hrKeys, punch, todayQuery } from "./api";
import { timeCairo } from "./model";

type Pos = { lat: number; lng: number; accuracy: number };

export function usePunch() {
  const qc = useQueryClient();
  const today = useQuery(todayQuery);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ kind: "in" | "out"; pos: Pos; text: string } | null>(null);
  const rec = today.data?.record ?? null;
  const next: "in" | "out" | null = !rec?.check_in_at ? "in" : !rec.check_out_at ? "out" : null;

  const done = (kind: "in" | "out", r: { state: string; distance: number }) => {
    toast.success(
      r.state === "pending"
        ? "اتسجّل وبيتبعت لمديرك للموافقة (انت برّه موقع الشركة)"
        : kind === "in"
          ? "اتسجّل حضورك ✓"
          : "اتسجّل انصرافك ✓",
    );
    void qc.invalidateQueries({ queryKey: hrKeys.all });
  };
  const run = async () => {
    if (!next || busy) return;
    setBusy(true);
    try {
      const pos = await currentPosition();
      try {
        done(next, await punch(next, pos));
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        if (msg.includes("برّه موقع الشركة")) setAsk({ kind: next, pos, text: msg });
        else throw e;
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر التسجيل");
    } finally {
      setBusy(false);
    }
  };
  const dialog = ask && (
    <ActionDialog
      title={ask.kind === "in" ? "تسجيل حضور من برّه الشركة" : "تسجيل انصراف من برّه الشركة"}
      description={`${ask.text.split(".")[0]}. هيتبعت لمديرك للموافقة.`}
      submitLabel="ابعت للموافقة"
      needReason
      reasonLabel="السبب (مثلًا: زيارة عميل)"
      onClose={() => setAsk(null)}
      onSubmit={async (reason) => {
        done(ask.kind, await punch(ask.kind, ask.pos, reason));
      }}
    />
  );
  return { today: today.data, loading: today.isLoading, rec, next, busy, run, dialog };
}

/** Small button for the top bar. */
export function PunchBar() {
  const p = usePunch();
  if (p.loading || !p.today) return null;
  const label = p.next === "in" ? "سجّل حضور" : p.next === "out" ? "سجّل انصراف" : "تم تسجيل اليوم";
  return (
    <>
      <Button
        size="sm"
        variant={p.next === "in" ? "default" : "outline"}
        disabled={p.busy || p.next === null || p.today.on_leave}
        onClick={() => void p.run()}
        className="hidden h-9 gap-1.5 rounded-full md:inline-flex"
        title={p.today.on_leave ? "انت في إجازة النهارده" : undefined}
      >
        {p.busy ? <LoaderCircle className="size-4 animate-spin" /> : p.next === "out" ? <LogOut className="size-4" /> : <LogIn className="size-4" />}
        {label}
      </Button>
      {p.dialog}
    </>
  );
}

/** Big card on the HR page. */
export function PunchCard() {
  const p = usePunch();
  if (p.loading || !p.today) return <div className="vx-card h-40 animate-pulse rounded-2xl border" />;
  const t = p.today;
  const rec = p.rec;
  return (
    <section className="vx-card flex flex-wrap items-center gap-5 rounded-2xl border p-5">
      <div className="min-w-48 flex-1 space-y-1">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <MapPin className="size-3.5" />
          {t.configured ? "التسجيل بموقعك الحالي" : "موقع الشركة لسه ما اتحددش (من الإعدادات)"}
        </p>
        <p className="font-display text-xl font-semibold">
          {p.next === "in" ? "ما سجّلتش حضور النهارده" : p.next === "out" ? "انت حاضر دلوقتي" : "خلّصت يومك ✓"}
        </p>
        <p className="text-sm text-muted-foreground">
          الدوام {t.work_start.slice(0, 5)} ← {t.work_end.slice(0, 5)} (سماح {t.grace_min.toLocaleString("ar-EG")} دقيقة)
        </p>
        <div className="flex flex-wrap gap-3 pt-1 text-sm">
          <span>حضور: <b>{timeCairo(rec?.check_in_at)}</b>{rec?.in_state === "pending" && <Tag>مستني موافقة</Tag>}{rec && rec.late_min > 0 && <Tag tone="warn">متأخر {rec.late_min.toLocaleString("ar-EG")} د</Tag>}</span>
          <span>انصراف: <b>{timeCairo(rec?.check_out_at)}</b>{rec?.out_state === "pending" && <Tag>مستني موافقة</Tag>}</span>
        </div>
      </div>
      <Button
        size="lg"
        className={cn("h-14 min-w-44 rounded-2xl text-base", p.next === null && "opacity-60")}
        disabled={p.busy || p.next === null || t.on_leave || !t.configured}
        onClick={() => void p.run()}
      >
        {p.busy ? <LoaderCircle className="size-5 animate-spin" /> : p.next === "out" ? <LogOut className="size-5" /> : <LogIn className="size-5" />}
        {t.on_leave ? "انت في إجازة" : p.next === "in" ? "سجّل حضور" : p.next === "out" ? "سجّل انصراف" : "تم"}
      </Button>
      {p.dialog}
    </section>
  );
}

function Tag({ children, tone }: { children: React.ReactNode; tone?: "warn" }) {
  return (
    <span className={cn("ms-1.5 rounded-full px-2 py-0.5 text-[11px]", tone === "warn" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-orange-500/15 text-orange-700 dark:text-orange-300")}>
      {children}
    </span>
  );
}
