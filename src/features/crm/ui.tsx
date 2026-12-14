// CRM redesign (owner 2026-12-11, the orange-and-white reference): the small shared pieces — stage badges,
// KPI cards, follow-up chips, avatars, section cards, the pager — and the CRM words in Arabic and English.
import type { ReactNode } from "react";
import {
  Ban,
  CalendarClock,
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleCheckBig,
  FileText,
  Hourglass,
  PhoneCall,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  UserRoundCheck,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n, type Lang } from "@/lib/i18n";
import {
  KIND_EN,
  KIND_LABEL,
  OUTCOME_EN,
  OUTCOME_LABEL,
  STAGE_EN,
  dueState,
  type Lead,
  type LeadKind,
  type Stage,
} from "./model";

/** The CRM's words in the interface language. */
export function useCrmText() {
  const { lang, tr } = useI18n();
  const en = lang === "en";
  return {
    lang,
    tr,
    dir: (en ? "ltr" : "rtl") as "ltr" | "rtl",
    stage: (s: Stage) => (en ? STAGE_EN[s] : STAGE_AR[s]),
    outcome: (o: string) => (en ? (OUTCOME_EN[o] ?? o) : (OUTCOME_LABEL[o] ?? o)),
    kind: (k: LeadKind) => (en ? KIND_EN[k] : KIND_LABEL[k]),
    num: (n: number) => n.toLocaleString("en-US"),
  };
}

/** The stage words on the CRM screens (owner's reference 2026-12-11); the stored values and the other pages'
 * words (`STAGE_LABEL`, staff report) are unchanged. */
export const STAGE_AR: Record<Stage, string> = {
  new: "جديد",
  contacted: "تم التواصل",
  interested: "مهتم",
  quote: "عرض سعر",
  later: "متابعة لاحقة",
  won: "تم التحويل",
  lost: "مغلق",
};

/** Each stage's colour, icon and soft surface (badges, pipeline headers, chart). */
export const STAGE_LOOK: Record<
  Stage,
  { badge: string; soft: string; text: string; dot: string; hex: string; icon: LucideIcon }
> = {
  new: {
    badge:
      "bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/30",
    soft: "bg-orange-50 dark:bg-orange-500/10",
    text: "text-orange-700 dark:text-orange-300",
    dot: "bg-orange-500",
    hex: "#f97316",
    icon: Sparkles,
  },
  contacted: {
    badge:
      "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30",
    soft: "bg-blue-50 dark:bg-blue-500/10",
    text: "text-blue-700 dark:text-blue-300",
    dot: "bg-blue-500",
    hex: "#3b82f6",
    icon: PhoneCall,
  },
  interested: {
    badge:
      "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30",
    soft: "bg-violet-50 dark:bg-violet-500/10",
    text: "text-violet-700 dark:text-violet-300",
    dot: "bg-violet-500",
    hex: "#8b5cf6",
    icon: Star,
  },
  quote: {
    badge:
      "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-500/30",
    soft: "bg-fuchsia-50 dark:bg-fuchsia-500/10",
    text: "text-fuchsia-700 dark:text-fuchsia-300",
    dot: "bg-fuchsia-500",
    hex: "#d946ef",
    icon: FileText,
  },
  later: {
    badge:
      "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
    soft: "bg-amber-50 dark:bg-amber-500/10",
    text: "text-amber-800 dark:text-amber-300",
    dot: "bg-amber-500",
    hex: "#f59e0b",
    icon: Hourglass,
  },
  won: {
    badge:
      "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
    soft: "bg-emerald-50 dark:bg-emerald-500/10",
    text: "text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
    hex: "#10b981",
    icon: CircleCheckBig,
  },
  lost: {
    badge:
      "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30",
    soft: "bg-rose-50 dark:bg-rose-500/10",
    text: "text-rose-700 dark:text-rose-300",
    dot: "bg-rose-500",
    hex: "#f43f5e",
    icon: Ban,
  },
};

export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  const { stage: label } = useCrmText();
  const look = STAGE_LOOK[stage];
  const I = look.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset",
        look.badge,
        className,
      )}
    >
      <I className="size-3" aria-hidden />
      {label(stage)}
    </span>
  );
}

// ---- dates ----------------------------------------------------------------------------------------------

const CAIRO = "Africa/Cairo";
const cairoDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: CAIRO });

