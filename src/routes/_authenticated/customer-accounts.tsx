import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeftRight,
  BadgeCheck,
  Phone,
  Search,
  ScrollText,
  Settings2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { FormError, NoAccess, useDebounced } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { newKey, parseAmount, todayCairo } from "@/features/finance/model";
import {
  creditApprove,
  customerAccountsQuery,
  customerDeposit,
  hbKeys,
  partyNetting,
  setCustomerCredit,
  type BoardRow,
  type CustomerAccount,
} from "@/features/hotel-bookings/api";
import { useAccountsFor, useBoard } from "@/features/hotel-bookings/Pipeline";
import { paymentKind } from "@/features/hotel-bookings/model";

type Filter = "all" | "credit" | "cash" | "supplier";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "الكل" },
  { key: "credit", label: "كريديت" },
  { key: "cash", label: "كاش" },
  { key: "supplier", label: "عميل ومورد" },
];

export const Route = createFileRoute("/_authenticated/customer-accounts")({
  head: () => ({
    meta: [
      { title: "أرصدة العملاء والائتمان — Valley X" },
      {
        name: "description",
        content:
          "رصيد كل عميل، الحد الائتماني، شحن الرصيد، موافقات تجاوز الحد والمقاصة مع العملاء الموردين.",
      },
    ],
  }),
  component: CustomerAccountsPage,
});

