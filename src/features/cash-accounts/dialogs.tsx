// «الخزن والحسابات»: the account dialogs (add / edit with the opening balance, the GM's custodian and cancel), moved
// out of the route unchanged when the page got its new look (owner 2026-12-05).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { ActionDialog } from "@/features/operations/components";
import { SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { setCustodian } from "@/features/payments/api";
import { accountSummaryQuery, finKeys, openingBalance } from "@/features/finance/api";
import { newKey, todayCairo } from "@/features/finance/model";
import { readOpening } from "@/features/master-data/opening";
import {
  cashAccountsQuery,
  currenciesQuery,
  saveCashAccount,
  type CashAccount,
} from "@/features/master-data/api";
import { CASH_ACCOUNT_KINDS, isKey, type CashAccountKind } from "@/features/master-data/model";
import { cashAccountSchema, firstIssue } from "@/features/master-data/validation";
import { FormError, TextAreaField } from "@/features/master-data/components";

/** «إلغاء الخزينة» — the general manager only; refused while money or anything open still sits on it. */
export function CloseAccountDialog({
  row,
  onDone,
  onClose,
}: {
  row: CashAccount;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const check = useQuery({
    queryKey: ["cash-account-close-check", row.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "cash_account_close_check" as never,
        { _id: row.id } as never,
      );
      if (error) throw new Error(dbErrorMessage(error, "تعذر التحقق"));
      return ((data as string[] | null) ?? []) as string[];
    },
  });
  const blockers = check.data ?? [];
  return (
    <ActionDialog
      title={`إلغاء «${row.name}»`}
      description="الخزينة مش هتتمسح: هتتوقف ومش هتظهر في التحصيل والصرف الجديد، وكل حركاتها القديمة تفضل في الكشوف والتقارير. تقدر ترجّعها بعدين."
      submitLabel="إلغاء الخزينة"
      destructive
      needReason
      reasonLabel="سبب الإلغاء"
      submitDisabled={!check.data || blockers.length > 0}
      extra={
        check.isLoading ? (
          <p className="text-sm text-muted-foreground">بنشوف لو فيه حاجة لسه عليها…</p>
        ) : blockers.length > 0 ? (
          <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm">
            <p className="mb-1 font-semibold text-red-700 dark:text-red-300">
              مش هينفع تتلغي دلوقتي:
            </p>
            <ul className="list-inside list-disc space-y-0.5">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ) : null
      }
      onSubmit={async (reason) => {
        const { error } = await supabase.rpc(
          "cash_account_close" as never,
          { _id: row.id, _reason: reason } as never,
        );
        if (error) throw new Error(dbErrorMessage(error, "تعذر الإلغاء"));
        toast.success("الخزينة اتلغت");
        await onDone();
      }}
      onClose={onClose}
    />
  );
}

/** «مسؤول الخزنة / الحساب» — the general manager only (owner 2026-12-02). */
export function CustodianDialog({
  row,
  staff,
  current,
  onDone,
  onClose,
}: {
  row: CashAccount;
  staff: { id: string; full_name: string }[];
  current: { id: string; full_name: string } | null;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const [user, setUser] = useState(row.custodian_id ?? "");
  return (
    <ActionDialog
      title={`مسؤول «${row.name}»`}
      description="الموظف ده هيشوف الحساب ده بس (رصيده وحركاته والفلوس اللي داخلة عليه) في صفحة «خزنتي»، ويأكد التحويلات والنقدية اللي بتدخله. مش هيقدر يلغي أو يعدّل حاجة. التأكيد على الحساب ده هيبقى له وللمدير العام بس."
      submitLabel="احفظ"
      needReason={false}
      extra={
        <SelectField label="المسؤول" value={user} onChange={(e) => setUser(e.target.value)}>
          <option value="">— مفيش (الحسابات بتأكد زي الأول) —</option>
          {current && !staff.some((u) => u.id === current.id) && (
            <option value={current.id}>{current.full_name} (موقوف)</option>
          )}
          {staff.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </SelectField>
      }
      onSubmit={async () => {
        await setCustodian(row.id, user || null);
        toast.success(user ? "اتعيّن المسؤول" : "اتشال المسؤول");
        await onDone();
      }}
      onClose={onClose}
    />
  );
}

export function maskAccount(n: string) {
  return n.length <= 4 ? n : `•••• ${n.slice(-4)}`;
}

type Form = {
  code: string;
  name: string;
  kind: CashAccountKind;
  currency: string;
  bank_name: string;
  account_number: string;
  iban: string;
  holder_name: string;
  notes: string;
  is_active: boolean;
};

export function CashAccountDialog({
  row,
  onClose,
}: {
  row: CashAccount | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const currencies = useQuery(currenciesQuery);
  const [f, setF] = useState<Form>({
    code: row?.code ?? "",
    name: row?.name ?? "",
    kind: row && isKey(CASH_ACCOUNT_KINDS, row.kind) ? row.kind : "cashbox",
    currency: row?.currency ?? "EGP",
    bank_name: row?.bank_name ?? "",
    account_number: row?.account_number ?? "",
    iban: row?.iban ?? "",
    holder_name: row?.holder_name ?? "",
    notes: row?.notes ?? "",
    is_active: row?.is_active ?? true,
  });
  const [error, setError] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  // الرصيد الافتتاحي (owner 2026-11-28): a new account, or one with no movement yet; recorded once, never edited
  const summary = useQuery({ ...accountSummaryQuery, enabled: Boolean(row) });
  const canOpen = !row || summary.data?.find((a) => a.id === row.id)?.movements === 0;
  const [opening, setOpening] = useState("");
  const [openingDate, setOpeningDate] = useState(todayCairo());
  const [openKey] = useState(newKey);
  const save = useMutation({
    mutationFn: async () => {
      const parsed = cashAccountSchema.safeParse(f);
      if (!parsed.success) throw new Error(firstIssue(parsed.error));
      const amount = canOpen ? readOpening(opening) : 0;
      if (Number.isNaN(amount)) throw new Error("الرصيد الافتتاحي لازم يكون رقم أكبر من صفر");
      if (amount > 0 && !openingDate) throw new Error("اكتب تاريخ الرصيد الافتتاحي");
      const id = await saveCashAccount(parsed.data, row?.id);
      if (amount > 0) {
        try {
          await openingBalance({
            key: openKey,
            account: id,
            amount,
            date: openingDate,
            notes: "رصيد افتتاحي",
          });
        } catch (e) {
          void qc.invalidateQueries({ queryKey: cashAccountsQuery.queryKey });
          throw new Error(
            `الحساب اتحفظ، لكن الرصيد الافتتاحي ماتسجلش: ${e instanceof Error ? e.message : ""} — افتح الحساب وجرّب تاني`,
          );
        }
      }
    },
    onSuccess: () => {
      toast.success("تم الحفظ");
      void qc.invalidateQueries({ queryKey: cashAccountsQuery.queryKey });
      void qc.invalidateQueries({ queryKey: finKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const banking = f.kind === "bank" || f.kind === "card_terminal";
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={row ? `تعديل ${row.code}` : "إضافة خزينة أو حساب"}
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="الكود"
          dir="ltr"
          value={f.code}
          onChange={(e) => set("code", e.target.value)}
          required
          maxLength={20}
          hint="مثل CIB-924 أو Cash-B"
        />
        <TextField
          label="الاسم"
          value={f.name}
          onChange={(e) => set("name", e.target.value)}
          required
          maxLength={120}
        />
        <SelectField
          label="النوع"
          value={f.kind}
          onChange={(e) => {
            if (isKey(CASH_ACCOUNT_KINDS, e.target.value)) set("kind", e.target.value);
          }}
        >
          {Object.entries(CASH_ACCOUNT_KINDS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={f.currency}
          onChange={(e) => set("currency", e.target.value)}
          disabled={Boolean(row)}
          hint={row ? "عملة الحساب لا تتغير بعد الإنشاء." : undefined}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active || c.code === f.currency)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name_ar}
              </option>
            ))}
        </SelectField>
        {banking && (
          <>
            <TextField
              label="البنك"
              value={f.bank_name}
              onChange={(e) => set("bank_name", e.target.value)}
              maxLength={120}
            />
            <TextField
              label="رقم الحساب"
              dir="ltr"
              value={f.account_number}
              onChange={(e) => set("account_number", e.target.value)}
              maxLength={40}
            />
            <TextField
              label="IBAN"
              dir="ltr"
              value={f.iban}
              onChange={(e) => set("iban", e.target.value)}
              maxLength={40}
            />
          </>
        )}
        {f.kind === "wallet" && (
          <TextField
            label="رقم المحفظة"
            dir="ltr"
            value={f.account_number}
            onChange={(e) => set("account_number", e.target.value)}
            maxLength={40}
          />
        )}
        <TextField
          label="اسم صاحب الحساب / المسؤول"
          value={f.holder_name}
          onChange={(e) => set("holder_name", e.target.value)}
          maxLength={120}
        />
      </div>
      {canOpen && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={`الرصيد الافتتاحي (${f.currency})`}
            dir="ltr"
            inputMode="decimal"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
            hint="اختياري — الفلوس اللي في الخزنة / الحساب وإنت بتبدأ عليه في السيستم. بيتسجل مرة واحدة ومابيتعدلش (الغلط يتعكس بسبب)."
          />
          <TextField
            label="بتاريخ"
            type="date"
            dir="ltr"
            value={openingDate}
            onChange={(e) => setOpeningDate(e.target.value)}
          />
        </div>
      )}
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => set("notes", e.target.value)}
        maxLength={1000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
