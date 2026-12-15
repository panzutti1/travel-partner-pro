// Valley X finance story blocks (owner's design sheets 2026-12-15): indicators list, alerts, insights and
// suggestions. The words come from the caller (computed from real figures); these only draw them.
import type { ReactNode } from "react";
import { AlertTriangle, ArrowUp, Check, Info, Lightbulb, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { SectionCard, ValuePill } from "./cards";
import { GrowthBarsIllustration } from "./illustrations";
import { TONE, VX, type Tone } from "./palette";

export type IndicatorRow = {
  key: string;
  label: string;
  value: string;
  tone: Tone;
  /** formula / how it was computed (tooltip) */
  how: string;
  /** small second line (e.g. the previous period) */
  note?: string;
};

/** «أهم المؤشرات»: (i) · label … value pill */
export function IndicatorList({ rows }: { rows: IndicatorRow[] }) {
  return (
    <ul className="divide-y" style={{ borderColor: VX.line }}>
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-3 py-2.5" title={`${r.label}\n${r.how}`}>
          <Info className="size-4 shrink-0" style={{ color: VX.amber }} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-700">{r.label}</span>
            {r.note && <span className="block text-[11px] text-slate-400">{r.note}</span>}
          </span>
          <ValuePill tone={r.tone}>{r.value}</ValuePill>
        </li>
      ))}
    </ul>
  );
}

export type AlertItem = {
  key: string;
  level: "critical" | "warning" | "info" | "positive";
  title: string;
  text: string;
  onClick?: () => void;
};
const LEVEL: Record<AlertItem["level"], { bg: string; icon: ReactNode; tag: string }> = {
  critical: { bg: VX.red, icon: <ArrowUp className="size-4" strokeWidth={3} />, tag: "حرج" },
  warning: { bg: VX.amber, icon: <span className="text-sm font-black">!</span>, tag: "تحذير" },
  info: { bg: VX.blue, icon: <Info className="size-4" strokeWidth={3} />, tag: "معلومة" },
  positive: { bg: VX.green, icon: <Check className="size-4" strokeWidth={3} />, tag: "إيجابي" },
};

/** «تنبيهات مهمة»: pink card, round coloured icon per item */
export function AlertList({
  items,
  empty,
  title = "تنبيهات مهمة",
}: {
  items: AlertItem[];
  empty: string;
  title?: string;
}) {
  return (
    <SectionCard
      title={title}
      tone="red"
      icon={<AlertTriangle className="size-6 fill-red-500 text-white" />}
    >
      {items.length === 0 ? (
        <p className="flex items-center gap-2 rounded-2xl bg-white/70 p-3 text-sm font-semibold text-emerald-700">
          <Check className="size-5" />
          {empty}
        </p>
      ) : (
        <ul className="divide-y divide-rose-100">
          {items.map((a) => (
            <li key={a.key}>
              <button
                type="button"
                onClick={a.onClick}
                disabled={!a.onClick}
                className="flex w-full items-start gap-3 py-3 text-right enabled:cursor-pointer"
              >
                <span
                  className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-white"
                  style={{ background: LEVEL[a.level].bg }}
                >
                  {LEVEL[a.level].icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[15px] font-extrabold text-slate-900">
                    {a.title}
                    <span
                      className="rounded-full px-1.5 text-[10px] font-bold"
                      style={{ background: `${LEVEL[a.level].bg}1F`, color: LEVEL[a.level].bg }}
                    >
                      {LEVEL[a.level].tag}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-sm leading-6 text-slate-700">{a.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

export type InsightItem = { key: string; icon: ReactNode; text: string };

/** «أبرز الاستنتاجات»: lavender card, up to three columns with dividers, centred icon + text */
export function InsightsPanel({ items, empty }: { items: InsightItem[]; empty: string }) {
  return (
    <SectionCard title="أبرز الاستنتاجات" tone="purple" icon={<Sparkles className="size-6" />}>
      {items.length === 0 ? (
        <p className="text-sm text-slate-600">{empty}</p>
      ) : (
        <div
          className={cn(
            "grid gap-3 md:gap-0 md:divide-x md:divide-x-reverse md:divide-violet-200",
            items.length === 1
              ? "md:grid-cols-1"
              : items.length === 2
                ? "md:grid-cols-2"
                : "md:grid-cols-3",
          )}
        >
          {items.map((x) => (
            <div key={x.key} className="flex flex-col items-center px-4 py-2 text-center">
              <span
                className="grid size-10 place-items-center rounded-2xl"
                style={{ color: TONE.purple.ink }}
              >
                {x.icon}
              </span>
              <p className="mt-2 text-sm font-semibold leading-6 text-slate-800">{x.text}</p>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

/** «توصيات مقترحة»: mint card, green check per line, growing-bars illustration */
export function RecommendationsPanel({
  items,
  note,
  empty,
  title = "توصيات مقترحة",
}: {
  items: string[];
  note: string;
  empty: string;
  title?: string;
}) {
  return (
    <SectionCard
      title={title}
      tone="green"
      icon={<Lightbulb className="size-6" />}
      className="relative overflow-hidden"
    >
      <p className="-mt-2 mb-2 text-[11px] text-emerald-700/80">{note}</p>
      {items.length === 0 ? (
        <p className="text-sm text-emerald-900">{empty}</p>
      ) : (
        <ul className="relative z-10 space-y-2.5 sm:pl-36">
          {items.map((r) => (
            <li
              key={r}
              className="flex items-start gap-2 text-sm font-semibold leading-6 text-slate-800"
            >
              <span
                className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full"
                style={{ background: VX.green }}
              >
                <Check className="size-3.5 text-white" strokeWidth={3.5} />
              </span>
              {r}
            </li>
          ))}
        </ul>
      )}
      <GrowthBarsIllustration className="pointer-events-none absolute bottom-2 left-3 hidden w-32 sm:block" />
    </SectionCard>
  );
}
