// Where the booking's CUSTOMER stands, next to what we owe the supplier (owner 2026-11-28: «قبل ما يعمل طلب
// التحويل يشوف العميل دفع كام وعلى كام، اسم الشركة، الشركة دي عليها ديون … بيانات واضحة كفاية إنهم يقدروا ياخدوا
// قرارات»). Shown in «مستحقات الدفع», the new transfer request and the GM's approval card. Read-only.
import { queryOptions, useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { dateAr, formatMoney } from "@/features/operations/model";
import { CustomerLink } from "@/features/customers/CustomerLink";

export type Brief = {
  customer_id: string;
  customer: string;
  mode: string;
  credit_limit: number | null;
  currency: string;
  total: number;
  paid: number;
  pending: number;
  at_supplier: number;
  due_date: string | null;
  pay_way: string;
  late: boolean;
  owes_all: number;
  opening_debt: number;
  balance: number;
};

export function customerBriefQuery(ids: readonly string[]) {
  const key = [...new Set(ids)].sort();
  return queryOptions({
    queryKey: ["customer-brief", key] as const,
    enabled: key.length > 0,
    queryFn: async (): Promise<Record<string, Brief>> => {
      const r = await supabase.rpc("booking_customer_brief" as never, { _ids: key } as never);
      if (r.error) throw new Error(r.error.message || "تعذر تحميل موقف العميل.");
      const raw = (r.data ?? {}) as Record<string, Record<string, unknown>>;
      const out: Record<string, Brief> = {};
      for (const [id, x] of Object.entries(raw)) {
        const n = (k: string) => Number(x[k] ?? 0);
        out[id] = {
          ...(x as unknown as Brief),
          credit_limit: x["credit_limit"] == null ? null : n("credit_limit"),
          total: n("total"),
          paid: n("paid"),
          pending: n("pending"),
          at_supplier: n("at_supplier"),
          owes_all: n("owes_all"),
          opening_debt: n("opening_debt"),
          balance: n("balance"),
        };
      }
      return out;
    },
  });
}

/** One customer over several bookings of a group (periods): money added up, the customer's own figures once. */
export function mergeBriefs(
  all: Record<string, Brief> | undefined,
  ids: readonly string[],
): Brief | null {
  const list = ids.map((i) => all?.[i]).filter((x): x is Brief => !!x);
  if (!list.length) return null;
  const sum = (k: "total" | "paid" | "pending" | "at_supplier") =>
    Math.round(list.reduce((s, x) => s + x[k], 0) * 100) / 100;
  const late = list.some((x) => x.late);
  const due =
    list
      .map((x) => x.due_date)
      .filter(Boolean)
      .sort()[0] ?? null;
  return {
    ...list[0]!,
    total: sum("total"),
    paid: sum("paid"),
    pending: sum("pending"),
    at_supplier: sum("at_supplier"),
    late,
    due_date: due,
  };
}

const WAY: Record<string, string> = {
  transfer: "تحويل",
  cash: "كاش",
  arrival: "عند الوصول",
  hotel: "عند المورد",
};

/** What is still owed to us on these bookings (not counting what he pays the supplier directly). */
export const briefLeft = (b: Brief) =>
  Math.max(Math.round((b.total - b.paid - b.at_supplier) * 100) / 100, 0);

function Chip({
  tone,
  children,
}: {
  tone: "bad" | "warn" | "good" | "muted";
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-medium",
        tone === "bad" && "bg-bad/10 text-bad",
        tone === "warn" && "bg-amber-500/15 text-amber-800 dark:text-amber-200",
        tone === "good" && "bg-good/10 text-good",
        tone === "muted" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** The chips: how he pays, his debts, his balance — what a decision needs at a glance. */
function Flags({ b }: { b: Brief }) {
  const left = briefLeft(b);
  const other = Math.max(Math.round((b.owes_all - left) * 100) / 100, 0);
  const m = (n: number) => formatMoney(n, b.currency);
  return (
    <span className="flex flex-wrap gap-1">
      <Chip tone="muted">
        {b.mode === "credit"
          ? `كريديت${b.credit_limit ? ` · حد ${m(b.credit_limit)}` : ""}`
          : "كاش"}
      </Chip>
      {left <= 0.005 ? (
        <Chip tone="good">العميل دفع نصيبنا كله</Chip>
      ) : b.late ? (
        <Chip tone="bad">ميعاد دفع العميل فات ({b.due_date ? dateAr(b.due_date) : "—"})</Chip>
      ) : null}
      {b.pending > 0.005 && <Chip tone="warn">تحويل مستني تأكيد الحسابات {m(b.pending)}</Chip>}
      {other > 0.005 && <Chip tone="bad">عليه في حجوزات تانية {m(other)}</Chip>}
      {b.opening_debt > 0.005 && <Chip tone="bad">رصيد مدين سابق {m(b.opening_debt)}</Chip>}
      {b.balance > 0.005 && <Chip tone="good">رصيده عندنا {m(b.balance)}</Chip>}
    </span>
  );
}

/** Compact, under the booking in «مستحقات الدفع». */
export function CustomerBriefLine({ b }: { b: Brief | null }) {
  if (!b) return null;
  const m = (n: number) => formatMoney(n, b.currency);
  const left = briefLeft(b);
  return (
    <div className="mt-1 space-y-1 text-[11px]">
      <p className="text-muted-foreground">
        العميل دفع <b className="tabular-nums text-foreground">{m(b.paid)}</b> من{" "}
        <b className="tabular-nums text-foreground">{m(b.total)}</b>
        {b.at_supplier > 0.005 && <> · هيدفع عند المورد {m(b.at_supplier)}</>}
        {left > 0.005 && (
          <>
            {" "}
            · باقي عليه{" "}
            <b className={cn("tabular-nums", b.late ? "text-bad" : "text-foreground")}>{m(left)}</b>
          </>
        )}
      </p>
      <Flags b={b} />
    </div>
  );
}

/** Full card: the new transfer request and the GM's approval. */
export function CustomerBriefCard({
  ids,
  title = "موقف العميل",
}: {
  ids: readonly string[];
  title?: string;
}) {
  const q = useQuery(customerBriefQuery(ids));
  const b = mergeBriefs(q.data, ids);
  if (q.isLoading) return <p className="text-xs text-muted-foreground">جارٍ تحميل موقف العميل…</p>;
  if (q.error || !b) return null;
  const m = (n: number) => formatMoney(n, b.currency);
  const left = briefLeft(b);
  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <CustomerLink id={b.customer_id} name={b.customer} newTab className="font-medium" />
      </p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">إجمالي الحجز</dt>
          <dd className="font-semibold tabular-nums">{m(b.total)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">دفع لينا</dt>
          <dd className="font-semibold tabular-nums text-good">{m(b.paid)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">هيدفع عند المورد</dt>
          <dd className="font-semibold tabular-nums">{m(b.at_supplier)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">باقي عليه لينا</dt>
          <dd
            className={cn(
              "font-semibold tabular-nums",
              left > 0.005 && (b.late ? "text-bad" : "text-amber-700"),
            )}
          >
            {m(left)}
          </dd>
        </div>
      </dl>
      {left > 0.005 && (b.due_date || b.pay_way) && (
        <p className="text-xs text-muted-foreground">
          الباقي {WAY[b.pay_way] ? `${WAY[b.pay_way]} ` : ""}
          {b.due_date ? `ميعاده ${dateAr(b.due_date)}` : ""}
          {b.late ? " — فات ميعاده" : ""}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        عليه في كل حجوزاته <b className="tabular-nums text-foreground">{m(b.owes_all)}</b>
        {b.opening_debt > 0.005 && (
          <>
            {" "}
            + رصيد مدين سابق <b className="tabular-nums text-bad">{m(b.opening_debt)}</b>
          </>
        )}
      </p>
      <Flags b={b} />
    </div>
  );
}
