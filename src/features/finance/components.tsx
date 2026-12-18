import { PartyLink } from "@/features/party-net/PartyLink";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Ban, Link2, Search, Send, Undo2, Unlink, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { isPartnerLoan } from "@/features/partner-loan/model";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Dl, ErrorBox, Field, Loading, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError, TextAreaField, useDebounced } from "@/features/master-data/components";
import { ActionDialog, Badge, NumberField } from "@/features/operations/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { opsKeys } from "@/features/operations/api";
import { PayoutAccountsHint } from "@/features/hotels/PayoutAccounts";
import {
  accountTransfer,
  activeAccountsQuery,
  allocate,
  cancelDraft,
  currenciesListQuery,
  documentQuery,
  finKeys,
  methodsQuery,
  openItemsQuery,
  openingBalance,
  partyBalancesQuery,
  postSupplierPayment,
  recordDirectPayment,
  recordReceipt,
  recordRefund,
  recordSupplierPayment,
  releaseAllocation,
  requestSupplierPayment,
  reverseDocument,
  searchParties,
  type AllocationInput,
  type DocResult,
  type OpenItem,
  type PartyKind,
} from "./api";
import {
  ALLOCATION_SIDE,
  DOC_KINDS,
  DOC_STATUS,
  DOC_STATUS_TONE,
  REFERENCE_METHOD_KINDS,
  allocationPlanError,
  label,
  newKey,
  parseAmount,
  sumMoney,
  todayCairo,
} from "./model";

export type PickedParty = { id: string; code: string; name: string };

/** Invalidate everything that a money document can change. */
export function useFinanceRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: finKeys.all });
    void qc.invalidateQueries({ queryKey: opsKeys.reservations });
    void qc.invalidateQueries({ queryKey: ["ops", "reservation"] });
  };
}

// ------------------------------------------------------------------ pickers
export function PartyPicker({
  kind,
  value,
  onChange,
  label: fieldLabel,
  disabled,
}: {
  kind: PartyKind;
  value: PickedParty | null;
  onChange: (p: PickedParty | null) => void;
  label: string;
  disabled?: boolean;
}) {
  const [q, setQ] = useState("");
  const debounced = useDebounced(q, 300);
  const results = useQuery({
    queryKey: ["fin", "party-search", kind, debounced],
    queryFn: () => searchParties(debounced, kind),
    enabled: !value && debounced.trim().length >= 2,
  });
  if (value) {
    return (
      <Field label={fieldLabel}>
        <div className="flex h-9 items-center justify-between rounded-md border bg-muted/40 px-3 text-sm">
          <span>
            <span dir="ltr" className="text-muted-foreground">
              {value.code}
            </span>{" "}
            — {value.name}
          </span>
          {!disabled && (
            <button type="button" aria-label={`تغيير ${fieldLabel}`} onClick={() => onChange(null)}>
              <X className="size-4" />
            </button>
          )}
        </div>
      </Field>
    );
  }
  return (
    <Field label={fieldLabel} hint="اكتب حرفين على الأقل من الاسم أو الكود">
      <div className="relative">
        <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={kind === "customer" ? "بحث عن عميل" : "بحث عن مورد"}
          aria-label={fieldLabel}
          className="pe-8"
          disabled={disabled}
        />
      </div>
      {results.data && results.data.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border bg-card text-sm">
          {results.data.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-start hover:bg-muted"
                onClick={() => {
                  onChange({ id: r.id, code: r.code, name: r.name });
                  setQ("");
                }}
              >
                <span dir="ltr" className="text-muted-foreground">
                  {r.code}
                </span>{" "}
                — {r.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {results.data && results.data.length === 0 && debounced.trim().length >= 2 && (
        <p className="mt-1 text-xs text-muted-foreground">لا توجد نتائج.</p>
      )}
    </Field>
  );
}

function AccountSelect({
  label: fieldLabel,
  value,
  onChange,
  currency,
  exclude,
  partnerLoan,
}: {
  label: string;
  value: string;
  onChange: (id: string, currency: string) => void;
  currency?: string;
  exclude?: string;
  /** show the partner-loan account («PL-…»): only where money may leave it / repay it, and only to a GM */
  partnerLoan?: boolean;
}) {
  const { allows } = useAuth();
  const accounts = useQuery(activeAccountsQuery);
  const showLoan = Boolean(partnerLoan) && allows("transfer_requests.approve");
  const list = (accounts.data ?? []).filter(
    (a) =>
      (!currency || a.currency === currency) && a.id !== exclude && (showLoan || !isPartnerLoan(a)),
  );
  return (
    <SelectField
      label={fieldLabel}
      value={value}
      onChange={(e) => {
        const a = list.find((x) => x.id === e.target.value);
        onChange(e.target.value, a?.currency ?? "");
      }}
      required
      hint={
        accounts.data && list.length === 0
          ? "لا توجد خزينة/حساب نشط بهذه العملة. أضفه من شاشة الخزن والحسابات."
          : undefined
      }
    >
      <option value="">— اختر —</option>
      {list.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name} ({a.currency}){isPartnerLoan(a) ? " — تمويل الشريك" : ""}
        </option>
      ))}
    </SelectField>
  );
}

