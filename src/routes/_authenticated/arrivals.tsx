import { CustomerLink } from "@/features/customers/CustomerLink";
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Phone,
  Search,
  User,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { FormError, useDebounced } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { newKey } from "@/features/finance/model";
import { hbKeys } from "@/features/hotel-bookings/api";
import {
  arrivalsQuery,
  collectOnArrival,
  confirmCashbox,
  type ArrivalPending,
  type ArrivalRow,
} from "@/features/payments/api";

export const Route = createFileRoute("/_authenticated/arrivals")({
  head: () => ({
    meta: [
      { title: "تحصيل الوصول — Valley X" },
      {
        name: "description",
        content: "الحجوزات اللي باقيها يتحصّل عند الوصول في خزنة، وتأكيد مسؤول الخزنة.",
      },
    ],
  }),
  component: ArrivalsPage,
});

function ArrivalsPage() {
  const [account, setAccount] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const board = useQuery(arrivalsQuery(account, q));
  const d = board.data;
  const rows = d?.rows ?? [];
  const waiting = rows.filter((r) => r.pending.length > 0);
  const today = d?.today ?? "";
  const due = rows.filter((r) => r.pending.length === 0);
  return (
    <>
      <PageHeader
        title="تحصيل الوصول"
        description="الحجوزات اللي العميل هيدفع باقيها عند الوصول في خزنتنا. موظف الحجوزات يسجّل اللي اتحصّل، ومسؤول الخزنة يأكد إنه استلم الفلوس فتتسجل في الخزنة."
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {(d?.accounts.length ?? 0) > 0 && (
          <nav className="flex flex-wrap gap-1 rounded-xl border bg-card p-1" aria-label="الخزنة">
            {[
              { id: "", name: "كل الخزن", mine: false, custodian: null },
              ...(d?.accounts ?? []),
            ].map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAccount(a.id)}
                className={cn(
                  "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  account === a.id
                    ? "bg-primary-solid text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {a.name}
                {a.mine && <span className="ms-1 text-xs opacity-80">(خزنتي)</span>}
              </button>
            ))}
          </nav>
        )}
        <label className="relative min-w-64 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم الحجز، العميل أو الفندق"
            className="h-10 pe-9"
          />
        </label>
      </div>

      {board.error ? (
        <ErrorBox error={board.error} />
      ) : !d ? (
        <Loading label="جارٍ التحميل" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          مفيش تحصيل عند الوصول دلوقتي.
        </p>
      ) : (
        <div className="space-y-6">
          {waiting.length > 0 && (
            <section className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold">
                <Clock className="size-4 text-warn" /> مستني تأكيد الخزنة ({waiting.length})
              </h2>
              <ul className="grid gap-3 lg:grid-cols-2">
                {waiting.map((r) => (
                  <li key={r.reservation_id}>
                    <ArrivalCard r={r} today={today} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {due.length > 0 && (
            <section className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold">
                <Wallet className="size-4 text-primary" /> هيتحصّل عند الوصول ({due.length})
              </h2>
              <ul className="grid gap-3 lg:grid-cols-2">
                {due.map((r) => (
                  <li key={r.reservation_id}>
                    <ArrivalCard r={r} today={today} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}

function ArrivalCard({ r, today }: { r: ArrivalRow; today: string }) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["pay", "arrivals"] });
    void qc.invalidateQueries({ queryKey: hbKeys.all });
  };
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [receiver, setReceiver] = useState("");
  const [key, setKey] = useState(newKey);
  const [error, setError] = useState("");
  const [reject, setReject] = useState<ArrivalPending | null>(null);
  const isToday = r.start === today;
  const late = r.start < today;
  const collect = useMutation({
    mutationFn: async () => {
      const v = Number(amount);
      if (!(v > 0)) throw new Error("اكتب المبلغ");
      // more than what is left (owner 2026-12-07): allowed — the extra becomes the customer's balance
      if (receiver.trim().length < 2) throw new Error("اكتب اسم اللي استلم");
      await collectOnArrival({
        key,
        id: r.reservation_id,
        amount: v,
        receiver: receiver.trim(),
        note: "",
      });
    },
    onSuccess: () => {
      const extra = Math.round((Number(amount) - Math.max(r.outstanding, 0)) * 100) / 100;
      toast.success(
        extra > 0.005
          ? `اتسجل — ${formatMoney(extra, r.currency)} زيادة هتتحط رصيد لـ${r.customer} (مستني تأكيد مسؤول الخزنة)`
          : "اتسجل — مستني تأكيد مسؤول الخزنة",
      );
      setKey(newKey());
      setOpen(false);
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التسجيل"),
  });
  const confirm = useMutation({
    mutationFn: (doc: string) => confirmCashbox(doc, true, ""),
    onSuccess: () => {
      toast.success("اتأكد الاستلام في الخزنة");
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر التأكيد"),
  });

  return (
    <article
      className={cn(
        "flex h-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm",
        r.pending.length > 0 && "border-s-4 border-s-[oklch(0.75_0.14_75)]",
        r.pending.length === 0 && isToday && "border-s-4 border-s-primary",
        r.pending.length === 0 && late && "border-s-4 border-s-bad",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{r.title}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            <CalendarDays className="size-3.5" />
            {dateAr(r.start)}
            {isToday && (
              <span className="rounded bg-primary/10 px-1.5 text-xs text-primary">النهارده</span>
            )}
            {late && <span className="rounded bg-bad/10 px-1.5 text-xs text-bad">فات ميعاده</span>}·
            <Link
              to={r.kind === "service" ? "/service-bookings" : "/hotel-bookings"}
              search={{ open: r.reservation_id }}
              dir="ltr"
              className="text-primary hover:underline"
            >
              {r.ref}
            </Link>
          </p>
        </div>
        <div className="text-end">
          <p className="text-xs text-muted-foreground">يتحصّل في {r.account}</p>
          <p className="text-2xl font-bold tabular-nums">
            {formatMoney(r.outstanding, r.currency)}
          </p>
          <p className="text-xs text-muted-foreground">
            من {formatMoney(r.arrival_amount, r.currency)} عند الوصول
          </p>
          {(r.extra ?? 0) > 0 && (
            <p className="text-xs text-good">
              + {formatMoney(r.extra ?? 0, r.currency)} زيادة متوقعة (رصيد للعميل)
            </p>
          )}
        </div>
      </header>
      <p className="flex flex-wrap items-center gap-x-3 rounded-lg bg-muted/40 px-3 py-2 text-sm">
        <span className="flex items-center gap-1">
          <User className="size-3.5 text-muted-foreground" />{" "}
          <CustomerLink reservation={r.reservation_id} name={r.customer} />
        </span>
        {r.phone && (
          <a href={`tel:${r.phone}`} dir="ltr" className="flex items-center gap-1 text-primary">
            <Phone className="size-3.5" /> {r.phone}
          </a>
        )}
        {r.confirmed > 0 && (
          <span className="text-good">اتأكد قبل كده {formatMoney(r.confirmed, r.currency)}</span>
        )}
      </p>

      {r.pending.map((p) => (
        <div
          key={p.document_id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-sm"
        >
          <span>
            <b className="tabular-nums">{formatMoney(p.amount, r.currency)}</b> · استلمها{" "}
            {p.receiver}
            <span className="block text-xs text-muted-foreground">
              سجّلها {p.by ?? "—"} · {dateTimeAr(p.at)}
            </span>
          </span>
          {r.can_confirm ? (
            <span className="flex gap-1.5">
              <Button
                type="button"
                size="sm"
                disabled={confirm.isPending}
                onClick={() => confirm.mutate(p.document_id)}
              >
                <CheckCircle2 className="size-4" /> استلمت
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setReject(p)}>
                <XCircle className="size-4" /> موصلتش
              </Button>
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">مستني مسؤول الخزنة</span>
          )}
        </div>
      ))}

      {r.can_collect && r.outstanding > 0 && (
        <div className="mt-auto border-t pt-3">
          {!open ? (
            <Button
              type="button"
              variant={isToday || late ? "default" : "outline"}
              onClick={() => {
                // with the extra planned on arrival (owner 2026-12-15): it becomes his balance
                setAmount(String(Math.round((r.outstanding + (r.extra ?? 0)) * 100) / 100));
                setOpen(true);
              }}
            >
              <Wallet className="size-4" /> سجّل التحصيل
            </Button>
          ) : (
            <form
              className="grid items-end gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                setError("");
                collect.mutate();
              }}
            >
              <label className="block">
                <span className="mb-1 block text-xs text-muted-foreground">المبلغ</span>
                <Input
                  aria-label="مبلغ التحصيل"
                  type="number"
                  dir="ltr"
                  min={0}
                  className="h-9 tabular-nums"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-muted-foreground">اسم اللي استلم</span>
                <Input
                  aria-label="اسم المستلم"
                  maxLength={120}
                  className="h-9"
                  value={receiver}
                  onChange={(e) => setReceiver(e.target.value)}
                />
              </label>
              <span className="flex gap-1.5">
                <Button type="submit" disabled={collect.isPending}>
                  سجّل
                </Button>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  إلغاء
                </Button>
              </span>
              {Number(amount) - r.outstanding > 0.005 && (
                <p className="rounded-md bg-warn/15 p-2 text-xs sm:col-span-3">
                  فيه{" "}
                  <b className="tabular-nums">
                    {formatMoney(
                      Math.round((Number(amount) - r.outstanding) * 100) / 100,
                      r.currency,
                    )}
                  </b>{" "}
                  زيادة على الباقي — هتتحط رصيد لـ{r.customer} عندنا.
                </p>
              )}
              <div className="sm:col-span-3">
                <FormError message={error} />
              </div>
            </form>
          )}
        </div>
      )}

      {reject && (
        <ActionDialog
          title="الفلوس موصلتش للخزنة؟"
          description={`هيتلغي تحصيل ${formatMoney(reject.amount, r.currency)} من الخزنة ومن المدفوع على الحجز.`}
          submitLabel="أيوه، موصلتش"
          destructive
          needReason
          reasonLabel="السبب"
          onSubmit={async (reason) => {
            await confirmCashbox(reject.document_id, false, reason);
            toast.success("اتلغى التحصيل");
            refresh();
          }}
          onClose={() => setReject(null)}
        />
      )}
    </article>
  );
}
