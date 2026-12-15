// Valley X finance controls (owner's design sheets 2026-12-15): period pills (active = blue) and the white
// toolbar chip used for dates, currency, Excel, print and refresh.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { VX } from "./palette";

export function SegmentedPills<K extends string>({
  options,
  value,
  onChange,
  label,
  extra,
}: {
  options: { key: K; label: string }[];
  value: K | null;
  onChange: (k: K) => void;
  label: string;
  /** shown after the pills (e.g. «فترة مخصصة») */
  extra?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            "cursor-pointer rounded-full border px-5 py-1.5 text-sm font-bold transition",
            value === o.key
              ? "border-blue-500 bg-blue-500 text-white shadow-[0_6px_14px_-6px_rgba(59,130,246,.8)]"
              : "bg-white text-slate-700 hover:bg-slate-50",
          )}
          style={value === o.key ? undefined : { borderColor: VX.border }}
        >
          {o.label}
        </button>
      ))}
      {extra}
    </div>
  );
}