function MethodSelect({
  value,
  onChange,
  allowDirect,
  optional,
}: {
  value: string;
  onChange: (id: string, kind: string) => void;
  allowDirect?: boolean;
  optional?: boolean;
}) {
  const methods = useQuery(methodsQuery);
  const list = (methods.data ?? []).filter((m) => allowDirect || m.kind !== "hotel_direct");
  return (
    <SelectField
      label="طريقة الدفع"
      value={value}
      onChange={(e) =>
        onChange(e.target.value, list.find((m) => m.id === e.target.value)?.kind ?? "")
      }
      required={!optional}
    >
      <option value="">{optional ? "— غير محدد —" : "— اختر —"}</option>
      {list.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name_ar}
        </option>
      ))}
    </SelectField>
  );
}

function CurrencySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const currencies = useQuery(currenciesListQuery);
  return (
    <SelectField label="العملة" value={value} onChange={(e) => onChange(e.target.value)} required>
      {(currencies.data ?? []).map((c) => (
        <option key={c.code} value={c.code}>
          {c.code} — {c.name_ar}
        </option>
      ))}
    </SelectField>
  );
}

// ------------------------------------------------------------------ allocation editor
export type Plan = Record<string, string>;

function itemMax(side: "customer" | "supplier" | "direct", it: OpenItem): number | null {
  if (side === "customer") return Number(it.outstanding);
  if (side === "supplier") return it.supplier_due === null ? null : Number(it.supplier_outstanding);
  if (it.supplier_due === null) return null;
  return Math.min(Number(it.outstanding), Number(it.supplier_outstanding));
}

