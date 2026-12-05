// «إيصالات استلام نقدية» (finance → فلوس داخلة): every money-in to a cashbox, each with its cash receipt.
// Owner's redesign 2026-12-05 (screenshot + spec): header with actions, four cards from the real receipts (vs the
// window just before), one filter bar, a dense sortable table with 10 / 25 / 50 / 100 rows a page, and the receipt's
// details in a panel beside it. Same read (`cash_receipts`), same receipt paper; creating = the existing «سند قبض»
// form; nothing here writes money. Posted money is never edited (only reversed elsewhere), so there is no «تعديل».
import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FilterX,
  Hash,
  Layers,
  Link2,
  Loader2,
  Phone,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  SlidersHorizontal,
  User,
  Vault,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { ErrorBox } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { useAuth } from "@/lib/auth";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { NewDocumentDialog } from "@/features/finance/components";
import { useCompany } from "@/features/company/api";
import { cashReceiptsQuery } from "./api";
import { CashReceiptDialog } from "./CashReceiptDialog";
import {
  KIND_LABEL,
  NO_FILTERS,
  PAGE_SIZES,
  activeFilters,
  applyFilters,
  changePct,
  pageOfList,
  prevWindow,
  receiptEmployee,
  receiptFor,
  receiptKpis,
  receiptState,
  receiptTotals,
  sortReceipts,
  type CashReceipt,
  type ReceiptFilters,
  type ReceiptSort,
} from "./model";
import { receiptsXlsx, printReceiptsReport } from "./export";

