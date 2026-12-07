// Transfer requests: the request card (full detail + actions), GM approval, paying, refunds and the
// new-request form — shared by «طلبات التحويل» and «التحويلات».
import { CustomerBriefCard } from "@/features/finance-desk/CustomerBrief";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { NettingHint } from "@/features/party-net/NettingHint";
import { bookingWhtQuery, setRequestWht, whtQuoteQuery } from "@/features/wht/api";
import { WhtTick } from "@/features/wht/WhtTick";
import { RequestWhtLine, WhtNetNote, useRequestNet } from "@/features/wht/RequestWht";
import { PayByLine } from "./QuickDeposit";
import { BatchNote } from "./SupplierBatch";
import { EmailButton } from "@/features/email/EmailComposer";
import { dayText } from "@/features/email/context";
import { applyPool } from "@/features/suppliers/pools";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BadgeCheck,
  Banknote,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  MessageCircle,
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
import { CustodyRequestDialog } from "@/features/custody/dialogs";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ErrorBox, Loading, SelectField, TextField } from "@/components/app/ui";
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
import { CrossAmount } from "@/features/fx/CrossAmount";
import { cashPaymentsQuery } from "@/features/cash-payments/api";
import { CashPaymentDialog } from "@/features/cash-payments/CashPaymentDialog";
import type { CashPayment } from "@/features/cash-payments/model";
import { currenciesListQuery } from "@/features/finance/api";
import { newKey, parseAmount, todayCairo } from "@/features/finance/model";
import { customerAccountsQuery, methodsQuery } from "@/features/hotel-bookings/api";
import {
  RECEIPT_ACCEPT,
  batchesQuery,
  cancelRequest,
  createRequest,
  decideRequest,
  depositBookingsQuery,
  depositPreviewQuery,
  trSupplierPreviewQuery,
  trSuppliersQuery,
  type PickSupplier,
  executeRequest,
  receiptUrl,
  recordRefund,
  requestsQuery,
  sourcesQuery,
  trKeys,
  uploadReceipt,
  type Category,
  type DepositBooking,
  type DepositPreview,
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

export const TONE: Record<string, string> = {
  good: "bg-good/12 text-good",
  warn: "bg-warn/15 text-[oklch(0.45_0.11_65)]",
  bad: "bg-bad/10 text-bad",
  info: "bg-primary/10 text-primary",
  muted: "bg-muted text-muted-foreground",
};

// ------------------------------------------------------------------ card
function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="text-muted-foreground">{icon}</span>
      {children}
    </p>
  );
}

