// «تأكيد التحويلات» (`/transfer-checks`) in the look and flow of «طلبات التحويل» (owner 2026-11-30): four KPI cards over
// one table on the left, the picked transfer's details on the right with «وصل التحويل» / «لم يصل» pinned at the bottom,
// and «أكّد المختار» for several at once. Same data and answers as before: `transfer_checks` / `transfer_verify`
// (a transfer that paid several bookings is one item and one answer for all its receipts).
import { Suspense, lazy, useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Copy,
  Database,
  ExternalLink,
  FileText,
  Filter,
  History,
  Hotel,
  Inbox,
  Landmark,
  NotebookPen,
  Phone,
  Search,
  User,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { custodiansQuery } from "@/features/my-cash/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NoAccess } from "@/features/master-data/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { activeAccountsQuery } from "@/features/finance/api";
import { gmKeys } from "@/features/gm/api";
import { hbKeys, transferChecksQuery, verifyTransfer } from "@/features/hotel-bookings/api";
import { TR_CSS } from "@/features/transfer-requests/ApprovalsPage";
import { pageOf, type Period } from "@/features/transfer-requests/approvals";
import {
  CHECK_LOOK,
  accountRail,
  accountsOf,
  checkItems,
  checkKpis,
  filterChecks,
  sortChecks,
  totalsBy,
  type CheckFilter,
  type CheckFilters,
  type CheckItem,
  type CheckSort,
  type CheckStatus,
} from "./checks";

// the booking opens inside the page (lazy: the booking screens are big)
const BookingDialog = lazy(() =>
  import("@/features/hotel-bookings/Pipeline").then((m) => ({ default: m.BookingDialog })),
);

const PAGE = 10;
const money = (x: Pick<CheckItem, "amount" | "currency">) => formatMoney(x.amount, x.currency);
const sumText = (by: Record<string, number>) =>
  Object.entries(by)
    .map(([c, v]) => formatMoney(v, c))
    .join(" + ") || formatMoney(0, "EGP");

export function TransferChecksPage({ initial = "pending" }: { initial?: CheckStatus }) {
  const { allows } = useAuth();
  const can = allows("transfers.verify");
  const today = todayCairo();
  const pendingQ = useQuery({ ...transferChecksQuery("pending", ""), enabled: can });
  const confirmedQ = useQuery({ ...transferChecksQuery("confirmed", ""), enabled: can });
  const rejectedQ = useQuery({ ...transferChecksQuery("rejected", ""), enabled: can });
  const [f, setF] = useState<CheckFilters>({
    status: initial,
    account: "",
    period: "",
    custom: { from: "", to: "" },
    q: "",
  });
  const [sort, setSort] = useState<{ key: CheckSort; dir: "asc" | "desc" }>({
    key: "date",
    dir: "desc",
  });
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);

  const ready = Boolean(pendingQ.data && confirmedQ.data && rejectedQ.data);
  const all = useMemo(
    () =>
      ready
        ? checkItems([...pendingQ.data!, ...confirmedQ.data!, ...rejectedQ.data!])
        : pendingQ.data
          ? checkItems(pendingQ.data)
          : null,
    [ready, pendingQ.data, confirmedQ.data, rejectedQ.data],
  );
  const loading = !all || (!ready && f.status !== "pending");
  const k = useMemo(() => checkKpis(all ?? [], today), [all, today]);
  const rows = useMemo(
    () => sortChecks(filterChecks(all ?? [], f, today), sort.key, sort.dir),
    [all, f, today, sort],
  );
  const accounts = useMemo(() => accountsOf(all ?? []), [all]);
  // the banks / wallets on the left, a click filters (owner 2026-12-05)
  const ours = useQuery({ ...activeAccountsQuery, enabled: can });
  const rail = useMemo(() => accountRail(ours.data ?? [], all ?? []), [ours.data, all]);
  const pg = pageOf(rows, page, PAGE);
  // accounts with a responsible employee: only he or the GM confirms there (owner 2026-12-02)
  const custodians = useQuery({ ...custodiansQuery, enabled: can });
  const isGm = allows("transfer_requests.approve");
  const kept = new Set((custodians.data ?? []).map((c) => c.account_name));
  const answerable = (x: CheckItem) => x.status === "pending" && (isGm || !kept.has(x.account));
  const chosenRows = (all ?? []).filter((x) => chosen.has(x.key) && answerable(x));
  const pagePending = pg.rows.filter(answerable);
  const allOnPage = pagePending.length > 0 && pagePending.every((x) => chosen.has(x.key));
  const toggle = (key: string) =>
    setChosen((c) => {
      const n = new Set(c);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const current =
    rows.find((x) => x.key === picked) ?? (all ?? []).find((x) => x.key === picked) ?? null;

  useEffect(() => {
    if (!rows.length) return;
    if (!picked || !rows.some((x) => x.key === picked)) setPicked(pg.rows[0]?.key ?? null);
  }, [rows, picked, pg.rows]);

  if (!can) return <NoAccess what="تأكيد التحويلات" />;

  const setFilter = (patch: Partial<CheckFilters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  const sortBy = (key: CheckSort) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
  const pick = (key: string) => {
    setPicked(key);
    if (typeof window !== "undefined" && window.innerWidth < 1280)
      document
        .getElementById("vxt-details")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const error = pendingQ.error ?? confirmedQ.error ?? rejectedQ.error;

  return (
    <div className="vxt" dir="rtl">
      <style>{TR_CSS + RAIL_CSS}</style>
      <header className="space-y-1.5">
        <h1 className="vxt-title">
          تأكيد التحويلات <BadgeCheck aria-hidden />
        </h1>
        <p className="vxt-sub">
          راجع كشف حساب البنك: لو المبلغ وصل اضغط «وصل التحويل»، ولو ما وصلش اضغط «لم يصل» فيتلغى من
          الحساب ومن المدفوع على الحجز ويوصل تنبيه لفريق الحجوزات.
        </p>
      </header>

      <div className="vxt-main vxt-has-rail">
        <aside id="vxt-details" className="vxt-panel" aria-label="تفاصيل التحويل">
          {!all ? (
            <div className="grid gap-3">
              <div className="vxt-sk h-8 w-2/3" />
              <div className="vxt-sk h-28" />
              <div className="vxt-sk h-16" />
              <div className="vxt-sk h-16" />
            </div>
          ) : current ? (
            <Details key={current.key} x={current} />
          ) : (
            <p className="py-10 text-center text-[var(--t-tx2)]">اختار تحويل من الجدول.</p>
          )}
        </aside>

        <div className="vxt-left">
          <section className="vxt-kpis" aria-label="ملخص التحويلات">
            <Kpi
              icon={<Inbox aria-hidden className="text-[var(--t-acc)]" />}
              title="بانتظار التأكيد"
              value={all ? String(k.pending) : null}
              on={f.status === "pending"}
              onClick={() => setFilter({ status: "pending" })}
            />
            <Kpi
              icon={<Database aria-hidden className="text-[var(--t-acc)]" />}
              title="فلوس مستنية تأكيد"
              sub="مش محسوبة في البنك لسه"
              value={all ? sumText(k.value) : null}
              on={false}
              onClick={() => setFilter({ status: "pending" })}
            />
            <Kpi
              icon={<CircleCheck aria-hidden className="text-[var(--t-acc)]" />}
              title="وصل اليوم"
              value={ready ? String(k.confirmedToday) : null}
              on={f.status === "confirmed_today"}
              onClick={() => setFilter({ status: "confirmed_today" })}
            />
            <Kpi
              icon={<CircleX aria-hidden className="text-[var(--t-bad)]" />}
              title="لم يصل اليوم"
              value={ready ? String(k.rejectedToday) : null}
              on={f.status === "rejected_today"}
              onClick={() => setFilter({ status: "rejected_today" })}
            />
          </section>

          {error ? (
            <div className="vxt-box text-[var(--t-bad)]">
              تعذر تحميل التحويلات. جرّب تاني بعد شوية.
            </div>
          ) : null}

          <section className="vxt-list" aria-label="التحويلات">
            <div className="vxt-bar">
              <label className="vxt-srch">
                <span className="sr-only">ابحث برقم التحويل أو الحجز أو العميل أو المبلغ</span>
                <Search aria-hidden />
                <input
                  className="vxt-in"
                  value={f.q}
                  onChange={(e) => setFilter({ q: e.target.value })}
                  placeholder="ابحث برقم التحويل أو الحجز أو العميل أو المبلغ..."
                />
                {f.q ? (
                  <button
                    type="button"
                    className="absolute end-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--t-tx2)]"
                    onClick={() => setFilter({ q: "" })}
                    aria-label="امسح البحث"
                  >
                    <X className="size-4" />
                  </button>
                ) : null}
              </label>
              <label className="vxt-sel">
                <span className="sr-only">الفترة</span>
                <CalendarDays className="s" aria-hidden />
                <select
                  className="vxt-in"
                  value={f.period}
                  onChange={(e) => setFilter({ period: e.target.value as Period })}
                >
                  <option value="">الفترة</option>
                  <option value="today">النهارده</option>
                  <option value="week">آخر 7 أيام</option>
                  <option value="month">الشهر ده</option>
                  <option value="custom">من … إلى …</option>
                </select>
                <ChevronDown className="e" aria-hidden />
              </label>
              <label className="vxt-sel">
                <span className="sr-only">الحالة</span>
                <ChevronDown className="s" aria-hidden />
                <select
                  className="vxt-in"
                  value={f.status}
                  onChange={(e) => setFilter({ status: e.target.value as CheckFilter })}
                >
                  <option value="">الحالة: الكل</option>
                  {(Object.keys(CHECK_LOOK) as CheckStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {CHECK_LOOK[s].short}
                    </option>
                  ))}
                  <option value="confirmed_today">وصل اليوم</option>
                  <option value="rejected_today">لم يصل اليوم</option>
                </select>
                <ChevronDown className="e" aria-hidden />
              </label>
              <button
                type="button"
                className="vxt-funnel"
                aria-pressed={showFilters || !!f.account}
                aria-label="فلاتر تانية"
                onClick={() => setShowFilters((v) => !v)}
              >
                <Filter />
              </button>
            </div>
            {showFilters || f.period === "custom" || f.account ? (
              <div className="mt-3 flex flex-wrap items-end gap-2 px-2">
                <label className="grid min-w-[10rem] flex-1 gap-1 text-xs text-[var(--t-tx2)]">
                  الحساب المحوَّل عليه
                  <select
                    className="vxt-in"
                    value={f.account}
                    onChange={(e) => setFilter({ account: e.target.value })}
                  >
                    <option value="">كل الحسابات</option>
                    {accounts.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
                {f.period === "custom" ? (
                  <>
                    <label className="grid gap-1 text-xs text-[var(--t-tx2)]">
                      من
                      <input
                        type="date"
                        className="vxt-in num"
                        value={f.custom.from}
                        onChange={(e) =>
                          setFilter({ custom: { ...f.custom, from: e.target.value } })
                        }
                      />
                    </label>
                    <label className="grid gap-1 text-xs text-[var(--t-tx2)]">
                      إلى
                      <input
                        type="date"
                        className="vxt-in num"
                        value={f.custom.to}
                        onChange={(e) => setFilter({ custom: { ...f.custom, to: e.target.value } })}
                      />
                    </label>
                  </>
                ) : null}
              </div>
            ) : null}

            {chosenRows.length ? (
              <div className="vxt-bulk" role="status">
                <span>
                  مختار <span className="num font-bold">{chosenRows.length}</span> تحويل —{" "}
                  <span className="num font-bold">{sumText(totalsBy(chosenRows))}</span>
                </span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    className="vxt-btn ghost !min-h-9"
                    onClick={() => setChosen(new Set())}
                  >
                    الغي الاختيار
                  </button>
                  <button
                    type="button"
                    className="vxt-btn ok !min-h-9"
                    onClick={() => setBulk(true)}
                  >
                    <Check aria-hidden /> أكّد المختار
                  </button>
                </span>
              </div>
            ) : null}

            <div className="vxt-tablewrap">
              {loading ? (
                <div className="grid gap-2 px-2" aria-label="جاري التحميل">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="vxt-sk h-12" />
                  ))}
                </div>
              ) : !rows.length ? (
                <p className="py-14 text-center text-[var(--t-tx2)]">
                  {f.q || f.account || f.period
                    ? "لم يتم العثور على تحويلات مطابقة لبحثك."
                    : f.status === "pending"
                      ? "لا توجد تحويلات تنتظر التأكيد حالياً."
                      : "مفيش تحويلات بالحالة دي."}
                </p>
              ) : (
                <table className="vxt-table">
                  <thead>
                    <tr>
                      <th>
                        <SortHead k="ref" s={sort} on={sortBy}>
                          رقم التحويل
                        </SortHead>
                      </th>
                      <th>
                        <SortHead k="amount" s={sort} on={sortBy}>
                          المبلغ
                        </SortHead>
                      </th>
                      <th>
                        <SortHead k="customer" s={sort} on={sortBy}>
                          العميل
                        </SortHead>
                      </th>
                      <th>الحجز</th>
                      <th>الحساب</th>
                      <th>
                        <SortHead k="date" s={sort} on={sortBy}>
                          تاريخ التحويل
                        </SortHead>
                      </th>
                      <th>الحالة</th>
                      <th className="pick">
                        <input
                          type="checkbox"
                          className="vxt-check"
                          checked={allOnPage}
                          disabled={!pagePending.length}
                          onChange={() =>
                            setChosen((c) => {
                              const n = new Set(c);
                              for (const x of pagePending) {
                                if (allOnPage) n.delete(x.key);
                                else n.add(x.key);
                              }
                              return n;
                            })
                          }
                          aria-label="اختار كل التحويلات اللي بانتظار التأكيد في الصفحة دي"
                        />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pg.rows.map((x) => (
                      <tr
                        key={x.key}
                        aria-selected={x.key === current?.key}
                        tabIndex={0}
                        onClick={() => pick(x.key)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            pick(x.key);
                          }
                        }}
                      >
                        <td data-label="رقم التحويل">
                          <span className="num">{x.transfer_ref || "—"}</span>
                        </td>
                        <td className="font-extrabold" data-label="المبلغ">
                          <span className="num">{money(x)}</span>
                        </td>
                        <td className="cut" data-label="العميل">
                          {x.customer || "—"}
                        </td>
                        <td className="cut" data-label="الحجز">
                          {x.bookings.length === 0 ? (
                            "شحن رصيد"
                          ) : (
                            <span className="num">
                              {x.bookings[0]!.ref}
                              {x.bookings.length > 1 ? ` +${x.bookings.length - 1}` : ""}
                            </span>
                          )}
                        </td>
                        <td className="cut" data-label="الحساب">
                          {x.account || "—"}
                        </td>
                        <td data-label="تاريخ التحويل">
                          <span className="num">{x.doc_date}</span>
                        </td>
                        <td>
                          <StatusChip s={x.status} short />
                        </td>
                        <td className="pick" onClick={(e) => e.stopPropagation()}>
                          {answerable(x) ? (
                            <input
                              type="checkbox"
                              className="vxt-check"
                              checked={chosen.has(x.key)}
                              onChange={() => toggle(x.key)}
                              aria-label={`اختار التحويل ${x.transfer_ref} للتأكيد مع غيره`}
                            />
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="vxt-foot">
              <span>
                عرض <span className="num">{pg.rows.length}</span> من{" "}
                <span className="num">{rows.length}</span> تحويلات
              </span>
              <nav className="vxt-pg" aria-label="الصفحات">
                <button
                  type="button"
                  className="vxt-page"
                  disabled={pg.page <= 1}
                  onClick={() => setPage(pg.page - 1)}
                  aria-label="الصفحة اللي قبلها"
                >
                  <ChevronRight />
                </button>
                {Array.from({ length: pg.pages }, (_, i) => i + 1)
                  .filter((n) => Math.abs(n - pg.page) <= 2 || n === 1 || n === pg.pages)
                  .map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="vxt-page num"
                      aria-current={n === pg.page}
                      onClick={() => setPage(n)}
                    >
                      {n}
                    </button>
                  ))}
                <button
                  type="button"
                  className="vxt-page"
                  disabled={pg.page >= pg.pages}
                  onClick={() => setPage(pg.page + 1)}
                  aria-label="الصفحة اللي بعدها"
                >
                  <ChevronLeft />
                </button>
              </nav>
            </div>
          </section>
        </div>

        <nav className="vxt-panel vxt-rail" aria-label="البنوك والخزن">
          <h2>
            <Landmark aria-hidden /> البنوك والخزن
          </h2>
          <div className="list">
            <RailItem
              icon={Inbox}
              label="كل الحسابات"
              n={k.pending}
              sub={k.pending ? sumText(k.value) : ""}
              on={!f.account}
              onClick={() => setFilter({ account: "" })}
            />
            {rail.map((a) => (
              <RailItem
                key={a.name}
                icon={a.kind === "bank" ? Landmark : Wallet}
                label={a.name}
                n={a.pending}
                sub={a.pending ? sumText(a.value) : ""}
                on={f.account === a.name}
                onClick={() => setFilter({ account: f.account === a.name ? "" : a.name })}
              />
            ))}
          </div>
        </nav>
      </div>

      {bulk ? (
        <BulkConfirmModal
          rows={chosenRows}
          onClose={() => setBulk(false)}
          onDone={(ok) =>
            setChosen((c) => {
              const n = new Set(c);
              for (const key of ok) n.delete(key);
              return n;
            })
          }
        />
      ) : null}
    </div>
  );
}

/** one bank / wallet / cashbox on the left: name, transfers waiting, their money; a click filters the table */
function RailItem({
  icon: Icon,
  label,
  n,
  sub,
  on,
  onClick,
}: {
  icon: typeof Inbox;
  label: string;
  n: number;
  sub: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn("vxt-ri", on && "on", n === 0 && "zero")}
      aria-pressed={on}
      onClick={onClick}
    >
      <Icon className="ic" aria-hidden />
      <span className="nm">
        {label}
        {sub ? <span className="sb num">{sub}</span> : null}
      </span>
      <span className="ct num">{n}</span>
    </button>
  );
}

// the rail in the look of «كل اللي مستنيك»'s categories (owner 2026-12-05): a third column on the left on wide
// screens (1720 px+), a row of chips above the table under that
const RAIL_CSS = `
@media(min-width:1720px){.vxt-main.vxt-has-rail{grid-template-columns:minmax(0,1fr) minmax(0,2fr) 236px}.vxt-main.vxt-has-rail>.vxt-rail{margin-top:37px;align-self:start;position:sticky;top:4.5rem}}
@media(max-width:1719px){.vxt-main.vxt-has-rail>.vxt-rail{order:-1;grid-column:1/-1}.vxt-rail .list{display:flex;flex-wrap:wrap;gap:6px}.vxt-rail .vxt-ri{width:auto;flex:none;border:1px solid var(--t-line);border-radius:999px;padding:5px 10px;white-space:nowrap}.vxt-rail .vxt-ri .sb{display:none}}
@media(max-width:767px){.vxt-rail .list{flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px}}
/* owner 2026-12-08 («الأرقام داخلة في بعض والتيبل داخل شمال»): the rail takes a column only on very wide screens,
   the table scrolls inside its card, money and facts wrap instead of being cut, the transfer and its amount stand out */
.vxt-has-rail .vxt-tablewrap{overflow-x:auto}
/* the four cards always side by side (owner 2026-12-08: «مفيش مربع يبقى تحت»); two a row on phones only */
.vxt-has-rail .vxt-kpis{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
@media(max-width:639px){.vxt-has-rail .vxt-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
.vxt-has-rail .vxt-kpi{padding:12px 12px;gap:6px}
.vxt-has-rail .vxt-kpi .h{gap:8px}
.vxt-has-rail .vxt-kpi .h svg{width:22px;height:22px;flex:none}
.vxt-has-rail .vxt-kpi .h b{white-space:normal;line-height:1.3;font-size:12.5px}
.vxt-has-rail .vxt-kpi .v{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;padding-inline-start:0;text-align:center;font-size:clamp(15px,1.3vw,21px);line-height:1.25}
.vxt-has-rail .vxt-facts{grid-template-columns:repeat(2,minmax(0,1fr))}
.vxt-has-rail .vxt-fact{align-items:flex-start;padding:8px 10px}
.vxt-has-rail .vxt-fact .v,.vxt-has-rail .vxt-fact .x{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere}
.vxt-has-rail .vxt-fact.wide{grid-column:1/-1;justify-content:flex-start}
.vxt-has-rail .vxt-fact.mid{justify-content:flex-start}
.vxt-has-rail .vxt-table td:first-child{font-size:14px;font-weight:800}
.vxt-has-rail .vxt-ref{font-size:24px;overflow-wrap:anywhere}
.vxt-amt{margin-top:-8px;font-size:26px;font-weight:800;color:var(--t-acc);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.vxt-rail{padding:14px;gap:10px}
.vxt-rail h2{display:flex;align-items:center;gap:8px;font-size:17px;font-weight:800;margin:2px 4px 4px}
.vxt-rail h2 svg{width:20px;height:20px;color:var(--t-acc)}
.vxt-ri{display:flex;width:100%;align-items:center;gap:10px;padding:8px 10px;border:1px solid transparent;border-bottom-color:var(--t-row);text-align:start;font-size:13.5px;font-weight:600;line-height:1.35;color:var(--t-tx);background:transparent;cursor:pointer;transition:background .15s}
.vxt-ri:hover{background:color-mix(in oklab,var(--t-acc) 7%,transparent)}
.vxt-ri:focus-visible{outline:2px solid var(--t-acc);outline-offset:1px}
.vxt-ri .ic{width:19px;height:19px;flex:none;color:var(--t-tx2)}
.vxt-ri .nm{flex:1;min-width:0;display:flex;flex-direction:column}
.vxt-ri .sb{font-size:11px;font-weight:500;color:var(--t-tx2)}
.vxt-ri .ct{display:grid;place-items:center;min-width:28px;height:28px;padding:0 6px;border-radius:999px;font-size:12.5px;font-weight:700;background:var(--t-up);border:1px solid var(--t-line);color:var(--t-warn)}
.vxt-ri.zero .ct{color:var(--t-tx2)}
.vxt-ri.on{border:1px solid var(--t-acc);border-radius:12px;background:color-mix(in oklab,var(--t-acc) 14%,transparent);box-shadow:0 0 14px var(--t-glow)}
.vxt-ri.on .ic{color:var(--t-acc)}
.vxt-ri.on .ct{background:var(--t-acc);color:var(--t-okfg);border-color:var(--t-acc)}
`;

function Kpi({
  icon,
  title,
  sub,
  value,
  on,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  sub?: string;
  value: string | null;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="vxt-kpi" aria-pressed={on} onClick={onClick}>
      <span className="h">
        {icon}
        <span className="min-w-0">
          <b className="block truncate">{title}</b>
          {sub ? <span className="sub">{sub}</span> : null}
        </span>
      </span>
      {value == null ? (
        <span className="vxt-sk mx-auto block h-7 w-24" />
      ) : (
        <span className="v num block" title={value}>
          {value}
        </span>
      )}
    </button>
  );
}

function SortHead({
  k,
  s,
  on,
  children,
}: {
  k: CheckSort;
  s: { key: CheckSort; dir: "asc" | "desc" };
  on: (k: CheckSort) => void;
  children: ReactNode;
}) {
  const active = s.key === k;
  return (
    <button
      type="button"
      className="vxt-sort"
      data-on={active}
      onClick={() => on(k)}
      aria-label={`رتّب بـ ${String(children)}`}
    >
      {children}
      <ChevronDown aria-hidden className={cn(active && s.dir === "asc" && "rotate-180")} />
    </button>
  );
}

function StatusChip({ s, short }: { s: CheckStatus; short?: boolean }) {
  const l = CHECK_LOOK[s];
  return <span className={cn("vxt-chip", l.tone)}>{short ? l.short : l.label}</span>;
}

function Fact({
  icon,
  k,
  v,
  x,
  className,
}: {
  icon: ReactNode;
  k: string;
  v: ReactNode;
  x?: string | null;
  className?: string;
}) {
  return (
    <div className={cn("vxt-fact", className)}>
      {icon}
      <span className="t">
        <span className="k">{k}</span>
        <span className="v">{v}</span>
        {x ? <span className="x">{x}</span> : null}
      </span>
    </div>
  );
}

// ── the picked transfer ─────────────────────────────────────────────────────────────────────────────────
function Details({ x }: { x: CheckItem }) {
  const [dialog, setDialog] = useState<"yes" | "no" | null>(null);
  const [booking, setBooking] = useState<string | null>(null);
  const copy = () =>
    void navigator.clipboard
      ?.writeText(x.transfer_ref)
      .then(() => toast.success("اتنسخ رقم التحويل"))
      .catch(() => undefined);
  const account = [x.bank, x.account_number].filter(Boolean).join(" — ");
  // «مسؤول الحساب» (owner 2026-12-02): on an account with a responsible employee only he and the GM confirm
  const { allows } = useAuth();
  const custodians = useQuery(custodiansQuery);
  const keeper = (custodians.data ?? []).find((c) => c.account_name === x.account);
  const mayAnswer = !keeper || allows("transfer_requests.approve");
  return (
    <>
      <div className="vxt-ph">
        <h2>
          <FileText aria-hidden /> تفاصيل التحويل
        </h2>
        <StatusChip s={x.status} />
      </div>
      <p className="vxt-ref">
        <span className="num">{x.transfer_ref || "بدون رقم"}</span>
        {x.transfer_ref ? (
          <button
            type="button"
            onClick={copy}
            aria-label="انسخ رقم التحويل"
            className="grid size-7 place-items-center rounded-md text-[var(--t-tx2)] hover:text-[var(--t-acc)]"
          >
            <Copy className="size-4" />
          </button>
        ) : null}
      </p>

      <p className="vxt-amt num">{money(x)}</p>

      <div className="vxt-facts">
        <Fact icon={<User aria-hidden />} k="العميل" v={x.customer || "—"} x={x.phone || null} />
        <Fact
          icon={<Database aria-hidden />}
          k="المبلغ"
          v={<span className="num">{money(x)}</span>}
          x={x.rows.length > 1 ? `موزّع على ${x.rows.length} حجوزات` : null}
        />
        <Fact
          icon={<CalendarDays aria-hidden />}
          k="تاريخ التحويل"
          v={<span className="num">{x.doc_date ? dateAr(x.doc_date) : "—"}</span>}
        />
        <Fact
          className="wide"
          icon={<Landmark aria-hidden />}
          k="اتحوّل على"
          v={x.account || "—"}
          x={account || null}
        />
        <Fact className="mid" icon={<Wallet aria-hidden />} k="الطريقة" v={x.method || "—"} />
      </div>

      <section className="vxt-sec">
        <h3>
          <Hotel aria-hidden /> {x.bookings.length ? "الحجوزات اللي اتدفعت" : "الغرض"}
        </h3>
        {x.bookings.length ? (
          <ul className="vxt-box !block space-y-1.5 !whitespace-normal">
            {x.bookings.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-2 text-sm">
                <span className="font-bold">{b.hotel || "—"}</span>
                <button
                  type="button"
                  className="num text-[var(--t-acc)] underline-offset-2 hover:underline"
                  onClick={() => setBooking(b.id)}
                >
                  {b.ref}
                </button>
                <span className="num ms-auto text-[var(--t-tx2)]">
                  {formatMoney(b.amount, x.currency)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="vxt-box">شحن رصيد للعميل — بيتضاف لرصيده بعد التأكيد.</div>
        )}
        <div className="vxt-meta">
          <span>
            <User aria-hidden /> سجّله: {x.recorded_by || "—"}
          </span>
          {x.recorded_at ? (
            <span>
              <CalendarDays aria-hidden /> <span className="num">{dateTimeAr(x.recorded_at)}</span>
            </span>
          ) : null}
          {x.phone ? (
            <span>
              <Phone aria-hidden />
              <a href={`tel:${x.phone}`} className="num" dir="ltr">
                {x.phone}
              </a>
            </span>
          ) : null}
          {x.bookings[0] ? (
            <span>
              <ExternalLink aria-hidden />
              <button
                type="button"
                className="text-[var(--t-acc)] underline-offset-2 hover:underline"
                onClick={() => setBooking(x.bookings[0]!.id)}
              >
                افتح الحجز
              </button>
            </span>
          ) : null}
        </div>
      </section>

      {x.status !== "pending" ? (
        <section className="vxt-sec">
          <h3>
            <NotebookPen aria-hidden /> المراجعة
          </h3>
          <div className={cn("vxt-box", x.status === "rejected" && "text-[var(--t-bad)]")}>
            {x.status === "confirmed"
              ? "وصل — اتحسب في البنك وفي حساب العميل."
              : "لم يصل — اتلغى المبلغ من الحساب ومن المدفوع على الحجز."}
            {x.reversal_ref ? `\nقيد الإلغاء: ${x.reversal_ref}` : ""}
            {x.note ? `\nالملاحظة / السبب: ${x.note}` : ""}
          </div>
        </section>
      ) : null}

      <HistoryBlock x={x} />

      {x.status === "pending" && keeper ? (
        <div className="vxt-box">
          الحساب ده مسؤوله {keeper.custodian_name}: التأكيد له أو للمدير العام بس.
        </div>
      ) : null}
      {x.status === "pending" && mayAnswer ? (
        <div className="vxt-actions">
          <button type="button" className="vxt-btn ok" onClick={() => setDialog("yes")}>
            <Check aria-hidden /> وصل التحويل
          </button>
          <button type="button" className="vxt-btn no" onClick={() => setDialog("no")}>
            <X aria-hidden /> لم يصل
          </button>
        </div>
      ) : null}

      {dialog === "yes" ? <ConfirmModal x={x} onClose={() => setDialog(null)} /> : null}
      {dialog === "no" ? <RejectModal x={x} onClose={() => setDialog(null)} /> : null}
      {booking ? (
        <Suspense fallback={null}>
          <BookingDialog id={booking} onClose={() => setBooking(null)} />
        </Suspense>
      ) : null}
    </>
  );
}

/** what happened to the transfer, from its own dates (recorded → reviewed) */
function HistoryBlock({ x }: { x: CheckItem }) {
  const steps: [string, string, string, string][] = [
    ["اتسجل", x.recorded_at, x.recorded_by, ""],
    ...(x.status !== "pending" && x.reviewed_at
      ? ([[x.status === "confirmed" ? "وصل" : "لم يصل", x.reviewed_at, x.reviewed_by, x.note]] as [
          string,
          string,
          string,
          string,
        ][])
      : []),
  ];
  return (
    <details className="vxt-hist vxt-sec">
      <summary>
        <h3>
          <History aria-hidden /> سجل التحويل
        </h3>
      </summary>
      <ol className="vxt-box grid gap-2 !whitespace-normal">
        {steps
          .filter(([, at]) => at)
          .map(([what, at, by, note]) => (
            <li key={what} className="text-sm">
              <span className="font-bold">{what}</span>{" "}
              <span className="text-[var(--t-tx2)]">
                {by ? `— ${by} ` : ""}· <span className="num">{dateTimeAr(at)}</span>
              </span>
              {note ? <span className="block text-[var(--t-tx2)]">{note}</span> : null}
            </li>
          ))}
        {x.status === "pending" ? (
          <li className="text-sm text-[var(--t-acc)]">
            مستني الحسابات تراجعه — لحد ما يتأكد مش محسوب في البنك ولا في حساب العميل.
          </li>
        ) : null}
      </ol>
    </details>
  );
}

function useDone() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: hbKeys.all });
    void qc.invalidateQueries({ queryKey: gmKeys.inbox });
  };
}