export function clock(iso: string, lang: Lang) {
  return new Date(iso)
    .toLocaleTimeString("en-US", { timeZone: CAIRO, hour: "2-digit", minute: "2-digit" })
    .replace("AM", lang === "en" ? "AM" : "ص")
    .replace("PM", lang === "en" ? "PM" : "م");
}
/** «2026/12/11 10:20 ص» */
export function stamp(iso: string, lang: Lang) {
  return `${cairoDay(new Date(iso)).replaceAll("-", "/")} ${clock(iso, lang)}`;
}
const MONTHS_AR = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
/** «9 ديسمبر» / «9 Dec» (+ the year when it isn't this year) */
function shortDate(day: string, lang: Lang, thisYear: string) {
  const [y, m, d] = day.split("-");
  const month = (lang === "en" ? MONTHS_EN : MONTHS_AR)[Number(m) - 1] ?? m;
  return `${Number(d)} ${month}${y === thisYear ? "" : ` ${y}`}`;
}
/** «اليوم 03:00 م», «غداً 11:00 ص», «أمس …», else «9 ديسمبر 11:00 ص». */
export function relDay(iso: string, lang: Lang, now = new Date()) {
  const d = cairoDay(new Date(iso));
  const t = cairoDay(now);
  const tomorrow = cairoDay(new Date(now.getTime() + 86_400_000));
  const yesterday = cairoDay(new Date(now.getTime() - 86_400_000));
  const en = lang === "en";
  const word =
    d === t
      ? en
        ? "Today"
        : "اليوم"
      : d === tomorrow
        ? en
          ? "Tomorrow"
          : "غداً"
        : d === yesterday
          ? en
            ? "Yesterday"
            : "أمس"
          : shortDate(d, lang, t.slice(0, 4));
  return `${word} ${clock(iso, lang)}`;
}

/** The next follow-up as a coloured chip (late red, today orange, later blue, none grey). */
export function NextChip({ lead }: { lead: Pick<Lead, "next_call_at" | "stage"> }) {
  const { tr, lang } = useCrmText();
  if (lead.stage === "won" || lead.stage === "lost")
    return <span className="text-xs text-muted-foreground">—</span>;
  if (!lead.next_call_at)
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
        <CalendarX2 className="size-3.5" aria-hidden />
        {tr("بدون موعد", "No date")}
      </span>
    );
  const due = dueState(lead);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold tabular-nums",
        due === "late"
          ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
          : due === "today"
            ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
            : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
      )}
    >
      <CalendarClock className="size-3.5" aria-hidden />
      {due === "late" && <span>{tr("متأخر ·", "Late ·")}</span>}
      {relDay(lead.next_call_at, lang)}
    </span>
  );
}

// ---- people ---------------------------------------------------------------------------------------------

const AVATAR = [
  "bg-orange-100 text-orange-700",
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
  "bg-emerald-100 text-emerald-700",
  "bg-rose-100 text-rose-700",
  "bg-amber-100 text-amber-800",
];
export function Avatar({ name, className }: { name: string | null; className?: string }) {
  const n = (name ?? "").trim();
  const letters = n
    ? n
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
    : "؟";
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold",
        n ? AVATAR[h % AVATAR.length] : "bg-muted text-muted-foreground",
        className,
      )}
    >
      {letters}
    </span>
  );
}

export function Owner({ name }: { name: string | null }) {
  const { tr } = useCrmText();
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Avatar name={name} />
      <span className={cn("truncate text-sm", !name && "text-muted-foreground")}>
        {name ?? tr("مش متوزع", "Unassigned")}
      </span>
    </span>
  );
}

// ---- cards ----------------------------------------------------------------------------------------------

export const TONES = {
  orange: "bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300",
  green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
  blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
  sky: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300",
  violet: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
  rose: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  slate: "bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300",
} as const;
export type Tone = keyof typeof TONES;

