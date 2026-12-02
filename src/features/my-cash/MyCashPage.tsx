// «خزنتي» — the responsible employee's own account(s): balance, movements, the money coming in and its confirmation.
// He cancels / edits nothing (owner 2026-12-02); confirming goes through transfer_verify, which the server allows on
// his account only to him and the general manager.
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock, Wallet, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ActionDialog } from "@/features/operations/components";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import {
  canAnswer,
  confirmMoney,
  fmt,
  myAccountsQuery,
  myChecksQuery,
  myMovementsQuery,
  type MyAccount,
  type MyCheck,
} from "./api";

const KIND: Record<string, string> = { cashbox: "خزنة", bank: "حساب بنكي", wallet: "محفظة" };
const STATUS: Record<string, string> = { pending: "مستني تأكيدك", confirmed: "وصل", rejected: "موصلش" };
const TABS = [
  { k: "pending", l: "مستني تأكيدك" },
  { k: "confirmed", l: "اتأكد" },
  { k: "rejected", l: "موصلش" },
  { k: "moves", l: "حركات الحساب" },
] as const;

export function MyCashPage() {
  const accounts = useQuery(myAccountsQuery);
  const [picked, setPicked] = useState<string | null>(null);
  if (accounts.error) return <ErrorBox error={accounts.error} />;
  if (!accounts.data) return <Loading label="جارٍ التحميل" />;
  const list = accounts.data;
  if (list.length === 0)
    return (
      <>
        <PageHeader title="خزنتي" />
        <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
          إنت مش مسؤول عن أي خزنة أو حساب دلوقتي. المدير العام هو اللي بيعيّن المسؤول.
        </p>
      </>
    );
  const acc = list.find((a) => a.id === picked) ?? list[0];
  if (!acc) return null;
  return (
    <>
      <PageHeader
        title="خزنتي"
        description="الحساب اللي إنت مسؤول عنه: رصيده وحركاته والفلوس اللي داخلة عليه. أكّد الفلوس لما توصل فعلًا."
      />
      {list.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {list.map((a) => (
            <Button
              key={a.id}
              size="sm"
              variant={a.id === acc.id ? "default" : "outline"}
              onClick={() => setPicked(a.id)}
            >
              {a.name}
              {a.pending_count > 0 && (
                <span className="ms-1 rounded-full bg-amber-500 px-1.5 text-xs text-white">{a.pending_count}</span>
              )}
            </Button>
          ))}
        </div>
      )}
      <AccountView key={acc.id} a={acc} />
    </>
  );
}

function Card({ icon, label, value, tone }: { icon: ReactNode; label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {icon}
        {label}
      </div>
      <div dir="ltr" className={`mt-1 text-end text-xl font-bold ${tone ?? ""}`}>
        {value}
      </div>
    </div>
  );
}

function AccountView({ a }: { a: MyAccount }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["k"]>(a.pending_count > 0 ? "pending" : "moves");
  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-4 text-sm">
        <div className="text-lg font-semibold">{a.name}</div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
          <span>{KIND[a.kind] ?? a.kind}</span>
          <span>{a.currency}</span>
          {a.bank_name && <span>{a.bank_name}</span>}
          {a.account_number && <span dir="ltr">{a.account_number}</span>}
          {a.iban && <span dir="ltr">{a.iban}</span>}
          {a.holder_name && <span>باسم: {a.holder_name}</span>}
          {!a.is_active && <span className="text-red-600">ملغي</span>}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card icon={<Wallet className="size-4" />} label="الرصيد المؤكد" value={fmt(a.balance, a.currency)} />
        <Card
          icon={<Clock className="size-4" />}
          label={`مستني تأكيدك (${a.pending_count})`}
          value={fmt(a.pending_amount, a.currency)}
          tone={a.pending_count > 0 ? "text-amber-600" : ""}
        />
        <Card icon={<ArrowDownLeft className="size-4" />} label="إجمالي اللي دخل" value={fmt(a.inflow, a.currency)} />
        <Card icon={<ArrowUpRight className="size-4" />} label="إجمالي اللي خرج" value={fmt(a.outflow, a.currency)} />
      </div>
      <div className="flex flex-wrap gap-2 border-b pb-2">
        {TABS.map((t) => (
          <Button key={t.k} size="sm" variant={tab === t.k ? "default" : "ghost"} onClick={() => setTab(t.k)}>
            {t.l}
          </Button>
        ))}
      </div>
      {tab === "moves" ? <Movements a={a} /> : <Checks a={a} status={tab} />}
    </div>
  );
}

