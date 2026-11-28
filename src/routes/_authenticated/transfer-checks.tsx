import { CustomerLink } from "@/features/customers/CustomerLink";
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  Copy,
  Hotel,
  Landmark,
  Phone,
  Search,
  User,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import {
  hbKeys,
  transferChecksQuery,
  verifyTransfer,
  type TransferCheck,
  type TransferStatus,
} from "@/features/hotel-bookings/api";

type SearchParams = { status?: TransferStatus };
const STATUSES: { key: TransferStatus; label: string }[] = [
  { key: "pending", label: "بانتظار التأكيد" },
  { key: "confirmed", label: "تم التأكيد" },
  { key: "rejected", label: "لم يصل (مرفوض)" },
];

export const Route = createFileRoute("/_authenticated/transfer-checks")({
  validateSearch: (s: Record<string, unknown>): SearchParams =>
    s["status"] === "confirmed" || s["status"] === "rejected" || s["status"] === "pending"
      ? { status: s["status"] }
      : {},
  head: () => ({
    meta: [
      { title: "تأكيد التحويلات — Valley X" },
      {
        name: "description",
        content: "الحسابات تؤكد وصول التحويلات البنكية المسجلة على حجوزات الفنادق.",
      },
    ],
  }),
  component: TransferChecksPage,
});

function TransferChecksPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const status = params.status ?? "pending";
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const can = allows("transfers.verify");
  const list = useQuery({ ...transferChecksQuery(status, q), enabled: can });
  const pending = useQuery({ ...transferChecksQuery("pending", ""), enabled: can });
  if (!can) return <NoAccess what="تأكيد التحويلات" />;
  return (
    <>
      <PageHeader
        title="تأكيد التحويلات"
        description="كل تحويل بنكي يسجله فريق الحجوزات يظهر هنا. راجع كشف الحساب: لو المبلغ وصل اضغط «وصل التحويل»، ولو لم يصل اضغط «لم يصل» فيُلغى المبلغ من الحساب ومن المدفوع على الحجز ويظهر تنبيه لفريق الحجوزات."
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav className="flex gap-1 rounded-xl border bg-card p-1" aria-label="حالة التحويلات">
          {STATUSES.map((s) => {
            const active = s.key === status;
            const count = s.key === "pending" ? (pending.data?.length ?? 0) : 0;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => void navigate({ search: { status: s.key } })}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {s.label}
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
        <label className="relative min-w-64 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم التحويل، رقم الحجز، العميل أو المبلغ"
            className="h-10 pe-9"
          />
        </label>
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل التحويلات" />
      ) : list.data.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          {status === "pending" ? "لا توجد تحويلات تنتظر التأكيد." : "لا توجد تحويلات هنا."}
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {groupTransfers(list.data).map((g) => (
            <li key={g[0]!.document_id}>
              {g.length === 1 ? <TransferCard t={g[0]!} /> : <TransferGroupCard rows={g} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * One bank transfer that paid several bookings (a booking with several hotels) is saved as one receipt per
 * booking, all with the same transfer number: the page shows it as ONE transfer — the bank statement has one
 * line for it — and a single answer («وصل» / «لم يصل») covers all its receipts.
 */
function groupTransfers(rows: readonly TransferCheck[]): TransferCheck[][] {
  const out: TransferCheck[][] = [];
  const at = new Map<string, TransferCheck[]>();
  for (const t of rows) {
    const ref = (t.transfer_ref ?? "").trim();
    if (!ref || !t.reservation_id) {
      out.push([t]);
      continue;
    }
    const key = [ref, t.account_name, t.doc_date, t.customer_name, t.status].join("|");
    const g = at.get(key);
    if (g) g.push(t);
    else {
      const n = [t];
      at.set(key, n);
      out.push(n);
    }
  }
  return out;
}

function TransferGroupCard({ rows }: { rows: readonly TransferCheck[] }) {
  const t = rows[0]!;
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<"yes" | "no" | null>(null);
  const done = () => void qc.invalidateQueries({ queryKey: hbKeys.all });
  const total = rows.reduce((s, r) => s + Number(r.amount), 0);
  const copy = () =>
    void navigator.clipboard
      ?.writeText(t.transfer_ref)
      .then(() => toast.success("تم نسخ رقم التحويل"))
      .catch(() => undefined);
  return (
    <article
      className={cn(
        "flex h-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm",
        t.status === "pending" && "border-s-4 border-s-[oklch(0.75_0.14_75)]",
        t.status === "confirmed" && "border-s-4 border-s-good",
        t.status === "rejected" && "border-s-4 border-s-bad",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-2xl font-bold tabular-nums">{formatMoney(total, t.currency)}</p>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <Landmark className="size-3.5" />
            {t.account_name}
            {t.bank_name && ` — ${t.bank_name}`}
          </p>
          <p className="mt-1 text-xs font-medium text-primary">
            تحويل واحد موزّع على {rows.length} حجوزات
          </p>
        </div>
        <div className="text-end">
          <p className="text-xs text-muted-foreground">رقم التحويل ({t.method})</p>
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 font-mono text-base font-semibold hover:bg-muted/70"
            title="نسخ"
            dir="ltr"
          >
            {t.transfer_ref}
            <Copy className="size-3.5 text-muted-foreground" />
          </button>
          <p className="mt-1 text-xs text-muted-foreground">تاريخ التحويل {dateAr(t.doc_date)}</p>
        </div>
      </header>

      <div className="grid gap-1 rounded-lg bg-muted/40 p-3 text-sm">
        <p className="flex flex-wrap items-center gap-x-2">
          <User className="size-3.5 text-muted-foreground" />{" "}
          <CustomerLink reservation={t.reservation_id} name={t.customer_name} />
          {t.customer_phone && (
            <span dir="ltr" className="inline-flex items-center gap-1 text-muted-foreground">
              <Phone className="size-3" /> {t.customer_phone}
            </span>
          )}
        </p>
        <ul className="mt-1 divide-y">
          {rows.map((r) => (
            <li key={r.document_id} className="flex flex-wrap items-center gap-x-2 py-1">
              <Hotel className="size-3.5 text-muted-foreground" />
              <span className="font-medium">{r.hotel_name ?? "—"}</span>
              <Link
                to={
                  r.check_in && r.check_in === r.check_out ? "/service-bookings" : "/hotel-bookings"
                }
                search={{ open: r.reservation_id! }}
                dir="ltr"
                className="text-primary hover:underline"
              >
                {r.booking_ref}
              </Link>
              <span className="ms-auto tabular-nums text-muted-foreground">
                {formatMoney(Number(r.amount), r.currency)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-xs text-muted-foreground">
        سجّله {t.recorded_by ?? "—"} · {dateTimeAr(t.recorded_at)}
      </p>

      {t.status === "pending" ? (
        <div className="mt-auto flex flex-wrap gap-2">
          <Button
            className="flex-1 bg-good text-white hover:bg-good/90"
            onClick={() => setDialog("yes")}
          >
            <CheckCircle2 className="size-4" /> وصل التحويل
          </Button>
          <Button
            variant="outline"
            className="flex-1 border-bad/40 text-bad"
            onClick={() => setDialog("no")}
          >
            <XCircle className="size-4" /> لم يصل
          </Button>
        </div>
      ) : (
        <p
          className={cn(
            "mt-auto flex flex-wrap items-center gap-1 rounded-md p-2 text-sm",
            t.status === "confirmed" ? "bg-good/10 text-good" : "bg-bad/10 text-bad",
          )}
        >
          {t.status === "confirmed" ? (
            <BadgeCheck className="size-4" />
          ) : (
            <XCircle className="size-4" />
          )}
          {t.status === "confirmed" ? "تم التأكيد" : "لم يصل — تم إلغاء المبلغ"}
          {t.reviewed_by && (
            <span className="text-xs text-muted-foreground">
              · {t.reviewed_by} · {t.reviewed_at ? dateTimeAr(t.reviewed_at) : ""}
            </span>
          )}
          {t.note && <span className="w-full text-xs text-foreground">السبب/ملاحظة: {t.note}</span>}
        </p>
      )}

      {dialog === "yes" && (
        <ActionDialog
          title="تأكيد وصول التحويل"
          description={`تأكيد أن ${formatMoney(total, t.currency)} برقم ${t.transfer_ref} وصل فعلًا إلى ${t.account_name} (موزّعة على ${rows.length} حجوزات).`}
          submitLabel="وصل التحويل"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={async (note) => {
            for (const r of rows) await verifyTransfer(r.document_id, true, note);
            toast.success("تم تأكيد التحويل");
            done();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "no" && (
        <ActionDialog
          title="التحويل لم يصل"
          description={`سيُلغى ${formatMoney(total, t.currency)} من ${t.account_name} ومن المدفوع على الحجوزات الـ ${rows.length}، ويظهر تنبيه لفريق الحجوزات بالسبب.`}
          submitLabel="تأكيد: لم يصل"
          destructive
          needReason
          reasonLabel="السبب (يظهر لفريق الحجوزات)"
          onSubmit={async (reason) => {
            for (const r of rows) await verifyTransfer(r.document_id, false, reason);
            toast.success("تم إلغاء المبلغ وإبلاغ فريق الحجوزات");
            done();
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </article>
  );
}

function TransferCard({ t }: { t: TransferCheck }) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<"yes" | "no" | null>(null);
  const done = () => void qc.invalidateQueries({ queryKey: hbKeys.all });
  const copy = () =>
    void navigator.clipboard
      ?.writeText(t.transfer_ref)
      .then(() => toast.success("تم نسخ رقم التحويل"))
      .catch(() => undefined);
  return (
    <article
      className={cn(
        "flex h-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm",
        t.status === "pending" && "border-s-4 border-s-[oklch(0.75_0.14_75)]",
        t.status === "confirmed" && "border-s-4 border-s-good",
        t.status === "rejected" && "border-s-4 border-s-bad",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-2xl font-bold tabular-nums">{formatMoney(t.amount, t.currency)}</p>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <Landmark className="size-3.5" />
            {t.account_name}
            {t.bank_name && ` — ${t.bank_name}`}
            {t.account_number && (
              <span dir="ltr" className="ms-1">
                {t.account_number}
              </span>
            )}
          </p>
        </div>
        <div className="text-end">
          <p className="text-xs text-muted-foreground">رقم التحويل ({t.method})</p>
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 font-mono text-base font-semibold hover:bg-muted/70"
            title="نسخ"
            dir="ltr"
          >
            {t.transfer_ref}
            <Copy className="size-3.5 text-muted-foreground" />
          </button>
          <p className="mt-1 text-xs text-muted-foreground">تاريخ التحويل {dateAr(t.doc_date)}</p>
        </div>
      </header>

      <div className="grid gap-1 rounded-lg bg-muted/40 p-3 text-sm">
        <p className="flex flex-wrap items-center gap-x-2">
          {t.reservation_id ? (
            <>
              <Hotel className="size-3.5 text-muted-foreground" />
              <span className="font-medium">{t.hotel_name ?? "—"}</span>
              <span className="text-muted-foreground">·</span>
              <Link
                to={
                  t.check_in && t.check_in === t.check_out ? "/service-bookings" : "/hotel-bookings"
                }
                search={{ open: t.reservation_id }}
                dir="ltr"
                className="text-primary hover:underline"
              >
                {t.booking_ref}
              </Link>
            </>
          ) : (
            <>
              <Wallet className="size-3.5 text-muted-foreground" />
              <span className="font-medium">شحن رصيد للعميل</span>
              <span className="text-xs text-muted-foreground">(يُضاف للرصيد بعد التأكيد)</span>
            </>
          )}
        </p>
        <p className="flex flex-wrap items-center gap-x-2">
          <User className="size-3.5 text-muted-foreground" />{" "}
          <CustomerLink reservation={t.reservation_id} name={t.customer_name} />
          {t.customer_phone && (
            <span dir="ltr" className="inline-flex items-center gap-1 text-muted-foreground">
              <Phone className="size-3" /> {t.customer_phone}
            </span>
          )}
        </p>
        {t.check_in && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <CalendarDays className="size-3.5" /> {dateAr(t.check_in)} ← {dateAr(t.check_out)}
          </p>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        سجّله {t.recorded_by ?? "—"} · {dateTimeAr(t.recorded_at)}
      </p>

      {t.status === "pending" ? (
        <div className="mt-auto flex flex-wrap gap-2">
          <Button
            className="flex-1 bg-good text-white hover:bg-good/90"
            onClick={() => setDialog("yes")}
          >
            <CheckCircle2 className="size-4" /> وصل التحويل
          </Button>
          <Button
            variant="outline"
            className="flex-1 border-bad/40 text-bad"
            onClick={() => setDialog("no")}
          >
            <XCircle className="size-4" /> لم يصل
          </Button>
        </div>
      ) : (
        <p
          className={cn(
            "mt-auto flex flex-wrap items-center gap-1 rounded-md p-2 text-sm",
            t.status === "confirmed" ? "bg-good/10 text-good" : "bg-bad/10 text-bad",
          )}
        >
          {t.status === "confirmed" ? (
            <BadgeCheck className="size-4" />
          ) : (
            <XCircle className="size-4" />
          )}
          {t.status === "confirmed" ? "تم التأكيد" : "لم يصل — تم إلغاء المبلغ"}
          {t.reviewed_by && (
            <span className="text-xs text-muted-foreground">
              · {t.reviewed_by} · {t.reviewed_at ? dateTimeAr(t.reviewed_at) : ""}
            </span>
          )}
          {t.note && <span className="w-full text-xs text-foreground">السبب/ملاحظة: {t.note}</span>}
          {t.reversal_ref && (
            <span className="w-full text-xs text-muted-foreground">
              سند العكس <span dir="ltr">{t.reversal_ref}</span>
            </span>
          )}
        </p>
      )}
      {t.status === "pending" && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="size-3" />{" "}
          {t.reservation_id
            ? "تنفيذ هذا الحجز ينتظر مراجعتك."
            : "الرصيد لا يُحتسب للعميل قبل مراجعتك."}
        </p>
      )}

      {dialog === "yes" && (
        <ActionDialog
          title="تأكيد وصول التحويل"
          description={`تأكيد أن ${formatMoney(t.amount, t.currency)} برقم ${t.transfer_ref} وصل فعلًا إلى ${t.account_name}.`}
          submitLabel="وصل التحويل"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={async (note) => {
            await verifyTransfer(t.document_id, true, note);
            toast.success("تم تأكيد التحويل");
            done();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "no" && (
        <ActionDialog
          title="التحويل لم يصل"
          description={`سيُلغى ${formatMoney(t.amount, t.currency)} من ${t.account_name} ${t.reservation_id ? `ومن المدفوع على الحجز ${t.booking_ref}` : "ولن يُضاف لرصيد العميل"}، ويظهر تنبيه لفريق الحجوزات بالسبب.`}
          submitLabel="تأكيد: لم يصل"
          destructive
          needReason
          reasonLabel="السبب (يظهر لفريق الحجوزات)"
          onSubmit={async (reason) => {
            await verifyTransfer(t.document_id, false, reason);
            toast.success("تم إلغاء المبلغ وإبلاغ فريق الحجوزات");
            done();
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </article>
  );
}
