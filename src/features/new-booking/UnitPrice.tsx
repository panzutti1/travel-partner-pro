// «سعر بيعك في الليلة» for one room type — the same field in «إنشاء حجز» and in the rooming sheet's pricing.
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/features/operations/model";
import { roomStay } from "./model";

const num2 = (s: string) => {
  const v = s.trim().replace(/,/g, "");
  if (!v) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

/** What the seller sold ONE room of this type for, per night (the stay total follows). */
export function UnitPrice({
  value,
  onChange,
  name,
  n,
  avg,
  min,
  currency,
  current,
  required,
}: {
  value: string;
  onChange: (v: string) => void;
  current?: boolean;
  /** no selling price on these dates: the field must be filled */
  required?: boolean;
  name: string;
  n: number;
  avg: number | null;
  min: number | null;
  currency: string;
}) {
  const u = num2(value);
  const under = u !== null && min !== null && roomStay(u, n) < min - 0.005;
  const empty = required && (u === null || u <= 0);
  return (
    <div className="w-40">
      <Input
        type="number"
        dir="ltr"
        step="0.01"
        min={0}
        aria-label={`سعر بيع ${name} في الليلة`}
        placeholder={avg !== null ? String(Math.round(avg * 100) / 100) : "سعر الليلة"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-8 tabular-nums placeholder:text-foreground/70",
          (under || empty) && "border-bad",
        )}
      />
      <p className={cn("mt-0.5 text-xs", under || empty ? "text-bad" : "text-muted-foreground")}>
        {under && min !== null
          ? `أقل من الحد الأدنى (${formatMoney(Math.round((min / Math.max(1, n)) * 100) / 100, currency)} في الليلة)`
          : u !== null
            ? `إجمالي ${formatMoney(roomStay(u, n), currency)} لـ ${n} ${n === 1 ? "ليلة" : "ليالٍ"} للغرفة`
            : empty
              ? "لازم تكتب سعر بيعك في الليلة"
              : current
                ? "السعر الحالي — اكتب سعر تاني لتعديله"
                : "سعر بيعك في الليلة"}
      </p>
    </div>
  );
}