export function RequestCard({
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
    "approve" | "reject" | "keep" | "cancel" | "execute" | "refund" | null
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
            العميل:{" "}
            <b>
              <CustomerLink id={t.party_id} name={t.party_name} />
            </b>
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
            · {t.booking_title} · المورد{" "}
            <b>
              <SupplierLink id={t.party_id} name={t.party_name} />
            </b>
            {t.booking_stage === "cancelled" && <span className="text-bad">(الحجز ملغى)</span>}
          </Row>
        )}
        {/* the GM / finance see where the customer stands before approving or paying (owner 2026-11-28) */}
        {t.purpose === "supplier_deposit" &&
          t.reservation_id &&
          (t.status === "pending" || t.status === "approved") && (
            <CustomerBriefCard ids={[t.reservation_id]} />
          )}
        {(String(t.purpose) === "supplier_insurance" || String(t.purpose) === "supplier_balance") &&
          t.party_id && (
            <Row icon={<FileText className="size-3.5" />}>
              {String(t.purpose) === "supplier_balance" ? "رصيد لينا عند المورد" : "تأمين للمورد"}{" "}
              <b>
                <SupplierLink id={t.party_id} name={t.party_name} />
              </b>
            </Row>
          )}
        {String(t.purpose).startsWith("supplier_") &&
          (t.status === "pending" || t.status === "approved") && (
            <NettingHint party={t.party_id} currency={t.currency} amount={Number(t.amount)} />
          )}
        <RequestWhtLine t={t} />
        <PayByLine t={t} />
        {t.purpose === "supplier_deposit" && (
          <BatchNote id={t.id} currency={t.currency} what="info" />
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
        {t.available !== null && !t.refund_due && (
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
          {t.party_id &&
            [
              "supplier_deposit",
              "supplier_balance",
              "supplier_insurance",
              "customer_withdrawal",
            ].includes(t.purpose) && <TransferNotice t={t} />}
        </div>
      )}
      {t.refund_due && (
        <p className="flex items-center gap-2 rounded-md bg-bad/10 p-2 text-sm text-bad">
          <Undo2 className="size-4" /> الحجز اتلغى بعد تحويل الجدية — الحسابات تطالب المورد برد{" "}
          {formatMoney(refundDue(t), t.currency)}
          {refundDue(t) < t.amount - 0.005 &&
            ` (من ${formatMoney(t.amount, t.currency)} — الباقي غرامة المورد أو اتخصم لحجوزات تانية)`}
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
            {t.purpose === "customer_withdrawal" && (
              <Button variant="outline" onClick={() => setDialog("keep")}>
                خليه رصيد للعميل
              </Button>
            )}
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
      {dialog === "keep" && (
        <ActionDialog
          title="خليه رصيد للعميل"
          description={`مبلغ ${formatMoney(t.amount, t.currency)} (طلب ${t.ref}) هيفضل رصيد للعميل عندنا من غير تحويل، والطلب هيتقفل.`}
          submitLabel="خليه رصيد"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={async (reason) => {
            await decideRequest(
              t.id,
              false,
              null,
              ["المبلغ فضل رصيدًا للعميل — مفيش تحويل", reason.trim()].filter(Boolean).join(" — "),
            );
            toast.success("المبلغ فضل رصيد للعميل");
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
  } ${a.account_number}`.trim() + ` (${a.currency})`;

// ------------------------------------------------------------------ GM approval
export function ApproveDialog({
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
      toast.success("تمت الموافقة — الطلب عند موظف التحويلات في «التحويلات»");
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
        <BatchNote id={t.id} currency={t.currency} canReject />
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
export function ExecuteDialog({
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
  const qc = useQueryClient();
  // the way it was asked for / approved; whoever pays may switch between a bank transfer and a cashbox
  const planned = t.approved_account_id ?? t.source_account_id ?? "";
  const [via, setVia] = useState<"bank" | "cashbox">(
    t.source_kind === "cashbox" ? "cashbox" : "bank",
  );
  const cashbox = via === "cashbox";
  const fixed = via === t.source_kind ? planned : "";
  const [receipt, setReceipt] = useState<CashPayment | null>(null);
  const [key] = useState(newKey);
  const [account, setAccount] = useState(planned);
  const [method, setMethod] = useState("");
  const [ref, setRef] = useState("");
  const [receiver, setReceiver] = useState(t.payee_name);
  const [date, setDate] = useState(todayCairo());
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [paid, setPaid] = useState("");
  const [fee, setFee] = useState("");
  const [error, setError] = useState("");
  // any currency: the request's currency first; another currency needs what actually left the account
  const accounts = (sources.data ?? [])
    .filter((a) => (cashbox ? a.kind === "cashbox" : a.kind !== "cashbox"))
    .sort((a, b) => Number(b.currency === t.currency) - Number(a.currency === t.currency));
  const chosen = (sources.data ?? []).find((a) => a.id === account);
  const crossed = !!chosen && chosen.currency !== t.currency;
  const transferMethods = (methods.data ?? []).filter(
    (m) => m.kind !== "cash" && m.kind !== "hotel_direct" && m.code !== "wht",
  );
  const cash = (methods.data ?? []).find((m) => m.kind === "cash");
  // withholding tax: finance wires the NET, and only once it is known (review 2026-11-30)
  const one = useRequestNet(t);
  // a supplier batch (owner 2026-12-05) is paid as ONE transfer of every approved request in it
  const batchQ = useQuery(batchesQuery(t.purpose === "supplier_deposit" ? [t.id] : []));
  const batch = batchQ.data?.get(t.id) ?? null;
  const batchPaid = batch ? batch.members.filter((m) => m.status === "approved") : [];
  const due =
    t.purpose === "supplier_deposit" && batchQ.isLoading
      ? { ready: false, net: one.net }
      : batch
        ? { ready: true, net: batchPaid.reduce((s, m) => s + m.amount - m.wht, 0) }
        : one;
  const save = useMutation({
    mutationFn: async () => {
      if (!due.ready) throw new Error("استنى لحظة — بيحمّل الخصم تحت حساب الضريبة على الطلب");
      // never pay without knowing whether it is a batch: the server pays every request of it
      if (batchQ.error) throw new Error("تعذر تحميل الطلب المجمّع — حدّث الصفحة وجرّب تاني");
      if (!account)
        throw new Error(cashbox ? "اختر الخزينة اللي هتصرف منها" : "اختر الحساب الذي يُحوَّل منه");
      const m = cashbox ? cash?.id : method;
      if (!m) throw new Error("اختر طريقة التحويل");
      if (!cashbox && !ref.trim()) throw new Error("اكتب رقم التحويل");
      if (cashbox && !receiver.trim()) throw new Error("اكتب اسم مستلم المبلغ");
      const out = parseAmount(paid);
      if (crossed && !(out && out > 0))
        throw new Error(`اكتب المبلغ اللي خرج من الحساب بـ ${chosen?.currency}`);
      const charge = parseAmount(fee) ?? 0;
      if (batch && batch.members.some((m) => m.status === "pending"))
        throw new Error("فيه حجوزات في الطلب المجمّع لسه مستنية موافقة المدير العام");
      const path = file ? await uploadReceipt(t.id, file) : "";
      // the same receipt under each request of the batch (each keeps its own file, the server's rule)
      const receipts: Record<string, string> = path ? { [t.id]: path } : {};
      if (file && batch)
        for (const m of batchPaid)
          if (m.id !== t.id) receipts[m.id] = await uploadReceipt(m.id, file);
      return executeRequest({
        receipts,
        key,
        id: t.id,
        method: m,
        account,
        transferRef: cashbox ? "" : ref.trim(),
        receiver: cashbox ? receiver.trim() : "",
        date,
        receiptPath: path,
        notes: notes.trim(),
        paid: crossed ? out : null,
        fee: charge,
      });
    },
    onSuccess: async (r) => {
      toast.success(
        `تم التحويل${r.count && r.count > 1 ? ` على ${r.count} حجوزات` : ""} — ${
          r.count && r.count > 1 ? "السندات" : "السند"
        } ${r.ref}${r.fee_ref ? ` · الرسوم ${r.fee_ref}` : ""}`,
      );
      onDone();
      if (!cashbox || batch) return onClose();
      // from a cashbox: the cash disbursement receipt opens straight away
      try {
        const list = await qc.fetchQuery({
          ...cashPaymentsQuery({ from: date, to: date }),
          staleTime: 0,
        });
        const found = list.find((x) => x.id === r.id);
        if (found) return setReceipt(found);
      } catch {
        /* the receipt is also under «إيصالات صرف نقدية» */
      }
      toast.message("إيصال الصرف في «إيصالات صرف نقدية»");
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التنفيذ"),
  });
  if (receipt) return <CashPaymentDialog r={receipt} onClose={onClose} />;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogTitle>تنفيذ التحويل {batch ? batch.batch_ref : t.ref}</DialogTitle>
        <DialogDescription>
          {formatMoney(batch ? batch.total : t.amount, t.currency)} إلى {t.payee_name}
          {t.payee_account && ` (${t.payee_bank} ${t.payee_account})`}. الفلوس تخرج من الحساب فور
          الحفظ.
        </DialogDescription>
        {batch ? <BatchNote id={t.id} currency={t.currency} what="pay" /> : <WhtNetNote t={t} />}
        {!due.ready && <Loading label="بيحمّل الخصم تحت حساب الضريبة" />}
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
              <div className="sm:col-span-2" role="radiogroup" aria-label="طريقة الصرف">
                <span className="mb-1 block text-sm font-medium">طريقة الصرف</span>
                <div className="inline-flex rounded-md border p-0.5">
                  {(
                    [
                      ["bank", "تحويل بنكي"],
                      ["cashbox", "خزينة (نقدًا)"],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={via === v}
                      onClick={() => {
                        setVia(v);
                        setAccount(v === t.source_kind ? planned : "");
                        setPaid("");
                      }}
                      className={cn(
                        "rounded px-3 py-1 text-sm",
                        via === v
                          ? "bg-primary-solid text-primary-foreground"
                          : "text-muted-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <SelectField
                label={cashbox ? "الصرف من الخزينة" : "التحويل من"}
                value={account}
                onChange={(e) => {
                  setAccount(e.target.value);
                  setPaid("");
                }}
                className="sm:col-span-2"
                hint={
                  fixed && t.approved_account_id
                    ? "الحساب اللي حدده المدير العام — تقدر تغيّره"
                    : undefined
                }
                required
              >
                <option value="">{cashbox ? "اختر الخزينة" : "اختر الحساب"}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {accountLabel(a)}
                  </option>
                ))}
              </SelectField>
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
              {crossed && chosen && (
                <CrossAmount
                  amount={due.net}
                  currency={t.currency}
                  accountCurrency={chosen.currency}
                  value={paid}
                  onChange={setPaid}
                  direction="out"
                />
              )}
              <TextField
                label="التاريخ"
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
              {!cashbox && (
                <TextField
                  label={`رسوم البنك (اختياري${chosen ? ` — ${chosen.currency}` : ""})`}
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  hint="بتتسجل مصروف على «مصاريف بنكية» من نفس الحساب"
                />
              )}
              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block font-medium">صورة إيصال التحويل (اختياري)</span>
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

/** what is still due back on a cancelled booking's deposit: the server's amount (deposit − his fee − spent elsewhere) */
export const refundDue = (t: TransferRequest) =>
  t.refund_due && t.available !== null ? Number(t.available) : Number(t.amount);

export function RefundDialog({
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
  const [received, setReceived] = useState("");
  const accounts = [...(sources.data ?? [])].sort(
    (a, b) => Number(b.currency === t.currency) - Number(a.currency === t.currency),
  );
  const acc = accounts.find((a) => a.id === account);
  const crossed = !!acc && acc.currency !== t.currency;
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
      const got = parseAmount(received);
      if (crossed && !(got && got > 0))
        throw new Error(`اكتب المبلغ اللي دخل الحساب بـ ${acc.currency}`);
      return recordRefund({
        key,
        id: t.id,
        account: acc.id,
        method: m,
        transferRef: acc.kind === "cashbox" ? "" : ref.trim(),
        date,
        notes: notes.trim(),
        received: crossed ? got : null,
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
          الحجز {t.booking_ref} اتلغى. سجّل استلام {formatMoney(refundDue(t), t.currency)} من
          المورد.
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
            onChange={(e) => {
              setAccount(e.target.value);
              setReceived("");
            }}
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
          {crossed && acc && (
            <CrossAmount
              amount={t.amount}
              currency={t.currency}
              accountCurrency={acc.currency}
              value={received}
              onChange={setReceived}
              direction="in"
            />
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
export function NewRequestDialog({
  onClose,
  payFor,
  payAmount,
  onSent,
  withdrawFor,
  whtPrefer,
}: {
  /** «خصم ودفع» on the supplier page: start with the 3% deduction ticked (the employee can still untick it) */
  whtPrefer?: boolean | undefined;
  /** the customer page: a withdrawal from this customer's balance */
  withdrawFor?: PickedCustomer | undefined;
  onClose: () => void;
  payFor?: string | undefined;
  /** the instalment due now; capped at what is still owed */
  payAmount?: number | undefined;
  /** opened from another page (the supplier profile): stay there instead of going to the requests */
  onSent?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const sources = useQuery(sourcesQuery);
  const currencies = useQuery(currenciesListQuery);
  const [purpose, setPurpose] = useState<Purpose>(
    payFor ? "supplier_deposit" : withdrawFor ? "customer_withdrawal" : "other",
  );
  const [category, setCategory] = useState<Category | "">("");
  // «عهدة» (owner 2026-12-02): its own short form, then the same approval / payment path
  const [custody, setCustody] = useState(false);
  const [department, setDepartment] = useState("");
  const [customer, setCustomer] = useState<PickedCustomer | null>(withdrawFor ?? null);
  const [booking, setBooking] = useState<DepositBooking | null>(null);
  // «رصيد عند مورد» (owner 2026-11-17): any employee asks for a top-up for a supplier
  const [supplier, setSupplier] = useState<PickSupplier | null>(null);
  const [supplierSearch, setSupplierSearch] = useState("");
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
  // finance / GM: take part (or all) of it from our balance with the supplier (owner 2026-11-17)
  const [fromBal, setFromBal] = useState("");
  const [balReason, setBalReason] = useState("");
  const [poolKey] = useState(newKey);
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
  const sq = useDebounced(supplierSearch, 300).trim();
  const suppliers = useQuery({ ...trSuppliersQuery(sq), enabled: purpose === "supplier_balance" });
  const cur = purpose === "supplier_deposit" ? (booking?.currency ?? "EGP") : currency;
  const balanceFor = purpose === "supplier_balance" && !!supplier;
  const supPreview = useQuery({
    ...trSupplierPreviewQuery(balanceFor ? (supplier?.id ?? null) : null, cur),
  });
  // supplier deposit: the reason and the hotel's saved account come from the server
  const deposit = purpose === "supplier_deposit" && !!booking;
  const amountDebounced = useDebounced(amount, 400);
  const preview = useQuery({
    ...depositPreviewQuery(
      deposit ? (booking?.reservation_id ?? null) : null,
      parseAmount(amountDebounced) ?? 0,
    ),
  });
  const saved = deposit
    ? (preview.data?.account ?? null)
    : balanceFor
      ? (supPreview.data?.account ?? null)
      : null;
  const [manualPayee, setManualPayee] = useState(false);
  const useSaved = !!saved && !manualPayee;
  const cashboxes = (sources.data ?? []).filter((a) => a.kind === "cashbox" && a.currency === cur);
  const acct = balance.data?.[0];

  const poolBal = deposit ? Number(preview.data?.pool?.balance ?? 0) : 0;
  const take = poolBal > 0 ? Math.max(parseAmount(fromBal) ?? 0, 0) : 0;
  // «اخصم 3% تحت حساب الضريبة» (owner 2026-11-30): never forced; ticked by default from the supplier's setting
  const whtGross = Math.max(
    Math.round(((parseAmount(amountDebounced) ?? 0) - take) * 100) / 100,
    0,
  );
  const whtQ = useQuery({
    ...whtQuoteQuery(
      deposit && cur === "EGP" ? (preview.data?.supplier_id ?? null) : null,
      cur,
      whtGross,
    ),
  });
  // a booking already withheld («طبّق الخصم» on the booking, or a period): no tick — the supplier is owed the net already
  const bookingWht = useQuery({
    ...bookingWhtQuery(deposit && cur === "EGP" ? (booking?.reservation_id ?? "") : ""),
    enabled: deposit && cur === "EGP" && !!booking?.reservation_id,
  });
  const whtDone =
    !!bookingWht.data &&
    !bookingWht.data.preliminary &&
    Number(bookingWht.data.withheld_gross ?? 0) > 0;
  const [whtOn, setWhtOn] = useState<{ party: string; on: boolean } | null>(null);
  const whtParty = preview.data?.supplier_id ?? "";
  const whtDefault = whtQ.data && whtQ.data.party_id === whtParty ? whtQ.data.apply_default : false;
  const wht =
    deposit &&
    cur === "EGP" &&
    !whtDone &&
    (whtOn && whtOn.party === whtParty ? whtOn.on : (whtPrefer ?? whtDefault));
  const save = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      const rest = Math.round((v - take) * 100) / 100;
      if (rest > 0.005) {
        if (purpose !== "supplier_deposit" && purpose !== "supplier_balance" && !description.trim())
          throw new Error("اكتب تفاصيل الطلب");
        if (purpose === "supplier_balance" && !supplier) throw new Error("اختار المورد");
        if (purpose === "customer_withdrawal" && !customer) throw new Error("اختر العميل");
        if (purpose === "supplier_deposit" && !booking) throw new Error("اختر الحجز");
        if (purpose === "other" && !category) throw new Error("اختر نوع الصرف");
        if (purpose === "other" && !payeeName.trim()) throw new Error("اكتب اسم المستفيد");
        if (sourceKind === "cashbox" && !cashboxId) throw new Error("اختر الخزينة");
        if (sourceKind === "bank" && !useSaved && !payeeAccount.trim())
          throw new Error("اكتب رقم حساب أو محفظة المستفيد");
      }
      if (take > 0) {
        if (take > v + 0.001) throw new Error("اللي هيتخصم من الرصيد أكبر من المبلغ");
        if (take > poolBal + 0.001) throw new Error("المبلغ أكبر من رصيدنا عند المورد");
        if (balReason.trim().length < 2) throw new Error("اكتب سبب الخصم من الرصيد");
        await applyPool({
          key: poolKey,
          party: preview.data?.supplier_id ?? "",
          currency: cur,
          pool: "balance",
          items: [{ reservation: booking!.reservation_id, amount: take }],
          reason: balReason.trim(),
        });
        if (rest <= 0.005) return null;
      }
      const made = await createRequest({
        purpose,
        amount: rest,
        description: description.trim(),
        sourceKind,
        sourceAccount: sourceKind === "cashbox" ? cashboxId : null,
        category: purpose === "other" ? category : "",
        department,
        party:
          purpose === "customer_withdrawal"
            ? (customer?.id ?? null)
            : purpose === "supplier_balance"
              ? (supplier?.id ?? null)
              : null,
        reservation: purpose === "supplier_deposit" ? (booking?.reservation_id ?? null) : null,
        currency: cur,
        // the saved account is filled in on the server
        payeeName: useSaved ? "" : payeeName.trim(),
        payeeBank: useSaved ? "" : payeeBank.trim(),
        payeeAccount: useSaved ? "" : payeeAccount.trim(),
      });
      if (purpose === "supplier_deposit" && wht) {
        try {
          await setRequestWht(made.id, true);
        } catch (e) {
          toast.error(
            `الطلب ${made.ref} اتبعت، بس الخصم 3% ماتسجلش عليه: ${e instanceof Error ? e.message : ""} — علّمه من الطلب نفسه`,
          );
        }
      }
      return made;
    },
    onSuccess: (r) => {
      if (take > 0) {
        toast.success(`اتخصم ${formatMoney(take, cur)} من رصيدنا عند المورد`);
        void qc.invalidateQueries({ queryKey: ["fd"] });
        void qc.invalidateQueries({ queryKey: ["suppliers"] });
      }
      if (!r) {
        void qc.invalidateQueries({ queryKey: trKeys.all });
        onSent?.();
        onClose();
        return;
      }
      toast.success(`تم إرسال الطلب ${r.ref} — بانتظار موافقة المدير العام`);
      void qc.invalidateQueries({ queryKey: trKeys.all });
      if (onSent) onSent();
      else void navigate({ to: "/transfer-requests", search: { tab: "mine" } });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر إرسال الطلب"),
  });

  if (custody) return <CustodyRequestDialog onClose={onClose} onSent={onSent} />;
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
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="سبب التحويل">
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
            {!payFor && !withdrawFor && (
              <button
                type="button"
                role="radio"
                aria-checked={false}
                onClick={() => setCustody(true)}
                className="rounded-lg border p-3 text-start text-sm transition-colors hover:bg-muted"
              >
                <span className="block font-semibold">عهدة</span>
                <span className="text-xs text-muted-foreground">
                  فلوس تاخدها تصرف منها على شغل الشركة وتسوّيها بالفواتير قبل ميعاد تحدده.
                </span>
              </button>
            )}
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
                    <b dir="ltr">{booking.ref}</b> · {booking.title} ·{" "}
                    <CustomerLink
                      reservation={booking.reservation_id}
                      name={booking.customer_name}
                      newTab
                    />{" "}
                    · {dateAr(booking.start_date)}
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
              {/* the customer's side before paying the supplier (owner 2026-11-28) */}
              {booking && <CustomerBriefCard ids={[booking.reservation_id]} />}
            </div>
          )}

          {purpose === "supplier_balance" && (
            <div className="space-y-2 rounded-lg border p-3">
              {supplier ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p>
                    المورد:{" "}
                    <b>
                      <SupplierLink id={supplier.id} name={supplier.name} newTab />
                    </b>{" "}
                    <span dir="ltr" className="text-xs text-muted-foreground">
                      {supplier.code}
                    </span>
                  </p>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setSupplier(null)}>
                    تغيير
                  </Button>
                </div>
              ) : (
                <>
                  <Input
                    aria-label="ابحث عن المورد"
                    value={supplierSearch}
                    onChange={(e) => setSupplierSearch(e.target.value)}
                    placeholder="ابحث باسم المورد أو الفندق أو الكود"
                  />
                  {suppliers.error ? (
                    <ErrorBox error={suppliers.error} />
                  ) : (
                    <ul className="max-h-56 divide-y overflow-y-auto text-sm">
                      {(suppliers.data ?? []).map((x) => (
                        <li key={x.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSupplier(x);
                              setCurrency(x.currency);
                              if (!payeeName) setPayeeName(x.name);
                            }}
                            className="flex w-full items-center justify-between gap-2 px-2 py-2 text-start hover:bg-muted"
                          >
                            <span className="font-medium">{x.name}</span>
                            <span dir="ltr" className="text-xs text-muted-foreground">
                              {x.code} · {x.currency}
                            </span>
                          </button>
                        </li>
                      ))}
                      {suppliers.data?.length === 0 && (
                        <li className="py-3 text-center text-muted-foreground">
                          مفيش مورد بالاسم ده
                        </li>
                      )}
                    </ul>
                  )}
                </>
              )}
              <p className="text-xs text-muted-foreground">
                المبلغ بيفضل رصيد لينا عند المورد، والحسابات والمدير العام بيخصموا منه اللي علينا
                على حجوزاتنا معاه.
              </p>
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
          {(deposit || balanceFor) && (
            <NettingHint
              party={deposit ? preview.data?.supplier_id : supplier?.id}
              currency={cur}
              amount={parseAmount(amount) ?? undefined}
            />
          )}
          {deposit && cur === "EGP" && whtDone && (
            <p className="rounded-lg border border-sky-500/30 p-2 text-xs text-muted-foreground">
              الخصم 3% اتسجل على الحجز ده قبل كده — المطلوب للمورد هو الصافي بعد الخصم.
            </p>
          )}
          {deposit && cur === "EGP" && !whtDone && whtQ.data && (
            <WhtTick
              on={wht}
              onChange={(v) => setWhtOn({ party: whtParty, on: v })}
              rate={Number(whtQ.data.rate)}
              vat={whtQ.data.vat_inclusive}
              gross={whtGross}
              cur={cur}
            />
          )}
          {deposit && poolBal > 0 && (
            <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/8 p-3 text-sm">
              <p className="font-semibold">
                رصيدنا عند المورد {formatMoney(poolBal, cur)} — تخصم منه؟
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <TextField
                  label="اخصم من الرصيد"
                  inputMode="decimal"
                  dir="ltr"
                  value={fromBal}
                  onChange={(e) => setFromBal(e.target.value)}
                  placeholder="0"
                  className="w-36"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const v = parseAmount(amount) ?? booking?.remaining ?? 0;
                    setFromBal(String(Math.round(Math.min(poolBal, v) * 100) / 100));
                  }}
                >
                  أقصى حاجة
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setFromBal("")}>
                  من غير خصم
                </Button>
              </div>
              {take > 0 && (
                <>
                  <p className="text-muted-foreground">
                    هيتخصم {formatMoney(take, cur)} من الرصيد (يفضل{" "}
                    {formatMoney(Math.max(poolBal - take, 0), cur)})
                    {(parseAmount(amount) ?? 0) - take > 0.005
                      ? ` — والباقي ${formatMoney((parseAmount(amount) ?? 0) - take, cur)} يتطلب تحويل`
                      : " — ومفيش طلب تحويل"}
                  </p>
                  <TextField
                    label="سبب الخصم من الرصيد"
                    value={balReason}
                    onChange={(e) => setBalReason(e.target.value)}
                    placeholder="مثلًا: من رصيد ديسمبر"
                  />
                </>
              )}
            </div>
          )}
          {deposit && preview.data?.group && <GroupRoomNote g={preview.data.group} />}
          {deposit && (
            <div className="rounded-lg border border-lime/70 bg-lime/20 p-3 text-sm">
              <p className="mb-1 flex items-center gap-1.5 font-semibold">
                <FileText className="size-4" /> السبب اللي هيوصل للمدير العام (بيتكتب لوحده)
              </p>
              <p className="leading-relaxed text-foreground/90">{preview.data?.reason ?? "…"}</p>
            </div>
          )}
          <TextAreaField
            label={
              deposit || purpose === "supplier_balance"
                ? "ملاحظة إضافية (اختياري)"
                : "تفاصيل الطلب / السبب"
            }
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={1000}
            required={purpose !== "supplier_deposit" && purpose !== "supplier_balance"}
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
                  <Landmark className="size-4" /> هيتحول على الحساب المحفوظ للفندق / المورد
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
              {balanceFor && !saved && supPreview.data && (
                <p className="rounded-md bg-warn/10 p-2 text-xs">
                  مفيش حساب تحويل محفوظ للمورد ده بالعملة دي — اكتبه هنا.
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
                        : purpose === "supplier_balance"
                          ? (supplier?.name ?? "")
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

// ------------------------------------------------------------------ the sheet
/** Requests as a sheet: one line each, quick «موافقة» / «تحويل», and a side panel with the full request. */
export function RequestsSheet({
  rows,
  canApprove,
  canExecute,
}: {
  rows: readonly TransferRequest[];
  canApprove: boolean;
  canExecute: boolean;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [quick, setQuick] = useState<{ kind: "approve" | "execute"; t: TransferRequest } | null>(
    null,
  );
  const done = () => void qc.invalidateQueries({ queryKey: trKeys.all });
  const current = rows.find((r) => r.id === open) ?? null;
  const totals = rows.reduce<Record<string, number>>((a, r) => {
    a[r.currency] = (a[r.currency] ?? 0) + Number(r.amount);
    return a;
  }, {});
  return (
    <>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[900px] border-collapse text-sm">
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              {[
                "#",
                "رقم الطلب",
                "التاريخ",
                "النوع",
                "المستفيد",
                "الحجز / العميل",
                "المبلغ",
                "طلبه",
                "الحالة",
                "",
              ].map((h, i) => (
                <th
                  key={i}
                  className={cn(
                    "whitespace-nowrap border-b border-e px-3 py-2 text-start font-medium last:border-e-0",
                    i === 6 && "text-end",
                  )}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((t, i) => {
              const st = STATUS[t.status] ?? { label: t.status, tone: "muted" as const };
              return (
                <tr
                  key={t.id}
                  tabIndex={0}
                  onClick={() => setOpen(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setOpen(t.id);
                  }}
                  className={cn(
                    "cursor-pointer border-b even:bg-muted/25 hover:bg-primary/5 focus-visible:bg-primary/10 focus-visible:outline-none",
                    t.refund_due && "bg-bad/5",
                  )}
                >
                  <td className="border-e px-2 py-2 text-center text-xs tabular-nums text-muted-foreground">
                    {i + 1}
                  </td>
                  <td className="whitespace-nowrap border-e px-3 py-2 font-semibold text-primary">
                    <span dir="ltr">{t.ref}</span>
                  </td>
                  <td className="whitespace-nowrap border-e px-3 py-2 text-xs">
                    {dateAr(t.created_at.slice(0, 10))}
                  </td>
                  <td className="whitespace-nowrap border-e px-3 py-2">
                    {purposeLabel(t.purpose)}
                    {t.category && (
                      <span className="block text-xs text-muted-foreground">
                        {categoryLabel(t.category)}
                      </span>
                    )}
                  </td>
                  <td className="max-w-44 border-e px-3 py-2">
                    <p className="truncate font-medium">
                      <bdi>{t.payee_name || "—"}</bdi>
                    </p>
                    {t.payee_account && (
                      <p dir="ltr" className="truncate text-end text-xs text-muted-foreground">
                        {t.payee_bank} {t.payee_account}
                      </p>
                    )}
                  </td>
                  <td className="max-w-44 border-e px-3 py-2 text-xs">
                    {t.booking_ref ? (
                      <>
                        <span dir="ltr" className="font-medium">
                          {t.booking_ref}
                        </span>{" "}
                        <bdi className="text-muted-foreground">{t.booking_title}</bdi>
                      </>
                    ) : (
                      <bdi>{t.party_name || "—"}</bdi>
                    )}
                  </td>
                  <td className="whitespace-nowrap border-e px-3 py-2 text-end font-semibold tabular-nums">
                    {formatMoney(t.amount, t.currency)}
                    <span className="block text-xs font-normal text-muted-foreground">
                      من {t.approved_account_name || t.source_account_name || "البنك"}
                    </span>
                    {t.refund_due && (
                      <span className="block text-xs font-medium text-bad">
                        يرجع {formatMoney(refundDue(t), t.currency)}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap border-e px-3 py-2 text-xs">
                    {t.requested_by_name ?? "—"}
                  </td>
                  <td className="border-e px-3 py-2">
                    <span
                      className={cn(
                        "inline-block rounded px-1.5 py-0.5 text-[11px] leading-snug",
                        t.refund_due ? TONE["bad"] : TONE[st.tone],
                      )}
                    >
                      {t.refund_due ? "مستحق على المورد" : st.label}
                    </span>
                  </td>
                  <td
                    className="whitespace-nowrap px-2 py-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {canApprove && t.status === "pending" ? (
                      <Button
                        size="sm"
                        className="h-7 bg-good text-white hover:bg-good/90"
                        onClick={() => setQuick({ kind: "approve", t })}
                      >
                        <CheckCircle2 className="size-3.5" /> موافقة
                      </Button>
                    ) : canExecute && t.status === "approved" ? (
                      <Button
                        size="sm"
                        className="h-7"
                        onClick={() => setQuick({ kind: "execute", t })}
                      >
                        <ArrowLeftRight className="size-3.5" /> حوّل
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7"
                        onClick={() => setOpen(t.id)}
                      >
                        التفاصيل
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="bg-muted/60 text-sm font-semibold">
            {Object.entries(totals).map(([c, v]) => (
              <tr key={c} className="border-t">
                <td colSpan={6} className="px-3 py-2">
                  الإجمالي ({rows.filter((r) => r.currency === c).length} طلب)
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-end tabular-nums">
                  {formatMoney(v, c)}
                </td>
                <td colSpan={3} />
              </tr>
            ))}
          </tfoot>
        </table>
      </div>

      <Sheet open={!!current} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-lg">
          <SheetTitle className="sr-only">طلب التحويل {current?.ref}</SheetTitle>
          <SheetDescription className="sr-only">تفاصيل الطلب وحالته</SheetDescription>
          {current && (
            <div className="mt-6">
              <RequestCard t={current} canApprove={canApprove} canExecute={canExecute} />
            </div>
          )}
        </SheetContent>
      </Sheet>

      {quick?.kind === "approve" && (
        <ApproveDialog t={quick.t} onClose={() => setQuick(null)} onDone={done} />
      )}
      {quick?.kind === "execute" && (
        <ExecuteDialog t={quick.t} onClose={() => setQuick(null)} onDone={done} />
      )}
    </>
  );
}

/**
 * What the supplier may still be asked for on the WHOLE booking (every period), as the server computes
 * it — the request is refused above it whichever period it is opened from.
 */
function GroupRoomNote({ g }: { g: NonNullable<DepositPreview["group"]> }) {
  const room = g.request_room;
  const cur = g.currency;
  const row = (k: string, v: number | null | undefined, tone = "") =>
    v === null || v === undefined ? null : (
      <li className="flex justify-between gap-3">
        <span className="text-muted-foreground">{k}</span>
        <span className={cn("tabular-nums", tone)}>{formatMoney(Number(v), cur)}</span>
      </li>
    );
  return (
    <div className="rounded-lg border bg-muted/40 p-3 text-sm">
      <p className="font-semibold">
        {g.periods > 1
          ? `الحجز ده ${g.periods} فترات مع نفس المورد`
          : "المستحق للمورد على الحجز ده"}
        {g.periods > 1 && (
          <span className="ms-1 text-xs font-normal text-muted-foreground" dir="ltr">
            ({g.refs.join(" · ")})
          </span>
        )}
      </p>
      {g.status === "incomplete_cost" ? (
        <p className="mt-1 text-bad">
          تكلفة خدمة أو أكتر في الحجز ناقصة — مينفعش طلب لحد ما تتسجل.
        </p>
      ) : g.status === "mixed_customers" ? (
        <p className="mt-1 text-bad">الحجز المجمّع فيه أكتر من عميل — راجع الحسابات قبل الطلب.</p>
      ) : (
        <>
          {g.supplier_cost !== undefined && (
            <ul className="mt-1.5 space-y-0.5 text-xs">
              {row("تكلفة الحجز كله", g.supplier_cost)}
              {row("اتدفع منّا", g.supplier_paid_confirmed)}
              {row("اتحصّل في الفندق", g.direct_collected_confirmed)}
              {Number(g.offset_confirmed ?? 0) > 0 && row("مقاصة", g.offset_confirmed)}
              {Number(g.direct_collection_planned ?? 0) > 0 &&
                row(
                  `العميل يدفع لـ ${g.hotel_name || "الفندق"} مباشرة (مش علينا)`,
                  g.direct_collection_planned,
                  "text-muted-foreground",
                )}
              {row("المستحق علينا للمورد", g.supplier_payable ?? g.supplier_remaining_expected)}
              {Number(g.requests_open) > 0 && row("طلبات تحويل مفتوحة", g.requests_open)}
            </ul>
          )}
          <p className="mt-1.5 font-semibold">
            المتاح تطلبه دلوقتي على الحجز كله:{" "}
            <span className="tabular-nums text-primary">{formatMoney(Number(room ?? 0), cur)}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            السيستم بيرفض أي مبلغ أكبر من كده، من أي فترة في الحجز.
          </p>
        </>
      )}
    </div>
  );
}

/**
 * «ابعتله إن الفلوس اتحولت» (owner 2026-11-25): an executed supplier payment / customer refund told to the party by
 * email or WhatsApp — the amount, the date, the transfer number; never the transfer's picture.
 */
function TransferNotice({ t }: { t: TransferRequest }) {
  const toSupplier = t.purpose !== "customer_withdrawal";
  const last4 = (t.payee_account ?? "").replace(/\s+/g, "").slice(-4);
  const account = [t.payee_bank, last4 ? `حساب ينتهي بـ ${last4}` : ""].filter(Boolean).join(" — ");
  const amount = formatMoney(t.amount, t.currency);
  const date = t.executed_at ? dayText(t.executed_at, "ar") : "";
  const wa = [
    `${t.party_name ?? ""}`.trim() && `السادة الأفاضل / ${t.party_name}`,
    `نحيطكم علمًا بأنه تم ${toSupplier ? "تحويل" : "رد"} مبلغ ${amount}${account ? ` إلى حسابكم (${account})` : ""}${date ? ` بتاريخ ${date}` : ""}.`,
    t.transfer_ref ? `رقم التحويل: ${t.transfer_ref}` : "",
    t.booking_ref ? `وذلك عن الحجز رقم ${t.booking_ref}.` : "",
    "نرجو التكرم بتأكيد الاستلام.",
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-good/20 pt-2">
      <span className="text-xs text-muted-foreground">
        بلّغ {toSupplier ? "المورد" : "العميل"} (اختياري):
      </span>
      <EmailButton
        size="sm"
        req={{
          kind: toSupplier ? "supplier_payment" : "refund",
          partyId: t.party_id,
          reservationId: t.reservation_id || null,
          docRef: t.ref,
          context: (lang) => ({
            amount,
            transferNo: t.transfer_ref || undefined,
            date: t.executed_at ? dayText(t.executed_at, lang) : undefined,
            account:
              lang === "en"
                ? [t.payee_bank, last4 ? `account ending ${last4}` : ""]
                    .filter(Boolean)
                    .join(" — ") || undefined
                : account || undefined,
            ref: t.booking_ref || undefined,
          }),
        }}
      />
      <Button size="sm" variant="outline" asChild>
        <a href={`https://wa.me/?text=${encodeURIComponent(wa)}`} target="_blank" rel="noreferrer">
          <MessageCircle className="size-4" /> واتساب
        </a>
      </Button>
    </div>
  );
}
