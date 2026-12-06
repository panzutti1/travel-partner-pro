// Fixed flights of one route (supplier page): airline, flight number, take-off and landing time and
// the days it flies, going (from → to) and coming back. «حجز جديد» shows them on the company card.
import { Plane, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FlightSchedule } from "./api";

/** ISO weekday 1=Mon … 7=Sun, shown Saturday first. */
export const WEEK: [number, string][] = [
  [6, "سبت"],
  [7, "حد"],
  [1, "اتنين"],
  [2, "تلات"],
  [3, "أربع"],
  [4, "خميس"],
  [5, "جمعة"],
];
export const daysText = (d: readonly number[]) =>
  d.length === 0 || d.length === 7
    ? "يوميًا"
    : WEEK.filter(([n]) => d.includes(n))
        .map(([, l]) => l)
        .join(" · ");

export function SchedulesEditor({
  rows,
  from,
  to,
  onChange,
}: {
  rows: FlightSchedule[];
  from: string;
  to: string;
  onChange: (s: FlightSchedule[]) => void;
}) {
  const side = (s: FlightSchedule["side"], title: string) => {
    const list = rows.map((x, i) => ({ x, i })).filter(({ x }) => x.side === s);
    const set = (i: number, p: Partial<FlightSchedule>) =>
      onChange(rows.map((x, j) => (j === i ? { ...x, ...p } : x)));
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <Plane
            className={cn("size-3.5", s === "back" ? "ltr:-scale-x-100" : "rtl:-scale-x-100")}
          />{" "}
          {title}
        </p>
        {list.map(({ x, i }) => (
          <div key={i} className="space-y-1.5 rounded-md border bg-background p-2">
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-[minmax(0,1fr)_6rem_6.5rem_6.5rem_2rem]">
              <Input
                aria-label={`${title} — شركة الطيران ${i + 1}`}
                className="h-8 text-sm"
                maxLength={80}
                placeholder="شركة الطيران"
                value={x.airline}
                onChange={(e) => set(i, { airline: e.target.value })}
              />
              <Input
                aria-label={`${title} — رقم الرحلة ${i + 1}`}
                dir="ltr"
                className="h-8 text-sm uppercase"
                maxLength={20}
                placeholder="MS 643"
                value={x.flight_no}
                onChange={(e) => set(i, { flight_no: e.target.value })}
              />
              <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                إقلاع
                <Input
                  aria-label={`${title} — الإقلاع ${i + 1}`}
                  type="time"
                  dir="ltr"
                  className="h-8 text-sm"
                  value={x.time}
                  onChange={(e) => set(i, { time: e.target.value })}
                />
              </label>
              <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                وصول
                <Input
                  aria-label={`${title} — الوصول ${i + 1}`}
                  type="time"
                  dir="ltr"
                  className="h-8 text-sm"
                  value={x.arrival_time}
                  onChange={(e) => set(i, { arrival_time: e.target.value })}
                />
              </label>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8 text-muted-foreground"
                aria-label="شيل الرحلة"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                <X className="size-4" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1" aria-label="أيام الرحلة">
              <span className="me-1 text-[11px] text-muted-foreground">الأيام:</span>
              {WEEK.map(([n, l]) => {
                const on = x.days.includes(n);
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      set(i, { days: on ? x.days.filter((d) => d !== n) : [...x.days, n] })
                    }
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[11px]",
                      on
                        ? "border-primary bg-primary-solid text-primary-foreground"
                        : "hover:bg-muted",
                    )}
                  >
                    {l}
                  </button>
                );
              })}
              <span className="ms-1 text-[11px] text-muted-foreground">
                {x.days.length === 0 ? "(مفيش أيام = يوميًا)" : ""}
              </span>
            </div>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 text-xs"
          onClick={() =>
            onChange([
              ...rows,
              { side: s, airline: "", flight_no: "", time: "", arrival_time: "", days: [] },
            ])
          }
        >
          <Plus className="size-3.5" /> رحلة
        </Button>
      </div>
    );
  };
  return (
    <div className="col-span-full rounded-md bg-muted/40 p-2.5">
      <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
        <Plane className="size-4 text-primary rtl:-scale-x-100" /> رحلات ومواعيد ثابتة
        <span className="text-xs font-normal text-muted-foreground">
          — بتظهر في «حجز جديد» والموظف يختار منها
        </span>
      </p>
      <div className="grid gap-3">
        {side("go", `الذهاب — ${from.trim() || "…"} ← ${to.trim() || "…"}`)}
        {side("back", `العودة — ${to.trim() || "…"} ← ${from.trim() || "…"}`)}
      </div>
    </div>
  );
}