function AllocationEditor({
  side,
  party,
  currency,
  amount,
  plan,
  onPlan,
}: {
  side: "customer" | "supplier";
  party: string;
  currency: string;
  amount: number | null;
  plan: Plan;
  onPlan: (p: Plan) => void;
}) {
  const items = useQuery(openItemsQuery(side, party, currency));
  const rows = items.data ?? [];
  const total = sumMoney(Object.values(plan));
  const autoFill = () => {
    if (amount === null) return;
    let left = Math.round(amount * 100);
    const next: Plan = {};
    for (const it of rows) {
      const max = itemMax(side, it);
      if (max === null || left <= 0) continue;
      const take = Math.min(left, Math.round(max * 100));
      if (take > 0) next[it.reservation_id] = (take / 100).toFixed(2);
      left -= take;
    }
    onPlan(next);
  };
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">التخصيص على الحجوزات (اختياري)</p>
          <p className="text-xs text-muted-foreground">
            الجزء غير المخصص يبقى{" "}
            {side === "customer" ? "رصيدًا مقدمًا للعميل" : "دفعة مقدمة لدى المورد"} ويمكن تخصيصه
            لاحقًا. ليس إيرادًا.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={autoFill}
          disabled={amount === null || rows.length === 0}
        >
          توزيع تلقائي بالأقدم
        </Button>
      </div>
      {items.isLoading ? (
        <Loading label="جارٍ التحميل" />
      ) : items.error ? (
        <ErrorBox error={items.error} />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">لا توجد حجوزات عليها مستحقات بهذه العملة.</p>
      ) : (
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 text-start font-medium">الحجز</th>
                <th className="py-1 text-start font-medium">المتبقي</th>
                <th className="w-32 py-1 text-start font-medium">المبلغ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((it) => {
                const max = itemMax(side, it);
                return (
                  <tr key={it.reservation_id} className="border-t">
                    <td className="py-1.5">
                      <span dir="ltr" className="font-medium">
                        {it.ref}
                      </span>
                      <div className="text-xs text-muted-foreground">
                        {[it.lead_guest, dateAr(it.first_date)].filter(Boolean).join(" — ")}
                      </div>
                    </td>
                    <td className="py-1.5 tabular">
                      {max === null ? "التكلفة غير مسجلة" : formatMoney(max, currency)}
                    </td>
                    <td className="py-1.5">
                      <Input
                        dir="ltr"
                        inputMode="decimal"
                        aria-label={`مبلغ التخصيص على ${it.ref}`}
                        value={plan[it.reservation_id] ?? ""}
                        disabled={max === null}
                        onChange={(e) => onPlan({ ...plan, [it.reservation_id]: e.target.value })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {total > 0 && (
        <p className="text-xs text-muted-foreground">
          المخصص: {formatMoney(total, currency)}
          {amount !== null &&
            ` — يبقى غير مخصص: ${formatMoney(Math.max(0, amount - total), currency)}`}
        </p>
      )}
    </div>
  );
}

function planToInput(plan: Plan): AllocationInput[] {
  return Object.entries(plan)
    .filter(([, v]) => v.trim() !== "")
    .map(([reservation, v]) => ({ reservation, amount: parseAmount(v) ?? 0 }));
}

// ------------------------------------------------------------------ new document dialog
export type NewDocKind =
  | "receipt"
  | "supplier_payment"
  | "payment_request"
  | "customer_refund"
  | "supplier_refund"
  | "direct_payment"
  | "account_transfer"
  | "opening_balance";

export const NEW_DOC_TITLES: Record<NewDocKind, string> = {
  receipt: "سند قبض من عميل",
  supplier_payment: "سند صرف لمورد",
  payment_request: "طلب صرف لمورد",
  customer_refund: "رد مبلغ لعميل",
  supplier_refund: "استرداد مبلغ من مورد",
  direct_payment: "دفع مباشر للفندق/المورد",
  account_transfer: "تحويل بين الخزائن والحسابات",
  opening_balance: "رصيد افتتاحي لخزينة/حساب",
};

const NEW_DOC_HINTS: Record<NewDocKind, string> = {
  receipt: "فلوس دخلت خزينة أو حساب الشركة من العميل.",
  supplier_payment: "فلوس خرجت من خزينة أو حساب الشركة للمورد.",
  payment_request: "طلب من التعاقدات للمالية بصرف مبلغ للمورد. لا تتحرك أي فلوس حتى تصرفه المالية.",
  customer_refund:
    "رد جزء من رصيد العميل المقدم غير المخصص. لرد مبلغ مخصص على حجز ألغِ التخصيص أولًا.",
  supplier_refund: "استرداد جزء من الدفعات المقدمة غير المخصصة لدى المورد.",
  direct_payment:
    "العميل دفع للفندق/المورد مباشرة. لا تدخل خزينة الشركة، ويُخصم من مستحق العميل ومن المستحق للمورد معًا.",
  account_transfer: "نقل فلوس بين خزينتين/حسابين بنفس العملة.",
  opening_balance:
    "الرصيد الموجود في الخزينة/الحساب قبل بدء استخدام النظام. يُسجل مرة واحدة قبل أي حركة.",
};

export function NewDocumentDialog({
  kind,
  preset,
  onClose,
  onDone,
}: {
  kind: NewDocKind;
  preset?: {
    /** the treasury / account picked on «أرصدة الخزائن» (owner 2026-12-05) */
    account?: string;
    customer?: PickedParty;
    supplier?: PickedParty;
    reservation?: string;
    currency?: string;
    amount?: number;
  };
  onClose: () => void;
  onDone?: (r: DocResult) => void;
}) {
  const refresh = useFinanceRefresh();
  const [key] = useState(newKey);
  const partyKind: PartyKind | null =
    kind === "receipt" || kind === "customer_refund" || kind === "direct_payment"
      ? "customer"
      : kind === "supplier_payment" || kind === "payment_request" || kind === "supplier_refund"
        ? "supplier"
        : null;
  const [party, setParty] = useState<PickedParty | null>(
    (partyKind === "customer"
      ? preset?.customer
      : partyKind === "supplier"
        ? preset?.supplier
        : null) ?? null,
  );
  const [supplier, setSupplier] = useState<PickedParty | null>(
    kind === "direct_payment" ? (preset?.supplier ?? null) : null,
  );
  const [account, setAccount] = useState(preset?.account ?? "");
  const [toAccount, setToAccount] = useState("");
  const [currency, setCurrency] = useState(preset?.currency ?? "EGP");
  const [method, setMethod] = useState({ id: "", kind: "" });
  const [amount, setAmount] = useState(preset?.amount ? preset.amount.toFixed(2) : "");
  const [date, setDate] = useState(todayCairo());
  const [transferRef, setTransferRef] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [notes, setNotes] = useState("");
  const [plan, setPlan] = useState<Plan>(
    preset?.reservation && preset.amount ? { [preset.reservation]: preset.amount.toFixed(2) } : {},
  );
  const [directRes, setDirectRes] = useState(preset?.reservation ?? "");
  const [error, setError] = useState("");

  const usesAccount = kind !== "payment_request" && kind !== "direct_payment";
  const usesMethod =
    kind !== "payment_request" && kind !== "account_transfer" && kind !== "opening_balance";
  const usesPlan = kind === "receipt" || kind === "supplier_payment" || kind === "payment_request";
  const needsRef = REFERENCE_METHOD_KINDS.includes(method.kind);
  const amountN = parseAmount(amount);

  const balances = useQuery({
    ...partyBalancesQuery(party?.id ?? ""),
    enabled: Boolean(party) && (kind === "customer_refund" || kind === "supplier_refund"),
  });
  const available =
    kind === "customer_refund"
      ? balances.data?.customer.find((b) => b.currency === currency)?.unallocated_credit
      : kind === "supplier_refund"
        ? balances.data?.supplier?.find((b) => b.currency === currency)?.unallocated_advance
        : undefined;

  const directItems = useQuery({
    ...openItemsQuery("direct", party?.id ?? "", currency, supplier?.id ?? ""),
    enabled: kind === "direct_payment" && Boolean(party && supplier),
  });

  const save = useMutation({
    mutationFn: async (): Promise<DocResult> => {
      if (partyKind && !party)
        throw new Error(partyKind === "customer" ? "اختر العميل" : "اختر المورد");
      if (kind === "direct_payment" && !supplier)
        throw new Error("اختر الفندق/المورد الذي استلم المبلغ");
      if (usesAccount && !account) throw new Error("اختر الخزينة/الحساب");
      if (kind === "account_transfer" && !toAccount) throw new Error("اختر الحساب المحول إليه");
      if (usesMethod && kind !== "direct_payment" && !method.id)
        throw new Error("اختر طريقة الدفع");
      if (amountN === null) throw new Error("أدخل مبلغًا موجبًا برقمين عشريين على الأكثر");
      if (needsRef && !transferRef.trim()) throw new Error("أدخل رقم التحويل / المرجع");
      if (usesPlan) {
        const e = allocationPlanError(
          amountN,
          Object.entries(plan).map(([, v]) => ({ amount: v, max: Number.MAX_VALUE })),
        );
        if (e) throw new Error(e);
      }
      const base = {
        key,
        amount: amountN,
        date,
        transferRef: transferRef.trim(),
        notes: notes.trim(),
      };
      switch (kind) {
        case "receipt":
          return recordReceipt({
            ...base,
            customer: party!.id,
            account,
            method: method.id,
            counterparty: counterparty.trim(),
            allocations: planToInput(plan),
          });
        case "supplier_payment":
          return recordSupplierPayment({
            ...base,
            supplier: party!.id,
            account,
            method: method.id,
            counterparty: counterparty.trim(),
            allocations: planToInput(plan),
          });
        case "payment_request":
          return requestSupplierPayment({
            key,
            supplier: party!.id,
            currency,
            amount: amountN,
            notes: notes.trim(),
            allocations: planToInput(plan),
          });
        case "customer_refund":
        case "supplier_refund":
          return recordRefund({
            ...base,
            side: partyKind!,
            party: party!.id,
            account,
            method: method.id,
            counterparty: counterparty.trim(),
          });
        case "direct_payment":
          if (!directRes) throw new Error("اختر الحجز الذي دُفع عنه المبلغ");
          return recordDirectPayment({
            ...base,
            customer: party!.id,
            supplier: supplier!.id,
            reservation: directRes,
            currency,
            method: method.id,
            counterparty: counterparty.trim(),
          });
        case "account_transfer":
          return accountTransfer({ ...base, from: account, to: toAccount });
        case "opening_balance":
          return openingBalance({ key, account, amount: amountN, date, notes: notes.trim() });
      }
    },
    onSuccess: (r) => {
      toast.success(r.duplicate ? `المستند ${r.ref} مسجل من قبل — لم يُكرر` : `تم حفظ ${r.ref}`);
      refresh();
      onDone?.(r);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={NEW_DOC_TITLES[kind]}
      description={NEW_DOC_HINTS[kind]}
      submitLabel={kind === "payment_request" ? "إرسال الطلب" : "حفظ وترحيل"}
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      {partyKind && (
        <PartyPicker
          kind={partyKind}
          value={party}
          onChange={(p) => {
            setParty(p);
            setPlan({});
            setDirectRes("");
          }}
          label={partyKind === "customer" ? "العميل" : "المورد"}
        />
      )}
      {party && (kind === "supplier_payment" || kind === "payment_request") && (
        <PayoutAccountsHint partyId={party.id} currency={currency} />
      )}
      {kind === "direct_payment" && (
        <PartyPicker
          kind="supplier"
          value={supplier}
          onChange={(p) => {
            setSupplier(p);
            setDirectRes("");
          }}
          label="الفندق/المورد الذي استلم المبلغ"
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {usesAccount && (
          <AccountSelect
            label={
              kind === "account_transfer"
                ? "من حساب"
                : kind === "receipt" || kind === "supplier_refund" || kind === "opening_balance"
                  ? "إلى خزينة/حساب"
                  : "من خزينة/حساب"
            }
            value={account}
            partnerLoan={
              kind === "account_transfer" ||
              kind === "supplier_payment" ||
              kind === "customer_refund"
            }
            onChange={(id, cur) => {
              setAccount(id);
              if (cur && cur !== currency) {
                setCurrency(cur);
                setPlan({});
                setToAccount("");
              }
            }}
          />
        )}
        {kind === "account_transfer" && (
          <AccountSelect
            label="إلى حساب"
            value={toAccount}
            partnerLoan
            onChange={(id) => setToAccount(id)}
            {...(account ? { currency, exclude: account } : {})}
          />
        )}
        {!usesAccount && (
          <CurrencySelect
            value={currency}
            onChange={(c) => {
              setCurrency(c);
              setPlan({});
              setDirectRes("");
            }}
          />
        )}
        {usesMethod && (
          <MethodSelect
            value={method.id}
            onChange={(id, k) => setMethod({ id, kind: k })}
            allowDirect={kind === "direct_payment"}
            optional={kind === "direct_payment"}
          />
        )}
        <NumberField
          label={`المبلغ${currency ? ` (${currency})` : ""}`}
          value={amount}
          onChange={setAmount}
          {...(available !== undefined
            ? { hint: `المتاح للرد: ${formatMoney(available, currency)}` }
            : {})}
        />
        {kind !== "payment_request" && (
          <TextField
            label={kind === "opening_balance" ? "تاريخ الرصيد" : "تاريخ الدفع / التحويل"}
            type="date"
            dir="ltr"
            max={todayCairo()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        )}
        {(usesMethod || kind === "account_transfer") && (
          <TextField
            label={needsRef ? "رقم التحويل / المرجع (إلزامي)" : "رقم التحويل / الإيصال"}
            dir="ltr"
            value={transferRef}
            onChange={(e) => setTransferRef(e.target.value)}
            maxLength={120}
            required={needsRef}
          />
        )}
        {usesMethod && (
          <TextField
            label={
              kind === "receipt" || kind === "direct_payment"
                ? "اسم الدافع"
                : kind === "supplier_refund"
                  ? "اسم المسلِّم"
                  : "اسم المستلم"
            }
            value={counterparty}
            onChange={(e) => setCounterparty(e.target.value)}
            maxLength={200}
          />
        )}
      </div>

      {usesPlan && party && currency && (
        <AllocationEditor
          side={partyKind === "customer" ? "customer" : "supplier"}
          party={party.id}
          currency={currency}
          amount={amountN}
          plan={plan}
          onPlan={setPlan}
        />
      )}

      {kind === "direct_payment" && party && supplier && (
        <Field
          label="الحجز"
          hint="يظهر فقط الحجز الذي عليه مستحق للعميل ومستحق لهذا المورد بنفس العملة"
        >
          {directItems.isLoading ? (
            <Loading label="جارٍ التحميل" />
          ) : (
            <div className="space-y-1">
              {(directItems.data ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">
                  لا يوجد حجز مطابق. تأكد من تسجيل تكلفة البند وإرسال الحجز.
                </p>
              )}
              {(directItems.data ?? []).map((it) => {
                const max = itemMax("direct", it);
                return (
                  <label
                    key={it.reservation_id}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm",
                      directRes === it.reservation_id && "border-primary bg-primary/5",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="direct-res"
                        checked={directRes === it.reservation_id}
                        onChange={() => {
                          setDirectRes(it.reservation_id);
                          if (!amount && max) setAmount(max.toFixed(2));
                        }}
                        disabled={max === null}
                      />
                      <span dir="ltr" className="font-medium">
                        {it.ref}
                      </span>
                      <span className="text-muted-foreground">{it.lead_guest}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {max === null ? "التكلفة غير مسجلة" : `حتى ${formatMoney(max, currency)}`}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </Field>
      )}

      <TextAreaField
        label="ملاحظات"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={2000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

// ------------------------------------------------------------------ document detail
export function DocumentSheet({ id, onClose }: { id: string; onClose: () => void }) {
  return (
    <Sheet
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetTitle className="sr-only">تفاصيل المستند المالي</SheetTitle>
        <DocumentDetailBody id={id} />
      </SheetContent>
    </Sheet>
  );
}

function DocumentDetailBody({ id }: { id: string }) {
  const { allows } = useAuth();
  const refresh = useFinanceRefresh();
  const q = useQuery(documentQuery(id));
  const [dialog, setDialog] = useState<
    null | "allocate" | "post" | "cancel" | "reverse" | { release: string }
  >(null);
  const [reverseKey] = useState(newKey);
  if (q.isLoading) return <Loading label="جارٍ التحميل" />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  if (!d) return null;

  const canAllocate =
    d.status === "posted" &&
    (d.unallocated ?? 0) > 0 &&
    ((d.kind === "receipt" && allows("receipts.create")) ||
      (d.kind === "supplier_payment" &&
        allows("supplier_payments.create") &&
        allows("supplier_costs.view")));
  const canRelease = (side: string) =>
    side === "customer"
      ? allows("receipts.create")
      : side === "supplier"
        ? allows("supplier_payments.create")
        : false;
  const canReverse =
    d.status === "posted" && d.kind !== "reversal" && allows("transactions.approve");
  const isDraft = d.status === "draft";

  const amountText = formatMoney(d.amount, d.currency);
  return (
    <div className="space-y-5 p-1">
      <header className="space-y-1 pe-8">
        <div className="flex flex-wrap items-center gap-2">
          <h2 dir="ltr" className="text-lg font-semibold">
            {d.ref}
          </h2>
          <Badge
            status={DOC_STATUS_TONE[d.status] ?? "draft"}
            label={label(DOC_STATUS, d.status)}
          />
        </div>
        <p className="text-sm text-muted-foreground">
          {label(DOC_KINDS, d.kind)} —{" "}
          <span className="tabular font-medium text-foreground">{amountText}</span>
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {canAllocate && (
          <Button size="sm" variant="outline" onClick={() => setDialog("allocate")}>
            <Link2 className="size-4" />
            تخصيص على حجز
          </Button>
        )}
        {isDraft && allows("supplier_payments.create") && (
          <Button size="sm" onClick={() => setDialog("post")}>
            <Send className="size-4" />
            صرف الطلب
          </Button>
        )}
        {isDraft && (allows("supplier_payments.create") || allows("payment_requests.create")) && (
          <Button size="sm" variant="outline" onClick={() => setDialog("cancel")}>
            <Ban className="size-4" />
            إلغاء الطلب
          </Button>
        )}
        {canReverse && (
          <Button
            size="sm"
            variant="outline"
            className="text-bad"
            onClick={() => setDialog("reverse")}
          >
            <Undo2 className="size-4" />
            عكس المستند
          </Button>
        )}
      </div>

      <Dl
        items={[
          [
            "الطرف",
            d.party_name ? (
              <PartyLink id={d.party_id}>{`${d.party_code ?? ""} — ${d.party_name}`}</PartyLink>
            ) : (
              "—"
            ),
          ],
          ...(d.supplier_name
            ? ([
                [
                  "الفندق/المورد المستلم",
                  <SupplierLink id={d.supplier_party_id} name={d.supplier_name} />,
                ],
              ] as [string, ReactNode][])
            : []),
          [
            "الخزينة/الحساب",
            d.account_name ?? (d.kind === "direct_payment" ? "لا يدخل خزينة الشركة" : "—"),
          ],
          ...(d.to_account_name
            ? ([["إلى حساب", d.to_account_name]] as [string, ReactNode][])
            : []),
          ["طريقة الدفع", d.method_name ?? "—"],
          ["التاريخ", dateAr(d.doc_date)],
          ["رقم التحويل / المرجع", d.transfer_ref ? <span dir="ltr">{d.transfer_ref}</span> : "—"],
          ["الدافع / المستلم", d.counterparty_name || "—"],
          ["سجّله", `${d.created_by_name ?? "—"} — ${dateTimeAr(d.created_at)}`],
          ...(d.posted_at
            ? ([["رحّله", `${d.posted_by_name ?? "—"} — ${dateTimeAr(d.posted_at)}`]] as [
                string,
                ReactNode,
              ][])
            : []),
          ...(d.reversal_of_ref
            ? ([["عكس للمستند", <span dir="ltr">{d.reversal_of_ref}</span>]] as [
                string,
                ReactNode,
              ][])
            : []),
          ...(d.reversed_by
            ? ([
                [
                  "عُكس بالمستند",
                  <span>
                    <span dir="ltr">{d.reversed_by.ref}</span> — {d.reversed_by.reason}
                  </span>,
                ],
              ] as [string, ReactNode][])
            : []),
          ...(d.reason && d.kind !== "reversal"
            ? ([["السبب", d.reason]] as [string, ReactNode][])
            : []),
          ...(d.notes ? ([["ملاحظات", d.notes]] as [string, ReactNode][]) : []),
        ]}
      />

      {(d.kind === "receipt" || d.kind === "supplier_payment" || d.kind === "direct_payment") &&
        d.status !== "draft" && (
          <div className="grid grid-cols-3 gap-2 text-sm">
            <Figure label="مبلغ السند" value={amountText} />
            <Figure label="المخصص" value={formatMoney(d.allocated, d.currency)} />
            <Figure
              label="غير مخصص"
              value={d.unallocated === null ? "—" : formatMoney(d.unallocated, d.currency)}
            />
          </div>
        )}

      {d.planned && d.planned.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">التخصيص المطلوب عند الصرف</h3>
          <ul className="space-y-1 text-sm">
            {d.planned.map((p) => (
              <li
                key={p.reservation_id}
                className="flex justify-between rounded-md border px-3 py-2"
              >
                <span>
                  <span dir="ltr">{p.reservation_ref}</span> {p.lead_guest && `— ${p.lead_guest}`}
                </span>
                <span className="tabular">{formatMoney(p.amount, d.currency)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.allocations.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">التخصيصات</h3>
          <ul className="space-y-1 text-sm">
            {d.allocations.map((a) => (
              <li
                key={a.id}
                className={cn(
                  "rounded-md border px-3 py-2",
                  a.status === "released" && "opacity-60",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <Link
                      to="/reservation"
                      search={{ id: a.reservation_id }}
                      dir="ltr"
                      className="font-medium text-primary hover:underline"
                    >
                      {a.reservation_ref}
                    </Link>{" "}
                    {a.lead_guest && (
                      <span className="text-muted-foreground">— {a.lead_guest}</span>
                    )}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tabular">{formatMoney(a.amount, d.currency)}</span>
                    {a.status === "active" && d.status === "posted" && canRelease(a.side) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`إلغاء التخصيص على ${a.reservation_ref}`}
                        onClick={() => setDialog({ release: a.id })}
                      >
                        <Unlink className="size-4" />
                      </Button>
                    )}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {label(ALLOCATION_SIDE, a.side)} — {dateTimeAr(a.created_at)}
                  {a.status === "released" ? ` — أُلغي: ${a.release_reason}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.movements.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">الحركة على الخزائن والحسابات</h3>
          <ul className="space-y-1 text-sm">
            {d.movements.map((m, i) => (
              <li key={i} className="flex justify-between rounded-md border px-3 py-2">
                <span>{m.account}</span>
                <span
                  className={cn("tabular font-medium", m.direction > 0 ? "text-good" : "text-bad")}
                >
                  {m.direction > 0 ? "+" : "−"} {formatMoney(m.amount, d.currency)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {dialog === "allocate" && <AllocateDialog doc={d} onClose={() => setDialog(null)} />}
      {dialog === "post" && (
        <PostDraftDialog id={d.id} currency={d.currency} onClose={() => setDialog(null)} />
      )}
      {dialog === "cancel" && (
        <ActionDialog
          title="إلغاء طلب الصرف"
          submitLabel="إلغاء الطلب"
          destructive
          needReason
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await cancelDraft(d.id, reason);
            toast.success("تم إلغاء الطلب");
            refresh();
          }}
        />
      )}
      {dialog === "reverse" && (
        <ActionDialog
          title={`عكس ${d.ref}`}
          description="يُنشأ قيد عكسي بتاريخ اليوم يرجع حركة الخزينة ويلغي التخصيصات. المستند الأصلي يبقى كما هو في السجل."
          submitLabel="عكس المستند"
          destructive
          needReason
          reasonLabel="سبب العكس"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            const r = await reverseDocument(reverseKey, d.id, reason);
            toast.success(`تم العكس بالمستند ${r.ref}`);
            refresh();
          }}
        />
      )}
      {dialog !== null && typeof dialog === "object" && (
        <ActionDialog
          title="إلغاء التخصيص"
          description="المبلغ يرجع رصيدًا غير مخصص ويمكن تخصيصه على حجز آخر أو رده."
          submitLabel="إلغاء التخصيص"
          needReason
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await releaseAllocation(dialog.release, reason);
            toast.success("تم إلغاء التخصيص");
            refresh();
          }}
        />
      )}
    </div>
  );
}

function Figure({ label: l, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-md border p-2">
      <div className="text-xs text-muted-foreground">{l}</div>
      <div className="tabular font-medium">{value}</div>
    </div>
  );
}

export function AllocateDialog({
  doc,
  onClose,
}: {
  doc: {
    id: string;
    kind: string;
    party_id: string | null;
    currency: string;
    unallocated: number | null;
  };
  onClose: () => void;
}) {
  const refresh = useFinanceRefresh();
  const side = doc.kind === "receipt" ? "customer" : "supplier";
  const items = useQuery(openItemsQuery(side, doc.party_id ?? "", doc.currency));
  const [res, setRes] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const rows = items.data ?? [];
  const selected = rows.find((r) => r.reservation_id === res);
  const save = useMutation({
    mutationFn: async () => {
      const n = parseAmount(amount);
      if (!res) throw new Error("اختر الحجز");
      if (n === null) throw new Error("أدخل مبلغًا موجبًا برقمين عشريين على الأكثر");
      await allocate(doc.id, res, n, note.trim());
    },
    onSuccess: () => {
      toast.success("تم التخصيص");
      refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التخصيص"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="تخصيص على حجز"
      description={`غير المخصص في السند: ${formatMoney(doc.unallocated ?? 0, doc.currency)}`}
      submitLabel="تخصيص"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <SelectField
        label="الحجز"
        value={res}
        onChange={(e) => {
          setRes(e.target.value);
          const it = rows.find((r) => r.reservation_id === e.target.value);
          const max = it ? itemMax(side, it) : null;
          if (max !== null && doc.unallocated !== null)
            setAmount(Math.min(max, doc.unallocated).toFixed(2));
        }}
        required
        hint={
          items.data && rows.length === 0 ? "لا توجد حجوزات عليها مستحقات بهذه العملة." : undefined
        }
      >
        <option value="">— اختر —</option>
        {rows.map((r) => {
          const max = itemMax(side, r);
          return (
            <option key={r.reservation_id} value={r.reservation_id} disabled={max === null}>
              {r.ref} — {r.lead_guest || "—"} —{" "}
              {max === null ? "التكلفة غير مسجلة" : `متبقي ${formatMoney(max, doc.currency)}`}
            </option>
          );
        })}
      </SelectField>
      <NumberField
        label={`المبلغ (${doc.currency})`}
        value={amount}
        onChange={setAmount}
        {...(selected
          ? {
              hint: `المتبقي على الحجز: ${formatMoney(itemMax(side, selected) ?? 0, doc.currency)}`,
            }
          : {})}
      />
      <TextField
        label="ملاحظة"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

export function PostDraftDialog({
  id,
  currency,
  onClose,
}: {
  id: string;
  currency: string;
  onClose: () => void;
}) {
  const refresh = useFinanceRefresh();
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState({ id: "", kind: "" });
  const [date, setDate] = useState(todayCairo());
  const [transferRef, setTransferRef] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [error, setError] = useState("");
  const needsRef = REFERENCE_METHOD_KINDS.includes(method.kind);
  const save = useMutation({
    mutationFn: async () => {
      if (!account) throw new Error("اختر الخزينة/الحساب");
      if (!method.id) throw new Error("اختر طريقة الدفع");
      if (needsRef && !transferRef.trim()) throw new Error("أدخل رقم التحويل / المرجع");
      return postSupplierPayment({
        doc: id,
        account,
        method: method.id,
        date,
        transferRef: transferRef.trim(),
        counterparty: counterparty.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(`تم صرف ${r.ref}`);
      refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الصرف"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="صرف طلب الدفع"
      description="تخرج الفلوس من الخزينة/الحساب ويُطبق التخصيص المطلوب على الحجوزات في نفس العملية."
      submitLabel="صرف"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <AccountSelect
          label="من خزينة/حساب"
          value={account}
          currency={currency}
          partnerLoan
          onChange={(a) => setAccount(a)}
        />
        <MethodSelect value={method.id} onChange={(mid, k) => setMethod({ id: mid, kind: k })} />
        <TextField
          label="تاريخ الدفع"
          type="date"
          dir="ltr"
          max={todayCairo()}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <TextField
          label={needsRef ? "رقم التحويل (إلزامي)" : "رقم التحويل / الإيصال"}
          dir="ltr"
          value={transferRef}
          onChange={(e) => setTransferRef(e.target.value)}
          maxLength={120}
        />
        <TextField
          label="اسم المستلم"
          value={counterparty}
          onChange={(e) => setCounterparty(e.target.value)}
          maxLength={200}
        />
      </div>
      <FormError message={error} />
    </FormDialog>
  );
}