const CSS = `
.vxcr{--c-bg:#F3F6F7;--c-sf:#FFFFFF;--c-sf2:#F6FAFA;--c-ln:#D6E3E4;--c-acc:#0A8F7E;--c-acc-fg:#FFFFFF;--c-ok:#15874F;--c-warn:#9A6A00;
--c-bad:#C0392B;--c-tx:#132C30;--c-tx2:#5A7275;--c-hover:#EEF6F5;--c-sel:#E2F5F2;--c-glow:rgba(10,143,126,.12)}
.dark .vxcr{--c-bg:#031719;--c-sf:#062326;--c-sf2:#092C2F;--c-ln:#174144;--c-acc:#19C9AE;--c-acc-fg:#03201F;--c-ok:#22C58B;
--c-warn:#F3C65B;--c-bad:#F07878;--c-tx:#F1F7F6;--c-tx2:#91ADAA;--c-hover:#0B3134;--c-sel:#0D3A3B;--c-glow:rgba(25,201,174,.16)}
.vxcr{font-family:"Cairo",var(--font-sans);color:var(--c-tx);background:var(--c-bg);border-radius:16px;padding:14px;display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.vxcr *{min-width:0}
.vxcr .num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxcr-layout{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
@media(min-width:1180px){.vxcr-layout.has-panel{grid-template-columns:380px minmax(0,1fr)}}
.vxcr-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px}
.vxcr-title{display:flex;align-items:center;gap:10px;font-size:24px;font-weight:800;line-height:1.25}
.vxcr-title svg{width:30px;height:30px;color:var(--c-acc)}
.vxcr-sub{font-size:13px;color:var(--c-tx2);margin-top:4px}
.vxcr-actions{display:flex;flex-wrap:wrap;gap:8px}
.vxcr-btn{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 16px;border-radius:10px;
border:1px solid var(--c-ln);background:var(--c-sf);font-size:13.5px;font-weight:700;color:var(--c-tx);white-space:nowrap}
.vxcr-btn:hover{border-color:var(--c-acc)}
.vxcr-btn:focus-visible{outline:2px solid var(--c-acc);outline-offset:2px}
.vxcr-btn[disabled]{opacity:.55;cursor:default}
.vxcr-btn.pri{background:var(--c-acc);border-color:var(--c-acc);color:var(--c-acc-fg);box-shadow:0 6px 18px var(--c-glow)}
.vxcr-btn svg{width:17px;height:17px}
.vxcr-kpis{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:1024px){.vxcr-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}}
.vxcr-kpi{position:relative;display:flex;flex-direction:column;gap:6px;padding:14px 16px;border-radius:12px;border:1px solid var(--c-ln);background:linear-gradient(180deg,var(--c-sf),var(--c-sf2))}
.vxcr-kpi.main{border:1.5px solid var(--c-acc);box-shadow:0 0 22px var(--c-glow)}
.vxcr-kpi .h{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13.5px;font-weight:700}
.vxcr-kpi .ic{display:grid;place-items:center;width:40px;height:40px;border-radius:10px;background:var(--c-sf2);border:1px solid var(--c-ln);color:var(--c-acc)}
.vxcr-kpi .ic svg{width:22px;height:22px}
.vxcr-kpi .v{font-size:22px;font-weight:800;line-height:1.2}
.vxcr-kpi.main .v .amt{color:var(--c-acc)}
.vxcr-kpi .s{font-size:11.5px;color:var(--c-tx2)}
.vxcr-kpi .s.up{color:var(--c-ok)} .vxcr-kpi .s.down{color:var(--c-bad)}
.vxcr-card{border:1px solid var(--c-ln);background:var(--c-sf);border-radius:12px}
.vxcr-filters{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;padding:12px}
.vxcr-f{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--c-tx2)}
.vxcr-in{display:flex;align-items:center;gap:6px;height:38px;padding:0 10px;border-radius:9px;border:1px solid var(--c-ln);background:var(--c-sf2);color:var(--c-tx)}
.vxcr-in:focus-within{border-color:var(--c-acc)}
.vxcr-in svg{width:16px;height:16px;color:var(--c-tx2)}
.vxcr-in input,.vxcr-in select{all:unset;box-sizing:border-box;font-size:13px;min-width:0;width:100%;color:var(--c-tx);font-family:inherit}
.vxcr-in select option{background:var(--c-sf);color:var(--c-tx)}
.vxcr-more{display:none}
@media(max-width:767px){.vxcr-adv{display:none}.vxcr-adv.open{display:flex}.vxcr-more{display:inline-flex}}
.vxcr-list-h{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid var(--c-ln)}
.vxcr-list-h b{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:800}
.vxcr-list-h b svg{width:20px;height:20px;color:var(--c-acc)}
.vxcr-list-h small{font-size:13px;font-weight:600;color:var(--c-tx2)}
.vxcr-tw{overflow-x:auto}
.vxcr-t{width:100%;border-collapse:collapse;font-size:13px}
.vxcr-t th{position:sticky;top:0;background:var(--c-sf2);color:var(--c-tx2);font-weight:700;font-size:12px;text-align:start;padding:10px 12px;border-bottom:1px solid var(--c-ln);white-space:nowrap}
.vxcr-t th button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
.vxcr-t th button svg{width:13px;height:13px}
.vxcr-t td{padding:9px 12px;border-bottom:1px solid var(--c-ln);vertical-align:middle}
.vxcr-t tbody tr{cursor:pointer;transition:background .12s}
.vxcr-t tbody tr:hover{background:var(--c-hover)}
.vxcr-t tbody tr[aria-selected=true]{background:var(--c-sel);box-shadow:inset -3px 0 0 var(--c-acc)}
.vxcr-t tbody tr.rev{opacity:.6}
.vxcr-t .ref{color:var(--c-acc);font-weight:800}
.vxcr-t .amt{font-weight:800;font-size:14px;white-space:nowrap}
.vxcr-t .muted{color:var(--c-tx2);font-size:11.5px}
.vxcr-t .cut{display:block;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vxcr-dot{all:unset;cursor:pointer;display:inline-grid;place-items:center;width:32px;height:32px;border-radius:8px;border:1px solid var(--c-ln);background:var(--c-sf2)}
.vxcr-dot:hover{border-color:var(--c-acc)}
.vxcr-chip{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700}
.vxcr-chip.ok{color:var(--c-ok);border:1px solid color-mix(in oklab,var(--c-ok) 45%,transparent)}
.vxcr-chip.wait{color:var(--c-warn);border:1px solid color-mix(in oklab,var(--c-warn) 45%,transparent)}
.vxcr-chip.bad{color:var(--c-bad);border:1px solid color-mix(in oklab,var(--c-bad) 45%,transparent)}
.vxcr-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px}
.vxcr-pages{display:flex;align-items:center;gap:6px}
.vxcr-pg{all:unset;box-sizing:border-box;cursor:pointer;display:grid;place-items:center;min-width:36px;height:36px;padding:0 8px;border-radius:9px;border:1px solid var(--c-ln);background:var(--c-sf2);font-weight:700;font-size:13px}
.vxcr-pg[aria-current=page]{background:var(--c-acc);border-color:var(--c-acc);color:var(--c-acc-fg)}
.vxcr-pg[disabled]{opacity:.45;cursor:default}
.vxcr-empty{padding:40px 16px;text-align:center;color:var(--c-tx2)}
.vxcr-cards{display:none}
@media(max-width:767px){.vxcr-tw{display:none}.vxcr-cards{display:grid;gap:8px;padding:10px}}
.vxcr-mc{all:unset;box-sizing:border-box;cursor:pointer;display:grid;gap:4px;padding:12px;border-radius:10px;border:1px solid var(--c-ln);background:var(--c-sf2)}
.vxcr-mc .r1{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.vxcr-panel{border:1px solid var(--c-ln);background:var(--c-sf);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:12px;align-self:start}
@media(min-width:1180px){.vxcr-panel{position:sticky;top:4.5rem;max-height:calc(100dvh - 5.5rem);overflow-y:auto}}
.vxcr-panel .ph{display:flex;align-items:center;justify-content:space-between;font-size:18px;font-weight:800}
.vxcr-box{border:1px solid var(--c-ln);background:var(--c-sf2);border-radius:10px;padding:12px}
.vxcr-sec{border:1px solid var(--c-ln);border-radius:10px;overflow:hidden}
.vxcr-sec h4{display:flex;align-items:center;gap:8px;margin:0;padding:9px 12px;font-size:14px;font-weight:800;background:var(--c-sf2);border-bottom:1px solid var(--c-ln)}
.vxcr-sec h4 svg{width:17px;height:17px;color:var(--c-acc)}
.vxcr-kv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 12px;padding:10px 12px;font-size:13px}
.vxcr-kv dt{display:flex;align-items:center;gap:6px;color:var(--c-tx2)}
.vxcr-kv dt svg{width:15px;height:15px}
.vxcr-kv dd{margin:0;font-weight:700;text-align:end;overflow-wrap:anywhere}
.vxcr-panel .acts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:auto}
.vxcr-panel .acts .wide{grid-column:1/-1;justify-content:center}
.vxcr-panel .acts .vxcr-btn{justify-content:center}
`;

