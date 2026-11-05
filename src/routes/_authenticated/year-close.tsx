import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Lock, LockOpen, OctagonX } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError, NoAccess } from "@/features/master-data/components";
import { dateAr, dateTimeAr } from "@/features/operations/model";
import { fmt } from "@/features/ledger/model";
import { checkQuery, closeYear, reopenYear, yearKeys, yearsQuery } from "@/features/year-close/api";
import {
  daysToYearEnd,
  defaultYear,
  latestClosed,
  yearState,
  type YearHistory,
} from "@/features/year-close/model";

// «قفل السنة المالية»: the GM closes a finished year (profit / loss to retained earnings, books locked for good)
// after looking at what still looks unfinished; only the GM reopens it, with a reason.
export const Route = createFileRoute("/_authenticated/year-close")({
  validateSearch: (s: Record<string, unknown>) =>
    typeof s["year"] === "number" || (typeof s["year"] === "string" && /^\d{4}$/.test(s["year"]))
      ? { year: Number(s["year"]) }
      : {},
  head: () => ({
    meta: [
      { title: "قفل السنة المالية — Valley X" },
      { name: "description", content: "قفل السنة المالية وترحيل النتيجة." },
    ],
  }),
  component: YearClosePage,
});

function YearClosePage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const o = useQuery({ ...yearsQuery, enabled: can });
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const [closing, setClosing] = useState(false);
  const [reopening, setReopening] = useState<YearHistory | null>(null);
  const year = s.year ?? (o.data ? defaultYear(o.data) : null);
  const chk = useQuery({ ...checkQuery(year ?? 0), enabled: can && year !== null });
  if (!can) return <NoAccess what="قفل السنة" />;
  if (o.error) return <ErrorBox error={o.error} />;
  if (!o.data || year === null) return <Loading label="جارٍ التحميل" />;
  const d = o.data;
  const state = yearState(year, d.today, d.history);
  const last = latestClosed(d.history);
  const c = chk.data;

  return (
    <>
      <PageHeader
        title="قفل السنة المالية"
        description="السنة المالية بتخلص 31 ديسمبر. القفل بيرحّل ربح أو خسارة السنة لـ«أرباح مرحّلة» ويقفل الدفاتر لحد آخر السنة نهائي. القفل والفتح للمدير العام بس."
      />

      <div className="mb-4 flex flex-wrap gap-2">
        {d.years.map((y) => {
          const st = yearState(y, d.today, d.history);
          return (
            <button
              key={y}
              type="button"
              onClick={() => void navigate({ search: { year: y } })}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-4 py-2 text-sm",
                y === year ? "border-primary bg-lime/25 font-semibold" : "bg-card hover:bg-muted",
              )}
            >
              <span className="tabular-nums">{y}</span>
              {st === "closed" ? (
                <Lock className="size-3.5 text-good" aria-label="مقفولة" />
              ) : st === "running" ? (
                <span className="text-xs text-muted-foreground">جارية</span>
              ) : (
                <span className="text-xs text-amber-700">مستنية القفل</span>
              )}
            </button>
          );
        })}
      </div>

      <section className="vx-card mb-6 p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">سنة {year}</h2>
            <p className="text-sm text-muted-foreground">
              {state === "closed"
                ? "مقفولة — محدش يقدر يسجّل فيها. أي حاجة بتاريخ فيها بتتسجل في أول يوم مفتوح."
                : state === "running"
                  ? `لسه شغالة — فاضل ${daysToYearEnd(d.today)} يوم على 31 ديسمبر.`
                  : "خلصت ولسه مفتوحة. راجع التنبيهات واقفلها."}
            </p>
          </div>
          {state === "ready" && d.can_close && c?.can_close && (
            <Button onClick={() => setClosing(true)}>
              <Lock className="size-4" /> قفل سنة {year}
            </Button>
          )}
          {state === "closed" && d.can_close && last === year && (
            <Button
              variant="outline"
              onClick={() =>
                setReopening(
                  d.history.find((h) => h.year === year && h.status === "closed") ?? null,
                )
              }
            >
              <LockOpen className="size-4" /> فتح السنة
            </Button>
          )}
        </div>

        {chk.error ? (
          <ErrorBox error={chk.error} />
        ) : !c ? (
          <Loading label="جارٍ مراجعة السنة" />
        ) : (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              <Num label="الإيرادات" v={c.revenue} />
              <Num label="تكلفة الخدمات" v={-c.cost} />
              <Num label="المصروفات" v={-c.expense} />
              <Num label={c.profit >= 0 ? "صافي الربح" : "صافي الخسارة"} v={c.profit} strong />
            </div>
            {state !== "closed" && (
              <div className="space-y-2">
                {c.blockers
                  .filter((b) => state === "ready" || !b.includes("ماخلصتش"))
                  .map((b) => (
                    <p
                      key={b}
                      className="flex items-start gap-2 rounded-md bg-bad/10 px-3 py-2 text-sm text-bad"
                    >
                      <OctagonX className="mt-0.5 size-4 shrink-0" /> {b}
                    </p>
                  ))}
                {c.warnings.length === 0 ? (
                  <p className="flex items-center gap-2 rounded-md bg-good/10 px-3 py-2 text-sm text-good">
                    <CheckCircle2 className="size-4" /> مفيش حاجة باينة إنها ناقصة في السنة دي.
                  </p>
                ) : (
                  <>
                    <p className="text-xs text-muted-foreground">
                      حاجات لسه باينة إنها ناقصة — مش بتمنع القفل، بس الأحسن تخلصها الأول:
                    </p>
                    {c.warnings.map((w) => (
                      <p
                        key={w.key}
                        className="flex flex-wrap items-center gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-900"
                      >
                        <AlertTriangle className="size-4 shrink-0" /> {w.text}
                        <Link
                          to={w.to}
                          className="ms-auto text-xs font-medium text-primary hover:underline"
                        >
                          افتح
                        </Link>
                      </p>
                    ))}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </section>

      <h2 className="mb-2 text-sm font-semibold">السجل</h2>
      {d.history.length === 0 ? (
        <p className="vx-card px-4 py-8 text-center text-sm text-muted-foreground">
          لسه مفيش سنة اتقفلت.
        </p>
      ) : (
        <div className="vx-card divide-y">
          {d.history.map((h) => (
            <div
              key={h.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm"
            >
              <span className="font-semibold tabular-nums">{h.year}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs",
                  h.status === "closed" ? "bg-good/10 text-good" : "bg-muted",
                )}
              >
                {h.status === "closed" ? "مقفولة" : "اتفتحت تاني"}
              </span>
              <span>
                {h.profit >= 0 ? "ربح" : "خسارة"}{" "}
                <b className="tabular-nums" dir="ltr">
                  {fmt(Math.abs(h.profit))}
                </b>{" "}
                ج
              </span>
              <span className="text-muted-foreground">
                قفلها {h.closed_by ?? "—"} {dateTimeAr(h.closed_at)}
                {h.entry_ref && <span dir="ltr"> · {h.entry_ref}</span>}
              </span>
              {h.status === "reopened" && (
                <span className="basis-full text-xs text-muted-foreground">
                  فتحها {h.reopened_by ?? "—"} {h.reopened_at ? dateTimeAr(h.reopened_at) : ""} —{" "}
                  {h.reopen_reason}
                </span>
              )}
              {h.notes && (
                <span className="basis-full text-xs text-muted-foreground">{h.notes}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {d.lock_date && (
        <p className="mt-3 text-xs text-muted-foreground">
          الدفاتر مقفولة لحد {dateAr(d.lock_date)}.
        </p>
      )}

      {closing && c && (
        <CloseDialog
          year={year}
          profit={c.profit}
          warnings={c.warnings.length}
          onClose={() => setClosing(false)}
        />
      )}
      {reopening && <ReopenDialog h={reopening} onClose={() => setReopening(null)} />}
    </>
  );
}

function Num({ label, v, strong }: { label: string; v: number; strong?: boolean }) {
  return (
    <div className={cn("rounded-lg border p-3", strong && "border-primary/40 bg-lime/15")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn("text-lg font-semibold tabular-nums", strong && v < 0 && "text-bad")}
        dir="ltr"
      >
        {fmt(v)}
      </div>
    </div>
  );
}

function CloseDialog({
  year,
  profit,
  warnings,
  onClose,
}: {
  year: number;
  profit: number;
  warnings: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`قفل سنة ${year}`}
      description={`${profit >= 0 ? "ربح" : "خسارة"} ${fmt(Math.abs(profit))} ج هيترحّل لـ«أرباح مرحّلة»، والدفاتر هتتقفل لحد 31 ديسمبر ${year}.${warnings ? ` لسه فيه ${warnings} تنبيه.` : ""}`}
      submitLabel="قفل السنة"
      busy={busy}
      onSubmit={async () => {
        setError("");
        if (typed.trim() !== String(year)) return setError(`اكتب ${year} للتأكيد`);
        setBusy(true);
        try {
          await closeYear(year, notes.trim());
          toast.success(`سنة ${year} اتقفلت`);
          void qc.invalidateQueries();
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر القفل");
        } finally {
          setBusy(false);
        }
      }}
    >
      <TextField
        label="ملاحظات (اختياري)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={1000}
      />
      <TextField
        label={`اكتب ${year} للتأكيد`}
        dir="ltr"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        required
      />
      <FormError message={error} />
    </FormDialog>
  );
}

function ReopenDialog({ h, onClose }: { h: YearHistory; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`فتح سنة ${h.year}`}
      description="قيد القفل بيتعكس والسنة بتتفتح للتسجيل تاني. بعد ما تخلص اقفلها من جديد."
      submitLabel="فتح السنة"
      destructive
      busy={busy}
      onSubmit={async () => {
        setError("");
        setBusy(true);
        try {
          await reopenYear(h.year, reason);
          toast.success(`سنة ${h.year} اتفتحت`);
          void qc.invalidateQueries({ queryKey: yearKeys.all });
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر الفتح");
        } finally {
          setBusy(false);
        }
      }}
    >
      <TextField
        label="السبب"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={1000}
        required
      />
      <FormError message={error} />
    </FormDialog>
  );
}
