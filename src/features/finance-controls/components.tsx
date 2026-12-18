// Finance controls: dialogs and panels for expenses, supplier bills and the bank statement.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { monthCheckQuery } from "@/features/budgets/api";
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Paperclip, Upload } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Field, Loading, NativeSelect, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { PartyPicker, type PickedParty } from "@/features/finance/components";
import { activeAccountsQuery } from "@/features/finance/api";
import { isPartnerLoan } from "@/features/partner-loan/model";
import { useAuth } from "@/lib/auth";
import { dateAr } from "@/features/operations/model";
import { newKey, todayCairo } from "@/features/finance/model";
import { Amount } from "@/features/ledger/components";
import type { Account } from "@/features/ledger/model";
import {
  bankRecordExpense,
  bankSet,
  candidatesQuery,
  createBill,
  financeFileUrl,
  importStatement,
  openLinesQuery,
  readSheet,
  recordExpense,
  refreshFinance,
  saveCostCenter,
  saveRecurring,
  uploadFinanceFile,
  type CostCenter,
  type Recurring,
  type StatementLine,
} from "./api";
import {
  CENTER_KIND,
  FIELD_LABEL,
  billDraftProblem,
  billDraftTotals,
  guessColumns,
  headerRow,
  mappingProblem,
  spendAccounts,
  toBankRows,
  type BankField,
  type BillDraftLine,
  type Mapping,
} from "./model";

export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  counts,
}: {
  tabs: Record<T, string>;
  value: T;
  onChange: (t: T) => void;
  counts?: Partial<Record<T, number>>;
}) {
  return (
    <nav className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1" aria-label="الأقسام">
      {(Object.keys(tabs) as T[]).map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => onChange(t)}
          className={cn(
            "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
            t === value
              ? "bg-primary-solid text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {tabs[t]}
          {(counts?.[t] ?? 0) > 0 && (
            <span
              className={cn(
                "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                t === value ? "bg-primary-foreground/20" : "bg-bad/15 text-bad",
              )}
            >
              {counts?.[t]}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}

export function FileLink({ path, label = "الملف" }: { path: string; label?: string }) {
  if (!path) return null;
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
      onClick={async (e) => {
        e.stopPropagation();
        try {
          window.open(await financeFileUrl(path), "_blank", "noopener");
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "تعذر فتح الملف");
        }
      }}
    >
      <Paperclip className="size-3.5" /> {label}
    </button>
  );
}

function FilePick({
  file,
  onChange,
  label,
}: {
  file: File | null;
  onChange: (f: File | null) => void;
  label: string;
}) {
  return (
    <Field label={label} hint="صورة أو PDF، لحد 10 ميجا (اختياري)">
      <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground hover:bg-muted">
        <Upload className="size-4" />
        <span className="truncate">{file ? file.name : "اختار ملف"}</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="sr-only"
          onChange={(e) => onChange(e.target.files?.[0] ?? null)}
        />
      </label>
    </Field>
  );
}

function AccountSelect({
  accounts,
  value,
  onChange,
  label = "البند",
}: {
  accounts: readonly Account[];
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const list = spendAccounts(accounts);
  return (
    <Field label={label}>
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— اختار —</option>
        <optgroup label="مصروفات">
          {list
            .filter((a) => a.type === "expense")
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>
            ))}
        </optgroup>
        <optgroup label="شراء أصل (أجهزة، أثاث…)">
          {list
            .filter((a) => a.type === "asset")
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>
            ))}
        </optgroup>
      </NativeSelect>
    </Field>
  );
}

function CenterSelect({
  centers,
  value,
  onChange,
}: {
  centers: readonly CostCenter[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label="مركز التكلفة">
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— بدون —</option>
        {centers
          .filter((c) => c.is_active || c.id === value)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({CENTER_KIND[c.kind] ?? c.kind})
            </option>
          ))}
      </NativeSelect>
    </Field>
  );
}

