// The five cards on top of «كل العملاء» (owner 2026-12-01, same look as the cards of «تحليل العملاء»):
// sales (carried out = «مؤكدة», booked but not carried out yet = «متوقعة», can still change), what customers owe,
// bookings (carried out / still running), customers' balance with us, cancelled bookings — for the customers the chip
// and the search show.
import type { ReactNode } from "react";
import { Ban, CalendarCheck, Coins, HandCoins, Wallet } from "lucide-react";
import { formatMoney } from "@/features/operations/model";
import type { custTotals } from "./model";

type Totals = ReturnType<typeof custTotals>;

export const KPI_CSS = `
.vxk{--k-line:var(--vx-line);--k-accent:var(--vx-teal);--k-grad:linear-gradient(145deg,#FFFFFF,#EEF6F6);--k-tx:var(--vx-text);--k-tx2:var(--vx-text-2);
--k-good:var(--vx-success);--k-warn:var(--vx-warning);--k-bad:var(--vx-danger);--k-shadow:0 4px 16px rgba(5,40,45,.08);
display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
.dark .vxk{--k-line:#404040;--k-accent:#FF6A3D;--k-grad:linear-gradient(145deg,#212121 0%,#111111 100%);--k-tx:#F6F6F6;--k-tx2:#BEBEBE;
--k-good:#32D69A;--k-warn:#FFD04D;--k-bad:#E97980;--k-shadow:0 4px 16px rgba(0,0,0,.18)}
@media(min-width:768px){.vxk{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(min-width:1280px){.vxk{grid-template-columns:repeat(5,minmax(0,1fr))}.vxk.six{grid-template-columns:repeat(6,minmax(0,1fr))}}
.vxk-card{display:flex;flex-direction:column;justify-content:space-between;gap:6px;min-height:114px;padding:14px;border-radius:14px;
border:1px solid var(--k-line);background:var(--k-grad);box-shadow:var(--k-shadow);min-width:0;container-type:inline-size;color:var(--k-tx)}
.vxk-card .l{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px;font-weight:600}
.vxk-card .l svg{width:22px;height:22px;color:var(--k-accent);flex:none}
.vxk-card .v{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;text-align:end;font-size:clamp(14px,10.5cqi,26px);
font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vxk-card .s{display:grid;gap:2px;font-size:12px;color:var(--k-tx2)}
.vxk-card .row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.vxk-card .n{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-weight:600;color:var(--k-tx);white-space:nowrap}
.vxk-card .good{color:var(--k-good)}.vxk-card .warn{color:var(--k-warn)}.vxk-card .bad{color:var(--k-bad)}
`;

export const kpiMoney = (m: Record<string, number>) => {
  const e = Object.entries(m).filter(([, v]) => Math.abs(v) > 0.005);
  return e.length ? e.map(([c, v]) => formatMoney(v, c)).join(" + ") : "EGP 0";
};

export function KpiCard({
  icon,
  label,
  value,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  children?: ReactNode;
}) {
  return (
    <div className="vxk-card">
      <span className="l">
        {label}
        {icon}
      </span>
      <span className="v" title={value}>
        {value}
      </span>
      {children ? <span className="s">{children}</span> : null}
    </div>
  );
}

export function KpiLine({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "good" | "warn" | "bad" | undefined;
}) {
  return (
    <span className="row">
      <span>{label}</span>
      <span className={`n ${tone ?? ""}`}>{value}</span>
    </span>
  );
}

export function CustomerTotals({ t }: { t: Totals }) {
  return (
    <section className="vxk" aria-label="إجماليات العملاء">
      <style>{KPI_CSS}</style>
      <KpiCard icon={<Coins aria-hidden />} label="إجمالي المبيعات" value={kpiMoney(t.sold)}>
        <KpiLine label="مؤكدة (اتنفذت)" value={kpiMoney(t.soldDone)} tone="good" />
        <KpiLine label="متوقعة (لسه ما اتنفذتش)" value={kpiMoney(t.soldExpected)} tone="warn" />
      </KpiCard>
      <KpiCard icon={<HandCoins aria-hidden />} label="إجمالي المديونية" value={kpiMoney(t.owes)}>
        <KpiLine label="عملاء عليهم فلوس" value={String(t.owing)} />
        <span>شامل الأرصدة الافتتاحية</span>
      </KpiCard>
      <KpiCard icon={<CalendarCheck aria-hidden />} label="إجمالي الحجوزات" value={String(t.bookings)}>
        <KpiLine label="مكتملة (اتنفذت)" value={String(t.done)} tone="good" />
        <KpiLine label="لسه ما اكتملتش" value={String(t.live)} tone="warn" />
      </KpiCard>
      <KpiCard
        icon={<Wallet aria-hidden />}
        label="إجمالي رصيد العملاء عندنا"
        value={kpiMoney(t.balance)}
      >
        <KpiLine label="عملاء ليهم رصيد" value={String(t.withBalance)} />
        <span>فلوس مؤكدة لسه ما اتخصمتش على حجوزات</span>
      </KpiCard>
      <KpiCard icon={<Ban aria-hidden />} label="الحجوزات الملغية" value={String(t.cancelled)}>
        <span>مش محسوبة في المبيعات ولا الحجوزات</span>
      </KpiCard>
    </section>
  );
}
