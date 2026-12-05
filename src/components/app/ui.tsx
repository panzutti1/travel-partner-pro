import { useI18n } from "@/lib/i18n";
import {
  useMemo,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { Link } from "@tanstack/react-router";
import { CircleAlert, LoaderCircle, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { humanize } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="vx-page-head mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[1.75rem] font-semibold leading-tight">{t(title)}</h1>
        {description && (
          <p className="vx-desc mt-1 max-w-[70ch] text-sm text-muted-foreground">
            {t(description)}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({
  title,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: string | undefined;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("vx-card vx-panel overflow-hidden", className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          {title && <h2 className="text-[0.95rem] font-semibold">{title}</h2>}
          {actions}
        </header>
      )}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  hint?: string | undefined;
  error?: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label className="vx-field-l text-[0.8rem] font-medium text-foreground/80">{label}</Label>
      {children}
      {error ? (
        <p className="text-xs text-bad">{error}</p>
      ) : hint ? (
        <p className="vx-hint text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  hint,
  className,
  ...props
}: {
  label: string;
  hint?: string | undefined;
  className?: string | undefined;
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} hint={hint} className={className}>
      <Input {...props} />
    </Field>
  );
}

export function NativeSelect({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-[var(--field-solid)] px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function SelectField({
  label,
  hint,
  className,
  children,
  ...props
}: {
  label: string;
  hint?: string | undefined;
  className?: string | undefined;
} & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Field label={label} hint={hint} className={className}>
      <NativeSelect {...props}>{children}</NativeSelect>
    </Field>
  );
}

const TONE: Record<string, string> = {
  good: "bg-good/12 text-good ring-good/25",
  warn: "bg-warn/14 text-[oklch(0.45_0.11_65)] ring-warn/30",
  bad: "bg-bad/10 text-bad ring-bad/25",
  info: "bg-primary/10 text-primary ring-primary/25",
  muted: "bg-muted text-muted-foreground ring-border",
};

const STATUS_TONE: Record<string, keyof typeof TONE> = {
  // sales
  draft: "muted",
  submitted: "info",
  returned: "warn",
  finance_review: "info",
  approved: "good",
  rejected: "bad",
  cancelled: "muted",
  // reservation
  not_started: "muted",
  awaiting_reservation: "info",
  contacting_hotel: "info",
  awaiting_hotel_response: "warn",
  confirmed: "good",
  unavailable: "bad",
  alternative_required: "warn",
  // payment
  unpaid: "muted",
  partially_paid: "warn",
  pending_verification: "info",
  on_credit: "info",
  paid: "good",
  overdue: "bad",
  refunded: "muted",
  verified: "good",
  // rates & requests
  active: "good",
  pending_approval: "warn",
  expired: "muted",
  archived: "muted",
  inactive: "muted",
  under_review: "info",
  more_info_required: "warn",
  price_provided: "info",
  converted: "good",
  // hotel invoices and date changes
  matched: "good",
  variance: "warn",
  variance_accepted: "good",
  disputed: "bad",
  pending: "warn",
};

const STATUS_LABEL: Record<string, string> = {
  finance_review: "In finance review",
  returned: "Returned to sales",
  awaiting_reservation: "Awaiting reservations",
  awaiting_hotel_response: "Awaiting hotel",
  confirmed: "Confirmed",
  on_credit: "On approved credit",
  pending_verification: "Pending verification",
  not_started: "Not started",
  more_info_required: "More info needed",
  converted: "Converted to booking",
  variance: "Differs from bookings",
  variance_accepted: "Difference accepted",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const tone = STATUS_TONE[status] ?? "muted";
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        TONE[tone],
        className,
      )}
    >
      {STATUS_LABEL[status] ?? humanize(status)}
    </span>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground" role="status">
      <LoaderCircle className="size-4 animate-spin" /> {label}…
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : "Something went wrong loading this data.";
  return (
    <div className="flex items-start gap-2 rounded-md border border-bad/30 bg-bad/5 p-3 text-sm text-bad">
      <CircleAlert className="mt-0.5 size-4 shrink-0" /> <span>{msg}</span>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export type Column<T> = {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: "right";
  sortValue?: (row: T) => string | number;
  className?: string;
};

/** Searchable, sortable table. Rows link to `href(row)` when given. */
export function DataTable<T>({
  rows,
  columns,
  search,
  href,
  empty,
  toolbar,
}: {
  rows: T[];
  columns: Column<T>[];
  search?: (row: T) => string;
  href?: (row: T) => string;
  empty?: ReactNode;
  toolbar?: ReactNode;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const shown = useMemo(() => {
    let r = rows;
    if (q && search) {
      const needle = q.toLowerCase();
      r = r.filter((x) => search(x).toLowerCase().includes(needle));
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col?.sortValue) {
        const sv = col.sortValue;
        r = [...r].sort((a, b) => {
          const va = sv(a);
          const vb = sv(b);
          return (va > vb ? 1 : va < vb ? -1 : 0) * sort.dir;
        });
      }
    }
    return r;
  }, [rows, q, search, sort, columns]);

  return (
    <div>
      {(search || toolbar) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {search && (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="بحث"
                aria-label="بحث"
                className="pl-8"
              />
            </div>
          )}
          {toolbar}
        </div>
      )}
      {shown.length === 0 ? (
        (empty ?? <Empty title={q ? "Nothing matches your search" : "Nothing here yet"} />)
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="vx-table w-full text-sm">
            <thead>
              <tr className="border-b bg-[var(--th-bg)] text-start text-[0.78rem] text-muted-foreground">
                {columns.map((c) => (
                  <th
                    key={c.key}
                    className={cn(
                      "whitespace-nowrap px-3 py-2 font-medium",
                      c.align === "right" && "text-right",
                    )}
                    aria-sort={
                      sort?.key === c.key
                        ? sort.dir === 1
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                  >
                    {c.sortValue ? (
                      <button
                        type="button"
                        className="hover:text-foreground"
                        onClick={() =>
                          setSort((s) =>
                            s?.key === c.key
                              ? { key: c.key, dir: s.dir === 1 ? -1 : 1 }
                              : { key: c.key, dir: 1 },
                          )
                        }
                      >
                        {c.header}
                        {sort?.key === c.key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, i) => (
                <tr key={i} className="border-b last:border-0 hover:bg-muted/40">
                  {columns.map((c, ci) => (
                    <td
                      key={c.key}
                      className={cn(
                        "px-3 py-2 align-middle",
                        c.align === "right" && "tabular text-right",
                        c.className,
                      )}
                    >
                      {href && ci === 0 ? (
                        <Link to={href(row)} className="font-medium text-primary hover:underline">
                          {c.cell(row)}
                        </Link>
                      ) : (
                        c.cell(row)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Stat({
  label,
  value,
  to,
  search,
  tone,
}: {
  label: string;
  value: ReactNode;
  to?: string;
  search?: Record<string, string> | undefined;
  tone?: "bad" | "warn" | undefined;
}) {
  const body = (
    <>
      <div className="vx-stat-l text-[0.8rem] text-muted-foreground">{label}</div>
      <div
        className={cn(
          "vx-stat-v tabular mt-2 text-2xl font-semibold",
          tone === "bad" && "text-bad",
          tone === "warn" && "text-[oklch(0.45_0.11_65)]",
        )}
      >
        {value}
      </div>
    </>
  );
  return to ? (
    <Link
      to={to}
      {...(search ? { search } : {})}
      className="vx-card vx-stat block p-5 transition-colors hover:border-primary/40"
    >
      {body}
    </Link>
  ) : (
    <div className="vx-card vx-stat p-5">{body}</div>
  );
}

export function Dl({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[0.78rem] text-muted-foreground">{k}</dt>
          <dd className="mt-0.5 break-words">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
