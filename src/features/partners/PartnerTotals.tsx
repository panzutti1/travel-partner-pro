// Cards on top of «كل العملاء والموردين» (owner 2026-12-02: «كروت جمع كله»; his choice: sales & purchases, owed both
// ways and the net, balances & insurance, bookings & late payments — each split «اكتملت / لسه» where it can be).
import {
  ArrowLeftRight,
  CalendarCheck,
  CalendarX,
  Coins,
  HandCoins,
  Landmark,
  ShieldCheck,
  ShoppingCart,
  Wallet,
  WalletCards,
} from "lucide-react";
import { KPI_CSS, KpiCard, KpiLine, kpiMoney } from "@/features/customers/CustomerTotals";
import type { partnerTotals } from "./model";

type Totals = ReturnType<typeof partnerTotals>;

export function PartnerTotals({ t, late }: { t: Totals; late: boolean }) {
  const has = (m: Record<string, number>) => Object.keys(m).length > 0;
  return (
    <section className="vxk" aria-label="إجماليات العملاء والموردين">
      <style>{KPI_CSS}</style>
      {t.seeSold && (
        <KpiCard icon={<Coins aria-hidden />} label="إجمالي المبيعات (للعملاء)" value={kpiMoney(t.sold)}>
          <KpiLine label="مؤكدة (اكتملت)" value={kpiMoney(t.soldDone)} tone="good" />
          <KpiLine label="لسه ما اكتملتش" value={kpiMoney(t.soldLive)} tone="warn" />
        </KpiCard>
      )}
      {t.seeBought && (
        <KpiCard icon={<ShoppingCart aria-hidden />} label="إجمالي المشتريات (من الموردين)" value={kpiMoney(t.bought)}>
          <KpiLine label="مؤكدة (اكتملت)" value={kpiMoney(t.boughtDone)} tone="good" />
          <KpiLine label="لسه ما اكتملتش" value={kpiMoney(t.boughtLive)} tone="warn" />
        </KpiCard>
      )}
      {t.seeOwesUs && (
        <KpiCard icon={<HandCoins aria-hidden />} label="لينا عند العملاء" value={kpiMoney(t.owesUs)}>
          <KpiLine label="على حجوزات اكتملت" value={kpiMoney(t.owesUsDone)} tone="good" />
          <KpiLine label="على حجوزات لسه" value={kpiMoney(t.owesUsLive)} tone="warn" />
          {has(t.owesUsOpen) && <KpiLine label="أرصدة افتتاحية" value={kpiMoney(t.owesUsOpen)} />}
        </KpiCard>
      )}
      {t.seeWeOwe && (
        <KpiCard icon={<Landmark aria-hidden />} label="علينا للموردين" value={kpiMoney(t.weOwe)}>
          <KpiLine label="على حجوزات اكتملت" value={kpiMoney(t.weOweDone)} tone="good" />
          <KpiLine label="على حجوزات لسه" value={kpiMoney(t.weOweLive)} tone="warn" />
          {has(t.weOweOpen) && <KpiLine label="أرصدة افتتاحية" value={kpiMoney(t.weOweOpen)} />}
        </KpiCard>
      )}
      {t.seeOwesUs && t.seeWeOwe && (
        <KpiCard icon={<ArrowLeftRight aria-hidden />} label="الصافي (لينا − علينا)" value={kpiMoney(t.net)}>
          <span>بالموجب: لينا أكتر · بالسالب: علينا أكتر</span>
          <span>من غير الأرصدة والتأمين</span>
        </KpiCard>
      )}
      {t.seeOwesUs && (
        <KpiCard icon={<Wallet aria-hidden />} label="رصيد العملاء عندنا" value={kpiMoney(t.custBalance)}>
          <span>فلوس مؤكدة لسه ما اتخصمتش على حجوزات</span>
        </KpiCard>
      )}
      {t.seePools && (
        <KpiCard icon={<WalletCards aria-hidden />} label="رصيدنا عند الموردين" value={kpiMoney(t.ourBalance)}>
          <span>فلوس دفعناها زيادة أو مقدّم</span>
        </KpiCard>
      )}
      {t.seePools && (
        <KpiCard icon={<ShieldCheck aria-hidden />} label="إجمالي التأمين" value={kpiMoney(t.insurance)}>
          <span>مش محسوب في الرصيد ولا المقاصة</span>
        </KpiCard>
      )}
      <KpiCard icon={<CalendarCheck aria-hidden />} label="إجمالي الحجوزات" value={String(t.bookings)}>
        <KpiLine label="مكتملة (اكتملت)" value={String(t.done)} tone="good" />
        <KpiLine label="لسه ما اكتملتش" value={String(t.live)} tone="warn" />
      </KpiCard>
      {(late || t.seeOwesUs) && (
        <KpiCard
          icon={<CalendarX aria-hidden />}
          label="المتأخرات"
          value={late ? kpiMoney(t.supLate) : `${t.custLate} حجز`}
        >
          {late && <KpiLine label="علينا — حجوزات اكتملت" value={kpiMoney(t.supLateDone)} tone="bad" />}
          {late && <KpiLine label="علينا — حجوزات لسه" value={kpiMoney(t.supLateLive)} tone="warn" />}
          {t.seeOwesUs && (
            <KpiLine label="عملاء: حجوزات فيها دفعات متأخرة" value={String(t.custLate)} tone={t.custLate ? "bad" : undefined} />
          )}
        </KpiCard>
      )}
    </section>
  );
}
