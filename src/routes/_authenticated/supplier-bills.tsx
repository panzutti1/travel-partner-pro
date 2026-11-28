import { CustomerLink } from "@/features/customers/CustomerLink";
import { Fragment, useState } from "react";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr } from "@/features/operations/model";
import { Amount } from "@/features/ledger/components";
import type { PickedParty } from "@/features/finance/components";
import {
  billsQuery,
  cancelBill,
  decideBillLine,
  openLinesQuery,
  refreshFinance,
  type Bill,
  type BillLine,
} from "@/features/finance-controls/api";
import { BillDialog, FileLink, TabBar } from "@/features/finance-controls/components";
import { BILL_LINE_STATUS } from "@/features/finance-controls/model";

// «فواتير الموردين»: the hotel's / supplier's bill checked against what we booked.
type Tab = "open" | "all" | "missing";
const TABS: Record<Tab, string> = {
  open: "فيها فرق",
  all: "كل الفواتير",
  missing: "خدمات اتنفذت ومفيش فاتورة",
};

export const Route = createFileRoute("/_authenticated/supplier-bills")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    typeof s["tab"] === "string" && s["tab"] in TABS ? { tab: s["tab"] as Tab } : {},
  head: () => ({
    meta: [
      { title: "فواتير الموردين — Valley X" },
      { name: "description", content: "فواتير الفنادق والموردين مقارنة بالتكلفة المتسجلة." },
    ],
  }),
  component: BillsPage,
});

function BillsPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const canManage = allows("supplier_invoices.manage");
  const isGm = allows("transfer_requests.approve");
  const qc = useQueryClient();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = params.tab ?? "open";
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const open = useQuery({ ...billsQuery(tab === "open" ? q : "", "open"), enabled: can });
  const all = useQuery({ ...billsQuery(q, ""), enabled: can && tab === "all" });
  const missing = useQuery({ ...openLinesQuery(""), enabled: can && tab === "missing" });
  const [adding, setAdding] = useState<{ supplier?: PickedParty } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{
    line: BillLine;
    bill: Bill;
    action: "accept" | "dispute";
  } | null>(null);
  const [cancelling, setCancelling] = useState<Bill | null>(null);
  if (!can) return <NoAccess what="فواتير الموردين" />;
  const list = tab === "open" ? open : all;
  const bills = list.data ?? [];

  return (
    <>
      <PageHeader
        title="فواتير الموردين"
        description="سجّل فاتورة الفندق أو المورد على الحجوزات بتاعتها، والسيستم يقارنها بالتكلفة اللي عندنا. الفرق يستنى قرار: نقبله (تكلفة الحجز تتعدل ومعاها المستحقات والربح والدفاتر) أو نعترض. الزيادة عن التكلفة يقبلها المدير العام."
        actions={
          canManage && (
            <Button onClick={() => setAdding({})}>
              <Plus className="size-4" /> فاتورة مورد
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <TabBar
          tabs={TABS}
          value={tab}
          onChange={(t) => void navigate({ search: { tab: t } })}
          counts={{ open: open.data?.length ?? 0 }}
        />
        {tab !== "missing" && (
          <label className="relative min-w-56 flex-1">
            <span className="sr-only">بحث</span>
            <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="رقم الفاتورة، المورد أو رقم الحجز"
              className="h-10 pe-9"
              aria-label="بحث في الفواتير"
            />
          </label>
        )}
      </div>
      {tab === "missing" ? (
        missing.error ? (
          <ErrorBox error={missing.error} />
        ) : !missing.data ? (
          <Loading label="جارٍ التحميل" />
        ) : missing.data.length === 0 ? (
          <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
            كل الخدمات اللي خلصت ليها فاتورة.
          </p>
        ) : (
          <div className="vx-card overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">المورد</th>
                  <th className="px-3 py-2 text-start font-medium">الحجز</th>
                  <th className="px-3 py-2 text-start font-medium">انتهت</th>
                  <th className="px-3 py-2 text-end font-medium">التكلفة عندنا</th>
                  <th className="px-3 py-2 text-end font-medium">اتدفع</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {missing.data.map((l) => (
                  <tr key={l.line_id} className="border-t">
                    <td className="px-3 py-2">
                      <SupplierLink id={l.supplier_id} name={l.supplier_name} />
                    </td>
                    <td className="px-3 py-2">
                      <Link
                        to="/booking-stages"
                        search={{ open: l.reservation_id } as never}
                        dir="ltr"
                        className="font-medium hover:text-primary"
                      >
                        {l.ref}
                      </Link>{" "}
                      · {l.title}
                      <span className="block text-xs text-muted-foreground">
                        {l.customer_name ? (
                          <CustomerLink reservation={l.reservation_id} name={l.customer_name} />
                        ) : (
                          l.lead_guest
                        )}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{dateAr(l.end_date)}</td>
                    <td className="px-3 py-2 text-end">
                      {l.expected === null ? (
                        <span className="text-xs text-bad">مفيش تكلفة</span>
                      ) : (
                        <Amount v={l.expected} />
                      )}{" "}
                      <span className="text-xs">{l.currency}</span>
                    </td>
                    <td className="px-3 py-2 text-end">
                      <Amount v={l.paid} zero="0" />
                    </td>
                    <td className="px-3 py-2 text-end">
                      {canManage && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setAdding({
                              supplier: { id: l.supplier_id, code: "", name: l.supplier_name },
                            })
                          }
                        >
                          سجّل فاتورة
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل الفواتير" />
      ) : bills.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          {tab === "open" ? "مفيش فواتير فيها فروق مستنية قرار." : "لسه مفيش فواتير موردين."}
        </p>
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="w-8 px-2 py-2" />
                <th className="px-3 py-2 text-start font-medium">المورد</th>
                <th className="px-3 py-2 text-start font-medium">رقم الفاتورة</th>
                <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                <th className="px-3 py-2 text-end font-medium">الفاتورة</th>
                <th className="px-3 py-2 text-end font-medium">المتسجل عندنا</th>
                <th className="px-3 py-2 text-end font-medium">الفرق</th>
                <th className="px-3 py-2 text-start font-medium">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => {
                const diff = Math.round((b.total - b.expected) * 100) / 100;
                const isOpen = expanded === b.id;
                return (
                  <Fragment key={b.id}>
                    <tr
                      onClick={() => setExpanded(isOpen ? null : b.id)}
                      className={cn(
                        "cursor-pointer border-t hover:bg-lime/10",
                        b.status === "cancelled" && "text-muted-foreground line-through",
                      )}
                    >
                      <td className="px-2 py-2">
                        <ChevronDown
                          className={cn(
                            "size-4 transition-transform",
                            !isOpen && "ltr:-rotate-90 rtl:rotate-90",
                          )}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <SupplierLink id={b.supplier_party_id} name={b.supplier_name} />
                        <span dir="ltr" className="block text-xs text-muted-foreground">
                          {b.ref}
                        </span>
                      </td>
                      <td className="px-3 py-2" dir="ltr">
                        {b.invoice_no}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{dateAr(b.invoice_date)}</td>
                      <td className="px-3 py-2 text-end font-semibold">
                        <Amount v={b.total} />{" "}
                        <span className="text-xs font-normal">{b.currency}</span>
                      </td>
                      <td className="px-3 py-2 text-end">
                        <Amount v={b.expected} />
                      </td>
                      <td
                        className={cn(
                          "px-3 py-2 text-end",
                          diff > 0 ? "text-bad" : diff < 0 ? "text-good" : "",
                        )}
                      >
                        <span dir="ltr">
                          {diff === 0
                            ? "—"
                            : `${diff > 0 ? "+" : ""}${diff.toLocaleString("en-EG")}`}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {b.status === "cancelled" ? (
                          "ملغية"
                        ) : b.pending + b.disputed === 0 ? (
                          <span className="rounded-full bg-good/12 px-2 py-0.5 text-good">
                            تمام
                          </span>
                        ) : (
                          <span className="flex flex-wrap gap-1">
                            {b.pending > 0 && (
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5",
                                  BILL_LINE_STATUS["pending"]!.tone,
                                )}
                              >
                                {b.pending} فرق
                              </span>
                            )}
                            {b.disputed > 0 && (
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5",
                                  BILL_LINE_STATUS["disputed"]!.tone,
                                )}
                              >
                                {b.disputed} اعتراض
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-muted/20">
                        <td />
                        <td colSpan={7} className="px-3 pb-3 pt-1">
                          <table className="w-full text-sm">
                            <thead className="text-xs text-muted-foreground">
                              <tr>
                                <th className="py-1 text-start font-medium">الحجز</th>
                                <th className="py-1 text-end font-medium">كان متسجل</th>
                                <th className="py-1 text-end font-medium">في الفاتورة</th>
                                <th className="py-1 text-start font-medium ps-4">القرار</th>
                                <th />
                              </tr>
                            </thead>
                            <tbody>
                              {b.lines.map((l) => {
                                const st = BILL_LINE_STATUS[l.status] ?? {
                                  label: l.status,
                                  tone: "",
                                };
                                const up = l.expected === null || l.billed > l.expected;
                                return (
                                  <tr key={l.id} className="border-t border-dashed align-top">
                                    <td className="py-1.5">
                                      <Link
                                        to="/booking-stages"
                                        search={{ open: l.reservation_id } as never}
                                        dir="ltr"
                                        className="font-medium hover:text-primary"
                                      >
                                        {l.ref}
                                      </Link>{" "}
                                      · {l.title}
                                      <span className="block text-xs text-muted-foreground">
                                        <CustomerLink
                                          reservation={l.reservation_id}
                                          name={l.customer_name}
                                        />{" "}
                                        · {dateAr(l.start_date)}
                                      </span>
                                    </td>
                                    <td className="py-1.5 text-end">
                                      {l.expected === null ? "—" : <Amount v={l.expected} />}
                                    </td>
                                    <td className="py-1.5 text-end font-semibold">
                                      <Amount v={l.billed} />
                                    </td>
                                    <td className="py-1.5 ps-4 text-xs">
                                      <span className={cn("rounded-full px-2 py-0.5", st.tone)}>
                                        {st.label}
                                      </span>
                                      {l.decision_note && (
                                        <span className="mt-1 block text-muted-foreground">
                                          {l.decision_note}
                                          {l.decided_by_name ? ` — ${l.decided_by_name}` : ""}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-1.5 text-end">
                                      {canManage &&
                                        b.status === "active" &&
                                        (l.status === "pending" || l.status === "disputed") && (
                                          <div className="flex justify-end gap-1">
                                            <Button
                                              size="sm"
                                              disabled={up && !isGm}
                                              title={
                                                up && !isGm
                                                  ? "الزيادة يقبلها المدير العام"
                                                  : undefined
                                              }
                                              onClick={() =>
                                                setDeciding({ line: l, bill: b, action: "accept" })
                                              }
                                            >
                                              اقبل
                                            </Button>
                                            {l.status === "pending" && (
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() =>
                                                  setDeciding({
                                                    line: l,
                                                    bill: b,
                                                    action: "dispute",
                                                  })
                                                }
                                              >
                                                اعترض
                                              </Button>
                                            )}
                                          </div>
                                        )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                            <FileLink path={b.file_path} label="صورة الفاتورة" />
                            {b.notes && <span>{b.notes}</span>}
                            {b.created_by_name && <span>سجّلها {b.created_by_name}</span>}
                            {b.cancel_reason && (
                              <span className="text-bad">اتلغت: {b.cancel_reason}</span>
                            )}
                            {canManage && b.status === "active" && (
                              <button
                                type="button"
                                className="ms-auto text-bad hover:underline"
                                onClick={() => setCancelling(b)}
                              >
                                إلغاء الفاتورة
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {adding && <BillDialog supplier={adding.supplier ?? null} onClose={() => setAdding(null)} />}
      {deciding && (
        <ActionDialog
          title={
            deciding.action === "accept"
              ? `قبول ${deciding.line.ref}`
              : `اعتراض على ${deciding.line.ref}`
          }
          description={
            deciding.action === "accept"
              ? `تكلفة الحجز هتبقى ${deciding.line.billed.toLocaleString("en-EG")} ${deciding.bill.currency} بدل ${(deciding.line.current_cost ?? 0).toLocaleString("en-EG")}، ومعاها المستحق للمورد وربح الحجز والدفاتر.`
              : "الفرق يفضل مفتوح لحد ما المورد يبعت فاتورة مصححة (ألغي دي وسجّل الجديدة) أو تقبله."
          }
          submitLabel={deciding.action === "accept" ? "اقبل" : "اعترض"}
          destructive={deciding.action === "dispute"}
          needReason
          reasonLabel="السبب"
          onSubmit={async (note) => {
            await decideBillLine(deciding.line.id, deciding.action, note);
            toast.success(
              deciding.action === "accept" ? "اتقبل واتعدلت التكلفة" : "اتسجل الاعتراض",
            );
            await refreshFinance(qc);
          }}
          onClose={() => setDeciding(null)}
        />
      )}
      {cancelling && (
        <ActionDialog
          title={`إلغاء الفاتورة ${cancelling.invoice_no}`}
          description="الحجوزات بترجع «من غير فاتورة» وتقدر تسجّل الفاتورة المصححة. التكاليف اللي اتقبلت قبل كده مبتتغيرش."
          submitLabel="إلغاء الفاتورة"
          destructive
          needReason
          onSubmit={async (reason) => {
            await cancelBill(cancelling.id, reason);
            toast.success("اتلغت");
            await refreshFinance(qc);
          }}
          onClose={() => setCancelling(null)}
        />
      )}
    </>
  );
}
