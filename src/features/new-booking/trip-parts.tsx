// Building blocks shared by the step-by-step outside services (transport, flights).
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

export const Label = ({ children }: { children: ReactNode }) => (
  <span className="mb-1 block text-[0.8rem] font-medium text-foreground/80">{children}</span>
);

export function Step({
  n,
  title,
  children,
  done,
}: {
  n: number;
  title: string;
  children: ReactNode;
  done?: boolean;
}) {
  return (
    <div className="relative ps-9">
      <span
        className={cn(
          "absolute start-0 top-0 grid size-6 place-items-center rounded-full text-xs font-bold",
          done ? "bg-primary-solid text-primary-foreground" : "bg-muted text-muted-foreground",
        )}
      >
        {done ? <Check className="size-3.5" /> : n}
      </span>
      <p className="mb-2 text-sm font-semibold leading-6">{title}</p>
      {children}
    </div>
  );
}

export function Money({
  label,
  hint,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label>
      <Label>{label}</Label>
      <Input
        type="number"
        dir="ltr"
        min={0}
        step="0.01"
        inputMode="decimal"
        aria-label={label}
        className="tabular-nums"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span>
    </label>
  );
}
