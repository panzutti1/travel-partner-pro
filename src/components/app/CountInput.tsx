// A count you can type or change with − / + (owner 2026-11-18: «يكتب العدد عادي أو بالزرار، ومن غير حد»).
// The box keeps what is being typed; a whole number is applied at once, an empty box goes back on blur.
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Only a guard against a slip of the keyboard (100000 rows would freeze the page) — not a business limit. */
export const COUNT_GUARD = 9999;

export const readCount = (text: string, min = 0): number | null => {
  const t = text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
  if (!/^\d+$/.test(t)) return null;
  return Math.max(min, Math.min(COUNT_GUARD, Number(t)));
};

export function CountInput({
  value,
  onChange,
  min = 0,
  label,
  className,
  disabled,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  label: string;
  className?: string;
  disabled?: boolean | undefined;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      type="text"
      inputMode="numeric"
      dir="ltr"
      aria-label={label}
      disabled={disabled}
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setText(e.target.value);
        const n = readCount(e.target.value, min);
        if (n !== null && n !== value) onChange(n);
      }}
      onBlur={() => setText(String(value))}
      className={cn(
        "h-7 w-12 rounded-md border bg-background px-1 text-center font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
    />
  );
}
