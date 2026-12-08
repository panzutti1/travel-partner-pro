// «من / إلى» on the customer, supplier and «الكل» pages (owner 2026-12-08: «لما اعمل من الى كل اللي تحت يبقى بين
// التاريخين … الأرقام الأساسية ما تتغيرش»). The money cards stay as of today; the bookings line, the bookings tables,
// the money moves, the Excel files and the statements follow the period. A booking is in the period by its first
// day (check-in / start of the service), like the statement. No presets (owner: «هو يحط تاريخ على طول»).
import { CalendarRange, X } from "lucide-react";
import { Input } from "@/components/ui/input";

import { NO_PERIOD, hasPeriod, type Period } from "./period";

export { NO_PERIOD, hasPeriod, inPeriod, type Period } from "./period";

export function PeriodFilter({
  value,
  onChange,
}: {
  value: Period;
  onChange: (p: Period) => void;
}) {
  const on = hasPeriod(value);
  return (
    <div
      className={
        "flex flex-wrap items-center gap-1.5 rounded-xl border px-2 py-1 text-xs print:hidden " +
        (on ? "border-primary/50 bg-primary/5" : "")
      }
    >
      <CalendarRange className="size-4 text-primary" aria-hidden="true" />
      <label className="flex items-center gap-1">
        من
        <Input
          type="date"
          value={value.from}
          max={value.to || undefined}
          onChange={(e) => onChange({ ...value, from: e.target.value })}
          className="h-7 w-[8.5rem] px-1.5 text-xs"
        />
      </label>
      <label className="flex items-center gap-1">
        إلى
        <Input
          type="date"
          value={value.to}
          min={value.from || undefined}
          onChange={(e) => onChange({ ...value, to: e.target.value })}
          className="h-7 w-[8.5rem] px-1.5 text-xs"
        />
      </label>
      {on && (
        <button
          type="button"
          onClick={() => onChange(NO_PERIOD)}
          className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="شيل الفلتر"
        >
          <X className="size-3.5" /> الكل
        </button>
      )}
    </div>
  );
}
