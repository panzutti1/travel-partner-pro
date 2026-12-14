// The story under the three cards of «المركز المالي» (owner 2026-12-15): one chart per question, in reading order.
// Every chart title is a sentence with the figure in it; each family keeps its colour in every chart.
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ReactNode } from "react";
import { ArrowLeftRight, CalendarDays, Landmark, Scale, Sparkles, Wallet } from "lucide-react";
import { FinancialIcon } from "./components";
import { PALETTE, egp } from "./tokens";
import { share, type BridgeStep, type Family, type FamilyKey, type MonthPoint } from "./story";

const short = (v: number) =>
  Math.abs(v) >= 1e6
    ? `${(v / 1e6).toFixed(1)}M`
    : Math.abs(v) >= 1e3
      ? `${Math.round(v / 1e3)}K`
      : String(Math.round(v));
const axis = { fontSize: 11, fill: PALETTE.muted } as const;
const tipStyle = { direction: "rtl" as const, borderRadius: 12, fontSize: 12 };

function Chapter({
  step,
  title,
  question,
  icon,
  tone,
  children,
  foot,
}: {
  step: number;
  title: ReactNode;
  question: string;
  icon: ReactNode;
  tone: "green" | "red" | "blue" | "orange";
  children: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <section
      className="rounded-2xl border bg-white p-4 shadow-[0_6px_24px_-14px_rgba(23,32,51,.2)] sm:p-5"
      style={{ borderColor: PALETTE.border, color: PALETTE.text }}
    >
      <header className="flex items-start gap-3">
        <FinancialIcon tone={tone} className="size-10 shrink-0">
          {icon}
        </FinancialIcon>
        <div className="min-w-0">
          <p className="text-[11px] font-bold" style={{ color: PALETTE.muted }}>
            {step}. {question}
          </p>
          <h3 className="text-base font-bold leading-6 sm:text-lg">{title}</h3>
        </div>
      </header>
      <div className="mt-4">{children}</div>
      {foot && (
        <p className="mt-3 text-[11px] leading-5" style={{ color: PALETTE.muted }}>
          {foot}
        </p>
      )}
    </section>
  );
}

/** the sentence on top of the page */
export function StoryHeadline({ text }: { text: string }) {
  return (
    <p
      className="flex items-start gap-2 rounded-2xl border bg-orange-50/60 p-4 text-sm font-semibold leading-6 sm:text-base"
      style={{ borderColor: "#FED7AA", color: PALETTE.text }}
    >
      <Sparkles className="mt-1 size-4 shrink-0" style={{ color: PALETTE.orange }} />
      <span>{text}</span>
    </p>
  );
}

