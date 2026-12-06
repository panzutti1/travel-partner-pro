// The books («الدفاتر»): shared pieces — period bar, amounts, entry view, manual entry, account form.
import { PartyLink } from "@/features/party-net/PartyLink";
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Field, NativeSelect, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { PartyPicker, type PickedParty } from "@/features/finance/components";
import { dateAr, dateTimeAr } from "@/features/operations/model";
import { newKey, todayCairo } from "@/features/finance/model";
import {
  lockBooks,
  postManualEntry,
  refreshLedger,
  reverseEntry,
  saveAccount,
  type Entry,
} from "./api";
import {
  CURRENCIES,
  REPORT_CURRENCIES,
  SOURCE_LABEL,
  fmt,
  fmt0,
  TYPE_LABEL,
  draftPayload,
  draftProblem,
  draftTotals,
  emptyLine,
  nextCode,
  periods,
  postable,
  splitBookingEntry,
  type Account,
  type AccountType,
  type DraftLine,
} from "./model";

export function Amount({
  v,
  className,
  zero,
  whole,
}: {
  v: number;
  className?: string;
  zero?: string;
  /** no decimals (dense month columns) */
  whole?: boolean;
}) {
  return (
    <span className={cn("tabular-nums", v < -0.004 && "text-bad", className)} dir="ltr">
      {whole ? fmt0(v, zero) : fmt(v, zero)}
    </span>
  );
}

