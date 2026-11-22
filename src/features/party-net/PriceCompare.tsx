// «مقارنة أسعاره» (owner 2026-11-22): for each hotel / service we bought from this supplier in the last year, his
// average cost next to the other suppliers of the same hotel / service. Cost viewers only.
import { useQuery } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { dateAr, formatMoney } from "@/features/operations/model";
import { Block } from "@/features/suppliers/SupplierProfile";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { KIND_LABEL } from "@/features/suppliers/model";
import { priceCompareQuery } from "./api";
import { priceGap } from "./model";

const UNIT: Record<string, string> = {
  room_night: "الغرفة / الليلة",
  person: "الفرد",
  booking: "الحجز",
};

export function PriceCompareBlock({ party }: { party: string }) {
  const { allows } = useAuth();
  const can = allows("supplier_costs.view");
  const q = useQuery({ ...priceCompareQuery(party), enabled: can });
  if (!can) return null;
  const items = q.data?.items ?? [];
  return (
    <Block title="مقارنة أسعاره بالموردين التانيين" icon={<Scale className="size-4" />}>
      {q.isLoading ? (
        <p className="text-sm text-muted-foreground">بنقارن…</p>
      ) : q.error ? (
        <p className="text-sm text-bad">{(q.error as Error).message}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">مفيش حجوزات منه في آخر سنة نقارن بيها.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            متوسط التكلفة من {dateAr(q.data!.since)} لحد النهارده، لنفس الفندق أو الخدمة وبنفس
            العملة. متوسط الغرفة / الليلة بيجمع كل أنواع الغرف والوجبات، فخده كمؤشر مش سعر نهائي.
          </p>
          <ul className="divide-y">
            {items.map((it) => {
              const gap = priceGap(it.his.avg, it.others_avg);
              const best = it.others[0];
              return (
                <li key={`${it.key}-${it.currency}`} className="space-y-1.5 py-2.5">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-medium">{it.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {KIND_LABEL[it.kind] ?? it.kind} · {it.his.bookings} حجز · سعر{" "}
                      {UNIT[it.unit] ?? it.unit}
                    </span>
                    {gap !== null && (
                      <span
                        className={cn(
                          "ms-auto rounded-full px-2 py-0.5 text-xs font-semibold",
                          gap > 2
                            ? "bg-bad/10 text-bad"
                            : gap < -2
                              ? "bg-good/10 text-good"
                              : "bg-muted text-muted-foreground",
                        )}
                      >
                        {gap > 2
                          ? `أغلى بـ ${gap}%`
                          : gap < -2
                            ? `أرخص بـ ${Math.abs(gap)}%`
                            : "زي الباقيين"}
                      </span>
                    )}
                  </div>
                  <div className="grid gap-1 text-sm sm:grid-cols-2">
                    <p>
                      عنده: <b className="tabular-nums">{formatMoney(it.his.avg, it.currency)}</b>
                    </p>
                    <p className="text-muted-foreground">
                      {it.others_avg === null ? (
                        "محدش تاني بيبيعهولنا — مفيش مقارنة"
                      ) : (
                        <>
                          متوسط الباقيين:{" "}
                          <b className="tabular-nums text-foreground">
                            {formatMoney(it.others_avg, it.currency)}
                          </b>
                        </>
                      )}
                    </p>
                  </div>
                  {best && (
                    <p className="text-xs text-muted-foreground">
                      أرخص واحد: <SupplierLink id={best.id} name={best.name} /> بـ{" "}
                      <span className="tabular-nums">{formatMoney(best.avg, it.currency)}</span> (
                      {best.bookings} حجز)
                      {it.others.length > 1 ? ` · ${it.others.length} موردين تانيين` : ""}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Block>
  );
}
