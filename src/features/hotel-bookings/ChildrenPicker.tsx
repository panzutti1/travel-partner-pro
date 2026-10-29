// Children of one room: «+ طفل» and an age for each (0–17; a baby counts as a child).
import { Baby, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type KidAges = (number | null)[];

const AGES = Array.from({ length: 18 }, (_, i) => i);
export const ageLabel = (a: number) =>
  a === 0 ? "أقل من سنة" : a === 1 ? "سنة" : a === 2 ? "سنتين" : `${a} سنين`;

export function ChildrenPicker({
  ages,
  max,
  onChange,
  disabled = false,
  prices,
}: {
  ages: KidAges;
  max: number;
  onChange: (v: KidAges) => void;
  disabled?: boolean;
  /** optional price note per child, aligned with ages */
  prices?: (string | null)[] | undefined;
}) {
  if (max <= 0 && ages.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {ages.map((a, i) => (
        <span
          key={i}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border bg-background py-0.5 pe-1 ps-2 text-xs",
            a === null && "border-warn bg-warn/10",
          )}
        >
          <Baby className="size-3.5 text-primary" />
          <select
            aria-label={`سن الطفل ${i + 1}`}
            className="bg-transparent text-xs outline-none"
            value={a === null ? "" : String(a)}
            disabled={disabled}
            onChange={(e) => {
              const next = [...ages];
              next[i] = e.target.value === "" ? null : Number(e.target.value);
              onChange(next);
            }}
          >
            <option value="">السن؟</option>
            {AGES.map((x) => (
              <option key={x} value={x}>
                {ageLabel(x)}
              </option>
            ))}
          </select>
          {prices?.[i] && <span className="text-muted-foreground">· {prices[i]}</span>}
          {!disabled && (
            <button
              type="button"
              aria-label="شيل الطفل"
              className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => onChange(ages.filter((_, j) => j !== i))}
            >
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
      {!disabled && ages.length < max && (
        <button
          type="button"
          onClick={() => onChange([...ages, null])}
          className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary"
        >
          <Plus className="size-3" /> طفل
        </button>
      )}
    </div>
  );
}

/** UI ages → stored ages; null when an age is still missing. */
export function readyAges(rooms: KidAges[]): number[][] | null {
  if (rooms.some((r) => r.some((a) => a === null))) return null;
  const out = rooms.map((r) => r as number[]);
  while (out.length && out[out.length - 1]!.length === 0) out.pop();
  return out;
}