export function PeriodBar({
  from,
  to,
  currency,
  onChange,
  asOf,
  children,
}: {
  from?: string;
  to: string;
  currency: string;
  onChange: (p: { from?: string; to?: string; currency?: string }) => void;
  /** one date only (balance sheet) */
  asOf?: boolean;
  children?: ReactNode;
}) {
  const today = todayCairo();
  const ps = periods(today);
  return (
    <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-2 print:hidden">
      {!asOf && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="الفترة">
          {ps.map((p) => {
            const on = p.from === from && p.to === to;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => onChange({ from: p.from, to: p.to })}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                  on
                    ? "bg-primary-solid text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      )}
      <div className="ms-auto flex flex-wrap items-end gap-2">
        {!asOf && (
          <label className="text-xs text-muted-foreground">
            من
            <Input
              type="date"
              value={from ?? ""}
              onChange={(e) => onChange({ from: e.target.value })}
              className="mt-0.5 h-8 w-36"
            />
          </label>
        )}
        <label className="text-xs text-muted-foreground">
          {asOf ? "في يوم" : "إلى"}
          <Input
            type="date"
            value={to}
            onChange={(e) => onChange({ to: e.target.value })}
            className="mt-0.5 h-8 w-36"
          />
        </label>
        <label className="text-xs text-muted-foreground">
          العملة
          <NativeSelect
            value={currency}
            onChange={(e) => onChange({ currency: e.target.value })}
            className="mt-0.5 h-8 w-40"
            aria-label="العملة"
          >
            {REPORT_CURRENCIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </label>
        {children}
      </div>
    </div>
  );
}

// ───────────── entry view ─────────────

/** A line's amount: in a foreign-currency entry, the pound value with the own amount and rate under it. */
function LineAmount({
  l,
  side,
  foreign,
}: {
  l: Entry["lines"][number];
  side: "debit" | "credit";
  foreign: boolean;
}) {
  const own = side === "debit" ? l.debit : l.credit;
  const base = side === "debit" ? l.base_debit : l.base_credit;
  if (!own) return null;
  if (!foreign) return <Amount v={own} zero="" />;
  return (
    <>
      <Amount v={base} zero="" />
      {l.currency !== "EGP" && (
        <span dir="ltr" className="block text-[11px] text-muted-foreground tabular-nums">
          {fmt(own)} {l.currency}
          {l.fx_rate ? ` × ${l.fx_rate}` : ""}
        </span>
      )}
      {l.fx_currency && (
        <span className="block text-[11px] text-muted-foreground">تقييم {l.fx_currency}</span>
      )}
    </>
  );
}

export function EntryLines({ entry }: { entry: Entry }) {
  const curs = [...new Set(entry.lines.map((l) => l.currency))];
  const foreign = curs.some((c) => c !== "EGP");
  const split = entry.source === "recognition" ? splitBookingEntry(entry.lines, foreign) : null;
  if (split) {
    const cur = foreign ? "بالجنيه" : (entry.lines[0]?.currency ?? "EGP");
    const adjusting = entry.memo.startsWith("تسوية");
    return (
      <div className="space-y-3">
        {split.parts.map((p) => (
          <div key={p.key} className="rounded-lg border p-2">
            <p className="mb-1 text-xs font-semibold text-muted-foreground">{p.title}</p>
            <LinesTable
              lines={p.lines}
              foreign={foreign}
              totalLabel={`إجمالي ${p.key === "revenue" ? "الإيراد" : "التكلفة"} · ${cur}`}
            />
          </div>
        ))}
        <p
          className={cn(
            "flex items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold",
            split.profit >= 0 ? "bg-good/10 text-good" : "bg-bad/10 text-bad",
          )}
        >
          <span>{adjusting ? "أثر التسوية على مكسب الحجز" : "مكسب الحجز"}</span>
          <Amount v={split.profit} />
        </p>
        <p className="text-xs text-muted-foreground">
          قيد واحد فيه عمليتين: البيع للعميل والشراء من المورد — كل جزء متزن لوحده، ومجموع المدين في
          القيد كله ({fmt(split.parts.reduce((s, p) => s + p.debit, 0))}) هو مجموع الجزئين مش قيمة
          الحجز مرتين.
        </p>
      </div>
    );
  }
  return (
    <LinesTable
      lines={entry.lines}
      foreign={foreign}
      totalLabel={`الإجمالي · ${foreign ? "بالجنيه" : (entry.lines[0]?.currency ?? "EGP")}`}
    />
  );
}

function LinesTable({
  lines,
  foreign,
  totalLabel,
}: {
  lines: Entry["lines"];
  foreign: boolean;
  totalLabel: string;
}) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-xs text-muted-foreground">
          <th className="py-1.5 text-start font-medium">الحساب</th>
          <th className="py-1.5 text-end font-medium">مدين</th>
          <th className="py-1.5 text-end font-medium">دائن</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={i} className="border-b border-dashed last:border-0 align-top">
            <td className={cn("py-1.5", l.credit > 0 && "ps-6")}>
              <Link
                to="/account-ledger"
                search={{ account: l.account_id }}
                className="hover:text-primary hover:underline"
              >
                <span
                  dir="ltr"
                  className="inline-block min-w-12 text-start text-xs text-muted-foreground"
                >
                  {l.code}
                </span>
                {l.name}
              </Link>
              {l.party_name && (
                <span className="block text-xs text-muted-foreground">
                  <PartyLink id={l.party_id} name={l.party_name} />
                </span>
              )}
              {l.memo && <span className="block text-xs text-muted-foreground">{l.memo}</span>}
            </td>
            <td className="py-1.5 text-end">
              <LineAmount l={l} side="debit" foreign={foreign} />
            </td>
            <td className="py-1.5 text-end">
              <LineAmount l={l} side="credit" foreign={foreign} />
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t font-semibold">
          <td className="py-1.5">{totalLabel}</td>
          <td className="py-1.5 text-end">
            <Amount v={lines.reduce((s, l) => s + (foreign ? l.base_debit : l.debit), 0)} />
          </td>
          <td className="py-1.5 text-end">
            <Amount v={lines.reduce((s, l) => s + (foreign ? l.base_credit : l.credit), 0)} />
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

export function SourceBadge({ source }: { source: string }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-[0.7rem] font-medium",
        source === "manual"
          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
          : source === "recognition"
            ? "bg-sky-500/12 text-sky-800 dark:text-sky-300"
            : "bg-violet-500/12 text-violet-800 dark:text-violet-300",
      )}
    >
      {SOURCE_LABEL[source] ?? source}
    </span>
  );
}

export function EntrySheet({
  entry,
  canManage,
  onClose,
}: {
  entry: Entry | null;
  canManage: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reversing, setReversing] = useState(false);
  return (
    <Sheet open={Boolean(entry)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-lg">
        {entry && (
          <div className="space-y-4 p-1">
            <div>
              <SheetTitle className="flex items-center gap-2 text-lg">
                <span dir="ltr">{entry.ref}</span> <SourceBadge source={entry.source} />
              </SheetTitle>
              <p className="mt-1 text-sm">{entry.memo}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {dateAr(entry.entry_date)}
                {entry.created_by_name ? ` · ${entry.created_by_name}` : ""} · اتسجل{" "}
                {dateTimeAr(entry.created_at)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {entry.document_ref && (
                <span className="rounded-md bg-muted px-2 py-1">
                  السند <b dir="ltr">{entry.document_ref}</b>
                </span>
              )}
              {entry.reservation_ref && (
                <Link
                  to="/booking-stages"
                  search={{ open: entry.reservation_id ?? undefined } as never}
                  className="rounded-md bg-muted px-2 py-1 hover:text-primary"
                >
                  الحجز <b dir="ltr">{entry.reservation_ref}</b>
                </Link>
              )}
              {entry.reversed_by && (
                <span className="rounded-md bg-bad/10 px-2 py-1 text-bad">اتعكس</span>
              )}
              {entry.reversal_of && <span className="rounded-md bg-muted px-2 py-1">قيد عكسي</span>}
            </div>
            <div className="rounded-xl border p-3">
              <EntryLines entry={entry} />
            </div>
            {entry.source !== "manual" && (
              <p className="text-xs text-muted-foreground">
                القيد ده اتعمل لوحده من {entry.source === "document" ? "السند" : "الحجز"}. لو فيه
                غلط، صلّحه من مكانه (إلغاء السند أو تعديل الحجز) والسيستم هيعمل قيد التسوية لوحده.
              </p>
            )}
            {canManage && entry.source === "manual" && !entry.reversed_by && !entry.reversal_of && (
              <Button variant="outline" onClick={() => setReversing(true)}>
                <Undo2 className="size-4" /> اعكس القيد
              </Button>
            )}
            {reversing && (
              <ActionDialog
                title={`عكس القيد ${entry.ref}`}
                description="هيتعمل قيد بنفس المبالغ بالعكس بتاريخ النهارده، والقيد الأصلي يفضل موجود."
                submitLabel="اعكس"
                destructive
                needReason
                reasonLabel="سبب العكس"
                onSubmit={async (reason) => {
                  await reverseEntry(entry.id, "", reason);
                  toast.success("اتعكس القيد");
                  await refreshLedger(qc);
                  onClose();
                }}
                onClose={() => setReversing(false)}
              />
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ───────────── manual entry ─────────────

const TEMPLATES: { label: string; memo: string; lines: [string, "debit" | "credit"][] }[] = [
  {
    label: "مرتبات",
    memo: "مرتبات شهر ",
    lines: [
      ["6100", "debit"],
      ["2300", "credit"],
    ],
  },
  {
    label: "إيجار",
    memo: "إيجار شهر ",
    lines: [
      ["6200", "debit"],
      ["2900", "credit"],
    ],
  },
  {
    label: "إهلاك",
    memo: "إهلاك الأصول عن ",
    lines: [
      ["6800", "debit"],
      ["1590", "credit"],
    ],
  },
  {
    label: "رأس مال",
    memo: "إثبات رأس المال",
    lines: [
      ["3200", "debit"],
      ["3100", "credit"],
    ],
  },
];

export function ManualEntryDialog({
  open,
  onOpenChange,
  accounts,
  currency,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  accounts: readonly Account[];
  currency: string;
}) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [date, setDate] = useState(todayCairo());
  const [memo, setMemo] = useState("");
  const [cur, setCur] = useState(currency);
  const [lines, setLines] = useState<DraftLine[]>([emptyLine(), emptyLine()]);
  const [parties, setParties] = useState<Record<number, PickedParty | null>>({});
  const [error, setError] = useState("");
  const options = useMemo(() => postable(accounts), [accounts]);
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const byCode = useMemo(() => new Map(accounts.map((a) => [a.code, a])), [accounts]);
  const totals = draftTotals(lines);

  const set = (i: number, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const post = useMutation({
    mutationFn: async () => {
      const problem = draftProblem(memo, date, lines, accounts);
      if (problem) throw new Error(problem);
      return postManualEntry(key, date, memo.trim(), cur, draftPayload(lines));
    },
    onSuccess: async () => {
      toast.success("اتسجل القيد");
      await refreshLedger(qc);
      onOpenChange(false);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر تسجيل القيد"),
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="قيد يدوي"
      description="للحاجات اللي مش بتعدّي على السندات: مرتبات، إيجار، إهلاك، رأس مال، تسويات. حركة الخزن والبنوك بتتسجل بسند مش بقيد."
      submitLabel="سجّل القيد"
      busy={post.isPending}
      onSubmit={() => {
        setError("");
        post.mutate();
      }}
      wide
    >
      <div className="flex flex-wrap gap-1.5">
        {TEMPLATES.map((t) => (
          <button
            key={t.label}
            type="button"
            className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted"
            onClick={() => {
              setMemo(t.memo);
              setLines(
                t.lines.map(([code, side]) => ({
                  ...emptyLine(),
                  account: byCode.get(code)?.id ?? "",
                  [side]: "",
                })),
              );
              setParties({});
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem_6rem]">
        <TextField
          label="البيان"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          maxLength={500}
        />
        <TextField
          label="التاريخ"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <Field label="العملة">
          <NativeSelect value={cur} onChange={(e) => setCur(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => {
          const a = byId.get(l.account);
          const partyKind =
            a?.system_key === "customers"
              ? "customer"
              : a?.system_key === "suppliers"
                ? "supplier"
                : null;
          return (
            <div key={i} className="rounded-xl border bg-muted/20 p-2.5">
              <div className="grid items-end gap-2 sm:grid-cols-[1fr_7.5rem_7.5rem_auto]">
                <Field label={`الحساب ${i + 1}`}>
                  <NativeSelect
                    value={l.account}
                    onChange={(e) => set(i, { account: e.target.value, party: "" })}
                  >
                    <option value="">— اختار —</option>
                    {(Object.keys(TYPE_LABEL) as AccountType[]).map((t) => (
                      <optgroup key={t} label={TYPE_LABEL[t]}>
                        {options
                          .filter((o) => o.type === t)
                          .map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.code} — {o.name}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </NativeSelect>
                </Field>
                <TextField
                  label="مدين"
                  inputMode="decimal"
                  dir="ltr"
                  value={l.debit}
                  onChange={(e) =>
                    set(i, { debit: e.target.value, ...(e.target.value ? { credit: "" } : {}) })
                  }
                />
                <TextField
                  label="دائن"
                  inputMode="decimal"
                  dir="ltr"
                  value={l.credit}
                  onChange={(e) =>
                    set(i, { credit: e.target.value, ...(e.target.value ? { debit: "" } : {}) })
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`شيل السطر ${i + 1}`}
                  disabled={lines.length <= 2}
                  onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
              {partyKind && (
                <div className="mt-2">
                  <PartyPicker
                    kind={partyKind}
                    label={partyKind === "customer" ? "العميل" : "المورد"}
                    value={parties[i] ?? null}
                    onChange={(p) => {
                      setParties((ps) => ({ ...ps, [i]: p }));
                      set(i, { party: p?.id ?? "" });
                    }}
                  />
                </div>
              )}
              <Input
                className="mt-2 h-8 text-xs"
                placeholder="ملاحظة على السطر (اختياري)"
                value={l.memo}
                onChange={(e) => set(i, { memo: e.target.value })}
              />
            </div>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setLines((ls) => [...ls, emptyLine()])}
        >
          <Plus className="size-4" /> سطر
        </Button>
      </div>
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm",
          totals.diff === 0 && totals.debit > 0 ? "bg-good/10" : "bg-muted",
        )}
      >
        <span>
          مدين <b className="tabular-nums">{fmt(totals.debit, "0.00")}</b> · دائن{" "}
          <b className="tabular-nums">{fmt(totals.credit, "0.00")}</b>
        </span>
        <span className={totals.diff === 0 ? "text-good" : "text-bad"}>
          {totals.diff === 0
            ? totals.debit > 0
              ? "متوازن"
              : ""
            : `الفرق ${fmt(Math.abs(totals.diff))}`}
        </span>
      </div>
      <FormError message={error} />
    </FormDialog>
  );
}

// ───────────── chart of accounts ─────────────

export function AccountDialog({
  account,
  group,
  accounts,
  onClose,
}: {
  /** edit this account */
  account?: Account | null;
  /** or add a new one under this group */
  group?: Account | null;
  accounts: readonly Account[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const editing = Boolean(account);
  const [name, setName] = useState(account?.name ?? "");
  const [code, setCode] = useState(account?.code ?? (group ? nextCode(group, accounts) : ""));
  const [notes, setNotes] = useState(account?.notes ?? "");
  const [isGroup, setIsGroup] = useState(false);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (active?: boolean) =>
      saveAccount({
        ...(account ? { id: account.id } : { parent_id: group?.id ?? "", is_group: isGroup }),
        code: code.trim(),
        name: name.trim(),
        notes,
        ...(active === undefined ? {} : { is_active: active }),
      }),
    onSuccess: async () => {
      toast.success("اتحفظ الحساب");
      await refreshLedger(qc);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const locked = Boolean(account?.system_key || account?.is_cash);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={editing ? `تعديل «${account?.name}»` : `حساب جديد تحت «${group?.name}»`}
      {...(editing
        ? locked
          ? { description: "ده حساب أساسي في السيستم: ممكن تغيّر اسمه وملاحظاته بس." }
          : {}
        : {
            description: `نوعه: ${TYPE_LABEL[(group?.type as AccountType) ?? "asset"]} (زي المجموعة).`,
          })}
      submitLabel="احفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate(undefined);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <TextField
          label="الكود"
          dir="ltr"
          inputMode="numeric"
          value={code}
          disabled={Boolean(account?.system_key)}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
        <TextField
          label="اسم الحساب"
          value={name}
          disabled={Boolean(account?.is_cash)}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
        />
      </div>
      <TextField
        label="ملاحظات"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={500}
      />
      {!editing && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isGroup} onChange={(e) => setIsGroup(e.target.checked)} />
          مجموعة (هيتحط تحتها حسابات تانية، ومينفعش يتسجل عليها قيود)
        </label>
      )}
      {editing && !locked && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setError("");
            save.mutate(!account?.is_active);
          }}
        >
          {account?.is_active ? "وقّف الحساب" : "شغّل الحساب تاني"}
        </Button>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

// ───────────── period close ─────────────

export function LockDialog({ current, onClose }: { current: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const today = todayCairo();
  const lastMonthEnd = (() => {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCDate(0);
    return d.toISOString().slice(0, 10);
  })();
  const [date, setDate] = useState(current ?? lastMonthEnd);
  const [error, setError] = useState("");
  const lock = useMutation({
    mutationFn: (d: string | null) => lockBooks(d),
    onSuccess: async (_, d) => {
      toast.success(d ? `اتقفلت الدفاتر لحد ${dateAr(d)}` : "اتفتحت الدفاتر");
      await refreshLedger(qc);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإقفال"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="إقفال الفترة"
      description="بعد الإقفال محدش يقدر يسجّل قيد بتاريخ في الفترة دي، وأي تعديل متأخر على سند أو حجز بيتسجل في أول يوم مفتوح. كده أرقام الشهر اللي اتقفل مبتتغيرش."
      submitLabel="اقفل"
      busy={lock.isPending}
      onSubmit={() => {
        setError("");
        lock.mutate(date);
      }}
    >
      <TextField
        label="اقفل لحد يوم"
        type="date"
        value={date}
        max={today}
        onChange={(e) => setDate(e.target.value)}
      />
      {current && (
        <p className="text-sm text-muted-foreground">
          مقفول دلوقتي لحد <b>{dateAr(current)}</b>.{" "}
          <button
            type="button"
            className="text-primary underline"
            onClick={() => lock.mutate(null)}
          >
            افتح الدفاتر
          </button>
        </p>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}
