// Editor for children's prices by age and child order (one season).
import { Baby, Plus, Trash2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { CHILD_ORDER, COMMON_POLICY, newBandRow, type BandRow } from "./child-bands";

export function ChildBandsEditor({
  rows,
  onChange,
  currency,
  sell = false,
  disabled = false,
}: {
  rows: BandRow[];
  onChange: (rows: BandRow[]) => void;
  currency: string;
  /** sell seasons also take minimum prices */
  sell?: boolean;
  disabled?: boolean;
}) {
  const set = (key: number, patch: Partial<BandRow>) =>
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const cell = (r: BandRow, k: keyof BandRow, label: string, ph = "") => (
    <Input
      type="number"
      min={0}
      step="0.01"
      dir="ltr"
      aria-label={label}
      placeholder={ph}
      disabled={disabled}
      className="h-8 min-w-16 text-end tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      value={r[k] as string}
      onChange={(e) => set(r.key, { [k]: e.target.value } as Partial<BandRow>)}
    />
  );
  return (
    <section className="rounded-lg border">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
        <h4 className="flex items-center gap-2 text-sm font-semibold">
          <Baby className="size-4 text-primary" /> أسعار الأطفال بالسن
        </h4>
        <div className="flex gap-1.5">
          {rows.length === 0 && !disabled && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onChange(COMMON_POLICY.map(({ key: _k, ...r }) => newBandRow(r)))}
            >
              <Wand2 className="size-4" /> سياسة شائعة
            </Button>
          )}
          {!disabled && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onChange([...rows, newBandRow()])}
            >
              <Plus className="size-4" /> شريحة
            </Button>
          )}
        </div>
      </header>
      {rows.length === 0 ? (
        <p className="px-3 py-3 text-xs text-muted-foreground">
          مفيش شرائح؛ أي طفل بيتحسب بـ«سعر الطفل» العام. اضغط «سياسة شائعة» لو الفندق بيسعّر بالسن
          (مثلًا الطفل الأول لحد 5.99 مجاني).
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="px-2 py-2 text-start font-medium">الطفل</th>
                <th className="px-2 py-2 text-start font-medium">من سن</th>
                <th className="px-2 py-2 text-start font-medium">لحد سن</th>
                <th className="px-2 py-2 text-start font-medium">السعر / ليلة ({currency})</th>
                <th className="px-2 py-2 text-start font-medium">ويك إند</th>
                {sell && <th className="px-2 py-2 text-start font-medium">حد أدنى</th>}
                {sell && <th className="px-2 py-2 text-start font-medium">حد أدنى ويك إند</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t">
                  <td className="px-2 py-1.5">
                    <NativeSelect
                      aria-label="ترتيب الطفل"
                      className="h-8 min-w-28"
                      value={r.child}
                      disabled={disabled}
                      onChange={(e) => set(r.key, { child: e.target.value })}
                    >
                      {CHILD_ORDER.map((t, i) => (
                        <option key={t} value={String(i + 1)}>
                          {t}
                        </option>
                      ))}
                    </NativeSelect>
                  </td>
                  <td className="px-2 py-1.5">{cell(r, "from", "من سن", "0")}</td>
                  <td className="px-2 py-1.5">{cell(r, "to", "لحد سن", "11.99")}</td>
                  <td className="px-2 py-1.5">{cell(r, "price", "السعر", "0 = مجاني")}</td>
                  <td className="px-2 py-1.5">{cell(r, "weekend", "سعر الويك إند", "زي الوسط")}</td>
                  {sell && (
                    <td className="px-2 py-1.5">{cell(r, "min", "الحد الأدنى", "زي السعر")}</td>
                  )}
                  {sell && (
                    <td className="px-2 py-1.5">
                      {cell(r, "minWeekend", "الحد الأدنى للويك إند")}
                    </td>
                  )}
                  <td className="px-1">
                    {!disabled && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        aria-label="شيل الشريحة"
                        onClick={() => onChange(rows.filter((x) => x.key !== r.key))}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            مين «الطفل الأول» في الغرفة (الأكبر أو الأصغر) حسب سياسة الأطفال في بيانات الفندق. السن
            5.99 يعني لحد قبل ما يكمل 6 سنين. أي طفل مش داخل في شريحة بيتحسب بـ«سعر الطفل» العام لو
            موجود.
          </p>
        </div>
      )}
    </section>
  );
}