/** one answer for every receipt of the transfer */
async function answer(x: CheckItem, received: boolean, note: string) {
  for (const r of x.rows) await verifyTransfer(r.document_id, received, note);
}

function Summary({ x }: { x: CheckItem }) {
  const items: [string, ReactNode][] = [
    [
      "رقم التحويل",
      <span key="r" className="num">
        {x.transfer_ref || "—"}
      </span>,
    ],
    ["العميل", x.customer || "—"],
    [
      "المبلغ",
      <span key="a" className="num">
        {money(x)}
      </span>,
    ],
    ["اتحوّل على", x.account || "—"],
  ];
  return (
    <dl className="sum">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ModalHead({ tone, title, text }: { tone: "ok" | "no"; title: string; text: string }) {
  return (
    <div className="mh">
      <span className={cn("ic", tone)}>
        {tone === "ok" ? <CircleCheck aria-hidden /> : <CircleX aria-hidden />}
      </span>
      <div>
        <DialogTitle className="text-[17px] font-extrabold">{title}</DialogTitle>
        <DialogDescription className="mt-0.5 text-[12.5px] text-[var(--t-tx2)]">
          {text}
        </DialogDescription>
      </div>
    </div>
  );
}

function ConfirmModal({ x, onClose }: { x: CheckItem; onClose: () => void }) {
  const done = useDone();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => answer(x, true, note.trim()),
    onSuccess: () => {
      toast.success(`اتأكد التحويل ${x.transfer_ref || ""} — اتحسب في البنك وفي حساب العميل`);
      done();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="vxt-modal max-w-[520px] gap-4" dir="rtl">
        <ModalHead
          tone="ok"
          title="هل المبلغ وصل فعلاً؟"
          text="راجع كشف الحساب قبل ما تأكد — بعد التأكيد بيتحسب في البنك وفي حساب العميل."
        />
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <Summary x={x} />
          {x.rows.length > 1 ? (
            <p className="text-[12.5px] text-[var(--t-tx2)]">
              التحويل ده موزّع على {x.rows.length} حجوزات — التأكيد بيمشي عليهم كلهم.
            </p>
          ) : null}
          <label className="fld">
            <span className="lb">
              ملاحظة <small>(اختياري)</small>
            </span>
            <textarea
              className="in"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
            />
          </label>
          <div className="flow" aria-label="مراحل التحويل">
            <b>اتسجل</b>
            <ChevronLeft aria-hidden />
            <b className="now">وصل — اتأكد</b>
            <ChevronLeft aria-hidden />
            <b>اتحسب في البنك والحجز</b>
          </div>
          {error ? <p className="err">{error}</p> : null}
          <div className="mf">
            <button type="submit" className="vxt-btn ok" disabled={save.isPending}>
              <Check aria-hidden />
              {save.isPending ? "بيتحفظ…" : "وصل التحويل"}
            </button>
            <button
              type="button"
              className="vxt-btn ghost"
              onClick={onClose}
              disabled={save.isPending}
            >
              رجوع
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectModal({ x, onClose }: { x: CheckItem; onClose: () => void }) {
  const done = useDone();
  const [reason, setReason] = useState("");
  const [more, setMore] = useState("");
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      answer(x, false, [reason.trim(), more.trim()].filter(Boolean).join("\n").slice(0, 1000)),
    onSuccess: () => {
      toast.success("اتلغى المبلغ ووصل تنبيه لفريق الحجوزات");
      done();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const missing = tried && !reason.trim();
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="vxt-modal max-w-[520px] gap-4" dir="rtl">
        <ModalHead
          tone="no"
          title="التحويل ده ما وصلش؟"
          text={`هيتلغى ${money(x)} من «${x.account}» ومن المدفوع على ${
            x.bookings.length > 1
              ? `الحجوزات الـ ${x.bookings.length}`
              : x.bookings.length
                ? "الحجز"
                : "رصيد العميل"
          }، والسبب هيوصل لفريق الحجوزات.`}
        />
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            setTried(true);
            if (!reason.trim()) return;
            save.mutate();
          }}
        >
          <Summary x={x} />
          <label className="fld">
            <span className="lb">
              السبب <span className="text-[var(--t-bad)]">*</span>
            </span>
            <input
              className="in"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-required="true"
              aria-invalid={missing}
              maxLength={300}
              placeholder="مثلاً: مش ظاهر في كشف الحساب"
            />
            {missing ? <span className="err">اكتب السبب</span> : null}
          </label>
          <label className="fld">
            <span className="lb">
              ملاحظات إضافية <small>(اختياري)</small>
            </span>
            <textarea
              className="in"
              value={more}
              onChange={(e) => setMore(e.target.value)}
              maxLength={700}
            />
          </label>
          {error ? <p className="err">{error}</p> : null}
          <div className="mf">
            <button type="submit" className="vxt-btn no" disabled={save.isPending}>
              <X aria-hidden />
              {save.isPending ? "بيتحفظ…" : "تأكيد: لم يصل"}
            </button>
            <button
              type="button"
              className="vxt-btn ghost"
              onClick={onClose}
              disabled={save.isPending}
            >
              رجوع
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** «أكّد المختار»: one answer per transfer through the same RPC; each one checked by the server on its own */
function BulkConfirmModal({
  rows,
  onClose,
  onDone,
}: {
  rows: readonly CheckItem[];
  onClose: () => void;
  onDone: (ok: string[]) => void;
}) {
  const done = useDone();
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState<{ ref: string; why: string }[]>([]);
  const save = useMutation({
    mutationFn: async () => {
      const ok: string[] = [];
      const bad: { ref: string; why: string }[] = [];
      for (const x of rows) {
        try {
          await answer(x, true, note.trim());
          ok.push(x.key);
        } catch (e) {
          bad.push({
            ref: x.transfer_ref || money(x),
            why: e instanceof Error ? e.message : "تعذر التأكيد",
          });
        }
      }
      return { ok, bad };
    },
    onSuccess: ({ ok, bad }) => {
      done();
      onDone(ok);
      if (ok.length) toast.success(`اتأكد ${ok.length} تحويل`);
      if (bad.length) setFailed(bad);
      else onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="vxt-modal max-w-xl gap-4" dir="rtl">
        <ModalHead
          tone="ok"
          title={`هل الـ ${rows.length} تحويلات وصلوا فعلاً؟`}
          text="كل تحويل بيتأكد لوحده. راجعهم في كشف الحساب الأول."
        />
        {failed.length ? (
          <div className="grid gap-2">
            <p className="err">التحويلات دي ما اتأكدتش:</p>
            <ul className="grid gap-1 text-sm">
              {failed.map((f) => (
                <li key={f.ref}>
                  <span className="num font-bold">{f.ref}</span> — {f.why}
                </li>
              ))}
            </ul>
            <div className="mf">
              <button type="button" className="vxt-btn ghost" onClick={onClose}>
                تمام
              </button>
            </div>
          </div>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <ul className="grid max-h-56 gap-1 overflow-y-auto text-sm">
              {rows.map((x) => (
                <li
                  key={x.key}
                  className="flex justify-between gap-3 border-b border-[var(--t-line)] py-1"
                >
                  <span>
                    <span className="num font-bold">{x.transfer_ref || "—"}</span> —{" "}
                    {x.customer || "—"}
                  </span>
                  <span className="num">{money(x)}</span>
                </li>
              ))}
            </ul>
            <p className="text-sm">
              الإجمالي: <b className="num">{sumText(totalsBy(rows))}</b>
            </p>
            <label className="fld">
              <span className="lb">
                ملاحظة على الكل <small>(اختياري)</small>
              </span>
              <textarea
                className="in"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
              />
            </label>
            <div className="mf">
              <button type="submit" className="vxt-btn ok" disabled={save.isPending}>
                <Check aria-hidden />
                {save.isPending ? "بيتحفظ…" : `أكّد ${rows.length} تحويل`}
              </button>
              <button
                type="button"
                className="vxt-btn ghost"
                onClick={onClose}
                disabled={save.isPending}
              >
                رجوع
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
