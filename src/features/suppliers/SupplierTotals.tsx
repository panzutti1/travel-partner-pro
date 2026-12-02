// The cards on top of «كل الموردين» (owner 2026-12-02: «نفس كروت كل العملاء»; his choice of cards): purchases
// (carried out = «مؤكدة», booked = «متوقعة»), what we owe, our balance with them, insurance, late payments, bookings —
// over the suppliers the chip and the search show. Money cards only for readers who may see them.
import { CalendarCheck, CalendarX, Coins, HandCoins, ShieldCheck, Wallet } from "lucide-react";
import { KPI_CSS, KpiCard, KpiLine, kpiMoney } from "@/features/customers/CustomerTotals";
import type { supTotals } from "./model";

type Totals = ReturnType<typeof supTotals>;

export function SupplierTotals({ t, late }: { t: Totals; late: boolean }) {
  const cards = 1 + (t.money ? 1 : 0) + (t.payables ? 1 : 0) + (t.pools ? 2 : 0) + (late ? 1 : 0);
  return (
    <section className={`vxk${cards >= 6 ? " six" : ""}`} aria-label="إجماليات الموردين">
      <style>{KPI_CSS}</style>
      {t.money && (
        <KpiCard icon={<Coins aria-hidden />} label="إجمالي المشتريات" value={kpiMoney(t.bought)}>
          <KpiLine label="مؤكدة (اتنفذت)" value={kpiMoney(t.boughtDone)} tone="good" />
          <KpiLine label="متوقعة (لسه ما اتنفذتش)" value={kpiMoney(t.boughtExpected)} tone="warn" />
        </KpiCard>
      )}
      {t.payables && (
        <KpiCard icon={<HandCoins aria-hidden />} label="إجمالي المستحق علينا" value={kpiMoney(t.owed)}>
          <KpiLine label="موردين لهم فلوس" value={String(t.owing)} />
          <span>شامل الأرصدة الافتتاحية</span>
        </KpiCard>
      )}
      {t.pools && (
        <KpiCard icon={<Wallet aria-hidden />} label="رصيدنا عند الموردين" value={kpiMoney(t.balance)}>
          <KpiLine label="موردين عندهم رصيد لينا" value={String(t.withBalance)} />
          <span>فلوس دفعناها زيادة أو مقدّم</span>
        </KpiCard>
      )}
      {t.pools && (
        <KpiCard icon={<ShieldCheck aria-hidden />} label="إجمالي التأمين" value={kpiMoney(t.insurance)}>
          <KpiLine label="موردين عندهم تأمين" value={String(t.withInsurance)} />
          <span>مش محسوب في الرصيد ولا المقاصة</span>
        </KpiCard>
      )}
      {late && (
        <KpiCard icon={<CalendarX aria-hidden />} label="مستحقات متأخرة" value={kpiMoney(t.late)}>
          <KpiLine label="موردين متأخر دفعهم" value={String(t.lateSuppliers)} tone={t.lateSuppliers ? "bad" : undefined} />
          <span>عدّى ميعاد دفعها ولسه ما اتدفعتش</span>
        </KpiCard>
      )}
      <KpiCard icon={<CalendarCheck aria-hidden />} label="إجمالي الحجوزات" value={String(t.bookings)}>
        <KpiLine label="مكتملة (اتنفذت)" value={String(t.done)} tone="good" />
        <KpiLine label="لسه ما اكتملتش" value={String(t.live)} tone="warn" />
      </KpiCard>
    </section>
  );
}
