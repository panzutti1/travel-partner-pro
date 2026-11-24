import { useState, type ComponentProps, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Field, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { useDebounced, FormError, TextAreaField } from "@/features/master-data/components";
import { searchCustomers } from "./api";
import { STATUS_TONE } from "./model";

export function Badge({ status, label }: { status: string; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        STATUS_TONE[status] ?? STATUS_TONE["draft"],
      )}
    >
      {label}
    </span>
  );
}

export type PickedCustomer = { id: string; code: string; name: string };

/** Searches active customers on the server (name, code, phone, tax id). */
export function CustomerPicker({
  value,
  onChange,
  label = "العميل",
  disabled,
}: {
  value: PickedCustomer | null;
  onChange: (c: PickedCustomer | null) => void;
  label?: string;
  disabled?: boolean;
}) {
  const [q, setQ] = useState("");
  const debounced = useDebounced(q, 300);
  const results = useQuery({
    queryKey: ["ops", "customer-search", debounced],
    queryFn: () => searchCustomers(debounced),
    enabled: !value && debounced.trim().length >= 2,
  });
  if (value) {
    return (
      <Field label={label}>
        <div className="flex h-9 items-center justify-between rounded-md border bg-muted/40 px-3 text-sm">
          <span>
            <span dir="ltr" className="text-muted-foreground">
              {value.code}
            </span>{" "}
            — {value.name}
          </span>
          {!disabled && (
            <button type="button" aria-label="تغيير العميل" onClick={() => onChange(null)}>
              <X className="size-4" />
            </button>
          )}
        </div>
      </Field>
    );
  }
  return (
    <Field label={label} hint="اكتب حرفين على الأقل من الاسم أو الكود أو الهاتف">
      <div className="relative">
        <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="بحث عن عميل"
          aria-label={label}
          className="pe-8"
          disabled={disabled}
        />
      </div>
      {results.data && results.data.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border bg-card text-sm">
          {results.data.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-start hover:bg-muted"
                onClick={() => {
                  onChange({ id: r.id, code: r.code, name: r.name });
                  setQ("");
                }}
              >
                <span dir="ltr" className="text-muted-foreground">
                  {r.code}
                </span>{" "}
                — {r.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {results.data && results.data.length === 0 && debounced.trim().length >= 2 && (
        <p className="mt-1 text-xs text-muted-foreground">
          لا يوجد عميل مطابق. أضفه أولًا من شاشة العملاء والموردين.
        </p>
      )}
    </Field>
  );
}

/** Small confirm/reason dialog used by status actions. */
export function ActionDialog({
  title,
  description,
  submitLabel,
  destructive,
  needReason,
  reasonLabel = "السبب",
  extra,
  submitDisabled,
  onSubmit,
  onClose,
}: {
  title: string;
  description?: string;
  submitLabel: string;
  destructive?: boolean;
  needReason?: boolean;
  reasonLabel?: string;
  extra?: ReactNode;
  submitDisabled?: boolean;
  onSubmit: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async () => {
    setError("");
    if (needReason && !reason.trim()) {
      setError("اكتب السبب");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(reason.trim());
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر تنفيذ الإجراء");
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title={title}
      {...(description ? { description } : {})}
      submitLabel={submitLabel}
      busy={busy}
      submitDisabled={Boolean(submitDisabled)}
      destructive={destructive}
      onSubmit={() => void submit()}
    >
      {extra}
      {needReason !== undefined && (
        <TextAreaField
          label={reasonLabel}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={1000}
          rows={2}
          required={needReason}
        />
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  hint,
  min = 0,
  step = "0.01",
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  min?: number;
  step?: string;
  disabled?: boolean;
}) {
  return (
    <TextField
      label={label}
      type="number"
      dir="ltr"
      min={min}
      step={step}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      hint={hint}
      disabled={disabled}
    />
  );
}

export function SectionCard({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-[0.95rem] font-semibold">{title}</h2>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function IconTextButton({
  icon,
  children,
  ...props
}: { icon: ReactNode; children: ReactNode } & ComponentProps<typeof Button>) {
  return (
    <Button size="sm" variant="outline" {...props}>
      {icon}
      {children}
    </Button>
  );
}