/** family chips (total + share) above a breakdown; a family with a page behind it opens it */
function FamilyChips({
  families,
  total,
  onPick,
}: {
  families: Family[];
  total: number;
  onPick?: (k: FamilyKey) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {families.map((f) => {
        const can = onPick && (f.key === "customers" || f.key === "suppliers");
        const body = (
          <>
            <span className="flex items-center gap-2 text-xs font-bold">
              <span className="size-2.5 rounded-full" style={{ background: f.color }} />
              {f.label}
            </span>
            <span dir="ltr" className="block text-start text-sm font-bold tabular-nums">
              {egp(f.total)}
            </span>
            <span className="text-[11px]" style={{ color: PALETTE.muted }}>
              {share(f.total, total)}% من الإجمالي{can ? " · اضغط للتفاصيل" : ""}
            </span>
          </>
        );
        return can ? (
          <button
            key={f.key}
            type="button"
            onClick={() => onPick!(f.key)}
            className="cursor-pointer rounded-xl border p-3 text-start transition-colors hover:bg-slate-50"
            style={{ borderColor: PALETTE.border }}
          >
            {body}
          </button>
        ) : (
          <div
            key={f.key}
            className="rounded-xl border p-3"
            style={{ borderColor: PALETTE.border }}
          >
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** horizontal bars, one per line, grouped by family and coloured by it */
function BreakdownBars({
  families,
  total,
  onPick,
}: {
  families: Family[];
  total: number;
  onPick?: (k: FamilyKey) => void;
}) {
  const rows = families.flatMap((f) =>
    f.items.map((x) => ({
      ...x,
      fam: f.key,
      color: f.color,
      famLabel: f.label,
      pct: share(x.value, total),
    })),
  );
  const height = Math.max(120, rows.length * 38 + 20);
  return (
    <div dir="ltr" className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 8, bottom: 4, left: 56 }}>
          <CartesianGrid horizontal={false} stroke="#EEF0F5" />
          <XAxis
            type="number"
            tickFormatter={short}
            tick={axis}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="label"
            orientation="right"
            width={190}
            tick={{ ...axis, fill: PALETTE.text }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={tipStyle}
            cursor={{ fill: "#F8FAFC" }}
            formatter={(
              v: unknown,
              _n: unknown,
              p: { payload?: { famLabel?: string; pct?: number } },
            ) => [`${egp(Number(v))} (${p.payload?.pct ?? 0}%)`, p.payload?.famLabel ?? ""]}
          />
          <Bar
            dataKey="value"
            radius={[6, 6, 6, 6]}
            barSize={22}
            onClick={(d: { fam?: FamilyKey }) => d?.fam && onPick?.(d.fam)}
            className={onPick ? "cursor-pointer" : ""}
          >
            {rows.map((r) => (
              <Cell key={r.fam + r.key} fill={r.color} />
            ))}
            <LabelList
              dataKey="value"
              position="left"
              formatter={(v: unknown) => short(Number(v))}
              style={{ fontSize: 11, fontWeight: 700, fill: PALETTE.text }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** chapter 1 — «عندنا إيه؟» */
export function AssetsChapter({
  families,
  onPick,
}: {
  families: Family[];
  onPick: (k: FamilyKey) => void;
}) {
  const total = families.reduce((s, f) => s + f.total, 0);
  const top = families[0];
  return (
    <Chapter
      step={1}
      question="عندنا إيه؟"
      tone="green"
      icon={<Landmark className="size-5" />}
      title={
        top ? (
          <>
            {share(top.total, total)}% من أصولنا {top.label.replace("فلوس لينا ", "")} (
            {short(top.total)} من {short(total)})
          </>
        ) : (
          "مفيش أصول مسجلة"
        )
      }
      foot="كل بند بلون عيلته. اضغط على بند العملاء أو الموردين يفتح التفاصيل."
    >
      <div className="space-y-4">
        <FamilyChips families={families} total={total} onPick={onPick} />
        <BreakdownBars families={families} total={total} onPick={onPick} />
      </div>
    </Chapter>
  );
}

/** chapter 2 — «علينا إيه؟» */
export function LiabilitiesChapter({
  families,
  future,
  onPick,
}: {
  families: Family[];
  future: number;
  onPick: (k: FamilyKey) => void;
}) {
  const total = families.reduce((s, f) => s + f.total, 0);
  const top = families[0];
  return (
    <Chapter
      step={2}
      question="علينا إيه؟"
      tone="red"
      icon={<Wallet className="size-5" />}
      title={
        top ? (
          <>
            علينا {short(total)} — أكبرها {top.label.replace("علينا ", "")} (
            {share(top.total, total)}%)
          </>
        ) : (
          "مفيش خصوم مسجلة"
        )
      }
      foot={
        future > 0 ? (
          <span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">
            مش محسوبة: تكلفة حجوزات لسه ما بدأتش {egp(future)} — هتدخل الخصوم أول ما الحجز يبدأ.
          </span>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <FamilyChips families={families} total={total} onPick={onPick} />
        <BreakdownBars families={families} total={total} onPick={onPick} />
      </div>
    </Chapter>
  );
}

/** chapter 3 — «يعني فاضل لنا كام؟»: assets up, liabilities down, the net at the end */
export function BridgeChapter({ steps }: { steps: BridgeStep[] }) {
  const net = steps.at(-1)?.after ?? 0;
  return (
    <Chapter
      step={3}
      question="يعني فاضل لنا كام؟"
      tone="blue"
      icon={<Scale className="size-5" />}
      title={<>الأصول ناقص الخصوم = صافي {short(net)}</>}
      foot="كل عمود أخضر/بنفسجي/أزرق بيزوّد (أصول)، وكل عمود أحمر/برتقالي بيقلل (خصوم)، والعمود الأخير هو الصافي."
    >
      <div dir="ltr" className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={steps} margin={{ top: 22, right: 8, bottom: 4, left: 8 }}>
            <CartesianGrid vertical={false} stroke="#EEF0F5" />
            <XAxis
              dataKey="label"
              tick={{ ...axis, fontSize: 10 }}
              interval={0}
              axisLine={false}
              tickLine={false}
            />
            <YAxis tickFormatter={short} tick={axis} axisLine={false} tickLine={false} width={48} />
            <Tooltip
              contentStyle={tipStyle}
              cursor={{ fill: "#F8FAFC" }}
              formatter={(v: unknown, n: unknown, p: { payload?: BridgeStep }) =>
                n === "base"
                  ? [null, null]
                  : [
                      `${p.payload?.kind === "down" ? "−" : p.payload?.kind === "up" ? "+" : ""}${egp(Number(v))} → ${egp(p.payload?.after ?? 0)}`,
                      p.payload?.label ?? "",
                    ]
              }
            />
            <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
            <Bar dataKey="value" stackId="w" radius={[6, 6, 0, 0]}>
              {steps.map((s) => (
                <Cell key={s.label} fill={s.color} fillOpacity={s.kind === "total" ? 1 : 0.85} />
              ))}
              <LabelList
                dataKey="value"
                position="top"
                formatter={(v: unknown) => short(Number(v))}
                style={{ fontSize: 11, fontWeight: 700, fill: PALETTE.text }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Chapter>
  );
}

/** chapter 4 — «اتحركنا إزاي؟»: assets and liabilities as columns, the net as a line, by month */
export function MonthsChapter({ points }: { points: MonthPoint[] }) {
  const first = points[0];
  const last = points.at(-1);
  const title =
    first && last && points.length > 1 ? (
      <>
        الصافي من {short(first.net)} ({first.label.split(" (")[0]}) لـ {short(last.net)} النهارده
      </>
    ) : (
      <>الصافي النهارده {short(last?.net ?? 0)}</>
    );
  return (
    <Chapter
      step={4}
      question="اتحركنا إزاي؟"
      tone="orange"
      icon={<CalendarDays className="size-5" />}
      title={title}
      foot="كل شهر = آخر يوم فيه، والشهر الحالي لحد النهارده. الأيام اللي فاتت متحسوبة بنفس قواعد الكروت اللي فوق، بالأسعار الحالية للحجوزات."
    >
      <div dir="ltr" className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 12, right: 8, bottom: 4, left: 8 }}>
            <CartesianGrid vertical={false} stroke="#EEF0F5" />
            <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={short} tick={axis} axisLine={false} tickLine={false} width={48} />
            <Tooltip contentStyle={tipStyle} formatter={(v: unknown) => egp(Number(v))} />
            <Bar
              dataKey="assets"
              name="الأصول"
              fill={PALETTE.green}
              radius={[6, 6, 0, 0]}
              barSize={34}
            />
            <Bar
              dataKey="liabilities"
              name="الخصوم"
              fill={PALETTE.red}
              radius={[6, 6, 0, 0]}
              barSize={34}
            />
            <Line
              dataKey="net"
              name="الصافي"
              stroke={PALETTE.blue}
              strokeWidth={3}
              dot={{ r: 5 }}
              type="monotone"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div
        className="mt-2 flex flex-wrap justify-center gap-4 text-xs"
        style={{ color: PALETTE.muted }}
      >
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: PALETTE.green }} /> الأصول
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: PALETTE.red }} /> الخصوم
        </span>
        <span className="flex items-center gap-1.5">
          <ArrowLeftRight className="size-3" style={{ color: PALETTE.blue }} /> الصافي
        </span>
      </div>
    </Chapter>
  );
}