function CashSelect({
  value,
  onChange,
  banksOnly,
  partnerLoan,
}: {
  value: string;
  onChange: (v: string) => void;
  banksOnly?: boolean;
  /** the partner-loan account («PL-…») may pay this — shown to a GM only */
  partnerLoan?: boolean;
}) {
  const { allows } = useAuth();
  const showLoan = Boolean(partnerLoan) && allows("transfer_requests.approve");
  const accs = useQuery(activeAccountsQuery);
  return (
    <Field label={banksOnly ? "حساب البنك" : "اتدفع من"}>
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— اختار —</option>
        {(accs.data ?? [])
          .filter(
            (a) =>
              (banksOnly ? a.kind !== "cashbox" : true) &&
              !a.code.startsWith("NET-") &&
              (showLoan || !isPartnerLoan(a)),
          )
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.currency}
              {isPartnerLoan(a) ? " — تمويل الشريك (دين على الشركة)" : ""}
            </option>
          ))}
      </NativeSelect>
    </Field>
  );
}

// ───────────── expenses ─────────────

export function ExpenseDialog({
  accounts,
  centers,
  from,
  onClose,
}: {
  accounts: readonly Account[];
  centers: readonly CostCenter[];
  /** pay a monthly template */
  from?: Recurring | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [account, setAccount] = useState(from?.expense_account_id ?? "");
  const [center, setCenter] = useState(from?.cost_center_id ?? "");
  const [cash, setCash] = useState(from?.cash_account_id ?? "");
  const [amount, setAmount] = useState(from ? String(from.amount) : "");
  const [date, setDate] = useState(todayCairo());
  const [payee, setPayee] = useState(from?.payee ?? "");
  const [notes, setNotes] = useState(from ? `${from.name} — ${date.slice(0, 7)}` : "");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!account) throw new Error("اختار البند");
      if (!cash) throw new Error("اختار الخزنة أو البنك");
      if (!(Number(amount) > 0)) throw new Error("اكتب المبلغ");
      const receipt = file ? await uploadFinanceFile("expenses", file) : "";
      return recordExpense({
        key,
        cash,
        expense: account,
        costCenter: center,
        amount: Number(amount),
        date,
        payee,
        notes,
        receipt,
        ...(from ? { recurring: from.id } : {}),
      });
    },
    onSuccess: async (r) => {
      toast.success(`اتسجل المصروف ${r.ref}`);
      await refreshFinance(qc);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={from ? `دفع «${from.name}»` : "مصروف جديد"}
      description="الفلوس بتطلع من الخزنة أو البنك دلوقتي، والمصروف بيتسجل على البند ومركز التكلفة في الدفاتر."
      submitLabel="سجّل المصروف"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
      wide
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <AccountSelect accounts={accounts} value={account} onChange={setAccount} />
        <CenterSelect centers={centers} value={center} onChange={setCenter} />
        <TextField
          label="المبلغ"
          inputMode="decimal"
          dir="ltr"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <TextField
          label="التاريخ"
          type="date"
          value={date}
          max={todayCairo()}
          onChange={(e) => setDate(e.target.value)}
        />
        <CashSelect value={cash} onChange={setCash} partnerLoan />
        <TextField
          label="اتدفع لمين"
          value={payee}
          onChange={(e) => setPayee(e.target.value)}
          maxLength={200}
        />
      </div>
      <TextField
        label="البيان"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={500}
      />
      <FilePick file={file} onChange={setFile} label="الإيصال / الفاتورة" />
      {account && <BudgetHint account={account} date={date} amount={Number(amount) || 0} />}
      <FormError message={error} />
    </FormDialog>
  );
}

