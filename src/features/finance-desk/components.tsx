// Small pieces shared by the finance desk pages and the hotel / supplier screens.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/features/operations/model";
import { fdKeys, paymentTermsQuery, setPaymentDays } from "./api";

/** One line per currency: "EGP 12,000.00 · USD 300.00" */
export function MoneyLines({
  totals,
  className,
  empty = "—",
}: {
  totals: Record<string, number>;
  className?: string;
  empty?: string;
}) {
  const e = Object.entries(totals).filter(([, v]) => Math.abs(v) > 0.005);
  if (e.length === 0) return <span className={className}>{empty}</span>;
  return (
    <span className={cn("flex flex-col tabular-nums", className)}>
      {e
        .sort(([a], [b]) => (a === "EGP" ? -1 : b === "EGP" ? 1 : a.localeCompare(b)))
        .map(([c, v]) => (
          <span key={c}>{formatMoney(v, c)}</span>
        ))}
    </span>
  );
}

/**
 * «الدفع قبل الوصول بـ N يوم» for a supplier, editable in place by contracting and finance.
 * With `days` the value comes from the caller (no fetch).
 */
export function PaymentTermsField({
  party,
  days,
  canEdit,
  compact,
}: {
  party: string;
  days?: number;
  canEdit: boolean;
  compact?: boolean;
}) {
  const qc = useQueryClient();
  const fetched = useQuery({ ...paymentTermsQuery(party), enabled: days === undefined });
  const value = days ?? fetched.data;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const n = Number(draft);
      if (!Number.isInteger(n) || n < 0 || n > 120) throw new Error("اكتب عدد أيام من 0 لـ 120");
      return setPaymentDays(party, n);
    },
    onSuccess: () => {
      toast.success("اتحفظت مدة الدفع");
      setEditing(false);
      void qc.invalidateQueries({ queryKey: fdKeys.all });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  if (editing)
    return (
      <form
        className="inline-flex items-center gap-1 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <span>الدفع قبل الوصول بـ</span>
        <Input
          autoFocus
          dir="ltr"
          inputMode="numeric"
          aria-label="عدد الأيام قبل الوصول"
          value={draft}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
          className="h-7 w-14 text-center tabular-nums"
        />
        <span>يوم</span>
        <Button
          type="submit"
          size="icon"
          className="size-7"
          disabled={save.isPending}
          aria-label="حفظ"
        >
          <Check className="size-3.5" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-7"
          onClick={() => setEditing(false)}
          aria-label="إلغاء"
        >
          <X className="size-3.5" />
        </Button>
      </form>
    );
  return (
    <span className={cn("inline-flex items-center gap-1", compact ? "text-xs" : "text-sm")}>
      <span className="text-muted-foreground">الدفع قبل الوصول بـ</span>
      <b className="tabular-nums">{value ?? "…"}</b>
      <span className="text-muted-foreground">يوم</span>
      {canEdit && value !== undefined && (
        <button
          type="button"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => {
            setDraft(String(value));
            setEditing(true);
          }}
          aria-label="تعديل مدة الدفع"
        >
          <Pencil className="size-3" />
        </button>
      )}
    </span>
  );
}

export function Tile({
  title,
  icon,
  tone = "plain",
  children,
  footer,
}: {
  title: string;
  icon: ReactNode;
  tone?: "plain" | "lime" | "dark" | "bad";
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex h-full flex-col gap-2 rounded-2xl border p-4 transition-shadow group-hover:shadow-md",
        tone === "lime" && "border-lime/70 bg-lime/30",
        tone === "dark" && "border-primary bg-primary-solid text-primary-foreground",
        tone === "bad" && "border-bad/30 bg-bad/5",
        tone === "plain" && "bg-card",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-2 text-sm font-medium",
          tone === "dark" ? "text-primary-foreground/80" : "text-muted-foreground",
        )}
      >
        <span
          className={cn(
            "grid size-8 place-items-center rounded-full",
            tone === "dark" ? "bg-lime text-lime-foreground" : "bg-lime/40 text-primary",
          )}
        >
          {icon}
        </span>
        {title}
      </p>
      <div className="flex-1 text-2xl font-bold">{children}</div>
      {footer && (
        <p
          className={cn(
            "text-xs",
            tone === "dark" ? "text-primary-foreground/75" : "text-muted-foreground",
          )}
        >
          {footer}
        </p>
      )}
    </div>
  );
}
