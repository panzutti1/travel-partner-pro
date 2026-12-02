import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Pencil, Plus, RotateCcw, UserCog } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { ActionDialog } from "@/features/operations/components";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  ErrorBox,
  Loading,
  PageHeader,
  SelectField,
  TextField,
} from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { setCustodian, staffQuery } from "@/features/payments/api";
import { custodiansQuery } from "@/features/my-cash/api";
import { accountSummaryQuery, finKeys, openingBalance } from "@/features/finance/api";
import { newKey, todayCairo } from "@/features/finance/model";
import { readOpening } from "@/features/master-data/opening";
import {
  cashAccountsQuery,
  currenciesQuery,
  saveCashAccount,
  type CashAccount,
} from "@/features/master-data/api";
import {
  CASH_ACCOUNT_KINDS,
  isKey,
  label,
  type CashAccountKind,
} from "@/features/master-data/model";
import { cashAccountSchema, firstIssue } from "@/features/master-data/validation";
import { ActiveBadge, FormError, NoAccess, TextAreaField } from "@/features/master-data/components";

export const Route = createFileRoute("/_authenticated/cash-accounts")({
  head: () => ({
    meta: [
      { title: "الخزن والحسابات — Valley X" },
      { name: "description", content: "الخزن النقدية والحسابات البنكية والمحافظ وماكينات الفيزا." },
      { property: "og:title", content: "الخزن والحسابات — Valley X" },
      {
        property: "og:description",
        content: "الخزن النقدية والحسابات البنكية والمحافظ وماكينات الفيزا.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CashAccounts,
});

function CashAccounts() {
  const { allows } = useAuth();
  const canView = allows("cash_accounts.view");
  const canManage = allows("cash_accounts.manage");
  // «إلغاء الخزينة» is the general manager's only (owner 2026-11-30)
  const isGm = allows("transfer_requests.approve");
  const list = useQuery({ ...cashAccountsQuery, enabled: canView });
  const [editing, setEditing] = useState<{ row?: CashAccount } | null>(null);
  const [closing, setClosing] = useState<CashAccount | null>(null);
  const [reopening, setReopening] = useState<CashAccount | null>(null);
  // «مسؤول الخزنة / الحساب» (owner 2026-12-02): the general manager names one employee per account, any time
  const [naming, setNaming] = useState<CashAccount | null>(null);
  const staff = useQuery({ ...staffQuery, enabled: isGm });
  const keepers = useQuery({ ...custodiansQuery, enabled: canView });
  const staffName = (id: string | null) =>
    id ? ((keepers.data ?? []).find((c) => c.custodian_id === id)?.custodian_name ?? "موظف") : null;
  // cancelled accounts are hidden (owner 2026-11-30: «مش عايزها تظهر»); the GM can still show them to bring one back
  const [showClosed, setShowClosed] = useState(false);
  const closedCount = (list.data ?? []).filter((a) => !a.is_active).length;
  const rows = (list.data ?? []).filter((a) => a.is_active || showClosed);
  const qc = useQueryClient();
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: cashAccountsQuery.queryKey });
    await qc.invalidateQueries({ queryKey: finKeys.all });
    await qc.invalidateQueries({ queryKey: ["my-cash"] });
  };
  if (!canView) return <NoAccess what="الخزن والحسابات" />;
  return (
    <>
      <PageHeader
        title="الخزن والحسابات"
        description="كل خزينة أو حساب بنكي أو محفظة له كود وعملة. الأرصدة الافتتاحية والحركات تُسجل في المرحلة المالية، ولا يُعدل الرصيد يدويًا."
        actions={
          canManage && (
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              إضافة حساب
            </Button>
          )
        }
      />
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          {closedCount > 0 && (
            <button
              type="button"
              className="mb-2 text-xs text-muted-foreground underline"
              onClick={() => setShowClosed((v) => !v)}
            >
              {showClosed ? "اخفي الملغية" : `اعرض الملغية (${closedCount})`}
            </button>
          )}
          <DataTable
            rows={rows}
            search={(a) => `${a.code} ${a.name} ${a.bank_name}`}
            empty={
              <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
                لم تتم إضافة خزن أو حسابات بعد. أضف مثلًا: الخزينة الرئيسية، Cash-B، CIB-924،
                MISR-1841، فودافون كاش، إنستاباي، ماكينة الفيزا.
              </p>
            }
            columns={[
              {
                key: "code",
                header: "الكود",
                cell: (a) => <span dir="ltr">{a.code}</span>,
                sortValue: (a) => a.code,
              },
              { key: "name", header: "الاسم", cell: (a) => a.name, sortValue: (a) => a.name },
              {
                key: "kind",
                header: "النوع",
                cell: (a) => label(CASH_ACCOUNT_KINDS, a.kind),
                sortValue: (a) => a.kind,
              },
              { key: "currency", header: "العملة", cell: (a) => a.currency },
              {
                key: "bank",
                header: "البنك / الرقم",
                cell: (a) =>
                  a.bank_name || a.account_number ? (
                    <span>
                      {a.bank_name}
                      {a.account_number && (
                        <span dir="ltr" className="ms-1 text-muted-foreground">
                          {maskAccount(a.account_number)}
                        </span>
                      )}
                    </span>
                  ) : (
                    "—"
                  ),
              },
              {
                key: "custodian",
                header: "المسؤول",
                cell: (a) =>
                  a.code.startsWith("NET-") ? (
                    "—"
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <span className={a.custodian_id ? "" : "text-muted-foreground"}>
                        {staffName(a.custodian_id) ?? "مفيش"}
                      </span>
                      {isGm && a.is_active && (
                        <Button variant="ghost" size="sm" onClick={() => setNaming(a)}>
                          <UserCog className="size-4" /> {a.custodian_id ? "غيّر" : "عيّن"}
                        </Button>
                      )}
                    </span>
                  ),
              },
              {
                key: "active",
                header: "الحالة",
                cell: (a) => {
                  const why = (a as CashAccount & { close_reason?: string }).close_reason;
                  return a.is_active ? (
                    <ActiveBadge active />
                  ) : (
                    <span className="inline-flex flex-col gap-0.5">
                      <span className="w-fit rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-700 dark:text-red-300">
                        ملغية
                      </span>
                      {why && <span className="text-xs text-muted-foreground">{why}</span>}
                    </span>
                  );
                },
              },
              {
                key: "actions",
                header: "",
                cell: (a) => (
                  <span className="flex items-center gap-1">
                    {canManage && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`تعديل: ${a.name}`}
                        onClick={() => setEditing({ row: a })}
                      >
                        <Pencil className="size-4" />
                      </Button>
                    )}
                    {isGm && !a.code.startsWith("NET-") && a.is_active && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-600 hover:text-red-700"
                        onClick={() => setClosing(a)}
                      >
                        <Ban className="size-4" /> إلغاء الخزينة
                      </Button>
                    )}
                    {isGm && !a.is_active && (
                      <Button variant="ghost" size="sm" onClick={() => setReopening(a)}>
                        <RotateCcw className="size-4" /> رجّعها
                      </Button>
                    )}
                  </span>
                ),
              },
            ]}
          />
        </>
      )}
      {editing && <CashAccountDialog row={editing.row} onClose={() => setEditing(null)} />}
      {naming && (
        <CustodianDialog
          row={naming}
          staff={staff.data ?? []}
          current={naming.custodian_id ? { id: naming.custodian_id, full_name: staffName(naming.custodian_id) ?? "" } : null}
          onDone={refresh}
          onClose={() => setNaming(null)}
        />
      )}
      {closing && (
        <CloseAccountDialog row={closing} onDone={refresh} onClose={() => setClosing(null)} />
      )}
      {reopening && (
        <ActionDialog
          title={`ترجّع «${reopening.name}» تشتغل تاني؟`}
          description="هترجع تظهر في التحصيل والصرف الجديد."
          submitLabel="رجّعها"
          needReason={false}
          onSubmit={async () => {
            const { error } = await supabase.rpc(
              "cash_account_reopen" as never,
              { _id: reopening.id } as never,
            );
            if (error) throw new Error(dbErrorMessage(error, "تعذر الرجوع"));
            toast.success("الخزينة رجعت تشتغل");
            await refresh();
          }}
          onClose={() => setReopening(null)}
        />
      )}
    </>
  );
}

/** «إلغاء الخزينة» — the general manager only; refused while money or anything open still sits on it. */
function CloseAccountDialog({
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
function CustodianDialog({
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

function maskAccount(n: string) {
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

function CashAccountDialog({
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