/** «الموازنات»: how this expense sits against the month's budget of its account — a warning only. */
function BudgetHint({ account, date, amount }: { account: string; date: string; amount: number }) {
  const q = useQuery(monthCheckQuery(account, date));
  const b = q.data;
  if (!b) return null;
  const after = b.left - amount;
  return (
    <p
      className={
        after < 0
          ? "rounded-md bg-bad/10 px-3 py-2 text-xs text-bad"
          : "rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground"
      }
    >
      موازنة البند الشهر ده {fmtMoney(b.budget)} ج — اتصرف {fmtMoney(b.actual)} ج
      {after < 0
        ? `. بالمصروف ده هيعدّي الموازنة بـ ${fmtMoney(-after)} ج (تنبيه بس).`
        : `. فاضل بعد المصروف ده ${fmtMoney(after)} ج.`}
    </p>
  );
}
const fmtMoney = (v: number) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);

export function RecurringDialog({
  item,
  accounts,
  centers,
  onClose,
}: {
  item: Recurring | null;
  accounts: readonly Account[];
  centers: readonly CostCenter[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(item?.name ?? "");
  const [account, setAccount] = useState(item?.expense_account_id ?? "");
  const [center, setCenter] = useState(item?.cost_center_id ?? "");
  const [cash, setCash] = useState(item?.cash_account_id ?? "");
  const [amount, setAmount] = useState(item ? String(item.amount) : "");
  const [day, setDay] = useState(String(item?.day_of_month ?? 1));
  const [payee, setPayee] = useState(item?.payee ?? "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (active?: boolean) =>
      saveRecurring({
        ...(item ? { id: item.id } : {}),
        name,
        expense_account_id: account,
        cost_center_id: center,
        cash_account_id: cash,
        amount: Number(amount),
        day_of_month: Number(day),
        payee,
        ...(active === undefined ? {} : { is_active: active }),
      }),
    onSuccess: async () => {
      toast.success("اتحفظ");
      await refreshFinance(qc);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={item ? `تعديل «${item.name}»` : "مصروف ثابت كل شهر"}
      description="زي الإيجار والإنترنت والمرتبات الثابتة: بيظهر «مستحق» كل شهر من قبل ميعاده بـ3 أيام لحد ما تدفعه."
      submitLabel="احفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate(undefined);
      }}
      wide
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="الاسم"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          placeholder="إيجار المكتب"
        />
        <AccountSelect accounts={accounts} value={account} onChange={setAccount} />
        <TextField
          label="المبلغ"
          inputMode="decimal"
          dir="ltr"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <TextField
          label="يوم الدفع في الشهر"
          type="number"
          min={1}
          max={28}
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
        <CashSelect value={cash} onChange={setCash} />
        <CenterSelect centers={centers} value={center} onChange={setCenter} />
        <TextField
          label="بيتدفع لمين"
          value={payee}
          onChange={(e) => setPayee(e.target.value)}
          maxLength={200}
        />
      </div>
      {item && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => save.mutate(!item.is_active)}
        >
          {item.is_active ? "وقّفه" : "شغّله تاني"}
        </Button>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

export function CentersPanel({
  centers,
  canManage,
}: {
  centers: readonly CostCenter[];
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("department");
  const save = useMutation({
    mutationFn: (p: { id?: string; name: string; kind: string; is_active?: boolean }) =>
      saveCostCenter(p),
    onSuccess: async () => {
      setName("");
      await refreshFinance(qc);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <div className="vx-card max-w-2xl p-4">
      <p className="mb-3 text-sm text-muted-foreground">
        مركز التكلفة بيقولك المصروف ده بتاع مين: فرع، قسم، أو حملة إعلانية. وتقرير «حسب البند ومركز
        التكلفة» بيجمع عليه.
      </p>
      {canManage && (
        <form
          className="mb-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) save.mutate({ name: name.trim(), kind });
          }}
        >
          <TextField
            label="مركز جديد"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-w-48 flex-1"
          />
          <Field label="النوع">
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(CENTER_KIND).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Button type="submit" disabled={!name.trim() || save.isPending}>
            زوّد
          </Button>
        </form>
      )}
      <ul className="divide-y">
        {centers.map((c) => (
          <li
            key={c.id}
            className={cn(
              "flex items-center justify-between py-2 text-sm",
              !c.is_active && "text-muted-foreground line-through",
            )}
          >
            <span>
              {c.name}{" "}
              <span className="text-xs text-muted-foreground">
                · {CENTER_KIND[c.kind] ?? c.kind}
              </span>
            </span>
            {canManage && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  save.mutate({ id: c.id, name: c.name, kind: c.kind, is_active: !c.is_active })
                }
              >
                {c.is_active ? "وقّف" : "شغّل"}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────── supplier bills ─────────────

export function BillDialog({
  supplier: initial,
  onClose,
}: {
  supplier?: PickedParty | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [supplier, setSupplier] = useState<PickedParty | null>(initial ?? null);
  const [no, setNo] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [draft, setDraft] = useState<Record<string, BillDraftLine>>({});
  const [error, setError] = useState("");
  const lines = useQuery({ ...openLinesQuery(supplier?.id ?? ""), enabled: Boolean(supplier) });
  const rows = useMemo(
    () =>
      (lines.data ?? []).map(
        (l) =>
          draft[l.line_id] ?? {
            line_id: l.line_id,
            expected: l.expected,
            billed: l.expected === null ? "" : String(l.expected),
            picked: false,
          },
      ),
    [lines.data, draft],
  );
  const totals = billDraftTotals(rows);
  const picked = (lines.data ?? []).filter((l) => draft[l.line_id]?.picked);
  const currencies = [...new Set(picked.map((l) => l.currency))];
  const set = (id: string, patch: Partial<BillDraftLine>) => {
    const base = rows.find((r) => r.line_id === id);
    if (base) setDraft((d) => ({ ...d, [id]: { ...base, ...patch } }));
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!supplier) throw new Error("اختار المورد");
      const problem = billDraftProblem(no, date, rows);
      if (problem) throw new Error(problem);
      if (currencies.length > 1) throw new Error("الفاتورة بعملة واحدة — علّم حجوزات بنفس العملة");
      const path = file ? await uploadFinanceFile("supplier-invoices", file) : "";
      return createBill({
        key,
        supplier: supplier.id,
        invoiceNo: no,
        date,
        currency: currencies[0] ?? "EGP",
        file: path,
        notes,
        lines: rows
          .filter((r) => r.picked)
          .map((r) => ({ line_id: r.line_id, billed: Number(r.billed) })),
      });
    },
    onSuccess: async (r) => {
      toast.success(
        r.differences
          ? `اتسجلت ${r.ref} — فيها ${r.differences} فرق مستني قرار`
          : `اتسجلت ${r.ref} ومطابقة`,
      );
      await refreshFinance(qc);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="فاتورة مورد"
      description="اختار المورد، وعلّم الحجوزات اللي الفاتورة عليها، واكتب المبلغ اللي في الفاتورة لكل حجز. أي فرق عن التكلفة المتسجلة هيستنى قرار."
      submitLabel="سجّل الفاتورة"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
      wide
    >
      <PartyPicker
        kind="supplier"
        label="المورد"
        value={supplier}
        onChange={(p) => {
          setSupplier(p);
          setDraft({});
        }}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          label="رقم فاتورة المورد"
          value={no}
          onChange={(e) => setNo(e.target.value)}
          maxLength={60}
          dir="ltr"
        />
        <TextField
          label="تاريخ الفاتورة"
          type="date"
          value={date}
          max={todayCairo()}
          onChange={(e) => setDate(e.target.value)}
        />
        <FilePick file={file} onChange={setFile} label="صورة الفاتورة" />
      </div>
      {supplier &&
        (lines.isLoading ? (
          <Loading label="جارٍ تحميل حجوزات المورد" />
        ) : (lines.data ?? []).length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            مفيش حجوزات على المورد ده من غير فاتورة.
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                <tr>
                  <th className="w-8 px-2 py-1.5" />
                  <th className="px-2 py-1.5 text-start font-medium">الحجز</th>
                  <th className="px-2 py-1.5 text-end font-medium">التكلفة عندنا</th>
                  <th className="w-32 px-2 py-1.5 text-end font-medium">في الفاتورة</th>
                </tr>
              </thead>
              <tbody>
                {(lines.data ?? []).map((l) => {
                  const r = rows.find((x) => x.line_id === l.line_id)!;
                  const diff =
                    r.picked && l.expected !== null ? (Number(r.billed) || 0) - l.expected : 0;
                  return (
                    <tr
                      key={l.line_id}
                      className={cn("border-t align-top", r.picked && "bg-lime/10")}
                    >
                      <td className="px-2 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`علّم ${l.ref}`}
                          checked={r.picked}
                          onChange={(e) => set(l.line_id, { picked: e.target.checked })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <span dir="ltr" className="font-medium">
                          {l.ref}
                        </span>{" "}
                        · {l.title}
                        <span className="block text-xs text-muted-foreground">
                          {l.customer_name ? (
                            <CustomerLink reservation={l.reservation_id} name={l.customer_name} />
                          ) : (
                            (l.lead_guest ?? "")
                          )}{" "}
                          · {dateAr(l.start_date)}
                          {l.line_status === "cancelled" ? " · ملغي (رسوم إلغاء)" : ""}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-end">
                        {l.expected === null ? (
                          <span className="text-xs text-bad">مفيش تكلفة</span>
                        ) : (
                          <Amount v={l.expected} />
                        )}
                        <span className="block text-[0.7rem] text-muted-foreground">
                          {l.currency}
                        </span>
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          dir="ltr"
                          inputMode="decimal"
                          className="h-8 text-end"
                          value={r.billed}
                          disabled={!r.picked}
                          onChange={(e) => set(l.line_id, { billed: e.target.value })}
                          aria-label={`مبلغ ${l.ref}`}
                        />
                        {Math.abs(diff) >= 0.01 && (
                          <span
                            className={cn(
                              "block text-end text-xs",
                              diff > 0 ? "text-bad" : "text-good",
                            )}
                          >
                            {diff > 0 ? "+" : ""}
                            {diff.toLocaleString("en-EG")}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      {totals.count > 0 && (
        <p
          className={cn(
            "rounded-lg px-3 py-2 text-sm",
            totals.diffs ? "bg-amber-500/10" : "bg-good/10",
          )}
        >
          {totals.count} حجز · الفاتورة{" "}
          <b className="tabular-nums">{totals.billed.toLocaleString("en-EG")}</b> · المتسجل عندنا{" "}
          <b className="tabular-nums">{totals.expected.toLocaleString("en-EG")}</b>
          {totals.diffs
            ? ` · ${totals.diffs} حجز فيه فرق (${totals.diff > 0 ? "+" : ""}${totals.diff.toLocaleString("en-EG")})`
            : " · مطابقة"}
        </p>
      )}
      <TextField
        label="ملاحظات"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={1000}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

// ───────────── bank statement ─────────────

const FIELDS: BankField[] = [
  "date",
  "description",
  "reference",
  "amount",
  "debit",
  "credit",
  "balance",
];

export function ImportDialog({ account, onClose }: { account: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [cells, setCells] = useState<unknown[][] | null>(null);
  const [head, setHead] = useState(0);
  const [map, setMap] = useState<Mapping>({});
  const [error, setError] = useState("");
  const headers = (cells?.[head] ?? []).map((c, i) => String(c ?? "").trim() || `عمود ${i + 1}`);
  const parsed = useMemo(
    () => (cells ? toBankRows(cells.slice(head + 1), map) : { rows: [], skipped: 0 }),
    [cells, head, map],
  );
  const load = async (f: File | null) => {
    setFile(f);
    setError("");
    setCells(null);
    if (!f) return;
    try {
      const rows = await readSheet(f);
      const h = headerRow(rows);
      setHead(h);
      setMap(guessColumns((rows[h] ?? []).map((c) => String(c ?? ""))));
      setCells(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر قراءة الملف");
    }
  };
  const save = useMutation({
    mutationFn: async () => {
      const p = mappingProblem(map);
      if (p) throw new Error(p);
      if (!parsed.rows.length) throw new Error("مفيش سطور فيها تاريخ ومبلغ");
      return importStatement(account, file?.name ?? "", parsed.rows);
    },
    onSuccess: async (r) => {
      toast.success(
        `اتضاف ${r.added} سطر${r.skipped ? ` (${r.skipped} كانوا متسجلين)` : ""} · اتطابق أوتوماتيك ${r.matched}`,
      );
      await refreshFinance(qc);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الاستيراد"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="استيراد كشف البنك"
      description="نزّل كشف الحساب من البنك Excel أو CSV وارفعه هنا. السيستم بيحاول يعرف الأعمدة لوحده — راجعها. لو رفعت نفس الكشف مرتين، السطور المتكررة مبتتضافش."
      submitLabel={parsed.rows.length ? `استورد ${parsed.rows.length} سطر` : "استورد"}
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
      wide
    >
      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed p-4 text-sm hover:bg-muted">
        <FileText className="size-5 text-muted-foreground" />
        <span>{file ? file.name : "اختار ملف الكشف (.xlsx أو .csv)"}</span>
        <input
          type="file"
          accept=".xlsx,.csv,text/csv"
          className="sr-only"
          onChange={(e) => void load(e.target.files?.[0] ?? null)}
        />
      </label>
      {cells && (
        <>
          <div className="grid gap-2 sm:grid-cols-4">
            <Field label="صف العناوين">
              <NativeSelect
                value={head}
                onChange={(e) => {
                  const h = Number(e.target.value);
                  setHead(h);
                  setMap(guessColumns((cells[h] ?? []).map((c) => String(c ?? ""))));
                }}
              >
                {cells.slice(0, 15).map((_, i) => (
                  <option key={i} value={i}>
                    صف {i + 1}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {FIELDS.map((f) => (
              <Field key={f} label={FIELD_LABEL[f]}>
                <NativeSelect
                  value={map[f] ?? ""}
                  onChange={(e) =>
                    setMap((m) => {
                      const n = { ...m };
                      if (e.target.value === "") delete n[f];
                      else n[f] = Number(e.target.value);
                      return n;
                    })
                  }
                >
                  <option value="">—</option>
                  {headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ))}
          </div>
          <div className="max-h-56 overflow-auto rounded-xl border text-xs">
            <table className="w-full">
              <thead className="sticky top-0 bg-muted text-muted-foreground">
                <tr>
                  <th className="px-2 py-1 text-start">التاريخ</th>
                  <th className="px-2 py-1 text-start">البيان</th>
                  <th className="px-2 py-1 text-end">المبلغ</th>
                  <th className="px-2 py-1 text-end">الرصيد</th>
                </tr>
              </thead>
              <tbody>
                {parsed.rows.slice(0, 12).map((r, i) => (
                  <tr key={i} className="border-t">
                    <td className="whitespace-nowrap px-2 py-1">{r.date}</td>
                    <td className="max-w-[18rem] truncate px-2 py-1">
                      {r.description || r.reference}
                    </td>
                    <td className="px-2 py-1 text-end">
                      <Amount v={r.amount} />
                    </td>
                    <td className="px-2 py-1 text-end">
                      {r.balance === undefined ? "" : <Amount v={r.balance} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            {parsed.rows.length} سطر هيتستورد
            {parsed.skipped
              ? ` · ${parsed.skipped} سطر من غير تاريخ أو مبلغ هيتساب (عناوين أو إجماليات)`
              : ""}
            . الفلوس الداخلة موجبة والخارجة سالبة.
          </p>
        </>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

export function MatchSheet({ line, onClose }: { line: StatementLine | null; onClose: () => void }) {
  const qc = useQueryClient();
  const cands = useQuery({ ...candidatesQuery(line?.id ?? ""), enabled: Boolean(line) });
  const [note, setNote] = useState("");
  const match = useMutation({
    mutationFn: (movement: string) => bankSet(line!.id, "match", movement, note),
    onSuccess: async () => {
      toast.success("اتطابق");
      await refreshFinance(qc);
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر المطابقة"),
  });
  return (
    <Sheet open={Boolean(line)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-lg">
        {line && (
          <div className="space-y-3 p-1">
            <SheetTitle>طابق سطر البنك</SheetTitle>
            <div className="rounded-xl border bg-muted/30 p-3 text-sm">
              <div className="flex justify-between gap-2">
                <span>{dateAr(line.line_date)}</span>
                <b>
                  <Amount v={line.amount} />
                </b>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {line.description || line.reference}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              حركات السيستم على نفس الحساب في نفس الاتجاه (±30 يوم) اللي لسه مش متطابقة. اللي بنفس
              المبلغ فوق.
            </p>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ملاحظة (لازمة لو المبلغ مختلف، زي عمولة البنك)"
            />
            {cands.isLoading ? (
              <Loading label="جارٍ البحث" />
            ) : (cands.data ?? []).length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                مفيش حركة مناسبة في السيستم. لو دي عمولة أو مصروف بنكي سجّلها «مصروف بنكي»، ولو فلوس
                داخلة سجّلها بسند قبض الأول.
              </p>
            ) : (
              <ul className="space-y-2">
                {(cands.data ?? []).map((c) => (
                  <li key={c.movement_id}>
                    <button
                      type="button"
                      disabled={match.isPending}
                      onClick={() => match.mutate(c.movement_id)}
                      className={cn(
                        "w-full rounded-xl border p-3 text-start text-sm transition-colors hover:border-primary hover:bg-lime/10",
                        c.exact && "border-good/40",
                      )}
                    >
                      <div className="flex justify-between gap-2">
                        <span dir="ltr" className="font-medium">
                          {c.document_ref}
                        </span>
                        <Amount v={c.amount} className="font-semibold" />
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {dateAr(c.movement_date)} · {c.counterparty || "—"}
                        {c.transfer_ref ? ` · رقم ${c.transfer_ref}` : ""}
                        {c.exact ? " · نفس المبلغ" : " · مبلغ مختلف"}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function BankExpenseDialog({
  line,
  accounts,
  centers,
  onClose,
}: {
  line: StatementLine;
  accounts: readonly Account[];
  centers: readonly CostCenter[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fees = accounts.find((a) => a.system_key === "bank_fees")?.id ?? "";
  const [account, setAccount] = useState(fees);
  const [center, setCenter] = useState("");
  return (
    <ActionDialog
      title={`سجّل ${Math.abs(line.amount).toLocaleString("en-EG")} كمصروف`}
      description="هيتعمل سند مصروف على حساب البنك بنفس التاريخ والمبلغ، ويتطابق مع السطر ده."
      submitLabel="سجّل وطابق"
      reasonLabel="البيان"
      needReason={false}
      extra={
        <div className="grid gap-3 sm:grid-cols-2">
          <AccountSelect accounts={accounts} value={account} onChange={setAccount} />
          <CenterSelect centers={centers} value={center} onChange={setCenter} />
        </div>
      }
      onSubmit={async (note) => {
        await bankRecordExpense(line.id, account, center, note || line.description);
        toast.success("اتسجل واتطابق");
        await refreshFinance(qc);
      }}
      onClose={onClose}
    />
  );
}

export function SummaryCard({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  tone?: "bad" | "good";
}) {
  return (
    <div
      className={cn(
        "vx-card p-4",
        tone === "bad" && "border-bad/30",
        tone === "good" && "border-good/30",
      )}
    >
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-1 text-xl font-semibold",
          tone === "bad" && "text-bad",
          tone === "good" && "text-good",
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
