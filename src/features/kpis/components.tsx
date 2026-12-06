import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Crown,
  Search,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ErrorBox, Loading } from "@/components/app/ui";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import {
  AVATAR_ACCEPT,
  kpiKeys,
  personQuery,
  setTarget,
  uploadAvatar,
  type Metric,
  type TeamRow,
} from "./api";
import {
  BAND_STROKE,
  BAND_TONE,
  band,
  bandLabel,
  change,
  compact,
  deptLabel,
  fmt,
  metricLabel,
  monthLabel,
  monthTick,
  shiftMonth,
} from "./model";

// ------------------------------------------------------------------ small pieces
export function ScoreRing({
  score,
  size = 64,
  stroke = 6,
}: {
  score: number | null | undefined;
  size?: number;
  stroke?: number;
}) {
  const { tr } = useI18n();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const b = band(score);
  const pct = Math.max(0, Math.min(100, score ?? 0));
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--muted)"
          strokeWidth={stroke}
        />
        {score !== null && score !== undefined && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={BAND_STROKE[b]}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * c} ${c}`}
          />
        )}
      </svg>
      <span
        className={cn("absolute font-semibold tabular", BAND_TONE[b])}
        style={{ fontSize: size * 0.26 }}
      >
        {score === null || score === undefined ? "—" : `${score}%`}
      </span>
      <span className="sr-only">
        {tr("مؤشر النجاح", "Success score")} {score ?? tr("بدون هدف", "no target")}
      </span>
    </span>
  );
}

export function Delta({ cur, prev, suffix }: { cur: number; prev: number; suffix?: string }) {
  const { tr } = useI18n();
  const d = change(cur, prev);
  if (d === null)
    return (
      <span className="text-xs text-muted-foreground">
        {tr("جديد هذا الشهر", "New this month")}
      </span>
    );
  const up = d >= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        up ? "text-good" : "text-bad",
      )}
    >
      {up ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
      <span dir="ltr">
        {up ? "+" : ""}
        {d}%
      </span>
      <span className="font-normal text-muted-foreground">
        {suffix ?? tr("عن الشهر السابق", "vs last month")}
      </span>
    </span>
  );
}

export function MonthPicker({
  month,
  onChange,
  max,
}: {
  month: string;
  onChange: (m: string) => void;
  max: string;
}) {
  const { tr } = useI18n();
  return (
    <div className="inline-flex items-center gap-1 rounded-full border bg-card p-1 text-sm shadow-sm">
      <Button
        size="icon"
        variant="ghost"
        className="size-8 rounded-full"
        aria-label={tr("الشهر السابق", "Previous month")}
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        <ChevronRight className="size-4 ltr:rotate-180" />
      </Button>
      <span className="min-w-28 text-center font-medium">{monthLabel(month)}</span>
      <Button
        size="icon"
        variant="ghost"
        className="size-8 rounded-full"
        aria-label={tr("الشهر التالي", "Next month")}
        disabled={month >= max}
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        <ChevronLeft className="size-4 ltr:rotate-180" />
      </Button>
    </div>
  );
}

export function DemoSwitch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  const { tr } = useI18n();
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm shadow-sm">
      <span
        className={cn(
          "relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
          on ? "bg-primary" : "bg-muted-foreground/30",
        )}
      >
        <span
          className={cn(
            "absolute size-4 rounded-full bg-white shadow transition-all",
            on ? "ltr:left-[18px] rtl:right-[18px]" : "ltr:left-0.5 rtl:right-0.5",
          )}
        />
      </span>
      <input
        type="checkbox"
        className="sr-only"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
      />
      {tr("البيانات التجريبية", "Demo data")}
    </label>
  );
}

export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("vx-card p-5", className)}>
      {(title || action) && (
        <header className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-[0.95rem] font-semibold">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

function MetricBar({ m }: { m: Metric }) {
  const pct = m.pct ?? null;
  const b = band(pct);
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{metricLabel(m)}</span>
        <span className="tabular font-semibold">
          {fmt(m.actual, m.unit)}
          {m.target !== null && (
            <span className="ms-1 text-xs font-normal text-muted-foreground">
              / {fmt(m.target, m.unit)}
            </span>
          )}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        {pct !== null && (
          <div
            className="h-full rounded-full"
            style={{ width: `${Math.min(100, pct)}%`, background: BAND_STROKE[b] }}
          />
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ team
export function EmployeeTile({
  row,
  onOpen,
  best,
}: {
  row: TeamRow;
  onOpen: () => void;
  best?: boolean;
}) {
  const { tr } = useI18n();
  const key = row.metrics.filter((m) => m.target !== null).slice(0, 3);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="vx-card group flex h-full w-full flex-col gap-4 p-4 text-start transition-colors hover:border-primary/40 focus-visible:border-primary"
    >
      <div className="flex items-center gap-3">
        <PersonAvatar
          name={row.full_name}
          path={row.avatar_path}
          size={56}
          ring={best ? "gold" : undefined}
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate font-semibold">
            {row.full_name}
            {best && (
              <Crown
                className="size-4 shrink-0 text-gold"
                aria-label={tr("الأعلى أداءً", "Top performer")}
              />
            )}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {row.job_title || deptLabel(row.dept)}
          </p>
          <span
            className={cn(
              "mt-1 inline-block rounded-full px-2 py-0.5 text-[0.7rem] font-medium",
              band(row.score) === "low"
                ? "bg-bad/10 text-bad"
                : band(row.score) === "none"
                  ? "bg-muted text-muted-foreground"
                  : "bg-lime/40 text-lime-foreground",
            )}
          >
            {bandLabel(band(row.score))}
          </span>
        </div>
        <ScoreRing score={row.score} size={58} />
      </div>
      {key.length > 0 && (
        <div className="space-y-2.5">
          {key.map((m) => (
            <MetricBar key={m.key} m={m} />
          ))}
        </div>
      )}
    </button>
  );
}

export function Leaderboard({
  rows,
  onOpen,
  limit = 6,
}: {
  rows: TeamRow[];
  onOpen: (id: string) => void;
  limit?: number;
}) {
  const { tr } = useI18n();
  const shown = rows.filter((r) => r.score !== null).slice(0, limit);
  if (shown.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        {tr("لا توجد أهداف لهذا الشهر بعد.", "No targets for this month yet.")}
      </p>
    );
  return (
    <ol className="space-y-1">
      {shown.map((r, i) => (
        <li key={r.user_id}>
          <button
            type="button"
            onClick={() => onOpen(r.user_id)}
            className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start hover:bg-muted/60"
          >
            <span
              className={cn(
                "inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular",
                i === 0 ? "bg-lime text-lime-foreground" : "bg-muted text-muted-foreground",
              )}
            >
              {i + 1}
            </span>
            <PersonAvatar
              name={r.full_name}
              path={r.avatar_path}
              size={38}
              ring={i === 0 ? "gold" : undefined}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{r.full_name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {deptLabel(r.dept)}
              </span>
            </span>
            <span className={cn("text-sm font-semibold tabular", BAND_TONE[band(r.score)])}>
              {r.score}%
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Pick any employee (photo + name) to open their KPIs. */
export function PersonPicker({ rows, onPick }: { rows: TeamRow[]; onPick: (id: string) => void }) {
  const { tr } = useI18n();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const hits = rows
    .filter(
      (r) =>
        !q.trim() ||
        `${r.full_name} ${r.job_title} ${deptLabel(r.dept)}`
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
    )
    .slice(0, 8);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        aria-label={tr("اختر موظفًا", "Pick an employee")}
        placeholder={tr("اختر موظفًا لعرض مؤشراته…", "Pick an employee to see their KPIs…")}
        className="h-10 w-full rounded-full border bg-background ps-9 pe-3 text-sm outline-none focus:border-primary/40"
      />
      {open && hits.length > 0 && (
        <ul className="absolute inset-x-0 top-12 z-30 max-h-80 overflow-y-auto rounded-2xl border bg-card p-1 shadow-lg">
          {hits.map((r) => (
            <li key={r.user_id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQ("");
                  setOpen(false);
                  onPick(r.user_id);
                }}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start hover:bg-muted"
              >
                <PersonAvatar name={r.full_name} path={r.avatar_path} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.full_name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {deptLabel(r.dept)}
                  </span>
                </span>
                <span className={cn("text-xs font-semibold tabular", BAND_TONE[band(r.score)])}>
                  {r.score === null ? "—" : `${r.score}%`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ one employee
export function PersonSheet({
  userId,
  month,
  onClose,
}: {
  userId: string;
  month: string;
  onClose: () => void;
}) {
  const { lang } = useI18n();
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={lang === "ar" ? "left" : "right"}
        className="w-full overflow-y-auto p-0 sm:max-w-xl"
      >
        <PersonPanel userId={userId} month={month} inSheet />
      </SheetContent>
    </Sheet>
  );
}

export function PersonPanel({
  userId,
  month,
  inSheet,
}: {
  userId: string | null;
  month: string;
  inSheet?: boolean;
}) {
  const { profile, allows } = useAuth();
  const { tr } = useI18n();
  const qc = useQueryClient();
  const q = useQuery(personQuery(userId, month));
  const canManage = allows("kpis.manage");
  const fileRef = useRef<HTMLInputElement>(null);
  const isSelf = !userId || userId === profile?.id;
  const upload = useMutation({
    mutationFn: (file: File) => uploadAvatar(q.data?.user_id ?? "", file, isSelf),
    onSuccess: () => {
      toast.success(tr("تم تحديث الصورة", "Photo updated"));
      void qc.invalidateQueries({ queryKey: kpiKeys.all });
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : tr("تعذر رفع الصورة", "Upload failed")),
  });
  if (q.error)
    return (
      <div className="p-6">
        <ErrorBox error={q.error} />
      </div>
    );
  if (!q.data)
    return (
      <div className="p-6">
        <Loading label={tr("جارٍ تحميل المؤشرات", "Loading KPIs")} />
      </div>
    );
  const p = q.data;
  const b = band(p.score);
  const first = p.metrics[0];
  const history = p.history.map((h) => ({
    month: monthTick(h.month),
    score: h.score,
    value: first ? (h.actuals[first.key] ?? 0) : 0,
  }));
  const Title = inSheet ? SheetTitle : "h2";
  const Desc = inSheet ? SheetDescription : "p";
  return (
    <div className="space-y-5 p-6">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[oklch(0.88_0.11_82)] to-[oklch(0.72_0.14_60)] p-5 text-lime-foreground">
        <span
          className="pointer-events-none absolute -end-10 -top-10 size-40 rounded-full bg-white/25"
          aria-hidden
        />
        <div className="relative flex items-center gap-4">
          <div className="relative">
            <PersonAvatar
              name={p.full_name}
              path={p.avatar_path}
              size={84}
              className="ring-4 ring-white/70"
            />
            {(isSelf || canManage) && (
              <>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="absolute -bottom-1 -end-1 inline-flex size-8 items-center justify-center rounded-full border-2 border-white bg-primary-solid text-primary-foreground shadow"
                  aria-label={tr("تغيير الصورة", "Change photo")}
                  disabled={upload.isPending}
                >
                  <Camera className="size-4" />
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept={AVATAR_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) upload.mutate(f);
                    e.target.value = "";
                  }}
                />
              </>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <Title className="truncate text-xl font-semibold text-lime-foreground">
              {p.full_name}
            </Title>
            <Desc className="text-sm text-lime-foreground/75">
              {p.job_title || deptLabel(p.dept)} — {deptLabel(p.dept)}
              {p.is_demo && (
                <span className="ms-2 rounded-full bg-white/50 px-2 py-0.5 text-xs">
                  {tr("تجريبي", "Demo")}
                </span>
              )}
            </Desc>
            <p className="mt-1 text-sm font-medium">
              {bandLabel(b)} · {monthLabel(p.month)}
            </p>
          </div>
          <span className="rounded-full bg-white/80 p-1">
            <ScoreRing score={p.score} size={72} stroke={7} />
          </span>
        </div>
      </header>

      <section className="rounded-2xl border p-4">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Target className="size-4 text-primary" /> {tr("المؤشرات والأهداف", "Metrics & targets")}
        </h3>
        <div className="space-y-4">
          {p.metrics.map((m) => (
            <div key={m.key} className="space-y-2">
              <MetricBar m={m} />
              {canManage && <TargetEditor userId={p.user_id} month={p.month} m={m} />}
            </div>
          ))}
        </div>
      </section>

      {first && (
        <section className="rounded-2xl border p-4">
          <h3 className="mb-1 text-sm font-semibold">{tr("آخر 6 شهور", "Last 6 months")}</h3>
          <p className="mb-3 text-xs text-muted-foreground">
            {tr("الأعمدة", "Bars")}: {metricLabel(first)} ·{" "}
            {tr("الخط: مؤشر النجاح %", "Line: success score %")}
          </p>
          <div className="h-52" dir="ltr">
            <ResponsiveContainer>
              <ComposedChart data={history} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis
                  yAxisId="v"
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  width={44}
                  tickFormatter={(v: number) => compact(v)}
                />
                <YAxis yAxisId="s" orientation="right" hide domain={[0, 150]} />
                <Tooltip
                  formatter={(v: number, n: string) =>
                    n === "score" ? `${v}%` : fmt(v, first.unit)
                  }
                />
                <Bar
                  yAxisId="v"
                  dataKey="value"
                  name={metricLabel(first)}
                  fill="var(--lime)"
                  radius={[8, 8, 0, 0]}
                  barSize={22}
                />
                <Line
                  yAxisId="s"
                  dataKey="score"
                  name="score"
                  stroke="var(--primary)"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
    </div>
  );
}

function TargetEditor({ userId, month, m }: { userId: string; month: string; m: Metric }) {
  const { tr } = useI18n();
  const qc = useQueryClient();
  const [v, setV] = useState(m.target === null ? "" : String(m.target));
  const save = useMutation({
    mutationFn: () => setTarget(userId, month, m.key, v.trim() === "" ? null : Number(v)),
    onSuccess: () => {
      toast.success(tr(`تم حفظ هدف «${metricLabel(m)}»`, `Target saved: ${metricLabel(m)}`));
      void qc.invalidateQueries({ queryKey: kpiKeys.all });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : tr("تعذر الحفظ", "Save failed")),
  });
  const dirty = v !== (m.target === null ? "" : String(m.target));
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Input
        aria-label={`${tr("هدف", "Target")} ${metricLabel(m)}`}
        inputMode="decimal"
        dir="ltr"
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={tr("الهدف", "Target")}
        className="h-8 max-w-36 text-sm"
      />
      {dirty && (
        <Button size="sm" type="submit" disabled={save.isPending} className="h-8">
          {tr("حفظ الهدف", "Save target")}
        </Button>
      )}
    </form>
  );
}

// ------------------------------------------------------------------ charts
export function SalesCollectedChart({
  data,
}: {
  data: { month: string; sales: number; collected: number }[];
}) {
  const { tr } = useI18n();
  return (
    <div className="h-64" dir="ltr">
      <ResponsiveContainer>
        <BarChart
          data={data.map((d) => ({ ...d, label: monthTick(d.month) }))}
          barGap={3}
          margin={{ top: 5, right: 5, left: 0, bottom: 0 }}
        >
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
          <YAxis
            tickLine={false}
            axisLine={false}
            fontSize={11}
            width={44}
            tickFormatter={(v: number) => compact(v)}
          />
          <Tooltip formatter={(v: number) => fmt(v, "money")} cursor={{ fill: "var(--muted)" }} />
          <Bar
            dataKey="sales"
            name={tr("المبيعات", "Sales")}
            fill="var(--primary)"
            radius={[8, 8, 0, 0]}
            maxBarSize={22}
          />
          <Bar
            dataKey="collected"
            name={tr("المحصَّل", "Collected")}
            fill="var(--lime)"
            radius={[8, 8, 0, 0]}
            maxBarSize={22}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