/** A KPI card. `sub` is a real ratio said in words (never an invented change). */
export function Kpi({
  title,
  value,
  icon: Icon,
  tone,
  sub,
  change,
  compact,
  on,
  onClick,
}: {
  title: string;
  value: string | number;
  icon: LucideIcon;
  tone: Tone;
  sub?: string | undefined;
  /** % change vs the period before — only pass a real one (null = no badge) */
  change?: number | null | undefined;
  /** smaller card for a row of eight (the dashboard) */
  compact?: boolean | undefined;
  on?: boolean | undefined;
  onClick?: (() => void) | undefined;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className={cn("font-bold leading-snug", compact ? "text-xs" : "text-sm")}>
            {title}
          </div>
          <div
            dir={typeof value === "number" || /^[\d.,%—\s+-]+$/.test(value) ? "ltr" : undefined}
            className={cn(
              "mt-2 font-extrabold tabular-nums rtl:text-right",
              compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-[1.7rem]",
            )}
          >
            {typeof value === "number" ? value.toLocaleString("en-US") : value}
          </div>
        </div>
        <span
          className={cn(
            "grid shrink-0 place-items-center rounded-xl",
            compact ? "size-8" : "size-10",
            TONES[tone],
          )}
        >
          <Icon className={compact ? "size-4" : "size-5"} aria-hidden />
        </span>
      </div>
      {(sub || (change !== undefined && change !== null)) && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs leading-snug text-muted-foreground">
          {change !== undefined && change !== null && <Change pct={change} />}
          {sub}
        </div>
      )}
    </>
  );
  const cls = cn(
    "flex min-w-0 flex-col justify-between gap-2 rounded-2xl border bg-card text-start shadow-sm transition-colors",
    compact ? "min-h-[96px] p-3" : "min-h-[104px] p-4",
    on
      ? "border-primary/70 bg-primary/[0.04] ring-1 ring-primary/20"
      : onClick && "hover:border-primary/40",
  );
  return onClick ? (
    <button type="button" aria-pressed={on} onClick={onClick} className={cls}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** «↗ +12%» / «↘ −8%» */
export function Change({ pct }: { pct: number }) {
  const up = pct >= 0;
  const I = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums",
        up
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
          : "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
      )}
      dir="ltr"
    >
      <I className="size-3" aria-hidden />
      {up ? "+" : "−"}
      {Math.abs(pct)}%
    </span>
  );
}

export function Panel({
  title,
  icon: Icon,
  action,
  children,
  className,
  bodyClass,
}: {
  title: string;
  icon: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
}) {
  return (
    <section className={cn("min-w-0 rounded-2xl border bg-card shadow-sm", className)}>
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-bold sm:text-base">
          <Icon className="size-4 shrink-0 text-primary" aria-hidden />
          <span className="truncate">{title}</span>
        </h2>
        {action}
      </header>
      <div className={cn("p-4", bodyClass)}>{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed bg-card/70 px-6 py-10 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

export const PAGE_SIZES = [10, 25, 50, 100] as const;

export function Pager({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (p: number) => void;
}) {
  const { lang } = useCrmText();
  const rtl = lang !== "en";
  const First = rtl ? ChevronsRight : ChevronsLeft;
  const Prev = rtl ? ChevronRight : ChevronLeft;
  const Next = rtl ? ChevronLeft : ChevronRight;
  const Last = rtl ? ChevronsLeft : ChevronsRight;
  const start = Math.max(0, Math.min(page - 1, pages - 4));
  const nums = Array.from({ length: Math.min(4, pages) }, (_, i) => start + i);
  const btn =
    "inline-flex size-9 items-center justify-center rounded-lg border bg-card text-sm transition-colors hover:border-primary/40 disabled:opacity-40 disabled:hover:border-border";
  return (
    <nav className="flex items-center gap-1.5" aria-label={rtl ? "الصفحات" : "Pages"}>
      <button
        type="button"
        className={btn}
        disabled={page === 0}
        onClick={() => onPage(0)}
        aria-label={rtl ? "الأولى" : "First"}
      >
        <First className="size-4" />
      </button>
      <button
        type="button"
        className={btn}
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
        aria-label={rtl ? "السابقة" : "Previous"}
      >
        <Prev className="size-4" />
      </button>
      {nums.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onPage(n)}
          aria-current={n === page ? "page" : undefined}
          className={cn(
            btn,
            "font-semibold tabular-nums",
            n === page && "border-primary bg-primary text-primary-foreground hover:border-primary",
          )}
        >
          {n + 1}
        </button>
      ))}
      <button
        type="button"
        className={btn}
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
        aria-label={rtl ? "التالية" : "Next"}
      >
        <Next className="size-4" />
      </button>
      <button
        type="button"
        className={btn}
        disabled={page >= pages - 1}
        onClick={() => onPage(pages - 1)}
        aria-label={rtl ? "الأخيرة" : "Last"}
      >
        <Last className="size-4" />
      </button>
    </nav>
  );
}

export const telHref = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;

/** «عميل بالفعل CRP-0065» — the lead's phone is already a customer's in the system (not converted yet). */
export function ExistingBadge({
  lead,
  className,
}: {
  lead: Pick<Lead, "customer">;
  className?: string;
}) {
  const { tr } = useCrmText();
  if (!lead.customer) return null;
  return (
    <span
      title={tr(
        `نفس الرقم متسجل لعميل: ${lead.customer.name}`,
        `Same phone as customer ${lead.customer.name}`,
      )}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
        className,
      )}
    >
      <UserRoundCheck className="size-3" aria-hidden />
      {tr("عميل بالفعل", "Already a customer")} {lead.customer.code}
    </span>
  );
}
