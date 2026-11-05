import { Fragment, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, ChevronDown, ChevronLeft, ChevronRight, Pencil, Save, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader, TextField } from "@/components/app/ui";
import { ActionDialog } from "@/features/operations/components";
import { FormError, NoAccess } from "@/features/master-data/components";
import { dateTimeAr } from "@/features/operations/model";
import { fmt } from "@/features/ledger/model";
import { approveBudget, budgetKeys, budgetQuery, saveBudget } from "@/features/budgets/api";
import {
  MONTHS,
  TYPE_LABEL,
  changedRows,
  grow,
  isBad,
  monthsPassed,
  rowFigures,
  spread,
  totals,
  type Budget,
  type BudgetAccount,
  type BudgetType,
} from "@/features/budgets/model";

// «الموازنات»: a monthly budget on every income-statement account; finance prepares, the GM approves; budget vs
// actual from the books. Going over only shows in red.
export const Route = createFileRoute("/_authenticated/budgets")({
  validateSearch: (s: Record<string, unknown>) =>
    typeof s["year"] === "number" || (typeof s["year"] === "string" && /^\d{4}$/.test(s["year"]))
      ? { year: Number(s["year"]) }
      : {},
  head: () => ({
    meta: [
      { title: "الموازنات — Valley X" },
      { name: "description", content: "الموازنة الشهرية مقابل الفعلي." },
    ],
  }),
  component: BudgetsPage,
});

const TYPES: BudgetType[] = ["revenue", "cost", "expense"];

function BudgetsPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const thisYear = new Date().getFullYear();
  const year = s.year ?? thisYear;
  const q = useQuery({ ...budgetQuery(year), enabled: can });
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [approving, setApproving] = useState(false);
  if (!can) return <NoAccess what="الموازنات" />;

  return (
    <>
      <PageHeader
        title="الموازنات"
        description="رقم لكل بند في قائمة الدخل كل شهر، والفعلي من الدفاتر جنبه. الحسابات بتحضّر والمدير العام بيعتمد. الأحمر معناه مصروف عدّى الموازنة أو إيراد أقل منها — للتنبيه بس."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border bg-card p-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="السنة اللي فاتت"
            onClick={() => {
              setEditing(false);
              void navigate({ search: { year: year - 1 } });
            }}
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="min-w-20 text-center text-sm font-semibold tabular-nums">{year}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="السنة الجاية"
            onClick={() => {
              setEditing(false);
              void navigate({ search: { year: year + 1 } });
            }}
          >
            <ChevronLeft className="size-4" />
          </Button>
        </div>
        {q.data && <StatusChip b={q.data} />}
        {q.data && !editing && (
          <div className="ms-auto flex gap-2">
            {q.data.can_approve && q.data.exists && q.data.status === "draft" && (
              <Button onClick={() => setApproving(true)}>
                <BadgeCheck className="size-4" /> اعتماد موازنة {year}
              </Button>
            )}
            {q.data.can_edit && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil className="size-4" /> {q.data.exists ? "تعديل الموازنة" : "عمل الموازنة"}
              </Button>
            )}
          </div>
        )}
      </div>
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label="جارٍ التحميل" />
      ) : editing ? (
        <Editor b={q.data} onDone={() => setEditing(false)} />
      ) : (
        <Report b={q.data} />
      )}
      {approving && q.data && (
        <ActionDialog
          title={`اعتماد موازنة ${year}`}
          description={`صافي الربح المخطط ${fmt(totals(q.data.accounts, 12).net.budget)} ج. أي تعديل بعد الاعتماد بيرجعلك تاني.`}
          submitLabel="اعتماد"
          onSubmit={async (note) => {
            await approveBudget(year, note);
            toast.success("الموازنة اتعتمدت");
            void qc.invalidateQueries({ queryKey: budgetKeys.all });
          }}
          onClose={() => setApproving(false)}
        />
      )}
    </>
  );
}

function StatusChip({ b }: { b: Budget }) {
  if (!b.exists)
    return (
      <span className="rounded-full bg-muted px-3 py-1 text-xs">لسه مفيش موازنة للسنة دي</span>
    );
  return b.status === "approved" ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-good/10 px-3 py-1 text-xs font-medium text-good">
      <BadgeCheck className="size-3.5" /> معتمدة{b.approved_by ? ` — ${b.approved_by}` : ""}
      {b.approved_at ? ` ${dateTimeAr(b.approved_at)}` : ""}
    </span>
  ) : (
    <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-800">
      مستنية اعتماد المدير العام{b.updated_by ? ` — آخر تعديل ${b.updated_by}` : ""}
    </span>
  );
}

