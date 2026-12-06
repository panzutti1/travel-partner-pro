// Shared pieces for the hotel rate calendar: grouped city options, weekday chips and the
// room-type price grid used by the season editor and the pricing-request offer form.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { destinationsQuery, governoratesQuery } from "@/features/master-data/api";
import {
  DEFAULT_FILL,
  WEEKDAYS,
  fillFromDouble,
  formatMoney,
  type ChildValue,
  type FillRule,
  type GridRoom,
  type GridValue,
} from "./model";

export type { ChildValue, GridRoom, GridValue } from "./model";

/** <option>s for a destination select, grouped by governorate (inactive ones hidden unless selected). */
export function DestinationOptions({ selected }: { selected?: string }) {
  const govs = useQuery(governoratesQuery);
  const dests = useQuery(destinationsQuery);
  const list = (dests.data ?? []).filter((d) => d.is_active || d.id === selected);
  const groups = (govs.data ?? [])
    .map((g) => ({ g, items: list.filter((d) => d.governorate_id === g.id) }))
    .filter((x) => x.items.length);
  const loose = list.filter((d) => !d.governorate_id);
  return (
    <>
      {groups.map(({ g, items }) => (
        <optgroup key={g.id} label={g.name}>
          {items.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </optgroup>
      ))}
      {loose.length > 0 && (
        <optgroup label="بدون محافظة">
          {loose.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

/** Toggle chips for ISO weekdays (Sat → Fri order). */
export function WeekdayPicker({
  value,
  onChange,
  label,
  hint,
}: {
  value: number[];
  onChange: (v: number[]) => void;
  label: string;
  hint?: string;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {WEEKDAYS.map((d) => {
          const on = value.includes(d.iso);
          return (
            <button
              key={d.iso}
              type="button"
              aria-pressed={on}
              onClick={() =>
                onChange(on ? value.filter((x) => x !== d.iso) : [...value, d.iso].sort())
              }
              className={cn(
                "rounded-md border px-2.5 py-1 text-sm transition-colors",
                on
                  ? "border-primary bg-primary-solid text-primary-foreground"
                  : "bg-card hover:bg-muted",
              )}
            >
              {d.label}
            </button>
          );
        })}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}

const priceInput =
  "h-8 w-full min-w-24 text-end tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none";

/**
 * Per-night prices: one row per room type, weekday + weekend columns, plus the child row.
 * Empty weekend = same as weekday. Empty weekday = the room type is not sold in this season.
 */
export function RoomPriceGrid({
  rooms,
  value,
  onChange,
  child,
  onChildChange,
  currency,
  compare,
  compareLabel = "التكلفة",
}: {
  rooms: GridRoom[];
  value: GridValue;
  onChange: (v: GridValue) => void;
  child: ChildValue;
  onChildChange: (v: ChildValue) => void;
  currency: string;
  /** Optional second grid (e.g. cost) shown as a hint under each cell. */
  compare?: { rooms: GridValue; child: ChildValue };
  compareLabel?: string;
}) {
  const [rule, setRule] = useState<FillRule>(DEFAULT_FILL);
  const [showFill, setShowFill] = useState(false);
  const cell = (code: string) => value[code] ?? { weekday: "", weekend: "" };
  const setCell = (code: string, k: "weekday" | "weekend", v: string) =>
    onChange({ ...value, [code]: { ...cell(code), [k]: v } });
  const fill = () => {
    const dbl = value["DBL"];
    if (!dbl || !(Number(dbl.weekday) > 0)) return;
    const wd = fillFromDouble(Number(dbl.weekday), rule);
    const we = Number(dbl.weekend) > 0 ? fillFromDouble(Number(dbl.weekend), rule) : null;
    const next = { ...value };
    for (const code of ["TBL", "SGL"] as const)
      if (rooms.some((r) => r.code === code))
        next[code] = { weekday: String(wd[code]), weekend: we ? String(we[code]) : "" };
    onChange(next);
    onChildChange({ weekday: String(wd.child), weekend: we ? String(we.child) : "" });
  };
  const hint = (v: { weekday: string; weekend: string } | undefined, k: "weekday" | "weekend") => {
    if (!compare || !v) return null;
    const n = Number(v[k] || (k === "weekend" ? v.weekday : ""));
    return n > 0 ? (
      <span className="mt-0.5 block text-[0.7rem] text-muted-foreground">
        {compareLabel}: {formatMoney(n, currency)}
      </span>
    ) : null;
  };
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-start font-medium">النوع</th>
              <th className="px-3 py-2 text-start font-medium">وسط الأسبوع ({currency})</th>
              <th className="px-3 py-2 text-start font-medium">الويك إند ({currency})</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="px-3 py-1.5">
                  <span dir="ltr" className="font-medium">
                    {r.code}
                  </span>{" "}
                  <span className="text-muted-foreground">{r.name}</span>
                </td>
                {(["weekday", "weekend"] as const).map((k) => (
                  <td key={k} className="px-3 py-1.5 align-top">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      dir="ltr"
                      aria-label={`${r.code} ${k === "weekday" ? "وسط الأسبوع" : "ويك إند"}`}
                      placeholder={k === "weekend" ? "= وسط الأسبوع" : "غير متاح"}
                      className={priceInput}
                      value={cell(r.code)[k]}
                      onChange={(e) => setCell(r.code, k, e.target.value)}
                    />
                    {hint(compare?.rooms[r.code], k)}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t bg-muted/20">
              <td className="px-3 py-1.5">
                طفل <span className="text-muted-foreground">(للطفل في الليلة)</span>
              </td>
              {(["weekday", "weekend"] as const).map((k) => (
                <td key={k} className="px-3 py-1.5 align-top">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    dir="ltr"
                    aria-label={`طفل ${k === "weekday" ? "وسط الأسبوع" : "ويك إند"}`}
                    placeholder={k === "weekend" ? "= وسط الأسبوع" : "بدون سعر"}
                    className={priceInput}
                    value={child[k]}
                    onChange={(e) => onChildChange({ ...child, [k]: e.target.value })}
                  />
                  {hint(compare?.child, k)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        السعر للغرفة في الليلة. اترك الويك إند فارغًا لو نفس السعر، واترك النوع فارغًا لو غير متاح
        في هذه الفترة.
      </p>
      {rooms.some((r) => r.code === "DBL") && (
        <div className="rounded-md border border-dashed p-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowFill(!showFill)}>
            <Wand2 className="size-4" />
            احسب التربل والسنجل والطفل من الدبل
          </Button>
          {showFill && (
            <div className="mt-2 flex flex-wrap items-end gap-3 text-sm">
              {(
                [
                  ["tblDiscount", "خصم فرد التربل", "0.01"],
                  ["sglFactor", "معامل السنجل", "0.001"],
                  ["childFactor", "معامل الطفل", "0.001"],
                ] as const
              ).map(([k, l, step]) => (
                <label key={k} className="space-y-1">
                  <span className="block text-xs text-muted-foreground">{l}</span>
                  <Input
                    type="number"
                    dir="ltr"
                    step={step}
                    className="h-8 w-24"
                    value={String(rule[k])}
                    onChange={(e) => setRule({ ...rule, [k]: Number(e.target.value) || 0 })}
                  />
                </label>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={fill}>
                املأ
              </Button>
              <p className="w-full text-xs text-muted-foreground">
                تربل = 3 × (دبل ÷ 2 − الخصم) · سنجل = دبل ÷ 2 × المعامل · طفل = دبل × المعامل. تقدر
                تعدّل أي رقم بعد الملء.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