function Checks({ a, status }: { a: MyAccount; status: string }) {
  const q = useQuery(myChecksQuery(a.id, status));
  const qc = useQueryClient();
  const [answer, setAnswer] = useState<{ c: MyCheck; ok: boolean } | null>(null);
  const done = async () => {
    await qc.invalidateQueries({ queryKey: ["my-cash"] });
  };
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  if (q.data.length === 0)
    return <p className="py-8 text-center text-muted-foreground">مفيش حاجة هنا.</p>;
  return (
    <>
      <div className="overflow-x-auto rounded-xl border">
        <table className="vx-stack w-full text-sm">
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th className="p-2 text-start">المبلغ</th>
              <th className="p-2 text-start">العميل</th>
              <th className="p-2 text-start">الحجز</th>
              <th className="p-2 text-start">رقم التحويل</th>
              <th className="p-2 text-start">الطريقة</th>
              <th className="p-2 text-start">التاريخ</th>
              <th className="p-2 text-start">سجّله</th>
              <th className="p-2 text-start">الحالة</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {q.data.map((c) => (
              <tr key={c.document_id} className="border-t">
                <td data-label="المبلغ" className="p-2 font-semibold" dir="ltr">
                  {fmt(c.amount, c.currency)}
                </td>
                <td data-label="العميل" className="p-2">
                  {c.customer_name ?? "—"}
                  {c.customer_phone && (
                    <div dir="ltr" className="text-xs text-muted-foreground">
                      {c.customer_phone}
                    </div>
                  )}
                </td>
                <td data-label="الحجز" className="p-2">
                  {c.booking_ref ?? "شحن رصيد"}
                  {c.hotel_name && <div className="text-xs text-muted-foreground">{c.hotel_name}</div>}
                </td>
                <td data-label="رقم التحويل" className="p-2" dir="ltr">
                  {c.transfer_ref || "—"}
                </td>
                <td data-label="الطريقة" className="p-2">{c.method ?? "—"}</td>
                <td data-label="التاريخ" className="p-2" dir="ltr">{c.doc_date}</td>
                <td data-label="سجّله" className="p-2">{c.recorded_by ?? "—"}</td>
                <td data-label="الحالة" className="p-2">
                  {STATUS[c.status] ?? c.status}
                  {c.reviewed_by && <div className="text-xs text-muted-foreground">{c.reviewed_by}</div>}
                  {c.note && <div className="text-xs text-muted-foreground">{c.note}</div>}
                </td>
                <td className="p-2">
                  {canAnswer(c) && (
                    <span className="flex gap-1">
                      <Button size="sm" onClick={() => setAnswer({ c, ok: true })}>
                        <CheckCircle2 className="size-4" /> وصل
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setAnswer({ c, ok: false })}>
                        <XCircle className="size-4" /> موصلش
                      </Button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {answer && (
        <ActionDialog
          title={answer.ok ? `${fmt(answer.c.amount, answer.c.currency)} وصلت؟` : "الفلوس دي موصلتش؟"}
          description={
            answer.ok
              ? "هتتحسب في رصيد الحساب ومش هترجع تتغير."
              : "التحويل هيتعكس على الحجز وهيظهر السبب للي سجّله."
          }
          submitLabel={answer.ok ? "أيوه وصلت" : "موصلتش"}
          destructive={!answer.ok}
          needReason={!answer.ok}
          reasonLabel="السبب"
          onSubmit={async (reason) => {
            await confirmMoney(answer.c.document_id, answer.ok, reason);
            toast.success(answer.ok ? "اتأكد" : "اتسجل إنها موصلتش");
            await done();
          }}
          onClose={() => setAnswer(null)}
        />
      )}
    </>
  );
}

function Movements({ a }: { a: MyAccount }) {
  const [page, setPage] = useState(0);
  const q = useQuery(myMovementsQuery(a.id, page));
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const total = q.data[0]?.total_count ?? 0;
  if (total === 0) return <p className="py-8 text-center text-muted-foreground">مفيش حركات لسه.</p>;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border">
        <table className="vx-stack w-full text-sm">
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th className="p-2 text-start">التاريخ</th>
              <th className="p-2 text-start">المرجع</th>
              <th className="p-2 text-start">الطرف</th>
              <th className="p-2 text-start">البيان</th>
              <th className="p-2 text-start">داخل</th>
              <th className="p-2 text-start">خارج</th>
              <th className="p-2 text-start">الرصيد</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((m) => (
              <tr key={m.id} className="border-t">
                <td data-label="التاريخ" className="p-2" dir="ltr">{m.movement_date}</td>
                <td data-label="المرجع" className="p-2" dir="ltr">{m.ref}</td>
                <td data-label="الطرف" className="p-2">{m.party_name ?? "—"}</td>
                <td data-label="البيان" className="p-2 text-muted-foreground">{m.description || "—"}</td>
                <td data-label="داخل" className="p-2 text-emerald-600" dir="ltr">
                  {m.direction > 0 ? fmt(m.amount, a.currency) : ""}
                </td>
                <td data-label="خارج" className="p-2 text-red-600" dir="ltr">
                  {m.direction < 0 ? fmt(m.amount, a.currency) : ""}
                </td>
                <td data-label="الرصيد" className="p-2 font-medium" dir="ltr">{fmt(m.balance, a.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total > 50 && (
        <div className="flex items-center justify-center gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            الأحدث
          </Button>
          <span>
            {page * 50 + 1}–{Math.min(total, page * 50 + 50)} من {total}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={(page + 1) * 50 >= total}
            onClick={() => setPage((p) => p + 1)}
          >
            الأقدم
          </Button>
        </div>
      )}
    </div>
  );
}
