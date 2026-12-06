// «الشيكات» page: every customer cheque by its state, what needs doing today, and the actions (owner 2026-11-30).
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { useStackLabels } from "@/lib/stack-table";
import { chequesQuery, chequesSummaryQuery, type Cheque } from "./api";
import { ChequeActions, useChequeRights } from "./ChequeActions";
import { ReceiveChequesDialog } from "./ReceiveCheques";
import {
  ChequesAging,
  ChequesCalendar,
  SupplierChequesAging,
  SupplierChequesCalendar,
} from "./ChequesCalendar";
import { ChequeBooksView, SupplierChequesView, useSupplierChequeRights } from "./SupplierCheques";
import { supplierChequesQuery } from "./supplier-api";
import { ChequesReportButton } from "./ChequesReport";
import { ALERT_LABEL, STATUS_LABEL, STATUS_TONE } from "./model";

export const CHEQUE_TABS: { key: string; label: string }[] = [
  { key: "", label: "الشغالة" },
  { key: "registered", label: "مستنية تأكيد" },
  { key: "in_hand", label: "في الحافظة" },
  { key: "deposited", label: "اتودعت" },
  { key: "bounced", label: "مرتدة" },
  { key: "cleared", label: "اتصرفت" },
  { key: "all", label: "الكل" },
];

const TONE: Record<string, string> = {
  info: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  good: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  bad: "bg-red-500/12 text-red-700 dark:text-red-300",
  muted: "bg-muted text-muted-foreground",
};

