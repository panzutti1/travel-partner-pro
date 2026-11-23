// The rooming sheet's prices, shaped like the hotel card of «إنشاء حجز» (owner 2026-11-22): one card per
// period the sheet amends or adds, a row per room type with its list price, the minimum, and the night
// price the agent sells for (required when the room has no selling price on those dates).
import { CalendarPlus, PencilLine } from "lucide-react";
import { cn } from "@/lib/utils";
import { dateAr, formatMoney } from "@/features/operations/model";
import { UnitPrice } from "@/features/new-booking/UnitPrice";
import { pricingState, unitKey, type PricePeriod } from "./sheet-pricing";

const stayText = (p: PricePeriod) =>
  `${dateAr(p.checkIn)} ← ${dateAr(p.checkOut)} · ${p.nights} ${p.nights === 1 ? "ليلة" : "ليالي"}`;

export function SheetPricing({
  periods,
  units,
  onUnits,
  loading,
}: {
  periods: readonly PricePeriod[];
  units: Record<string, string>;
  onUnits: (u: Record<string, string>) => void;
  loading?: boolean;
}) {
  if (loading)
    return (
      <p className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
        جارٍ حساب أسعار الفترات…
      </p>
    );
  if (periods.length === 0) return null;
  const st = pricingState(periods, units);
  return (
    <section className="space-y-3" aria-label="أسعار الفترات">
      <p className="text-sm font-semibold">
        الأسعار — راجعها واكتب سعر بيعك
        {st.missing.length > 0 && (
          <span className="ms-2 text-xs font-normal text-bad">
            ناقص سعر {st.missing.length} {st.missing.length === 1 ? "غرفة" : "غرف"}
          </span>
        )}
      </p>
      {periods.map((p, i) => {
        const t = st.totals[p.key];
        return (
          <div key={p.key} className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                الفترة {i + 1}
              </span>
              <span className="text-sm tabular-nums text-muted-foreground">{stayText(p)}</span>
              <span className="text-sm font-medium">{p.hotel}</span>
              <span
                className={cn(
                  "ms-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs",
                  p.isNew ? "bg-lime/40 text-primary" : "bg-warn/20 text-[oklch(0.45_0.12_65)]",
                )}
              >
                {p.isNew ? (
                  <>
                    <CalendarPlus className="size-3" /> فترة جديدة — بتتحجز مع الحفظ
                  </>
                ) : (
                  <>
                    <PencilLine className="size-3" /> تعديل على الحجز
                  </>
                )}
              </span>
            </div>
            <div className="overflow-hidden rounded-lg border">
              <ul className="divide-y">
                {p.rooms
                  .filter((r) => r.qty > 0)
                  .map((r) => (
                    <li key={r.typeId} className="flex flex-wrap items-center gap-3 px-3 py-2">
                      <div className="min-w-32 flex-1">
                        <p className="text-sm font-medium">{r.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {r.qty} {r.qty === 1 ? "غرفة" : "غرف"}
                        </p>
                      </div>
                      <p className="text-end text-sm tabular-nums">
                        {r.total !== null ? (
                          <>
                            <span className="font-semibold">
                              {formatMoney(r.total, p.currency)}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              للغرفة · {p.nights} ليالٍ
                              {r.kept > 0 && ` · ${r.kept} بسعرها القديم`}
                            </span>
                            {r.min !== null && (
                              <span className="block text-xs text-warn">
                                الحد الأدنى {formatMoney(r.min, p.currency)} (
                                {formatMoney(
                                  Math.round((r.min / Math.max(1, p.nights)) * 100) / 100,
                                  p.currency,
                                )}{" "}
                                في الليلة)
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <span className="text-xs font-semibold text-bad">
                              مفيش سعر بيع للفترة دي
                            </span>
                            <span className="block max-w-56 text-xs text-muted-foreground">
                              مفيش حد أدنى متسجل — لو سعرك أقل من التكلفة بيستنى موافقة المدير العام
                            </span>
                          </>
                        )}
                      </p>
                      <UnitPrice
                        value={units[unitKey(p.key, r.typeId)] ?? ""}
                        onChange={(v) => onUnits({ ...units, [unitKey(p.key, r.typeId)]: v })}
                        name={r.name}
                        n={p.nights}
                        avg={r.total !== null ? r.total / Math.max(1, p.nights) : null}
                        min={r.min}
                        currency={p.currency}
                        required={r.total === null}
                      />
                    </li>
                  ))}
              </ul>
            </div>
            <div className="grid items-end gap-3 sm:grid-cols-2">
              <div className="rounded-md bg-muted/60 px-3 py-2">
                <p className="text-xs text-muted-foreground">سعر القائمة</p>
                <p className="font-semibold tabular-nums">
                  {t?.list != null ? formatMoney(t.list, p.currency) : "—"}
                </p>
              </div>
              <div className="rounded-md bg-primary/10 px-3 py-2">
                <p className="text-xs text-muted-foreground">إجمالي البيع</p>
                <p className="font-semibold tabular-nums">
                  {t?.sold != null ? formatMoney(t.sold, p.currency) : "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t?.sold != null
                    ? "محسوب من سعر كل غرفة في الليلة"
                    : "اكتب سعر البيع لكل غرفة فوق"}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
