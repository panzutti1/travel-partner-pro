import { PartyLink } from "@/features/party-net/PartyLink";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Lock, Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { accountsQuery, entriesQuery, settingsQuery, type Entry } from "@/features/ledger/api";
import {
  Amount,
  EntrySheet,
  LockDialog,
  ManualEntryDialog,
  PeriodBar,
  SourceBadge,
} from "@/features/ledger/components";
import {
  SOURCE_LABEL,
  downloadText,
  monthStart,
  readLedgerSearch,
  toCsv,
  ALL_CUR,
  curLabel,
  entryAmount,
  entryInView,
} from "@/features/ledger/model";

// «القيود اليومية»: every entry in the books — the ones the system writes from receipts, payments and
// bookings, and the manual ones finance adds (salaries, rent, depreciation…).
export const Route = createFileRoute("/_authenticated/journal")({
  validateSearch: readLedgerSearch,
  head: () => ({
    meta: [
      { title: "القيود اليومية — Valley X" },
      { name: "description", content: "كل قيود الدفاتر: من السندات والحجوزات والقيود اليدوية." },
    ],
  }),
  component: JournalPage,
});

const SOURCES = ["", "document", "recognition", "manual"] as const;

function JournalPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const canManage = allows("ledger.manage");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const from = s.from ?? monthStart(today);
  const to = s.to ?? today;
  const cur = s.cur ?? ALL_CUR;
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const [open, setOpen] = useState<Entry | null>(null);
  const [adding, setAdding] = useState(false);
  const [locking, setLocking] = useState(false);
  const entries = useQuery({
    ...entriesQuery({ from, to, q, source, account: s.account ?? "" }),
    enabled: can,
  });
  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const settings = useQuery({ ...settingsQuery, enabled: can });
  const rows = useMemo(
    () => (entries.data ?? []).filter((e) => entryInView(e, cur)),
    [entries.data, cur],
  );
  if (!can) return <NoAccess what="القيود اليومية" />;
  const total = rows.reduce((sum, e) => sum + entryAmount(e, cur), 0);
  const lock = settings.data?.lock_date ?? null;

  const exportCsv = () =>
    downloadText(
      toCsv(
        [
          "التاريخ",
          "رقم القيد",
          "البيان",
          "المصدر",
          "السند",
          "الحجز",
          "كود الحساب",
          "الحساب",
          "العميل/المورد",
          "مدين",
          "دائن",
          "العملة",
        ],
        rows.flatMap((e) =>
          e.lines.map((l) => [
            e.entry_date,
            e.ref,
            e.memo,
            SOURCE_LABEL[e.source] ?? e.source,
            e.document_ref ?? "",
            e.reservation_ref ?? "",
            l.code,
            l.name,
            l.party_name ?? "",
            l.debit || "",
            l.credit || "",
            l.currency,
          ]),
        ),
      ),
      `القيود ${from} - ${to}.csv`,
    );

  return (
    <>
      <PageHeader
        title="القيود اليومية"
        description="كل حركة فلوس أو حجز بدأ بيتعمل لها قيد لوحده. اضغط على أي قيد تشوف حساباته، وسجّل اليدوي للمرتبات والإيجار والإهلاك."
        actions={
          <>
            {canManage && (
              <Button variant="outline" onClick={() => setLocking(true)}>
                <Lock className="size-4" /> {lock ? `مقفول لحد ${dateAr(lock)}` : "إقفال الفترة"}
              </Button>
            )}
            <Button variant="outline" onClick={exportCsv} disabled={!rows.length}>
              <Download className="size-4" /> Excel
            </Button>
            {canManage && (
              <Button onClick={() => setAdding(true)} disabled={!accounts.data}>
                <Plus className="size-4" /> قيد يدوي
              </Button>
            )}
          </>
        }
      />
      <PeriodBar
        from={from}
        to={to}
        currency={cur}
        onChange={(p) =>
          void navigate({
            search: (o) => ({
              ...o,
              ...(p.from !== undefined ? { from: p.from } : {}),
              ...(p.to !== undefined ? { to: p.to } : {}),
              ...(p.currency ? { cur: p.currency } : {}),
            }),
          })
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-xl border bg-card p-1">
          {SOURCES.map((k) => (
            <button
              key={k || "all"}
              type="button"
              onClick={() => setSource(k)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm transition-colors",
                source === k
                  ? "bg-primary-solid text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              {k ? SOURCE_LABEL[k] : "الكل"}
            </button>
          ))}
        </div>
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم القيد، السند، الحجز، العميل أو البيان"
            className="h-10 pe-9"
            aria-label="بحث في القيود"
          />
        </label>
      </div>
      {entries.error ? (
        <ErrorBox error={entries.error} />
      ) : !entries.data ? (
        <Loading label="جارٍ تحميل القيود" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          مفيش قيود في الفترة دي.
        </p>
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                <th className="px-3 py-2 text-start font-medium">رقم القيد</th>
                <th className="px-3 py-2 text-start font-medium">البيان</th>
                <th className="px-3 py-2 text-start font-medium">من حـ / إلى حـ</th>
                <th className="px-3 py-2 text-end font-medium">المبلغ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const dr = e.lines.filter((l) => l.debit > 0);
                const cr = e.lines.filter((l) => l.credit > 0);
                return (
                  <tr
                    key={e.id}
                    onClick={() => setOpen(e)}
                    className={cn(
                      "cursor-pointer border-t align-top transition-colors hover:bg-lime/15",
                      e.reversed_by && "opacity-60",
                    )}
                  >
                    <td className="whitespace-nowrap px-3 py-2">{dateAr(e.entry_date)}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span dir="ltr" className="font-medium">
                        {e.ref}
                      </span>
                      <div className="mt-0.5">
                        <SourceBadge source={e.source} />
                      </div>
                    </td>
                    <td className="max-w-[22rem] px-3 py-2">
                      <span className="line-clamp-2">{e.memo}</span>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      <div>
                        {dr.map((l) => (
                          <span key={l.code + (l.party_name ?? "")} className="block">
                            من حـ/ {l.name}
                            {l.party_name ? (
                              <>
                                {" "}
                                — <PartyLink id={l.party_id} name={l.party_name} />
                              </>
                            ) : (
                              ""
                            )}
                          </span>
                        ))}
                      </div>
                      <div className="ps-4 text-muted-foreground">
                        {cr.map((l) => (
                          <span key={l.code + (l.party_name ?? "")} className="block">
                            إلى حـ/ {l.name}
                            {l.party_name ? (
                              <>
                                {" "}
                                — <PartyLink id={l.party_id} name={l.party_name} />
                              </>
                            ) : (
                              ""
                            )}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-end font-semibold">
                      <Amount v={entryAmount(e, cur)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t bg-muted/40 font-semibold">
                <td className="px-3 py-2" colSpan={4}>
                  {rows.length} قيد · {curLabel(cur)}
                </td>
                <td className="px-3 py-2 text-end">
                  <Amount v={total} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <EntrySheet entry={open} canManage={canManage} onClose={() => setOpen(null)} />
      {adding && accounts.data && (
        <ManualEntryDialog
          open
          onOpenChange={setAdding}
          accounts={accounts.data}
          currency={cur === ALL_CUR ? "EGP" : cur}
        />
      )}
      {locking && <LockDialog current={lock} onClose={() => setLocking(false)} />}
    </>
  );
}