// ───────────────────────── budget vs actual ─────────────────────────

function Report({ b }: { b: Budget }) {
  const passed = monthsPassed(b.year, b.today);
  const [upTo, setUpTo] = useState(passed || 12);
  const [open, setOpen] = useState<string | null>(null);
  const t = totals(b.accounts, upTo);
  const rows = b.accounts.filter((a) => a.budget.some((v) => v) || a.actual.some((v) => v));
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">لحد آخر</span>
        <select
          value={upTo}
          onChange={(e) => setUpTo(Number(e.target.value))}
          className="h-9 rounded-md border bg-background px-2 text-sm"
          aria-label="لحد شهر"
        >
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m} {i + 1 === passed ? "(الشهر ده)" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {TYPES.map((k) => (
          <Card
            key={k}
            label={TYPE_LABEL[k]}
            budget={t[k].budget}
            actual={t[k].actual}
            bad={isBad(k, t[k].budget, t[k].actual)}
          />
        ))}
        <Card
          label="صافي الربح"
          budget={t.net.budget}
          actual={t.net.actual}
          bad={t.net.actual < t.net.budget}
          strong
        />
      </div>
      {rows.length === 0 ? (
        <div className="vx-card px-4 py-10 text-center text-sm text-muted-foreground">
          مفيش موازنة ولا حركة في السنة دي.{" "}
          {b.can_edit && "دوس «عمل الموازنة» وابدأ — تقدر تملاها من فعلي السنة اللي فاتت."}
        </div>
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="w-8" />
                <th className="px-3 py-2 text-start font-medium">البند</th>
                <th className="px-3 py-2 text-end font-medium">الموازنة لحد {MONTHS[upTo - 1]}</th>
                <th className="px-3 py-2 text-end font-medium">الفعلي</th>
                <th className="px-3 py-2 text-end font-medium">الفرق</th>
                <th className="px-3 py-2 text-start font-medium">المستخدم</th>
                <th className="px-3 py-2 text-end font-medium">موازنة السنة</th>
              </tr>
            </thead>
            <tbody>
              {TYPES.map((k) => {
                const list = rows.filter((a) => a.type === k);
                if (!list.length) return null;
                return (
                  <Fragment key={k}>
                    <tr className="border-t bg-muted/30">
                      <td />
                      <td colSpan={6} className="px-3 py-1.5 text-xs font-semibold">
                        {TYPE_LABEL[k]}
                      </td>
                    </tr>
                    {list.map((a) => {
                      const f = rowFigures(a, upTo);
                      const pct =
                        f.budget > 0
                          ? Math.round((f.actual / f.budget) * 100)
                          : f.actual > 0
                            ? 100
                            : 0;
                      const isOpen = open === a.id;
                      return (
                        <Fragment key={a.id}>
                          <tr
                            className="cursor-pointer border-t hover:bg-lime/10"
                            onClick={() => setOpen(isOpen ? null : a.id)}
                          >
                            <td className="px-2">
                              <ChevronDown
                                className={cn(
                                  "size-4 transition-transform",
                                  !isOpen && "ltr:-rotate-90 rtl:rotate-90",
                                )}
                              />
                            </td>
                            <td className="px-3 py-2">
                              {a.name}{" "}
                              <span className="text-xs text-muted-foreground" dir="ltr">
                                {a.code}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-end tabular-nums">{fmt(f.budget)}</td>
                            <td className="px-3 py-2 text-end tabular-nums">{fmt(f.actual)}</td>
                            <td
                              className={cn(
                                "px-3 py-2 text-end font-medium tabular-nums",
                                f.bad ? "text-bad" : f.variance > 0 ? "text-good" : "",
                              )}
                              dir="ltr"
                            >
                              {f.variance > 0 ? "+" : ""}
                              {fmt(f.variance)}
                            </td>
                            <td className="px-3 py-2">
                              <span className="flex items-center gap-2">
                                <span className="h-1.5 w-24 overflow-hidden rounded bg-muted">
                                  <span
                                    className={cn("block h-full", f.bad ? "bg-bad" : "bg-primary")}
                                    style={{ width: `${Math.min(pct, 100)}%` }}
                                  />
                                </span>
                                <span className={cn("text-xs tabular-nums", f.bad && "text-bad")}>
                                  {pct}%
                                </span>
                              </span>
                            </td>
                            <td className="px-3 py-2 text-end tabular-nums text-muted-foreground">
                              {fmt(f.year)}
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-muted/20">
                              <td />
                              <td colSpan={6} className="px-3 pb-3 pt-1">
                                <MonthGrid a={a} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {b.events.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          آخر حركة:{" "}
          {b.events[0]!.event === "approved"
            ? "اعتماد"
            : b.events[0]!.event === "reopened"
              ? "تعديل بعد الاعتماد"
              : "حفظ"}
          {b.events[0]!.by ? ` — ${b.events[0]!.by}` : ""} {dateTimeAr(b.events[0]!.at)}
        </p>
      )}
    </>
  );
}

function MonthGrid({ a }: { a: BudgetAccount }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-1 text-start font-normal" />
            {MONTHS.map((m) => (
              <th key={m} className="px-1 py-1 text-end font-normal">
                {m.slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="py-1 text-muted-foreground">الموازنة</td>
            {a.budget.map((v, i) => (
              <td key={i} className="px-1 py-1 text-end tabular-nums">
                {v ? fmt(v) : "—"}
              </td>
            ))}
          </tr>
          <tr>
            <td className="py-1 text-muted-foreground">الفعلي</td>
            {a.actual.map((v, i) => (
              <td
                key={i}
                className={cn(
                  "px-1 py-1 text-end tabular-nums",
                  isBad(a.type, a.budget[i] ?? 0, v) && v && "text-bad",
                )}
              >
                {v ? fmt(v) : "—"}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Card({
  label,
  budget,
  actual,
  bad,
  strong,
}: {
  label: string;
  budget: number;
  actual: number;
  bad: boolean;
  strong?: boolean;
}) {
  return (
    <div className={cn("vx-card p-4", strong && "border-primary/40 bg-lime/15")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-xl font-semibold tabular-nums", bad && "text-bad")} dir="ltr">
        {fmt(actual)}
      </div>
      <div className="text-xs text-muted-foreground">
        من موازنة{" "}
        <span className="tabular-nums" dir="ltr">
          {fmt(budget)}
        </span>
      </div>
    </div>
  );
}

// ───────────────────────── editing ─────────────────────────

function Editor({ b, onDone }: { b: Budget; onDone: () => void }) {
  const qc = useQueryClient();
  const accounts = useMemo(
    () => b.accounts.filter((a) => a.is_active || a.budget.some((v) => v)),
    [b.accounts],
  );
  const [rows, setRows] = useState<Record<string, number[]>>(() =>
    Object.fromEntries(accounts.map((a) => [a.id, [...a.budget]])),
  );
  const [open, setOpen] = useState<string | null>(null);
  const [pct, setPct] = useState("10");
  const [notes, setNotes] = useState(b.notes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setRow = (id: string, months: number[]) => setRows((o) => ({ ...o, [id]: months }));
  const changed = changedRows(b.accounts, rows);
  const edited: BudgetAccount[] = accounts.map((a) => ({ ...a, budget: rows[a.id] ?? a.budget }));
  const t = totals(edited, 12);
  const hasLast = accounts.some((a) => a.last_year.some((v) => v));
  return (
    <>
      <div className="vx-card mb-4 flex flex-wrap items-end gap-3 p-4">
        {hasLast && (
          <>
            <TextField
              label="فعلي السنة اللي فاتت +%"
              type="number"
              dir="ltr"
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              className="w-36"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setRows(
                  Object.fromEntries(
                    accounts.map((a) => [a.id, grow(a.last_year, Number(pct) || 0)]),
                  ),
                )
              }
            >
              املأ كل البنود من فعلي {b.year - 1}
            </Button>
          </>
        )}
        <div className="ms-auto text-sm">
          صافي الربح المخطط:{" "}
          <b className={cn("tabular-nums", t.net.budget < 0 && "text-bad")} dir="ltr">
            {fmt(t.net.budget)}
          </b>{" "}
          ج
        </div>
      </div>
      <div className="vx-card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-start font-medium">البند</th>
              <th className="px-3 py-2 text-end font-medium">فعلي {b.year - 1}</th>
              <th className="px-3 py-2 text-end font-medium">موازنة {b.year} (السنة)</th>
              <th className="px-3 py-2 text-start font-medium">الشهور</th>
            </tr>
          </thead>
          <tbody>
            {TYPES.map((k) => (
              <Fragment key={k}>
                <tr className="border-t bg-muted/30">
                  <td colSpan={4} className="px-3 py-1.5 text-xs font-semibold">
                    {TYPE_LABEL[k]} — <span className="tabular-nums">{fmt(t[k].budget)}</span>
                  </td>
                </tr>
                {accounts
                  .filter((a) => a.type === k)
                  .map((a) => {
                    const months = rows[a.id] ?? a.budget;
                    const total = months.reduce((x, v) => x + (v || 0), 0);
                    const even =
                      months.every((v) => Math.abs(v - (months[0] ?? 0)) < 0.02) || total === 0;
                    return (
                      <Fragment key={a.id}>
                        <tr className="border-t">
                          <td className="px-3 py-1.5">
                            {a.name}{" "}
                            <span className="text-xs text-muted-foreground" dir="ltr">
                              {a.code}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 text-end tabular-nums text-muted-foreground">
                            {fmt(a.last_year.reduce((x, v) => x + v, 0))}
                          </td>
                          <td className="px-3 py-1.5 text-end">
                            <input
                              type="number"
                              dir="ltr"
                              min={0}
                              step="100"
                              aria-label={`موازنة ${a.name} للسنة`}
                              value={Math.round(total * 100) / 100 || ""}
                              placeholder="0"
                              onChange={(e) => setRow(a.id, spread(Number(e.target.value) || 0))}
                              className="h-8 w-32 rounded-md border bg-background px-2 text-end text-sm tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <button
                              type="button"
                              className="text-xs text-primary hover:underline"
                              onClick={() => setOpen(open === a.id ? null : a.id)}
                            >
                              {open === a.id
                                ? "قفل"
                                : even
                                  ? "بالتساوي — غيّر شهر بشهر"
                                  : "شهور مختلفة — عرض"}
                            </button>
                          </td>
                        </tr>
                        {open === a.id && (
                          <tr className="bg-muted/20">
                            <td colSpan={4} className="px-3 py-2">
                              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
                                {MONTHS.map((m, i) => (
                                  <label key={m} className="text-xs">
                                    {m}
                                    <input
                                      type="number"
                                      dir="ltr"
                                      min={0}
                                      value={months[i] || ""}
                                      placeholder="0"
                                      onChange={(e) => {
                                        const next = [...months];
                                        next[i] = Number(e.target.value) || 0;
                                        setRow(a.id, next);
                                      }}
                                      className="mt-0.5 h-8 w-full rounded-md border bg-background px-1.5 text-end text-sm tabular-nums"
                                    />
                                  </label>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <TextField
          label="ملاحظات"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          className="min-w-72 flex-1"
        />
        <Button type="button" variant="ghost" onClick={onDone}>
          <X className="size-4" /> إلغاء
        </Button>
        <Button
          type="button"
          disabled={busy || (changed.length === 0 && notes === b.notes && b.exists)}
          onClick={async () => {
            setError("");
            setBusy(true);
            try {
              const r = await saveBudget(b.year, changed, notes);
              toast.success(
                r.was_approved
                  ? "اتحفظت — ورجعت للمدير العام يعتمدها تاني"
                  : "اتحفظت — مستنية اعتماد المدير العام",
              );
              void qc.invalidateQueries({ queryKey: budgetKeys.all });
              onDone();
            } catch (e) {
              setError(e instanceof Error ? e.message : "تعذر الحفظ");
            } finally {
              setBusy(false);
            }
          }}
        >
          <Save className="size-4" /> حفظ ({changed.length} بند)
        </Button>
      </div>
      {b.status === "approved" && (
        <p className="mt-2 text-xs text-amber-800">
          الموازنة معتمدة — أي تعديل هيرجعها للمدير العام يعتمدها تاني.
        </p>
      )}
      <FormError message={error} />
    </>
  );
}
