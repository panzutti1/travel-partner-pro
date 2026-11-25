// The «سعر أقل من الحد الأدنى» box: what is under, and the reason sent to the general manager (the booking /
// amendment is saved and held until he approves — `ops_private.below_gate`, `price_approvals`).
import { TextAreaField } from "@/features/master-data/components";

export function BelowPriceBox({
  issues,
  reason,
  onReason,
  note,
}: {
  issues: string[];
  reason: string;
  onReason: (v: string) => void;
  note?: string;
}) {
  return (
    <div
      className="space-y-2 rounded-lg border border-warn/50 bg-warn/10 p-3"
      aria-label="سعر أقل من الحد الأدنى"
    >
      <p className="text-sm font-semibold text-warn">السعر أقل من الحد الأدنى أو من التكلفة</p>
      {issues.length > 0 && (
        <ul className="list-disc ps-5 text-xs text-muted-foreground">
          {issues.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <TextAreaField
        label="سبب البيع بالسعر ده (للمدير العام)"
        rows={2}
        maxLength={500}
        value={reason}
        onChange={(e) => onReason(e.target.value)}
      />
      <p className="text-[11px] text-muted-foreground">
        {note ??
          "الحجز هيتعمل عادي ويتسجل دفعه، بس مش هيتبعت للفندق / المورد غير لما المدير العام يوافق من مكتبه. لو رفض هيرجعلك تعدّل السعر."}
      </p>
    </div>
  );
}