function CustomerAccountsPage() {
  const { allows } = useAuth();
  const canManage = allows("hotel_bookings.manage");
  const isFinance = allows("receipts.create");
  const canSee = canManage || isFinance || allows("finance.view");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const q = useDebounced(search, 300).trim();
  const list = useQuery({ ...customerAccountsQuery(q), enabled: canSee });
  const hotels = useBoard("hotel", "", canSee);
  const services = useBoard("service", "", canSee);
  if (!canSee) return <NoAccess what="أرصدة العملاء" />;
  const holds = [...(hotels.data ?? []), ...(services.data ?? [])].filter((r) => r.credit_hold);
  const rows = (list.data ?? []).filter((a) =>
    filter === "all" ? true : filter === "supplier" ? a.is_supplier : a.payment_mode === filter,
  );

  return (
    <>
      <PageHeader
        title="أرصدة العملاء والائتمان"
        description="عميل كاش يدفع قبل الإرسال. عميل كريديت يشحن رصيدًا بتحويل (يُحتسب بعد تأكيد الحسابات)، والحجز يُخصم من رصيده ثم من حده الائتماني تلقائيًا؛ ما فوق الحد ينتظر موافقة الحسابات. العميل المورد: مستحقاته عندنا تتحول لرصيد بالمقاصة."
      />

      {holds.length > 0 && (
        <section className="mb-5 rounded-xl border-2 border-bad/30 bg-bad/5 p-4">
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-bad">
            <AlertTriangle className="size-4" /> حجوزات تجاوزت الحد الائتماني ({holds.length})
          </h2>
          <ul className="grid gap-2 lg:grid-cols-2">
            {holds.map((r) => (
              <li key={r.reservation_id}>
                <HoldRow r={r} canApprove={isFinance} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav className="flex gap-1 rounded-xl border bg-card p-1" aria-label="نوع العميل">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                filter === f.key
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </nav>
        <label className="relative min-w-64 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="بحث عن عميل"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="اسم العميل، الكود أو التليفون"
            className="h-10 pe-9"
          />
        </label>
      </div>

      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل الأرصدة" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          لا يوجد عملاء مطابقون.
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((a) => (
            <li key={a.id}>
              <AccountCard a={a} canDeposit={canManage || isFinance} isFinance={isFinance} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function HoldRow({ r, canApprove }: { r: BoardRow; canApprove: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 text-sm">
      <div>
        <p className="font-medium">
          <Link
            to={r.kind === "service" ? "/service-bookings" : "/hotel-bookings"}
            search={{ open: r.reservation_id }}
            className="text-primary hover:underline"
            dir="ltr"
          >
            {r.ref}
          </Link>{" "}
          · {r.customer_name}
        </p>
        <p className="text-xs text-muted-foreground">
          {r.title} · {dateAr(r.start_date)} · المطلوب {formatMoney(r.outstanding, r.currency)}
        </p>
      </div>
      {canApprove && (
        <Button size="sm" onClick={() => setOpen(true)}>
          <BadgeCheck className="size-4" /> موافقة
        </Button>
      )}
      {open && (
        <ActionDialog
          title="موافقة على تجاوز الحد الائتماني"
          description={`السماح بحجز ${r.ref} للعميل ${r.customer_name} رغم تجاوز الحد.`}
          submitLabel="موافقة"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={async (note) => {
            const x = await creditApprove(r.reservation_id, note);
            toast.success(x.auto_sent ? "تمت الموافقة وأُرسل الحجز" : "تمت الموافقة");
            void qc.invalidateQueries({ queryKey: hbKeys.all });
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function AccountCard({
  a,
  canDeposit,
  isFinance,
}: {
  a: CustomerAccount;
  canDeposit: boolean;
  isFinance: boolean;
}) {
  const [dialog, setDialog] = useState<"deposit" | "credit" | "netting" | null>(null);
  const { allows } = useAuth();
  const canStatement = allows("statements.view") || allows("finance.view");
  const credit = a.payment_mode === "credit";
  const cells: [string, number, string | undefined][] = [
    ["الرصيد", a.balance, a.balance > 0 ? "text-good" : undefined],
    ["شحن بانتظار التأكيد", a.pending_deposits, undefined],
    ...(credit
      ? ([
          ["الحد الائتماني", a.credit_limit ?? 0, undefined],
          ["المستخدم من الحد", a.used, a.used > 0 ? "text-bad" : undefined],
          ["المتاح للحجز", a.headroom, a.headroom > 0 ? "text-good" : "text-bad"],
        ] as [string, number, string | undefined][])
      : []),
  ];
  return (
    <article className="flex h-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{a.name}</h3>
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span dir="ltr">{a.code}</span>
            {a.phone && (
              <span dir="ltr" className="inline-flex items-center gap-1">
                <Phone className="size-3" /> {a.phone}
              </span>
            )}
          </p>
        </div>
        <div className="flex gap-1">
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-medium",
              credit ? "bg-primary/10 text-primary" : "bg-muted",
            )}
          >
            {credit ? "كريديت" : "كاش"}
          </span>
          {a.is_supplier && (
            <span className="rounded-full bg-warn/15 px-2 py-0.5 text-xs">مورد أيضًا</span>
          )}
        </div>
      </header>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {cells.map(([label, v, tone]) => (
          <div key={label} className="rounded-md bg-muted/50 p-2">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className={cn("font-semibold tabular-nums", tone)}>{formatMoney(v, a.currency)}</p>
          </div>
        ))}
        {a.is_supplier && a.supplier_owed > 0 && (
          <div className="rounded-md bg-warn/10 p-2">
            <p className="text-xs text-muted-foreground">مستحق له كمورد</p>
            <p className="font-semibold tabular-nums">{formatMoney(a.supplier_owed, a.currency)}</p>
          </div>
        )}
      </div>
      <div className="mt-auto flex flex-wrap gap-2">
        {canDeposit && (
          <Button size="sm" onClick={() => setDialog("deposit")}>
            <Wallet className="size-4" /> شحن رصيد
          </Button>
        )}
        {isFinance && (
          <Button size="sm" variant="outline" onClick={() => setDialog("credit")}>
            <Settings2 className="size-4" /> نوع التعامل والحد
          </Button>
        )}
        {isFinance && a.is_supplier && a.supplier_owed > 0 && (
          <Button size="sm" variant="outline" onClick={() => setDialog("netting")}>
            <ArrowLeftRight className="size-4" /> مقاصة لرصيد
          </Button>
        )}
        {canStatement && (
          <Button asChild size="sm" variant="ghost">
            <Link to="/balances" search={{ side: "customer", party: a.id, currency: a.currency }}>
              <ScrollText className="size-4" /> كشف حساب
            </Link>
          </Button>
        )}
      </div>
      {dialog === "deposit" && <DepositDialog a={a} onClose={() => setDialog(null)} />}
      {dialog === "credit" && <CreditDialog a={a} onClose={() => setDialog(null)} />}
      {dialog === "netting" && <NettingDialog a={a} onClose={() => setDialog(null)} />}
    </article>
  );
}

function useDone(onClose: () => void) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: hbKeys.all });
    void qc.invalidateQueries({ queryKey: ["hb", "customer-accounts"] });
    onClose();
  };
}

function DepositDialog({ a, onClose }: { a: CustomerAccount; onClose: () => void }) {
  const done = useDone(onClose);
  const { accounts, methods, error: loadError, loading } = useAccountsFor(a.currency);
  const [key] = useState(newKey);
  const [amount, setAmount] = useState("");
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [ref, setRef] = useState("");
  const [receiver, setReceiver] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const acc = accounts.find((x) => x.id === account);
  const kind = paymentKind(acc?.kind);
  const transferMethods = methods.filter((m) => m.kind !== "cash" && m.kind !== "hotel_direct");
  const cash = methods.find((m) => m.kind === "cash");
  const save = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (!acc) throw new Error("اختر الحساب أو الخزينة");
      const m = kind === "cash" ? cash?.id : method;
      if (!m) throw new Error("اختر طريقة التحويل");
      if (kind === "transfer" && !ref.trim()) throw new Error("اكتب رقم التحويل");
      if (kind === "cash" && !receiver.trim()) throw new Error("اكتب اسم مستلم المبلغ في الخزينة");
      return customerDeposit({
        key,
        party: a.id,
        amount: v,
        account: acc.id,
        method: m,
        transferRef: kind === "transfer" ? ref.trim() : "",
        receiver: kind === "cash" ? receiver.trim() : "",
        date,
        notes: notes.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(
        kind === "transfer"
          ? `تم تسجيل الشحن ${r.ref} — يُضاف للرصيد بعد تأكيد الحسابات للتحويل`
          : `تم شحن الرصيد ${r.ref}`,
      );
      done();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر شحن الرصيد"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle>شحن رصيد — {a.name}</DialogTitle>
        <DialogDescription>
          التحويل لا يُحتسب في الرصيد إلا بعد أن تؤكد الحسابات وصوله من «تأكيد التحويلات».
        </DialogDescription>
        {loadError ? (
          <ErrorBox error={loadError} />
        ) : loading ? (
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
              <TextField
                label={`المبلغ (${a.currency})`}
                inputMode="decimal"
                dir="ltr"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
              <TextField
                label="التاريخ"
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
              <SelectField
                label="الدفع تم على"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                className="sm:col-span-2"
                required
              >
                <option value="">اختر حساب الشركة أو الخزينة</option>
                {accounts.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.kind === "cashbox" ? "خزينة" : x.kind === "wallet" ? "محفظة" : "حساب"}:{" "}
                    {x.name}
                    {x.bank_name ? ` — ${x.bank_name}` : ""} {x.account_number}
                  </option>
                ))}
              </SelectField>
              {acc && kind === "transfer" && (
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
              {acc && kind === "cash" && (
                <TextField
                  label="اسم مستلم المبلغ"
                  value={receiver}
                  onChange={(e) => setReceiver(e.target.value)}
                  maxLength={200}
                  required
                />
              )}
              <TextField
                label="ملاحظات"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="sm:col-span-2"
                maxLength={500}
              />
            </div>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                إلغاء
              </Button>
              <Button type="submit" disabled={save.isPending}>
                شحن الرصيد
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CreditDialog({ a, onClose }: { a: CustomerAccount; onClose: () => void }) {
  const done = useDone(onClose);
  const [mode, setMode] = useState<"cash" | "credit">(
    a.payment_mode === "credit" ? "credit" : "cash",
  );
  const [limit, setLimit] = useState(String(a.credit_limit ?? 0));
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      const l = mode === "credit" ? parseAmount(limit) : null;
      if (mode === "credit" && (l === null || l < 0))
        throw new Error("اكتب الحد الائتماني (0 أو أكثر)");
      await setCustomerCredit(a.id, mode, l);
    },
    onSuccess: () => {
      toast.success("تم حفظ نوع التعامل");
      done();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>نوع التعامل — {a.name}</DialogTitle>
        <DialogDescription>
          كريديت: الحجز يُخصم من الرصيد ثم من الحد الائتماني تلقائيًا. الحد بعملة {a.currency}.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["cash", "كاش"],
                ["credit", "كريديت"],
              ] as const
            ).map(([k, v]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMode(k)}
                className={cn(
                  "rounded-lg border p-3 font-medium",
                  mode === k ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted",
                )}
              >
                {v}
              </button>
            ))}
          </div>
          {mode === "credit" && (
            <TextField
              label={`الحد الائتماني (${a.currency})`}
              inputMode="decimal"
              dir="ltr"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              required
            />
          )}
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              حفظ
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NettingDialog({ a, onClose }: { a: CustomerAccount; onClose: () => void }) {
  const done = useDone(onClose);
  const [key] = useState(newKey);
  const [amount, setAmount] = useState(String(a.supplier_owed));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (v > a.supplier_owed)
        throw new Error(`المبلغ أكبر من المستحق له (${formatMoney(a.supplier_owed, a.currency)})`);
      return partyNetting(key, a.id, a.currency, v, note.trim());
    },
    onSuccess: (r) => {
      toast.success(`تمت المقاصة ${r.ref} — أُضيف المبلغ لرصيد العميل`);
      done();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذرت المقاصة"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>مقاصة — {a.name}</DialogTitle>
        <DialogDescription>
          تسديد مستحقاته كمورد ({formatMoney(a.supplier_owed, a.currency)}) بتحويلها إلى رصيد له
          كعميل، بدون حركة نقدية.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <TextField
            label={`المبلغ (${a.currency})`}
            inputMode="decimal"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          <TextField
            label="ملاحظة"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
          />
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              تنفيذ المقاصة
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