export function ChequesPage({
  status,
  onStatus,
}: {
  status: string;
  onStatus: (s: string) => void;
}) {
  const rights = useChequeRights();
  const scq = useSupplierChequeRights();
  const can = rights.register || rights.manage || rights.gm || rights.debt || scq.view;
  // phase 2 (owner 2026-11-30): our cheques to suppliers and our cheque books, beside the customers' cheques
  const [side, setSide] = useState<"customers" | "suppliers" | "books">("customers");
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const [view, setView] = useState<"list" | "calendar" | "aging">("list");
  const list = useQuery({
    ...chequesQuery(status, "", q),
    enabled: can && view === "list" && side === "customers",
  });
  const alive = useQuery({
    ...chequesQuery("", "", ""),
    enabled: can && view !== "list" && side === "customers",
  });
  const sum = useQuery({ ...chequesSummaryQuery, enabled: can });
  const scqLive = useQuery({
    ...supplierChequesQuery(""),
    enabled: scq.view && side === "suppliers" && view !== "list",
  });
  const [replace, setReplace] = useState<Cheque | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  useStackLabels(tableRef);
  const cards = useMemo(() => {
    const by = (s: string[]) => {
      const m = new Map<string, { count: number; amount: number }>();
      for (const r of sum.data ?? []) {
        if (!s.includes(r.status)) continue;
        const x = m.get(r.currency) ?? { count: 0, amount: 0 };
        m.set(r.currency, { count: x.count + r.count, amount: x.amount + r.amount });
      }
      return [...m.entries()];
    };
    const week = (sum.data ?? []).filter((r) => r.status === "in_hand" && (r.week ?? 0) > 0);
    return [
      { key: "registered", label: "مستنية تأكيد الاستلام", rows: by(["registered"]) },
      {
        key: "in_hand",
        label: "في الحافظة",
        rows: by(["in_hand"]),
        note: week.map((w) => `هذا الأسبوع ${formatMoney(w.week, w.currency)}`).join(" · "),
      },
      { key: "deposited", label: "اتودعت ومستنية الصرف", rows: by(["deposited"]) },
      { key: "bounced", label: "مرتدة / قانوني", rows: by(["bounced", "legal"]), bad: true },
    ];
  }, [sum.data]);

  if (!can) return <NoAccess what="الشيكات" />;
  return (
    <>
      <PageHeader
        title="الشيكات"
        description="شيكات العملاء من الاستلام للصرف. المديونية بتقل لما الشيك يتصرف بس. الشيكات بتتسجل من صفحة العميل («استلام شيكات»)."
        actions={<ChequesReportButton />}
      />
      {scq.view && (
        <nav
          className="mb-4 flex w-fit flex-wrap gap-1 rounded-xl border bg-card p-1"
          aria-label="نوع الشيكات"
        >
          {(
            [
              ["customers", "شيكات العملاء"],
              ["suppliers", "شيكاتنا للموردين"],
              ["books", "دفاتر الشيكات"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSide(k)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium",
                side === k ? "bg-primary-solid text-primary-foreground" : "hover:bg-muted",
              )}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {side === "suppliers" ? (
        <>
          <ViewSwitch view={view} onView={setView} />
          {view === "list" ? (
            <SupplierChequesView />
          ) : scqLive.error ? (
            <ErrorBox error={scqLive.error} />
          ) : !scqLive.data ? (
            <Loading label="بنجيب الشيكات" />
          ) : view === "calendar" ? (
            <SupplierChequesCalendar list={scqLive.data} />
          ) : (
            <SupplierChequesAging list={scqLive.data} />
          )}
        </>
      ) : side === "books" ? (
        <ChequeBooksView />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => {
                  setView("list");
                  onStatus(c.key);
                }}
                className={cn(
                  "rounded-xl border bg-card p-3 text-start transition hover:border-primary",
                  status === c.key && "border-primary ring-1 ring-primary",
                )}
              >
                <p className="text-sm text-muted-foreground">{c.label}</p>
                {c.rows.length === 0 ? (
                  <p className="mt-1 text-xl font-semibold">0</p>
                ) : (
                  c.rows.map(([cur, v]) => (
                    <p
                      key={cur}
                      className={cn(
                        "mt-1 text-xl font-semibold",
                        c.bad && "text-red-600 dark:text-red-400",
                      )}
                    >
                      <span className="num">{formatMoney(v.amount, cur)}</span>{" "}
                      <span className="text-sm font-normal text-muted-foreground">
                        ({v.count} شيك)
                      </span>
                    </p>
                  ))
                )}
                {c.note && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{c.note}</p>
                )}
              </button>
            ))}
          </div>

          <ViewSwitch view={view} onView={setView} />

          {view !== "list" ? (
            alive.error ? (
              <ErrorBox error={alive.error} />
            ) : !alive.data ? (
              <Loading label="بنجيب الشيكات" />
            ) : view === "calendar" ? (
              <ChequesCalendar list={alive.data} />
            ) : (
              <ChequesAging list={alive.data} />
            )
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <nav
                  className="flex flex-wrap gap-1 rounded-xl border bg-card p-1"
                  aria-label="حالة الشيكات"
                >
                  {CHEQUE_TABS.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => onStatus(t.key)}
                      className={cn(
                        "rounded-lg px-3 py-1.5 text-sm",
                        t.key === status
                          ? "bg-primary-solid text-primary-foreground"
                          : "hover:bg-muted",
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </nav>
                <label className="relative min-w-56 flex-1">
                  <Search className="absolute start-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="ps-8"
                    placeholder="رقم الشيك، البنك، العميل، الحجز…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </div>

              {list.error ? (
                <ErrorBox error={list.error} />
              ) : !list.data ? (
                <Loading label="بنجيب الشيكات" />
              ) : list.data.length === 0 ? (
                <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                  مفيش شيكات هنا.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border bg-card">
                  <table ref={tableRef} className="vx-stack w-full text-sm">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2 text-start">الشيك</th>
                        <th className="p-2 text-start">العميل / الحجز</th>
                        <th className="p-2 text-start">المبلغ</th>
                        <th className="p-2 text-start">تاريخ الشيك</th>
                        <th className="p-2 text-start">الحالة</th>
                        <th className="p-2 text-start">إجراء</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.data.map((c) => (
                        <tr key={c.id} className="border-t align-top">
                          <td className="p-2">
                            <b className="num">{c.cheque_no}</b> · {c.bank}
                            {c.crossed && (
                              <span className="ms-1 rounded bg-muted px-1.5 text-xs">مسطّر</span>
                            )}
                            <p className="num text-xs text-muted-foreground">{c.ref}</p>
                            {c.drawer && (
                              <p className="text-xs text-muted-foreground">الساحب: {c.drawer}</p>
                            )}
                          </td>
                          <td className="p-2">
                            {c.party}
                            <p className="num text-xs text-muted-foreground">
                              {c.booking ?? "المديونية كلها"}
                            </p>
                          </td>
                          <td className="num p-2 font-semibold">
                            {formatMoney(c.amount, c.currency)}
                          </td>
                          <td className="p-2">
                            {dateAr(c.due_date)}
                            {c.status === "in_hand" && (
                              <p
                                className={cn(
                                  "text-xs",
                                  c.days <= 0
                                    ? "text-red-600"
                                    : c.days <= 3
                                      ? "text-amber-600"
                                      : "text-muted-foreground",
                                )}
                              >
                                {c.days > 0
                                  ? `بعد ${c.days} يوم`
                                  : c.days === 0
                                    ? "النهارده"
                                    : `من ${-c.days} يوم`}
                              </p>
                            )}
                          </td>
                          <td className="p-2">
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-xs font-medium",
                                TONE[STATUS_TONE[c.status]],
                              )}
                            >
                              {STATUS_LABEL[c.status]}
                            </span>
                            {c.alert && c.alert !== "to_confirm" && (
                              <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                                {ALERT_LABEL[c.alert]}
                              </p>
                            )}
                            {c.account && c.status === "deposited" && (
                              <p className="text-xs text-muted-foreground">
                                {c.account} · {dateAr(c.deposited_on)}
                              </p>
                            )}
                            {c.receipt && (
                              <p className="num text-xs text-muted-foreground">سند {c.receipt}</p>
                            )}
                            {c.bounce_reason &&
                              (c.status === "bounced" || c.status === "legal") && (
                                <p className="text-xs text-red-600">{c.bounce_reason}</p>
                              )}
                            {c.status_note && (
                              <p className="text-xs text-muted-foreground">{c.status_note}</p>
                            )}
                            {c.replaced_by && (
                              <p className="num text-xs text-muted-foreground">
                                بديله {c.replaced_by}
                              </p>
                            )}
                            {c.status === "registered" && c.plan_status === "pending" && c.by && (
                              <p className="text-xs text-muted-foreground">سجّله {c.by}</p>
                            )}
                          </td>
                          <td className="p-2">
                            <ChequeActions c={c} onReplace={setReplace} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}
      {replace && (
        <ReceiveChequesDialog
          party={replace.party_id}
          name={replace.party}
          replaces={replace}
          targets={[
            {
              reservation: replace.reservation_id,
              label: replace.booking ? `الحجز ${replace.booking}` : "المديونية كلها",
              currency: replace.currency,
              owed: replace.amount,
            },
          ]}
          onClose={() => setReplace(null)}
        />
      )}
    </>
  );
}

type View = "list" | "calendar" | "aging";
function ViewSwitch({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <nav className="mb-3 flex w-fit gap-1 rounded-xl border bg-card p-1" aria-label="طريقة العرض">
      {(
        [
          ["list", "القائمة"],
          ["calendar", "التقويم"],
          ["aging", "الأعمار"],
        ] as const
      ).map(([k, label]) => (
        <button
          key={k}
          type="button"
          onClick={() => onView(k)}
          className={cn(
            "rounded-lg px-3 py-1.5 text-sm",
            view === k ? "bg-primary-solid text-primary-foreground" : "hover:bg-muted",
          )}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}
