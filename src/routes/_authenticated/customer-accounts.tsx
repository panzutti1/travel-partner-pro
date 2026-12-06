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

import {
  useDone,
  DepositDialog,
  CreditDialog,
  NettingDialog,
} from "@/features/customers/AccountDialogs";
import { CustomerLink } from "@/features/customers/CustomerLink";

export const Route = createFileRoute("/_authenticated/customer-accounts")({
  head: () => ({
    meta: [
      { title: "أرصدة العملاء والائتمان — Valley X" },
      {
        name: "description",
        content:
          "رصيد كل عميل، الحد الائتماني، تسجيل الدفع، موافقات تجاوز الحد والمقاصة مع العملاء الموردين.",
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
                  ? "bg-primary-solid text-primary-foreground shadow-sm"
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
          · <CustomerLink id={r.customer_id} name={r.customer_name} />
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
    ["دفع مستني التأكيد", a.pending_deposits, undefined],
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
          <h3 className="font-semibold">
            <CustomerLink id={a.id} name={a.name} />
          </h3>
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
            <Wallet className="size-4" /> تسجيل دفع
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
