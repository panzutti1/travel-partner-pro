import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BadgeCheck,
  Banknote,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  Landmark,
  Plus,
  Search,
  Undo2,
  User,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import {
  FormError,
  NoAccess,
  TextAreaField,
  useDebounced,
} from "@/features/master-data/components";
import {
  ActionDialog,
  CustomerPicker,
  type PickedCustomer,
} from "@/features/operations/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { currenciesListQuery } from "@/features/finance/api";
import { newKey, parseAmount, todayCairo } from "@/features/finance/model";
import { customerAccountsQuery, methodsQuery } from "@/features/hotel-bookings/api";
import {
  RECEIPT_ACCEPT,
  cancelRequest,
  createRequest,
  decideRequest,
  depositBookingsQuery,
  depositPreviewQuery,
  executeRequest,
  receiptUrl,
  recordRefund,
  requestsQuery,
  sourcesQuery,
  trKeys,
  uploadReceipt,
  type Category,
  type DepositBooking,
  type Purpose,
  type RequestScope,
  type SourceAccount,
  type TransferRequest,
} from "@/features/transfer-requests/api";
import {
  CATEGORIES,
  DEPARTMENTS,
  PURPOSES,
  PURPOSE_ORDER,
  SCOPES,
  STATUS,
  categoryLabel,
  purposeLabel,
} from "@/features/transfer-requests/model";

/** `pay` = a booking ref from «مستحقات الدفع»: opens a new supplier-deposit request for it. */
type SearchParams = { tab?: RequestScope; pay?: string; amount?: number };
const ALL_SCOPES: RequestScope[] = ["mine", "approval", "urgent", "refunds", "all"];

export const Route = createFileRoute("/_authenticated/transfer-requests")({
  validateSearch: (s: Record<string, unknown>): SearchParams => ({
    ...(typeof s["tab"] === "string" && (ALL_SCOPES as string[]).includes(s["tab"])
      ? { tab: s["tab"] as RequestScope }
      : {}),
    ...(typeof s["pay"] === "string" && /^[\w-]{1,40}$/.test(s["pay"]) ? { pay: s["pay"] } : {}),
    // the instalment due now (from «مستحقات الدفع»)
    ...(Number(s["amount"]) > 0 ? { amount: Math.round(Number(s["amount"]) * 100) / 100 } : {}),
  }),
  head: () => ({
    meta: [
      { title: "طلبات التحويل — Valley X" },
      {
        name: "description",
        content: "طلبات تحويل وصرف: موافقة المدير العام ثم تنفيذ الحسابات.",
      },
    ],
  }),
  component: TransferRequestsPage,
});

const TONE: Record<string, string> = {
  good: "bg-good/12 text-good",
  warn: "bg-warn/15 text-[oklch(0.45_0.11_65)]",
  bad: "bg-bad/10 text-bad",
  info: "bg-primary/10 text-primary",
  muted: "bg-muted text-muted-foreground",
};

function TransferRequestsPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const canApprove = allows("transfer_requests.approve");
  const canExecute = allows("transfer_requests.execute");
  const canSee = allows("workspace.view") || canApprove || canExecute;
  const scopes: RequestScope[] = [
    "mine",
    ...(canApprove ? (["approval"] as const) : []),
    ...(canExecute ? (["urgent", "refunds"] as const) : []),
    ...(canApprove || canExecute ? (["all"] as const) : []),
  ];
  const scope: RequestScope =
    params.tab && scopes.includes(params.tab)
      ? params.tab
      : canApprove
        ? "approval"
        : canExecute
          ? "urgent"
          : "mine";
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const list = useQuery({ ...requestsQuery(scope, q), enabled: canSee });
  const approvals = useQuery({ ...requestsQuery("approval", ""), enabled: canApprove });
  const urgent = useQuery({ ...requestsQuery("urgent", ""), enabled: canExecute });
  const refunds = useQuery({ ...requestsQuery("refunds", ""), enabled: canExecute });
  const [creating, setCreating] = useState(false);
  if (!canSee) return <NoAccess what="طلبات التحويل" />;
  const counts: Partial<Record<RequestScope, number>> = {
    approval: approvals.data?.length ?? 0,
    urgent: urgent.data?.length ?? 0,
    refunds: refunds.data?.length ?? 0,
  };

  return (
    <>
      <PageHeader
        title="طلبات التحويل"
        description="أي موظف يطلب تحويل أو صرف (سحب من رصيد عميل، جدية حجز لفندق/مورد، أو سبب آخر). المدير العام وحده يوافق، وبعد الموافقة يظهر الطلب للحسابات في «طلب تحويل عاجل» لتنفيذه."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> طلب تحويل جديد
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav
          className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
          aria-label="أقسام طلبات التحويل"
        >
          {scopes.map((s) => {
            const active = s === scope;
            const count = counts[s] ?? 0;
            return (
              <button
                key={s}
                type="button"
                onClick={() => void navigate({ search: { tab: s } })}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {SCOPES[s]}
                {count > 0 && (
                  <span
                    className={cn(
                      "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                      active ? "bg-primary-foreground/20" : "bg-bad/15 text-bad",
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="بحث في الطلبات"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم الطلب، المستفيد، العميل، الحجز أو مقدم الطلب"
            className="h-10 pe-9"
          />
        </label>
      </div>

      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل الطلبات" />
      ) : list.data.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          {scope === "approval"
            ? "لا توجد طلبات تنتظر موافقتك."
            : scope === "urgent"
              ? "لا توجد تحويلات عاجلة."
              : scope === "refunds"
                ? "لا توجد مبالغ مستحقة على الموردين."
                : "لا توجد طلبات."}
        </p>
      ) : (
        <ul className="grid gap-3 xl:grid-cols-2">
          {list.data.map((t) => (
            <li key={t.id}>
              <RequestCard t={t} canApprove={canApprove} canExecute={canExecute} />
            </li>
          ))}
        </ul>
      )}

      {(creating || params.pay) && (
        <NewRequestDialog
          payFor={params.pay}
          payAmount={params.amount}
          onClose={() => {
            setCreating(false);
            if (params.pay) void navigate({ search: params.tab ? { tab: params.tab } : {} });
          }}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------------ card
function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="text-muted-foreground">{icon}</span>
      {children}
    </p>
  );
}

function RequestCard({
  t,
  canApprove,
  canExecute,
}: {
  t: TransferRequest;
  canApprove: boolean;
  canExecute: boolean;
}) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<
    "approve" | "reject" | "cancel" | "execute" | "refund" | null
  >(null);
  const done = () => void qc.invalidateQueries({ queryKey: trKeys.all });
  const st = STATUS[t.status] ?? { label: t.status, tone: "muted" as const };
  const openReceipt = () =>
    void receiptUrl(t.receipt_path)
      .then((u) => window.open(u, "_blank", "noopener"))
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "تعذر فتح الإيصال"));
  return (
    <article
      className={cn(
        "flex h-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm",
        t.status === "pending" && "border-s-4 border-s-[oklch(0.75_0.14_75)]",
        t.status === "approved" && "border-s-4 border-s-primary",
        t.refund_due && "border-s-4 border-s-bad",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-2xl font-bold tabular-nums">{formatMoney(t.amount, t.currency)}</p>
          <p className="text-sm font-medium">
            {purposeLabel(t.purpose)}
            {t.category && ` — ${categoryLabel(t.category)}`}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", TONE[st.tone])}>
            {st.label}
          </span>
          <span className="text-xs text-muted-foreground" dir="ltr">
            {t.ref}
          </span>
        </div>
      </header>

      <div className="rounded-lg bg-muted/40 p-3 text-sm leading-relaxed">
        {t.description.split("\n").map((line, i) =>
          i === 0 && t.purpose === "supplier_deposit" && line.includes(" · ") ? (
            <ul key={i} className="flex flex-wrap gap-x-3 gap-y-1">
              {line.split(" · ").map((part, k) => (
                <li key={k} className={k === 0 ? "w-full font-semibold" : "text-muted-foreground"}>
                  {part}
                </li>
              ))}
            </ul>
          ) : (
            <p key={i} className={i > 0 ? "mt-1.5 border-t pt-1.5" : undefined}>
              {line}
            </p>
          ),
        )}
      </div>

      <div className="grid gap-1 text-sm">
        {t.purpose === "customer_withdrawal" && (
          <Row icon={<User className="size-3.5" />}>
            العميل: <b>{t.party_name}</b>
          </Row>
        )}
        {t.purpose === "supplier_deposit" && (
          <Row icon={<FileText className="size-3.5" />}>
            الحجز{" "}
            <Link
              to={t.booking_kind === "service" ? "/service-bookings" : "/hotel-bookings"}
              search={{ open: t.reservation_id ?? undefined }}
              className="text-primary hover:underline"
              dir="ltr"
            >
              {t.booking_ref}
            </Link>
            · {t.booking_title} · المورد <b>{t.party_name}</b>
            {t.booking_stage === "cancelled" && <span className="text-bad">(الحجز ملغى)</span>}
          </Row>
        )}
        <Row icon={<Banknote className="size-3.5" />}>
          المستفيد: <b>{t.payee_name || "—"}</b>
          {t.payee_bank && <span>· {t.payee_bank}</span>}
          {t.payee_account && <span dir="ltr">· {t.payee_account}</span>}
        </Row>
        <Row icon={<Landmark className="size-3.5" />}>
          التحويل من:{" "}
          {t.source_kind === "cashbox" ? (
            <b>خزينة {t.source_account_name}</b>
          ) : t.approved_account_name ? (
            <b>{t.approved_account_name}</b>
          ) : (
            <b>البنك (الحسابات تحدد الحساب)</b>
          )}
        </Row>
        {t.available !== null && (
          <Row icon={<Wallet className="size-3.5" />}>
            {t.purpose === "customer_withdrawal"
              ? "رصيد العميل المتاح الآن"
              : "المتبقي للمورد على الحجز"}
            :{" "}
            <b className={cn(t.available < t.amount ? "text-bad" : "text-good")}>
              {formatMoney(t.available, t.currency)}
            </b>
          </Row>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        طلبه {t.requested_by_name ?? "—"}
        {t.department && ` (${t.department})`} · {dateTimeAr(t.created_at)}
      </p>

      {t.decided_at && t.status !== "pending" && (
        <p
          className={cn(
            "rounded-md p-2 text-sm",
            t.status === "rejected" ? "bg-bad/10 text-bad" : "bg-muted/60",
          )}
        >
          {t.status === "rejected"
            ? "رفض المدير العام"
            : t.status === "cancelled"
              ? "ألغاه صاحب الطلب"
              : "وافق المدير العام"}
          : {t.decided_by_name ?? "—"} · {dateTimeAr(t.decided_at)}
          {t.decision_note && <span className="block text-foreground">{t.decision_note}</span>}
        </p>
      )}

      {t.status === "executed" && (
        <div className="rounded-md bg-good/10 p-2 text-sm">
          <p className="flex flex-wrap items-center gap-1 font-medium text-good">
            <BadgeCheck className="size-4" /> تم التحويل من {t.paid_from} · سند{" "}
            <span dir="ltr">{t.document_ref}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {t.executed_by_name} · {t.executed_at ? dateTimeAr(t.executed_at) : ""}
            {t.transfer_ref && (
              <>
                {" "}
                · رقم التحويل <span dir="ltr">{t.transfer_ref}</span>
              </>
            )}
            {t.source_kind === "cashbox" && t.receiver && <> · المستلم {t.receiver}</>}
          </p>
          {t.receipt_path && (
            <button
              type="button"
              onClick={openReceipt}
              className="text-xs text-primary hover:underline"
            >
              عرض إيصال التحويل
            </button>
          )}
        </div>
      )}
      {t.refund_due && (
        <p className="flex items-center gap-2 rounded-md bg-bad/10 p-2 text-sm text-bad">
          <Undo2 className="size-4" /> الحجز اتلغى بعد تحويل الجدية — الحسابات تطالب المورد برد{" "}
          {formatMoney(t.amount, t.currency)}
        </p>
      )}
      {t.refund_ref && (
        <p className="rounded-md bg-muted/60 p-2 text-sm">
          تم استرداد الجدية من المورد بالسند <span dir="ltr">{t.refund_ref}</span>
          {t.refunded_at && ` · ${dateTimeAr(t.refunded_at)}`}
        </p>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        {canApprove && t.status === "pending" && (
          <>
            <Button
              className="flex-1 bg-good text-white hover:bg-good/90"
              onClick={() => setDialog("approve")}
            >
              <CheckCircle2 className="size-4" /> موافقة
            </Button>
            <Button
              variant="outline"
              className="flex-1 border-bad/40 text-bad"
              onClick={() => setDialog("reject")}
            >
              <XCircle className="size-4" /> رفض
            </Button>
          </>
        )}
        {canApprove && t.status === "approved" && (
          <Button variant="ghost" className="text-bad" onClick={() => setDialog("reject")}>
            إلغاء الموافقة
          </Button>
        )}
        {canExecute && t.status === "approved" && (
          <Button className="flex-1" onClick={() => setDialog("execute")}>
            <ArrowLeftRight className="size-4" /> تنفيذ التحويل
          </Button>
        )}
        {canExecute && t.refund_due && (
          <Button variant="outline" onClick={() => setDialog("refund")}>
            <Undo2 className="size-4" /> تسجيل استرداد من المورد
          </Button>
        )}
        {t.mine && t.status === "pending" && (
          <Button variant="ghost" className="text-bad" onClick={() => setDialog("cancel")}>
            إلغاء الطلب
          </Button>
        )}
      </div>
      {t.status === "approved" && !canExecute && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="size-3" /> بانتظار تنفيذ الحسابات.
        </p>
      )}

      {dialog === "approve" && (
        <ApproveDialog t={t} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog === "reject" && (
        <ActionDialog
          title={t.status === "approved" ? "إلغاء الموافقة" : "رفض الطلب"}
          description={`رفض طلب ${t.ref} بمبلغ ${formatMoney(t.amount, t.currency)}. السبب يظهر لصاحب الطلب.`}
          submitLabel="رفض"
          destructive
          needReason
          reasonLabel="سبب الرفض"
          onSubmit={async (reason) => {
            await decideRequest(t.id, false, null, reason);
            toast.success("تم رفض الطلب");
            done();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "cancel" && (
        <ActionDialog
          title="إلغاء الطلب"
          description={`إلغاء طلب ${t.ref} قبل موافقة المدير العام.`}
          submitLabel="إلغاء الطلب"
          destructive
          needReason={false}
          reasonLabel="السبب (اختياري)"
          onSubmit={async (reason) => {
            await cancelRequest(t.id, reason);
            toast.success("تم إلغاء الطلب");
            done();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "execute" && (
        <ExecuteDialog t={t} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog === "refund" && <RefundDialog t={t} onClose={() => setDialog(null)} onDone={done} />}
    </article>
  );
}

const accountLabel = (a: SourceAccount) =>
  `${a.kind === "cashbox" ? "خزينة" : a.kind === "wallet" ? "محفظة" : "حساب"}: ${a.name}${
    a.bank_name ? ` — ${a.bank_name}` : ""
  } ${a.account_number}`.trim();

// ------------------------------------------------------------------ GM approval
function ApproveDialog({
  t,
  onClose,
  onDone,
}: {
  t: TransferRequest;
  onClose: () => void;
  onDone: () => void;
}) {
  const sources = useQuery(sourcesQuery);
  const [account, setAccount] = useState(
    t.source_kind === "cashbox" ? (t.source_account_id ?? "") : "",
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const accounts = (sources.data ?? []).filter((a) => a.currency === t.currency);
  const save = useMutation({
    mutationFn: () => decideRequest(t.id, true, account || null, note.trim()),
    onSuccess: () => {
      toast.success("تمت الموافقة — الطلب عند الحسابات في «طلب تحويل عاجل»");
      onDone();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذرت الموافقة"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>موافقة على {t.ref}</DialogTitle>
        <DialogDescription>
          {purposeLabel(t.purpose)} بمبلغ {formatMoney(t.amount, t.currency)} لـ {t.payee_name}.
          حدّد الحساب أو اتركه للحسابات.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <SelectField
            label="التحويل من"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
          >
            <option value="">
              {t.source_kind === "cashbox" ? "نفس الخزينة المطلوبة" : "تحدده الحسابات"}
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {accountLabel(a)}
              </option>
            ))}
          </SelectField>
          <TextField
            label="ملاحظة (اختياري)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              موافقة
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ finance pays
function ExecuteDialog({
  t,
  onClose,
  onDone,
}: {
  t: TransferRequest;
  onClose: () => void;
  onDone: () => void;
}) {
  const sources = useQuery(sourcesQuery);
  const methods = useQuery(methodsQuery);
  const fixed = t.approved_account_id ?? t.source_account_id;
  const cashbox = t.source_kind === "cashbox";
  const [key] = useState(newKey);
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [ref, setRef] = useState("");
  const [receiver, setReceiver] = useState(t.payee_name);
  const [date, setDate] = useState(todayCairo());
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const accounts = (sources.data ?? []).filter(
    (a) => a.currency === t.currency && (cashbox ? a.kind === "cashbox" : a.kind !== "cashbox"),
  );
  const transferMethods = (methods.data ?? []).filter(
    (m) => m.kind !== "cash" && m.kind !== "hotel_direct",
  );
  const cash = (methods.data ?? []).find((m) => m.kind === "cash");
  const save = useMutation({
    mutationFn: async () => {
      if (!fixed && !account) throw new Error("اختر الحساب الذي يُحوَّل منه");
      const m = cashbox ? cash?.id : method;
      if (!m) throw new Error("اختر طريقة التحويل");
      if (!cashbox && !ref.trim()) throw new Error("اكتب رقم التحويل");
      if (cashbox && !receiver.trim()) throw new Error("اكتب اسم مستلم المبلغ");
      if (!cashbox && !file) throw new Error("ارفع صورة إيصال التحويل");
      const path = file ? await uploadReceipt(t.id, file) : "";
      return executeRequest({
        key,
        id: t.id,
        method: m,
        account: fixed ? null : account,
        transferRef: cashbox ? "" : ref.trim(),
        receiver: cashbox ? receiver.trim() : "",
        date,
        receiptPath: path,
        notes: notes.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(`تم التحويل — السند ${r.ref}`);
      onDone();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التنفيذ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogTitle>تنفيذ التحويل {t.ref}</DialogTitle>
        <DialogDescription>
          {formatMoney(t.amount, t.currency)} إلى {t.payee_name}
          {t.payee_account && ` (${t.payee_bank} ${t.payee_account})`}. الفلوس تخرج من الحساب فور
          الحفظ.
        </DialogDescription>
        {sources.error || methods.error ? (
          <ErrorBox error={sources.error ?? methods.error} />
        ) : !sources.data || !methods.data ? (
          <Loading label="جارٍ تحميل الحسابات" />
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              save.mutate();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {fixed ? (
                <p className="rounded-md bg-muted/60 p-2 text-sm sm:col-span-2">
                  من: <b>{t.approved_account_name ?? t.source_account_name}</b>
                  {t.approved_account_id && " (حدده المدير العام)"}
                </p>
              ) : (
                <SelectField
                  label="التحويل من"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  className="sm:col-span-2"
                  required
                >
                  <option value="">اختر الحساب</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {accountLabel(a)}
                    </option>
                  ))}
                </SelectField>
              )}
              {cashbox ? (
                <TextField
                  label="اسم مستلم المبلغ"
                  value={receiver}
                  onChange={(e) => setReceiver(e.target.value)}
                  maxLength={200}
                  required
                />
              ) : (
                <>
                  <SelectField
                    label="طريقة التحويل"
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    required
                  >
                    <option value="">اختر</option>
                    {transferMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name_ar}
                      </option>
                    ))}
                  </SelectField>
                  <TextField
                    label="رقم التحويل"
                    dir="ltr"
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                    maxLength={120}
                    required
                  />
                </>
              )}
              <TextField
                label="التاريخ"
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">
                  صورة إيصال التحويل {cashbox ? "(اختياري)" : ""}
                </span>
                <input
                  aria-label="صورة إيصال التحويل"
                  type="file"
                  accept={RECEIPT_ACCEPT}
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm"
                />
              </label>
              <TextField
                label="ملاحظات"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="sm:col-span-2"
              />
            </div>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                إلغاء
              </Button>
              <Button type="submit" disabled={save.isPending}>
                تم التحويل
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RefundDialog({
  t,
  onClose,
  onDone,
}: {
  t: TransferRequest;
  onClose: () => void;
  onDone: () => void;
}) {
  const sources = useQuery(sourcesQuery);
  const methods = useQuery(methodsQuery);
  const [key] = useState(newKey);
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const accounts = (sources.data ?? []).filter((a) => a.currency === t.currency);
  const acc = accounts.find((a) => a.id === account);
  const cash = (methods.data ?? []).find((m) => m.kind === "cash");
  const transferMethods = (methods.data ?? []).filter(
    (m) => m.kind !== "cash" && m.kind !== "hotel_direct",
  );
  const save = useMutation({
    mutationFn: async () => {
      if (!acc) throw new Error("اختر الحساب أو الخزينة التي استلمت المبلغ");
      const m = acc.kind === "cashbox" ? cash?.id : method;
      if (!m) throw new Error("اختر طريقة التحويل");
      if (acc.kind !== "cashbox" && !ref.trim()) throw new Error("اكتب رقم التحويل");
      return recordRefund({
        key,
        id: t.id,
        account: acc.id,
        method: m,
        transferRef: acc.kind === "cashbox" ? "" : ref.trim(),
        date,
        notes: notes.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(`تم تسجيل الاسترداد — السند ${r.ref}`);
      onDone();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التسجيل"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>استرداد جدية من {t.party_name}</DialogTitle>
        <DialogDescription>
          الحجز {t.booking_ref} اتلغى. سجّل استلام {formatMoney(t.amount, t.currency)} من المورد.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <SelectField
            label="استلمنا على"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            required
          >
            <option value="">اختر</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {accountLabel(a)}
              </option>
            ))}
          </SelectField>
          {acc && acc.kind !== "cashbox" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                label="طريقة التحويل"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                required
              >
                <option value="">اختر</option>
                {transferMethods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name_ar}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="رقم التحويل"
                dir="ltr"
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                required
              />
            </div>
          )}
          <TextField
            label="التاريخ"
            type="date"
            dir="ltr"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
          <TextField label="ملاحظات" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              تسجيل الاسترداد
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ new request
function NewRequestDialog({
  onClose,
  payFor,
  payAmount,
}: {
  onClose: () => void;
  payFor?: string | undefined;
  /** the instalment due now; capped at what is still owed */
  payAmount?: number | undefined;
}) {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const sources = useQuery(sourcesQuery);
  const currencies = useQuery(currenciesListQuery);
  const [purpose, setPurpose] = useState<Purpose>(payFor ? "supplier_deposit" : "other");
  const [category, setCategory] = useState<Category | "">("");
  const [department, setDepartment] = useState("");
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [booking, setBooking] = useState<DepositBooking | null>(null);
  const [bookingSearch, setBookingSearch] = useState(payFor ?? "");
  const [currency, setCurrency] = useState("EGP");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [sourceKind, setSourceKind] = useState<"bank" | "cashbox">("bank");
  const [cashboxId, setCashboxId] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [payeeBank, setPayeeBank] = useState("");
  const [payeeAccount, setPayeeAccount] = useState("");
  const [error, setError] = useState("");
  const bq = useDebounced(bookingSearch, 300).trim();
  const bookings = useQuery({
    ...depositBookingsQuery(bq),
    enabled: purpose === "supplier_deposit",
  });
  // opened from «مستحقات الدفع»: pick that booking and suggest what is still owed
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!payFor || prefilled || !bookings.data) return;
    const hit = bookings.data.find((x) => x.ref === payFor);
    if (hit) {
      setBooking(hit);
      setPayeeName((v) => v || hit.supplier_name);
      if (hit.remaining > 0)
        setAmount(String(payAmount ? Math.min(payAmount, hit.remaining) : hit.remaining));
    }
    setPrefilled(true);
  }, [payFor, payAmount, prefilled, bookings.data]);
  const balance = useQuery({
    ...customerAccountsQuery("", customer?.id ?? null),
    enabled: purpose === "customer_withdrawal" && !!customer,
  });
  const cur = purpose === "supplier_deposit" ? (booking?.currency ?? "EGP") : currency;
  // supplier deposit: the reason and the hotel's saved account come from the server
  const deposit = purpose === "supplier_deposit" && !!booking;
  const amountDebounced = useDebounced(amount, 400);
  const preview = useQuery({
    ...depositPreviewQuery(
      deposit ? (booking?.reservation_id ?? null) : null,
      parseAmount(amountDebounced) ?? 0,
    ),
  });
  const saved = deposit ? (preview.data?.account ?? null) : null;
  const [manualPayee, setManualPayee] = useState(false);
  const useSaved = !!saved && !manualPayee;
  const cashboxes = (sources.data ?? []).filter((a) => a.kind === "cashbox" && a.currency === cur);
  const acct = balance.data?.[0];

  const save = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (purpose !== "supplier_deposit" && !description.trim())
        throw new Error("اكتب تفاصيل الطلب");
      if (purpose === "customer_withdrawal" && !customer) throw new Error("اختر العميل");
      if (purpose === "supplier_deposit" && !booking) throw new Error("اختر الحجز");
      if (purpose === "other" && !category) throw new Error("اختر نوع الصرف");
      if (purpose === "other" && !payeeName.trim()) throw new Error("اكتب اسم المستفيد");
      if (sourceKind === "cashbox" && !cashboxId) throw new Error("اختر الخزينة");
      if (sourceKind === "bank" && !useSaved && !payeeAccount.trim())
        throw new Error("اكتب رقم حساب أو محفظة المستفيد");
      return createRequest({
        purpose,
        amount: v,
        description: description.trim(),
        sourceKind,
        sourceAccount: sourceKind === "cashbox" ? cashboxId : null,
        category: purpose === "other" ? category : "",
        department,
        party: purpose === "customer_withdrawal" ? (customer?.id ?? null) : null,
        reservation: purpose === "supplier_deposit" ? (booking?.reservation_id ?? null) : null,
        currency: cur,
        // the saved account is filled in on the server
        payeeName: useSaved ? "" : payeeName.trim(),
        payeeBank: useSaved ? "" : payeeBank.trim(),
        payeeAccount: useSaved ? "" : payeeAccount.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(`تم إرسال الطلب ${r.ref} — بانتظار موافقة المدير العام`);
      void qc.invalidateQueries({ queryKey: trKeys.all });
      void navigate({ search: { tab: "mine" } });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر إرسال الطلب"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogTitle>طلب تحويل جديد</DialogTitle>
        <DialogDescription>
          الطلب يروح للمدير العام للموافقة، وبعدها للحسابات للتنفيذ.
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="سبب التحويل">
            {PURPOSE_ORDER.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={purpose === p}
                onClick={() => setPurpose(p)}
                className={cn(
                  "rounded-lg border p-3 text-start text-sm transition-colors",
                  purpose === p ? "border-primary bg-primary/10" : "hover:bg-muted",
                )}
              >
                <span className="block font-semibold">{PURPOSES[p].label}</span>
                <span className="text-xs text-muted-foreground">{PURPOSES[p].hint}</span>
              </button>
            ))}
          </div>

          {purpose === "customer_withdrawal" && (
            <div className="space-y-2">
              <CustomerPicker value={customer} onChange={setCustomer} label="العميل" />
              {acct && (
                <p className="rounded-md bg-muted/60 p-2 text-sm">
                  رصيد العميل المتاح: <b>{formatMoney(acct.balance, acct.currency)}</b>
                  {acct.pending_deposits > 0 &&
                    ` · شحن بانتظار التأكيد ${formatMoney(acct.pending_deposits, acct.currency)}`}
                </p>
              )}
            </div>
          )}

          {purpose === "supplier_deposit" && (
            <div className="space-y-2 rounded-lg border p-3">
              {booking ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p>
                    <b dir="ltr">{booking.ref}</b> · {booking.title} · {booking.customer_name} ·{" "}
                    {dateAr(booking.start_date)}
                    <span className="block text-muted-foreground">
                      المورد: {booking.supplier_name}
                      {booking.remaining !== null &&
                        ` · المتبقي له ${formatMoney(booking.remaining, booking.currency)}`}
                    </span>
                  </p>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setBooking(null)}>
                    تغيير
                  </Button>
                </div>
              ) : (
                <>
                  <Input
                    aria-label="ابحث عن الحجز"
                    value={bookingSearch}
                    onChange={(e) => setBookingSearch(e.target.value)}
                    placeholder="ابحث برقم الحجز أو العميل أو الفندق"
                  />
                  {bookings.error ? (
                    <ErrorBox error={bookings.error} />
                  ) : (
                    <ul className="max-h-56 divide-y overflow-y-auto text-sm">
                      {(bookings.data ?? []).map((b) => (
                        <li key={b.reservation_id}>
                          <button
                            type="button"
                            onClick={() => {
                              setBooking(b);
                              if (!payeeName) setPayeeName(b.supplier_name);
                            }}
                            className="flex w-full flex-wrap items-center justify-between gap-2 px-2 py-2 text-start hover:bg-muted"
                          >
                            <span>
                              <b dir="ltr">{b.ref}</b> · {b.title} · {b.customer_name}
                            </span>
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <CalendarDays className="size-3" /> {dateAr(b.start_date)}
                            </span>
                          </button>
                        </li>
                      ))}
                      {bookings.data?.length === 0 && (
                        <li className="py-3 text-center text-muted-foreground">
                          لا توجد حجوزات مفتوحة
                        </li>
                      )}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {purpose === "other" && (
            <SelectField
              label="نوع الصرف"
              value={category}
              onChange={(e) => setCategory(e.target.value as Category | "")}
              required
            >
              <option value="">اختر</option>
              {(Object.keys(CATEGORIES) as Category[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORIES[c]}
                </option>
              ))}
            </SelectField>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <TextField
              label="المبلغ"
              inputMode="decimal"
              dir="ltr"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
            {purpose === "supplier_deposit" ? (
              <TextField label="العملة" value={cur} readOnly dir="ltr" />
            ) : (
              <SelectField
                label="العملة"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {(currencies.data ?? [{ code: "EGP", name_ar: "جنيه مصري" }]).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name_ar}
                  </option>
                ))}
              </SelectField>
            )}
            <SelectField
              label="الإدارة"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            >
              <option value="">—</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </SelectField>
          </div>
          {deposit && (
            <div className="rounded-lg border border-lime/70 bg-lime/20 p-3 text-sm">
              <p className="mb-1 flex items-center gap-1.5 font-semibold">
                <FileText className="size-4" /> السبب اللي هيوصل للمدير العام (بيتكتب لوحده)
              </p>
              <p className="leading-relaxed text-foreground/90">{preview.data?.reason ?? "…"}</p>
            </div>
          )}
          <TextAreaField
            label={deposit ? "ملاحظة إضافية (اختياري)" : "تفاصيل الطلب / السبب"}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={1000}
            required={purpose !== "supplier_deposit"}
            placeholder={deposit ? "مثلًا: الفندق طالب الجدية قبل يوم الخميس" : undefined}
          />

          <section className="space-y-3 rounded-lg border p-3">
            <p className="font-semibold">التحويل من</p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["bank", "البنك", "الحسابات أو المدير العام يحدد الحساب"],
                  ["cashbox", "خزينة", "اختار أنهي خزينة"],
                ] as const
              ).map(([k, v, h]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSourceKind(k)}
                  className={cn(
                    "rounded-lg border p-2 text-start text-sm",
                    sourceKind === k ? "border-primary bg-primary/10" : "hover:bg-muted",
                  )}
                >
                  <span className="block font-medium">{v}</span>
                  <span className="text-xs text-muted-foreground">{h}</span>
                </button>
              ))}
            </div>
            {sourceKind === "cashbox" && (
              <SelectField
                label="الخزينة"
                value={cashboxId}
                onChange={(e) => setCashboxId(e.target.value)}
                required
              >
                <option value="">اختر الخزينة</option>
                {cashboxes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </SelectField>
            )}
          </section>

          {useSaved && saved ? (
            <section className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Landmark className="size-4" /> هيتحول على حساب الفندق المحفوظ
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setManualPayee(true)}
                >
                  حساب تاني؟
                </Button>
              </div>
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">اسم المستفيد</dt>
                  <dd className="font-medium">{saved.holder}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">البنك / المحفظة</dt>
                  <dd className="font-medium">{saved.bank}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">رقم الحساب</dt>
                  <dd className="font-medium tabular-nums" dir="ltr">
                    {saved.number}
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-muted-foreground">
                من «حسابات التحويل للفندق» في صفحة الفندق/المورد
                {saved.label ? ` (${saved.label})` : ""}.
              </p>
            </section>
          ) : (
            <section className="space-y-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">بيانات المستفيد</p>
                {saved && manualPayee && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setManualPayee(false)}
                  >
                    رجوع للحساب المحفوظ
                  </Button>
                )}
              </div>
              {deposit && !saved && preview.data && (
                <p className="rounded-md bg-warn/10 p-2 text-xs">
                  مفيش حساب تحويل محفوظ للمورد ده. اكتبه هنا، وخلّي التعاقدات تسجله في صفحة
                  الفندق/المورد عشان المرة الجاية يتملي لوحده.
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField
                  label="اسم المستفيد"
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder={
                    purpose === "customer_withdrawal"
                      ? (customer?.name ?? "")
                      : purpose === "supplier_deposit"
                        ? (booking?.supplier_name ?? "")
                        : ""
                  }
                  maxLength={200}
                />
                <TextField
                  label="البنك / المحفظة"
                  value={payeeBank}
                  onChange={(e) => setPayeeBank(e.target.value)}
                  maxLength={120}
                />
                <TextField
                  label={
                    sourceKind === "bank" ? "رقم الحساب / IBAN / المحفظة" : "رقم الحساب (اختياري)"
                  }
                  dir="ltr"
                  value={payeeAccount}
                  onChange={(e) => setPayeeAccount(e.target.value)}
                  maxLength={120}
                  required={sourceKind === "bank"}
                />
              </div>
            </section>
          )}

          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              إرسال للمدير العام
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
