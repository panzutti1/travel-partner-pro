import { useEffect, useState, type ReactNode, type TextareaHTMLAttributes } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/app/ui";
import { pageCount, PAGE_SIZE, RECORD_STATUS, label } from "./model";

export function TextAreaField({
  label: text,
  hint,
  className,
  ...props
}: {
  label: string;
  hint?: string;
  className?: string;
} & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Field label={text} hint={hint} className={className}>
      <Textarea rows={3} {...props} />
    </Field>
  );
}

export function CheckField({
  label: text,
  checked,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <label className={cn("flex items-start gap-3 text-sm", disabled && "opacity-60")}>
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {text}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

const STATUS_STYLE: Record<string, string> = {
  active: "bg-good/12 text-good ring-good/25",
  inactive: "bg-warn/14 text-[oklch(0.45_0.11_65)] ring-warn/30",
  archived: "bg-muted text-muted-foreground ring-border",
};

export function RecordStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        STATUS_STYLE[status] ?? STATUS_STYLE["archived"],
      )}
    >
      {label(RECORD_STATUS, status)}
    </span>
  );
}

export function ActiveBadge({ active }: { active: boolean }) {
  return <RecordStatusBadge status={active ? "active" : "inactive"} />;
}

export function Pager({
  page,
  total,
  onPage,
  size = PAGE_SIZE,
}: {
  page: number;
  total: number;
  onPage: (p: number) => void;
  size?: number;
}) {
  const pages = pageCount(total, size);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>
        {total.toLocaleString("ar-EG")} سجل — صفحة {page.toLocaleString("ar-EG")} من{" "}
        {pages.toLocaleString("ar-EG")}
      </span>
      <div className="flex gap-1">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="الصفحة السابقة"
        >
          <ChevronRight className="size-4" />
          السابق
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="الصفحة التالية"
        >
          التالي
          <ChevronLeft className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function FormError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-bad">
      {message}
    </p>
  );
}

export function Section({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="space-y-3 border-t pt-4 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function NoAccess({ what }: { what: string }) {
  return <p className="py-10 text-muted-foreground">ليس لديك صلاحية عرض {what}.</p>;
}