function money(v: number, c: string) {
  return `${c} ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function moneyLines(m: Record<string, number>) {
  const e = Object.entries(m);
  if (!e.length) return <span className="num">—</span>;
  return e.map(([c, v]) => (
    <div key={c} className="num">
      {c} <span className="amt">{v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
    </div>
  ));
}

function Change({ now, before, unit = "" }: { now: number; before: number | undefined; unit?: string }) {
  const p = changePct(now, before);
  if (p === null) return <span className="s">{before === 0 ? "مفيش في الفترة السابقة" : "— الفترة السابقة"}</span>;
  if (p === 0) return <span className="s">— نفس الفترة السابقة{unit}</span>;
  return (
    <span className={`s ${p > 0 ? "up" : "down"}`}>
      <span className="num">
        {p > 0 ? "↑ +" : "↓ "}
        {p}%
      </span>{" "}
      عن الفترة السابقة
    </span>
  );
}

export function CashReceiptsPage() {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("receipts.create");
  const canCreate = allows("receipts.create");
  const qc = useQueryClient();
  const company = useCompany();
  const today = todayCairo();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [f, setF] = useState<ReceiptFilters>(NO_FILTERS);
  const [sort, setSort] = useState<ReceiptSort>({ key: "date", dir: "desc" });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [picked, setPicked] = useState<string | null>(null);
  const [paper, setPaper] = useState<CashReceipt | null>(null);
  const [creating, setCreating] = useState(false);
  const [adv, setAdv] = useState(false);
  const [busy, setBusy] = useState(false);

  const data = useQuery({ ...cashReceiptsQuery({ from, to }), enabled: can });
  const prev = prevWindow(from, to);
  const before = useQuery({
    ...cashReceiptsQuery({ from: prev?.from ?? "", to: prev?.to ?? "" }),
    enabled: can && !!prev,
  });
  const all = data.data ?? [];
  const accounts = useMemo(() => [...new Set(all.map((r) => r.account))].filter(Boolean).sort(), [all]);
  const staff = useMemo(
    () => [...new Set(all.map(receiptEmployee))].filter(Boolean).sort((a, b) => a.localeCompare(b, "ar")),
    [all],
  );
  const list = useMemo(() => applyFilters(all, f), [all, f]);
  const prevList = useMemo(() => applyFilters(before.data ?? [], f), [before.data, f]);
  const k = receiptKpis(list);
  const kb = receiptKpis(prevList);
  // the treasury card: the one picked, else the one with the most money in the period
  const byAccount = useMemo(() => {
    const live = applyFilters(all, { ...f, account: "" }).filter((r) => r.status === "posted");
    const m = new Map<string, number>();
    for (const r of live) if (r.currency === "EGP") m.set(r.account, (m.get(r.account) ?? 0) + r.amount);
    if (f.account) return { name: f.account, total: receiptTotals(live.filter((r) => r.account === f.account)) };
    const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return top ? { name: top[0], total: receiptTotals(live.filter((r) => r.account === top[0])) } : null;
  }, [all, f]);
  const sorted = useMemo(() => sortReceipts(list, sort), [list, sort]);
  const pg = pageOfList(sorted, page, size);
  const sel = picked ? (all.find((r) => r.id === picked) ?? null) : null;

  const set = (patch: Partial<ReceiptFilters>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const sortBy = (key: ReceiptSort["key"]) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));
    setPage(1);
  };
  const refresh = () => void qc.invalidateQueries({ queryKey: ["hb", "cash-receipts"] });
  const excel = async () => {
    setBusy(true);
    try {
      const blob = await receiptsXlsx(sorted, { from, to, company: company.name });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Cash-Receipts-${from}-${to}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setBusy(false);
    }
  };

  if (!can) return <NoAccess what="إيصالات استلام النقدية" />;

  const SortIcon = ({ k: key }: { k: ReceiptSort["key"] }) =>
    sort.key !== key ? <ArrowUpDown aria-hidden="true" /> : sort.dir === "asc" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />;

  return (
    <div className="vxcr" dir="rtl">
      <style>{CSS}</style>
      <div className={`vxcr-layout ${sel ? "has-panel" : ""}`}>
        {sel && (
          <ReceiptPanel r={sel} onClose={() => setPicked(null)} onPaper={() => setPaper(sel)} />
        )}
        <div className="grid gap-[14px]">
          <header className="vxcr-head">
            <div>
              <h1 className="vxcr-title">
                <Receipt aria-hidden="true" /> إيصالات استلام نقدية
              </h1>
              <p className="vxcr-sub">
                إدارة ومراجعة جميع المبالغ المستلمة من العملاء والموردين ومصادر الإيرادات المختلفة.
              </p>
            </div>
            <div className="vxcr-actions">
              <button type="button" className="vxcr-btn" onClick={refresh} disabled={data.isFetching}>
                {data.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} تحديث البيانات
              </button>
              <button
                type="button"
                className="vxcr-btn"
                disabled={!sorted.length}
                onClick={() => printReceiptsReport(sorted, { from, to, company: company.name })}
              >
                <Printer /> طباعة التقرير
              </button>
              <button type="button" className="vxcr-btn" disabled={!sorted.length || busy} onClick={excel}>
                {busy ? <Loader2 className="animate-spin" /> : <Download />} تصدير Excel
              </button>
              {canCreate && (
                <button type="button" className="vxcr-btn pri" onClick={() => setCreating(true)}>
                  <Plus /> إنشاء إيصال استلام
                </button>
              )}
            </div>
          </header>

          <section className="vxcr-kpis" aria-label="ملخص المقبوضات">
            <div className="vxcr-kpi main">
              <div className="h">
                إجمالي المقبوضات خلال الفترة
                <span className="ic"><Wallet aria-hidden="true" /></span>
              </div>
              <div className="v">{moneyLines(k.total)}</div>
              <Change now={k.total.EGP ?? 0} before={kb.total.EGP} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                عدد الإيصالات
                <span className="ic"><Layers aria-hidden="true" /></span>
              </div>
              <div className="v num">{k.count}</div>
              <Change now={k.count} before={kb.count} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                متوسط قيمة الإيصال
                <span className="ic"><BarChart3 aria-hidden="true" /></span>
              </div>
              <div className="v">{moneyLines(k.avg)}</div>
              <Change now={k.avg.EGP ?? 0} before={kb.avg.EGP} />
            </div>
            <div className="vxcr-kpi">
              <div className="h">
                إجمالي المقبوضات حسب الخزنة
                <span className="ic"><Vault aria-hidden="true" /></span>
              </div>
              <div className="v">{byAccount ? moneyLines(byAccount.total) : <span className="num">—</span>}</div>
              <span className="s">
                {byAccount ? `${f.account ? "الخزنة" : "أكتر خزنة"}: ${byAccount.name}` : "مفيش مقبوضات"}
              </span>
            </div>
          </section>

          <section className="vxcr-card vxcr-filters" aria-label="الفلاتر">
            <label className="vxcr-f">
              من
              <span className="vxcr-in">
                <CalendarDays aria-hidden="true" />
                <input type="date" value={from} max={to} onChange={(e) => (setFrom(e.target.value), setPage(1))} dir="ltr" />
              </span>
            </label>
            <label className="vxcr-f">
              إلى
              <span className="vxcr-in">
                <CalendarDays aria-hidden="true" />
                <input type="date" value={to} min={from} onChange={(e) => (setTo(e.target.value), setPage(1))} dir="ltr" />
              </span>
            </label>
            <label className="vxcr-f">
              الخزنة
              <span className="vxcr-in" style={{ minWidth: 170 }}>
                <Vault aria-hidden="true" />
                <select value={f.account} onChange={(e) => set({ account: e.target.value })}>
                  <option value="">كل الخزن</option>
                  {accounts.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </span>
            </label>
            <label className="vxcr-f">
              رقم الإيصال
              <span className="vxcr-in" style={{ width: 170 }}>
                <Search aria-hidden="true" />
                <input value={f.ref} onChange={(e) => set({ ref: e.target.value })} placeholder="رقم الإيصال أو الحجز…" />
              </span>
            </label>
            <button type="button" className="vxcr-btn vxcr-more" onClick={() => setAdv((v) => !v)} aria-expanded={adv}>
              <SlidersHorizontal /> فلاتر أكتر{activeFilters(f) ? ` (${activeFilters(f)})` : ""}
            </button>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              المستلم منه
              <span className="vxcr-in" style={{ width: 180 }}>
                <User aria-hidden="true" />
                <input value={f.payer} onChange={(e) => set({ payer: e.target.value })} placeholder="اسم أو تليفون…" />
              </span>
            </label>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              نوع الإيصال
              <span className="vxcr-in" style={{ minWidth: 140 }}>
                <FileText aria-hidden="true" />
                <select value={f.kind} onChange={(e) => set({ kind: e.target.value as ReceiptFilters["kind"] })}>
                  <option value="">كل الأنواع</option>
                  <option value="receipt">{KIND_LABEL.receipt}</option>
                  <option value="other_income">{KIND_LABEL.other_income}</option>
                </select>
              </span>
            </label>
            <label className={`vxcr-f vxcr-adv ${adv ? "open" : ""}`}>
              الموظف المسؤول
              <span className="vxcr-in" style={{ minWidth: 160 }}>
                <User aria-hidden="true" />
                <select value={f.by} onChange={(e) => set({ by: e.target.value })}>
                  <option value="">كل الموظفين</option>
                  {staff.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </span>
            </label>
            <button
              type="button"
              className="vxcr-btn ms-auto"
              disabled={!activeFilters(f)}
              onClick={() => (setF(NO_FILTERS), setPage(1))}
            >
              <FilterX /> مسح الفلاتر
            </button>
          </section>

          <section className="vxcr-card" aria-label="قائمة الإيصالات">
            <div className="vxcr-list-h">
              <b>
                <FileText aria-hidden="true" /> قائمة الإيصالات{" "}
                <small>
                  (<span className="num">{sorted.length}</span> إيصال
                  {k.cancelled ? ` · منهم ${k.cancelled} ملغي` : ""})
                </small>
              </b>
            </div>
            {data.error ? (
              <div className="p-3">
                <ErrorBox error={data.error} />
              </div>
            ) : !data.data ? (
              <div className="vxcr-empty">
                <Loader2 className="mx-auto mb-2 size-6 animate-spin" aria-hidden="true" />
                بنجيب الإيصالات…
              </div>
            ) : sorted.length === 0 ? (
              <div className="vxcr-empty">
                {all.length ? "مفيش إيصالات بالفلاتر دي — غيّرها أو امسحها." : "مفيش فلوس كاش دخلت الخزن في الفترة دي."}
              </div>
            ) : (
              <>
                <div className="vxcr-tw">
                  <table className="vxcr-t">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("date")}>تاريخ الإيصال <SortIcon k="date" /></button>
                        </th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("ref")}>رقم الإيصال <SortIcon k="ref" /></button>
                        </th>
                        <th scope="col">المستلم منه</th>
                        <th scope="col">البيان / سبب الاستلام</th>
                        <th scope="col">الخزنة</th>
                        <th scope="col">الموظف المسؤول</th>
                        <th scope="col">
                          <button type="button" onClick={() => sortBy("amount")}>المبلغ <SortIcon k="amount" /></button>
                        </th>
                        <th scope="col">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pg.rows.map((r, i) => {
                        const why = receiptFor(r);
                        return (
                          <tr
                            key={r.id}
                            aria-selected={picked === r.id}
                            className={r.status === "reversed" ? "rev" : ""}
                            onClick={() => setPicked(r.id)}
                          >
                            <td className="num">{pg.start + i + 1}</td>
                            <td className="whitespace-nowrap">{dateAr(r.date)}</td>
                            <td>
                              <span className="ref num">{r.ref}</span>
                              {r.status === "reversed" && <div className="vxcr-chip bad">ملغي</div>}
                              {r.check === "pending" && r.status !== "reversed" && (
                                <div className="vxcr-chip wait">مستني تأكيد</div>
                              )}
                            </td>
                            <td>
                              <b>{r.payer || r.customer?.name || "—"}</b>
                              {r.customer?.phone && <div className="muted num">{r.customer.phone}</div>}
                            </td>
                            <td>
                              <span className="cut" title={why}>{why}</span>
                            </td>
                            <td className="muted" style={{ fontSize: 12.5 }}>{r.account}</td>
                            <td>{receiptEmployee(r) || "—"}</td>
                            <td className="amt num">{money(r.amount, r.currency)}</td>
                            <td>
                              <button
                                type="button"
                                className="vxcr-dot"
                                aria-label={`تفاصيل الإيصال ${r.ref}`}
                                onClick={(e) => (e.stopPropagation(), setPicked(r.id))}
                              >
                                ⋯
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="vxcr-cards">
                  {pg.rows.map((r) => (
                    <button key={r.id} type="button" className="vxcr-mc" onClick={() => setPicked(r.id)}>
                      <span className="r1">
                        <span style={{ color: "var(--c-acc)", fontWeight: 800 }} className="num">{r.ref}</span>
                        <b className="num">{money(r.amount, r.currency)}</b>
                      </span>
                      <span className="r1">
                        <span>{r.payer || r.customer?.name || "—"}</span>
                        <span style={{ color: "var(--c-tx2)", fontSize: 12 }}>{dateAr(r.date)}</span>
                      </span>
                      {r.status === "reversed" && <span className="vxcr-chip bad">ملغي</span>}
                    </button>
                  ))}
                </div>
                <div className="vxcr-foot">
                  <span className="text-sm">
                    إجمالي <span className="num">{sorted.length}</span> إيصال · صفحة{" "}
                    <span className="num">{pg.page}</span> من <span className="num">{pg.pages}</span>
                  </span>
                  <nav className="vxcr-pages" aria-label="الصفحات">
                    <button type="button" className="vxcr-pg" aria-label="الصفحة اللي قبل" disabled={pg.page <= 1} onClick={() => setPage(pg.page - 1)}>
                      <ChevronRight className="size-4" />
                    </button>
                    {pageButtons(pg.page, pg.pages).map((p, i) =>
                      p === 0 ? (
                        <span key={`gap${i}`} className="px-1">…</span>
                      ) : (
                        <button key={p} type="button" className="vxcr-pg num" aria-current={p === pg.page ? "page" : undefined} onClick={() => setPage(p)}>
                          {p}
                        </button>
                      ),
                    )}
                    <button type="button" className="vxcr-pg" aria-label="الصفحة اللي بعد" disabled={pg.page >= pg.pages} onClick={() => setPage(pg.page + 1)}>
                      <ChevronLeft className="size-4" />
                    </button>
                  </nav>
                  <label className="flex items-center gap-2 text-sm">
                    لكل صفحة
                    <span className="vxcr-in" style={{ width: 84 }}>
                      <select value={size} onChange={(e) => (setSize(Number(e.target.value)), setPage(1))}>
                        {PAGE_SIZES.map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </span>
                  </label>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
      {paper && <CashReceiptDialog r={paper} onClose={() => setPaper(null)} />}
      {creating && (
        <NewDocumentDialog
          kind="receipt"
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}

/** 1 … 4 5 6 … 12 (0 = a gap) */
function pageButtons(at: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = new Set([1, pages, at - 1, at, at + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...out].sort((a, b) => a - b);
  const res: number[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1]! > 1) res.push(0);
    res.push(p);
  });
  return res;
}

function ReceiptPanel({ r, onClose, onPaper }: { r: CashReceipt; onClose: () => void; onPaper: () => void }) {
  const st = receiptState(r);
  return (
    <aside className="vxcr-panel" aria-label={`تفاصيل الإيصال ${r.ref}`}>
      <div className="ph">
        تفاصيل الإيصال
        <button type="button" className="vxcr-dot" aria-label="اقفل التفاصيل" onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      <div className="vxcr-box flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="size-8" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
          <div>
            <b className="num" style={{ fontSize: 17 }}>{r.ref}</b>
            <div style={{ fontSize: 12, color: "var(--c-tx2)" }}>إيصال استلام نقدي · {KIND_LABEL[r.kind]}</div>
          </div>
        </div>
        <span className={`vxcr-chip ${st.tone}`}>
          {st.tone === "ok" ? <CircleCheck className="size-3.5" /> : st.tone === "wait" ? <Clock className="size-3.5" /> : <XCircle className="size-3.5" />}
          {st.label}
        </span>
      </div>
      <div className="vxcr-box flex items-center justify-between">
        <div>
          <div style={{ fontSize: 12.5, color: "var(--c-tx2)" }}>قيمة الإيصال</div>
          <b className="num" style={{ fontSize: 24 }}>{money(r.amount, r.currency)}</b>
        </div>
        <Wallet className="size-9" style={{ color: "var(--c-acc)" }} aria-hidden="true" />
      </div>
      <div className="vxcr-sec">
        <h4><FileText aria-hidden="true" /> بيانات الإيصال</h4>
        <dl className="vxcr-kv">
          <dt><Hash aria-hidden="true" /> رقم الإيصال</dt>
          <dd className="num">{r.ref}</dd>
          <dt><CalendarDays aria-hidden="true" /> تاريخ الإيصال</dt>
          <dd>{dateAr(r.date)}</dd>
          <dt><User aria-hidden="true" /> المستلم منه</dt>
          <dd>{r.payer || r.customer?.name || "—"}</dd>
          {r.customer?.phone && (
            <>
              <dt><Phone aria-hidden="true" /> رقم الهاتف</dt>
              <dd className="num">{r.customer.phone}</dd>
            </>
          )}
          <dt><Vault aria-hidden="true" /> الخزنة</dt>
          <dd>{r.account || "—"}</dd>
          <dt><User aria-hidden="true" /> الموظف المسؤول</dt>
          <dd>{receiptEmployee(r) || "—"}</dd>
          {r.receiver && r.by && r.receiver !== r.by && (
            <>
              <dt><User aria-hidden="true" /> سجّله</dt>
              <dd>{r.by}</dd>
            </>
          )}
          <dt><FileText aria-hidden="true" /> البيان</dt>
          <dd>{receiptFor(r)}</dd>
        </dl>
      </div>
      <div className="vxcr-sec">
        <h4><Wallet aria-hidden="true" /> التفاصيل المالية</h4>
        <dl className="vxcr-kv">
          <dt>طريقة السداد</dt>
          <dd>{r.method || "نقدي"}</dd>
          <dt>تأكيد الخزنة</dt>
          <dd>{r.check === "pending" ? "مستني تأكيد أمين الخزنة" : r.check === "rejected" ? "اترفض" : r.check === "confirmed" ? "اتأكد" : "—"}</dd>
          {r.notes && r.bookings.length > 0 && (
            <>
              <dt>ملاحظات</dt>
              <dd>{r.notes}</dd>
            </>
          )}
        </dl>
      </div>
      {(r.bookings.length > 0 || r.customer) && (
        <div className="vxcr-sec">
          <h4><Link2 aria-hidden="true" /> الارتباطات</h4>
          <dl className="vxcr-kv">
            {r.bookings.map((b) => (
              <FragmentRow key={b.reservation_id} label="الحجز المرتبط">
                <Link to="/booking-stages" search={{ open: b.reservation_id } as never} className="inline-flex items-center gap-1" style={{ color: "var(--c-acc)" }}>
                  <span className="num">{b.ref}</span> <ExternalLink className="size-3.5" />
                </Link>
                {b.amount > 0 && <div className="num" style={{ fontSize: 11.5, color: "var(--c-tx2)" }}>{money(b.amount, r.currency)}</div>}
              </FragmentRow>
            ))}
            {r.customer && (
              <FragmentRow label="العميل">
                <Link to="/customer" search={{ id: r.customer.id } as never} style={{ color: "var(--c-acc)" }}>
                  {r.customer.name}
                </Link>
              </FragmentRow>
            )}
          </dl>
        </div>
      )}
      <div className="acts">
        <button type="button" className="vxcr-btn" onClick={onPaper}>
          <Printer /> طباعة
        </button>
        <button type="button" className="vxcr-btn" onClick={onPaper}>
          <Download /> تحميل PDF
        </button>
        <button type="button" className="vxcr-btn pri wide" onClick={onPaper}>
          <Receipt /> عرض الإيصال
        </button>
      </div>
    </aside>
  );
}

function FragmentRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}
