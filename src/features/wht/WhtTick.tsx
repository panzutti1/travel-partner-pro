// «اخصم 3% تحت حساب الضريبة» on a supplier transfer request, and the line that says what finance really transfers.
import { Percent } from "lucide-react";
import { egp, whtBase, whtCalc } from "./model";

export function WhtTick({
  on,
  onChange,
  rate,
  vat,
  gross,
  cur,
  disabled,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  rate: number;
  vat: boolean;
  gross: number;
  cur: string;
  disabled?: boolean;
}) {
  const tax = whtCalc(gross, rate, vat);
  return (
    <div className="space-y-1 rounded-lg border border-sky-500/40 bg-sky-500/8 p-3 text-sm">
      <label className="flex items-center gap-2 font-semibold">
        <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <Percent className="size-4" aria-hidden="true" />
        اخصم {rate}% تحت حساب الضريبة (إشعار خصم للمورد)
      </label>
      {on && gross > 0 ? (
        <p className="text-muted-foreground">
          المطلوب <b dir="ltr">{egp(gross)}</b>
          {vat ? (
            <>
              {" "}← من غير الـ 14% <b dir="ltr">{egp(whtBase(gross, vat))}</b>
            </>
          ) : null}{" "}
          ← الخصم <b dir="ltr">{egp(tax)}</b> ← الحسابات تحوّل للمورد{" "}
          <b dir="ltr" className="text-foreground">
            {egp(Math.round((gross - tax) * 100) / 100)} {cur}
          </b>
          . الحجز بيتقفل بالمبلغ كله، والخصم بيتسجل لمصلحة الضرائب.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">لو مش متعلّم، المورد بياخد المبلغ كامل.</p>
      )}
    </div>
  );
}
