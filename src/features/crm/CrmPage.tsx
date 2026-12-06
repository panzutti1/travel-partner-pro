// «العملاء المحتملين» (owner 2026-11-21): the sales team's call list. Lists come from sheets or one by one,
// every lead has one owner, each call is one tap, follow-ups come first, and a closed deal becomes a customer.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  ChartPie,
  ClockAlert,
  Handshake,
  UserRoundPlus,
  CircleCheck,
  RotateCcw,
  CalendarClock,
  Eye,
  FileSpreadsheet,
  Phone,
  Plus,
  Search,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { assignLeads, crmKeys, leadsQuery, reportQuery } from "./api";
import {
  EMPTY_FILTER,
  OUTCOME_LABEL,
  STAGES,
  STAGE_LABEL,
  dueState,
  filterLeads,
  pct,
  presetRange,
  reportTotals,
  sortLeads,
  sources,
  stageCounts,
  stageTone,
  type LeadFilter,
  type LeadsData,
  type Stage,
} from "./model";
import { LeadPanel, outcomeTone, when } from "./LeadPanel";
import { LeadForm } from "./LeadForm";
import { ImportDialog } from "./ImportDialog";

export type CrmTab = "list" | "report";
const PAGE = 100;

export function CrmPage({
  tab,
  open,
  onTab,
  onOpen,
}: {
  tab: CrmTab;
  open: string | undefined;
  onTab: (t: CrmTab) => void;
  onOpen: (id: string | undefined) => void;
}) {
  const q = useQuery(leadsQuery);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const d = q.data;
  return (
    <>
      <section className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-2xl border border-primary/15 bg-gradient-to-l from-primary/[0.075] via-card to-card px-4 py-3 shadow-sm sm:px-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary"><Users className="size-5" /></span>
            <h1 className="text-xl font-extrabold leading-tight sm:text-2xl">العملاء المحتملين</h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground sm:text-sm">كل عميل ومكالماته ومتابعاته في مكان واحد — من أول تواصل لحد التحويل لعميل.</p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <nav aria-label="عرض العملاء المحتملين" className="flex gap-1 rounded-xl border border-primary/20 bg-background/80 p-1">
            {([
              ["list", "القائمة"],
              ["report", "التقارير"],
            ] as const).map(([k, l]) => (
              <button
                key={k}
                type="button"
                aria-current={tab === k ? "page" : undefined}
                onClick={() => onTab(k)}
                className={cn(
                  "rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                  tab === k ? "bg-primary-solid text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted",
                )}
              >{l}</button>
            ))}
          </nav>
          <Button variant="outline" onClick={() => setImporting(true)} className="h-10 border-primary/25">
            <FileSpreadsheet className="size-4" /> ارفع شيت
          </Button>
          <Button onClick={() => setAdding(true)} className="h-10 shadow-sm">
            <Plus className="size-4" /> عميل محتمل
          </Button>
        </div>
      </section>
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !d ? (
        <Loading label="جارٍ التحميل" />
      ) : tab === "report" ? (
        <ReportView canManage={d.can_manage} />
      ) : (
        <LeadsList data={d} onOpen={onOpen} />
      )}
      {open && d && (
        <LeadPanel
          id={open}
          canManage={d.can_manage}
          staff={d.staff}
          onClose={() => onOpen(undefined)}
        />
      )}
      {adding && d && (
        <LeadForm
          lead={null}
          canManage={d.can_manage}
          staff={d.staff}
          me={d.me}
          onClose={() => setAdding(false)}
          onSaved={(id) => onOpen(id)}
        />
      )}
      {importing && d && (
        <ImportDialog
          canManage={d.can_manage}
          staff={d.staff}
          onClose={() => setImporting(false)}
        />
      )}
    </>
  );
}

function LeadsList({ data: d, onOpen }: { data: LeadsData; onOpen: (id: string) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<LeadFilter>(EMPTY_FILTER);
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState<string[]>([]);
  const [to, setTo] = useState("");
  const mine = d.can_manage ? d.leads : d.leads.filter((l) => l.owner_id === d.me || !l.owner_id);
  const counts = useMemo(() => stageCounts(mine), [mine]);
  const shown = useMemo(() => sortLeads(filterLeads(d.leads, f, d.me)), [d.leads, f, d.me]);
  const srcs = useMemo(() => sources(d.leads), [d.leads]);
  const set = (p: Partial<LeadFilter>) => {
    setF((x) => ({ ...x, ...p }));
    setLimit(PAGE);
  };
  const assign = useMutation({
    mutationFn: () => assignLeads(picked, to || null),
    onSuccess: (n) => {
      toast.success(`اتحول ${n}`);
      setPicked([]);
      void qc.invalidateQueries({ queryKey: crmKeys.all });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر التحويل"),
  });

  const chip = (key: LeadFilter["stage"], label: string, n: number, tone = "") => (
    <button
      key={key || "all"}
      type="button"
      onClick={() => set({ stage: key, due: "" })}
      aria-pressed={f.stage === key && !f.due}
      className={cn(
        "flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary",
        f.stage === key && !f.due
          ? "border-primary bg-primary-solid text-primary-foreground"
          : "bg-card hover:bg-muted",
      )}
    >
      {tone && <span className={cn("size-2 rounded-full", tone)} />}
      {label}
      <span className="tabular text-xs opacity-75">{n}</span>
    </button>
  );

  const stageChart = STAGES.map((stage) => ({ ...stage, count: counts[stage.key] }));
  const activeCount = counts.open;
  const followUps = mine.filter((lead) => ["late", "today"].includes(dueState(lead)));
  const overdue = mine.filter((lead) => dueState(lead) === "late").length;
  const todayFollowups = mine.filter((lead) => dueState(lead) === "today").length;
  const chartColors: Record<Stage, string> = {
    new: "#4AB7D2", contacted: "#429DF2", interested: "#24C9AB", quote: "#A687F3",
    later: "#F3B84F", won: "#39B778", lost: "#EF6377",
  };
  const chartTotal = stageChart.reduce((n, stage) => n + stage.count, 0);
  let chartProgress = 0;
  const gradientStops = stageChart.filter((stage) => stage.count > 0).map((stage) => {
    const start = chartProgress;
    chartProgress += chartTotal ? (stage.count / chartTotal) * 100 : 0;
    return `${chartColors[stage.key]} ${start}% ${chartProgress}%`;
  });
  const chartBackground = chartTotal > 0
    ? `conic-gradient(${gradientStops.join(", ")})`
    : "conic-gradient(var(--muted) 0% 100%)";

  return (
    <div className="crm-leads-dashboard relative isolate space-y-2.5 rounded-2xl bg-gradient-to-bl from-primary/[0.045] via-transparent to-background/40 pb-3 [--crm-bg:var(--card)]">
      <button
        type="button"
        onClick={() => set({ due: f.due ? "" : "due", stage: "" })}
        aria-pressed={Boolean(f.due)}
        className={cn(
          "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-start transition-all hover:border-amber-500/60 focus-visible:outline-2 focus-visible:outline-amber-500",
          counts.due > 0 ? "border-amber-500/40 bg-amber-500/[0.09]" : "border-primary/15 bg-primary/[0.045]",
          f.due && "ring-1 ring-amber-500",
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <BellRing className={cn("size-4 shrink-0", counts.due > 0 ? "text-amber-500" : "text-primary")} />
          <span className="text-sm font-semibold">
            {counts.due > 0 ? `${counts.due} متابعة محتاجة اهتمام النهارده` : "مفيش متابعات عليك النهارده"}
          </span>
        </span>
        <span className="text-xs text-muted-foreground">
          {f.due ? "اعرض القائمة كلها" : counts.due > 0 ? "اضغط لعرض المتابعات" : "المتابعات المجدولة هتظهر هنا"}
        </span>
      </button>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {([
          { label: "إجمالي العملاء", count: mine.length, icon: Users, color: "text-primary", surface: "border-primary/45 bg-primary/[0.085]", stage: "" as LeadFilter["stage"] },
          { label: "جديد", count: counts.new, icon: UserRoundPlus, color: "text-sky-500", surface: "border-sky-500/25 bg-sky-500/[0.045]", stage: "new" as LeadFilter["stage"] },
          { label: "الشغالين", count: activeCount, icon: Phone, color: "text-cyan-500", surface: "border-cyan-500/25 bg-cyan-500/[0.04]", stage: "open" as LeadFilter["stage"] },
          { label: "عروض أسعار", count: counts.quote, icon: Handshake, color: "text-amber-500", surface: "border-amber-500/25 bg-amber-500/[0.045]", stage: "quote" as LeadFilter["stage"] },
          { label: "اتحول لعميل", count: counts.won, icon: CircleCheck, color: "text-emerald-500", surface: "border-emerald-500/25 bg-emerald-500/[0.045]", stage: "won" as LeadFilter["stage"] },
          { label: "متابعات مستحقة", count: counts.due, icon: ClockAlert, color: "text-rose-500", surface: "border-rose-500/25 bg-rose-500/[0.045]", stage: "" as LeadFilter["stage"], due: true },
        ]).map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => set({ stage: k.stage, due: k.due ? "due" : "" })}
            aria-label={`${k.label}: ${k.count}`}
            className={cn(
              "min-w-0 rounded-2xl border p-3 text-start shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary",
              k.surface,
            )}
          >
            <div className="flex min-w-0 items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
              <span className="min-w-0 leading-5">{k.label}</span>
              <k.icon className={cn("size-4 shrink-0", k.color)} />
            </div>
            <p className={cn("mt-1.5 text-2xl font-extrabold tabular-nums",k.color)}>{k.count.toLocaleString("en-US")}</p>
          </button>
        ))}
      </div>
      <section aria-label="البحث والتصفية" className="rounded-2xl border border-primary/20 bg-card/95 p-2.5 shadow-sm">
        <div className="grid min-w-0 grid-cols-1 items-center gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_170px_170px_auto]">
          <div className="relative min-w-0 sm:col-span-2 xl:col-span-1">
            <Search className="pointer-events-none absolute start-3 top-3 size-4 text-muted-foreground" />
            <Input
              value={f.q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="ابحث بالاسم، التليفون، الشركة أو المدينة..."
              aria-label="ابحث في العملاء المحتملين"
              className="h-10 bg-background ps-9"
            />
          </div>
          <NativeSelect className="h-10 min-w-0 w-full bg-background" value={f.owner} onChange={(e) => set({ owner: e.target.value })}>
            <option value="">{d.can_manage ? "كل الموظفين" : "بتوعي والمش متوزعين"}</option>
            <option value="me">بتوعي بس</option>
            <option value="none">مش متوزعين</option>
            {d.can_manage && d.staff.map((staff) => <option key={staff.id} value={staff.id}>{staff.name}</option>)}
          </NativeSelect>
          {srcs.length > 0 && (
            <NativeSelect className="h-10 min-w-0 w-full bg-background" value={f.source} onChange={(e) => set({ source: e.target.value })}>
              <option value="">كل المصادر</option>
              {srcs.map((src) => <option key={src} value={src}>{src}</option>)}
            </NativeSelect>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-10 w-full shrink-0 sm:w-auto xl:w-max"
            onClick={() => { setF(EMPTY_FILTER); setLimit(PAGE); }}
          ><RotateCcw className="size-4" /> إعادة ضبط</Button>
        </div>
      </section>
      <section aria-label="مراحل العملاء" className="flex min-w-0 items-center gap-1.5 overflow-x-auto rounded-xl border border-primary/15 bg-card/80 p-2 [scrollbar-width:thin]">
        {chip("", "الكل", mine.length)}
        {chip("open", "الشغالين", counts.open)}
        {STAGES.map((stage) => chip(stage.key, stage.label, counts[stage.key], dotTone(stage.key)))}
        <span className="ms-auto text-xs text-muted-foreground">ظاهر {shown.length} من {mine.length}</span>
      </section>
      {d.can_manage && picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3 text-sm">
          <span className="font-medium">{picked.length} متعلّمين</span>
          <span className="text-muted-foreground">حوّلهم لـ</span>
          <NativeSelect className="h-8 w-auto" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">— مش متوزعين —</option>
            {d.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
          <Button size="sm" disabled={assign.isPending} onClick={() => assign.mutate()}>
            حوّل
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
            إلغاء
          </Button>
        </div>
      )}

      <div dir="ltr" className="grid min-w-0 grid-cols-1 items-start gap-3">
        <div dir="rtl" className="order-1 min-w-0">
      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-card/75 p-10 text-center text-muted-foreground">
          {d.leads.length === 0
            ? "لسه مفيش عملاء محتملين. ارفع شيت أو ضيف واحد."
            : "مفيش حد بالفلتر ده."}
        </div>
      ) : (
        <div className="vx-card min-w-0 overflow-hidden rounded-2xl border border-primary/25 bg-card shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1010px] text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  {d.can_manage && (
                    <th className="w-8 px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label="علّم الكل"
                        checked={
                          picked.length > 0 &&
                          shown.slice(0, limit).every((l) => picked.includes(l.id))
                        }
                        onChange={(e) =>
                          setPicked(
                            e.target.checked
                              ? shown
                                  .slice(0, limit)
                                  .filter((l) => l.stage !== "won")
                                  .map((l) => l.id)
                              : [],
                          )
                        }
                      />
                    </th>
                  )}
                  <th className="px-3 py-2 text-start font-medium">العميل</th>
                  <th className="px-3 py-2 text-start font-medium">التليفون</th>
                  <th className="px-3 py-2 text-start font-medium">المرحلة</th>
                  <th className="px-3 py-2 text-start font-medium">المكالمة الجاية</th>
                  <th className="px-3 py-2 text-start font-medium">آخر نتيجة</th>
                  <th className="px-3 py-2 text-start font-medium">آخر ملاحظة</th>
                  <th className="px-3 py-2 text-start font-medium">المسؤول</th>
                  <th className="px-3 py-2 text-start font-medium">الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, limit).map((l) => {
                  const due = dueState(l);
                  return (
                    <tr
                      key={l.id}
                      onClick={() => onOpen(l.id)}
                      className={cn("cursor-pointer border-t border-border/50 transition-all hover:bg-primary/[0.075] focus-within:bg-primary/[0.075]", (due === "today" || due === "late") && "bg-amber-500/[0.035]")}
                    >
                      {d.can_manage && (
                        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`علّم ${l.company}`}
                            disabled={l.stage === "won"}
                            checked={picked.includes(l.id)}
                            onChange={(e) =>
                              setPicked((p) =>
                                e.target.checked ? [...p, l.id] : p.filter((x) => x !== l.id),
                              )
                            }
                          />
                        </td>
                      )}
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          className="block min-w-0 text-start font-semibold leading-5 hover:text-primary focus-visible:rounded focus-visible:outline-2 focus-visible:outline-primary"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpen(l.id);
                          }}
                          aria-label={`افتح ملف ${l.company}`}
                        >
                          {l.company}
                        </button>
                        <p className="text-xs text-muted-foreground">
                          {[l.contact_name, l.city, l.source].filter(Boolean).join(" · ")}
                        </p>
                      </td>
                      <td className="px-3 py-2 tabular-nums" dir="ltr">
                        <a
                          href={`tel:${l.phone.replace(/[^\d+]/g, "")}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 hover:text-primary"
                        >
                          <Phone className="size-3" />
                          {l.phone}
                        </a>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
                            stageTone(l.stage),
                          )}
                        >
                          {STAGE_LABEL[l.stage]}
                        </span>
                        {l.stage === "won" && l.party_code && (
                          <span className="ms-1 text-xs text-muted-foreground">{l.party_code}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {l.next_call_at ? (
                          <span
                            className={cn(
                              "text-xs",
                              due === "late" && "font-semibold text-bad",
                              due === "today" && "font-semibold text-amber-700 dark:text-amber-300",
                            )}
                          >
                            {due === "late" ? "متأخر · " : due === "today" ? "النهارده · " : ""}
                            {when(l.next_call_at)}
                          </span>
                        ) : l.stage === "won" || l.stage === "lost" ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <span className="text-xs text-amber-700 dark:text-amber-300">
                            مفيش ميعاد
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">
                        {l.last_call_at ? (
                          <>
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 font-semibold",
                                outcomeTone(l.last_outcome),
                              )}
                            >
                              {OUTCOME_LABEL[l.last_outcome] ?? ""}
                            </span>
                            <span className="mt-1 block text-muted-foreground">
                              {when(l.last_call_at)} · {l.calls} مكالمة
                            </span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">لسه</span>
                        )}
                      </td>
                      <td className="min-w-40 max-w-64 px-3 py-2 text-xs">
                        {l.last_note ? (
                          <span className="line-clamp-2" title={l.last_note}>
                            {l.last_note}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">
                        {l.owner_name ?? <span className="text-muted-foreground">مش متوزع</span>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1">
                          <button type="button" title="عرض ملف العميل" aria-label={`عرض ملف ${l.company}`}
                            onClick={() => onOpen(l.id)}
                            className="grid size-8 place-items-center rounded-lg border border-primary/20 text-primary transition-colors hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary"
                          ><Eye className="size-4" /></button>
                          <a href={`tel:${l.phone.replace(/[^\d+]/g, "")}`} title="اتصل بالعميل"
                            aria-label={`اتصل بـ ${l.company}`}
                            className="grid size-8 place-items-center rounded-lg border border-primary/20 text-primary transition-colors hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary"
                          ><Phone className="size-4" /></a>
                          <button type="button" title="تنظيم المتابعة" aria-label={`متابعة ${l.company}`}
                            onClick={() => onOpen(l.id)}
                            className="grid size-8 place-items-center rounded-lg border border-primary/20 text-primary transition-colors hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary"
                          ><CalendarClock className="size-4" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t bg-muted/15 px-4 py-3 text-xs text-muted-foreground">
            <span>
              {Math.min(limit, shown.length)} من {shown.length}
            </span>
            {shown.length > limit && (
              <Button size="sm" variant="ghost" onClick={() => setLimit((n) => n + PAGE * 2)}>
                اعرض أكتر
              </Button>
            )}
          </div>
        </div>
      )}
        </div>
        <aside dir="rtl" aria-label="تحليلات العملاء والمتابعات" className="order-2 grid min-w-0 gap-3 md:grid-cols-2">
          <section className="rounded-2xl border border-primary/25 bg-card p-3.5 shadow-sm">
            <h3 className="mb-3 flex items-center gap-2 border-b border-border/60 pb-2.5 text-sm font-bold">
              <ChartPie className="size-4 text-primary" /> توزيع العملاء حسب المرحلة
            </h3>
            <div className="flex min-w-0 flex-wrap items-center justify-center gap-3">
              <div
                className="relative size-32 shrink-0 rounded-full sm:size-36"
                style={{ background: chartBackground }}
                role="img"
                aria-label={`توزيع ${chartTotal} عميل محتمل حسب المرحلة`}
              >
                <div className="absolute inset-[21%] flex flex-col items-center justify-center rounded-full bg-card text-center">
                  <span className="text-xl font-extrabold tabular-nums">{chartTotal}</span>
                  <span className="text-[10px] text-muted-foreground">عميل محتمل</span>
                </div>
              </div>
              <ul className="min-w-0 flex-1 space-y-1.5">
                {stageChart.filter((stage) => stage.count > 0).map((stage) => (
                  <li key={stage.key} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="size-2 shrink-0 rounded-full" style={{backgroundColor: chartColors[stage.key]}} />
                      <span className="min-w-0">{stage.label}</span>
                    </span>
                    <strong className="shrink-0 tabular-nums">{stage.count}</strong>
                  </li>
                ))}
                {chartTotal === 0 && <li className="text-xs text-muted-foreground">لا توجد بيانات بعد.</li>}
              </ul>
            </div>
          </section>
          <section className="rounded-2xl border border-primary/25 bg-card p-3.5 shadow-sm">
            <h3 className="mb-3 flex items-center gap-2 border-b border-border/60 pb-2.5 text-sm font-bold">
              <CalendarClock className="size-4 text-primary" /> متابعات اليوم
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-primary/15 bg-primary/[0.06] p-3">
                <span className="text-xs text-muted-foreground">اليوم</span>
                <p className="mt-1 text-xl font-extrabold tabular-nums text-primary">{todayFollowups}</p>
              </div>
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.055] p-3">
                <span className="text-xs text-muted-foreground">متأخرة</span>
                <p className="mt-1 text-xl font-extrabold tabular-nums text-rose-500">{overdue}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => set({ due: "due", stage: "" })}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/35 bg-primary/15 px-3 py-2.5 text-sm font-bold text-primary transition-colors hover:bg-primary/25 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <BellRing className="size-4" /> عرض المتابعات {followUps.length > 0 ? `(${followUps.length})` : ""}
            </button>
          </section>
          <div className="md:col-span-2"><BrowserAlerts /></div>
        </aside>
      </div>
    </div>
  );
}

const dotTone = (s: Stage) =>
  ({
    new: "bg-slate-400",
    contacted: "bg-sky-500",
    interested: "bg-emerald-500",
    quote: "bg-violet-500",
    later: "bg-amber-500",
    won: "bg-emerald-700",
    lost: "bg-rose-500",
  })[s];

const PRESETS = [
  ["today", "النهارده"],
  ["week", "الأسبوع ده"],
  ["month", "الشهر ده"],
  ["last", "الشهر اللي فات"],
  ["year", "السنة دي"],
] as const;

function ReportView({ canManage }: { canManage: boolean }) {
  const [range, setRange] = useState<[string, string]>(() => presetRange("month"));
  const [preset, setPreset] = useState<string>("month");
  const q = useQuery(reportQuery(range[0], range[1]));
  const r = q.data;
  const t = r ? reportTotals(r.staff) : null;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setPreset(k);
              setRange(presetRange(k));
            }}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm",
              preset === k
                ? "border-primary bg-primary-solid text-primary-foreground"
                : "bg-card hover:bg-muted",
            )}
          >
            {l}
          </button>
        ))}
        <span className="flex items-center gap-1 text-sm">
          <Input
            type="date"
            className="h-9 w-auto"
            value={range[0]}
            max={range[1]}
            onChange={(e) => {
              setPreset("");
              setRange([e.target.value, range[1]]);
            }}
          />
          <span className="text-muted-foreground">لـ</span>
          <Input
            type="date"
            className="h-9 w-auto"
            value={range[1]}
            min={range[0]}
            onChange={(e) => {
              setPreset("");
              setRange([range[0], e.target.value]);
            }}
          />
        </span>
      </div>
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !r || !t ? (
        <Loading label="جارٍ تحميل التقارير" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="مكالمات" value={t.calls} />
            <Tile
              label="ردّوا"
              value={t.answered}
              sub={`${pct(t.answered, t.calls)}% من المكالمات`}
            />
            <Tile label="عملاء اتكلموا" value={t.leads_called} />
            <Tile
              label="مهتمين"
              value={t.interested}
              sub={`${pct(t.interested, t.leads_called)}% من اللي اتكلموا`}
            />
            <Tile label="عروض أسعار" value={t.quotes} />
            <Tile
              label="اتقفلوا — بقوا عملاء"
              value={t.won}
              sub={`نسبة التحويل ${pct(t.won, t.leads_called)}%`}
              strong
            />
          </div>

          <section className="vx-card overflow-hidden">
            <header className="flex items-center gap-2 border-b px-5 py-3">
              <Users className="size-4 text-primary" />
              <h2 className="font-semibold">{canManage ? "كل موظف" : "أرقامي"}</h2>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    {[
                      "الموظف",
                      "مكالمات",
                      "ردّوا",
                      "مردوش",
                      "عملاء اتكلموا",
                      "مهتمين",
                      "مش مهتمين",
                      "عروض",
                      "اتقفلوا",
                      "التحويل",
                      "شغالين معاه",
                      "متابعات متأخرة",
                    ].map((h) => (
                      <th key={h} className="whitespace-nowrap px-3 py-2 text-start font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {r.staff.map((s) => (
                    <tr key={s.id} className="border-t">
                      <td className="whitespace-nowrap px-3 py-2 font-medium">
                        {canManage ? (
                          <Link
                            to="/staff-report"
                            search={{ id: s.id }}
                            className="hover:text-primary hover:underline"
                          >
                            {s.name}
                          </Link>
                        ) : (
                          s.name
                        )}
                      </td>
                      <td className="px-3 py-2">{s.calls}</td>
                      <td className="px-3 py-2">{s.answered}</td>
                      <td className="px-3 py-2 text-muted-foreground">{s.no_answer}</td>
                      <td className="px-3 py-2">{s.leads_called}</td>
                      <td className="px-3 py-2 text-emerald-700 dark:text-emerald-300">
                        {s.interested}
                      </td>
                      <td className="px-3 py-2 text-rose-700 dark:text-rose-300">
                        {s.not_interested}
                      </td>
                      <td className="px-3 py-2">{s.quotes}</td>
                      <td className="px-3 py-2 font-semibold">{s.won}</td>
                      <td className="px-3 py-2">{pct(s.won, s.leads_called)}%</td>
                      <td className="px-3 py-2">{s.open}</td>
                      <td className={cn("px-3 py-2", s.due > 0 && "font-semibold text-bad")}>
                        {s.due}
                      </td>
                    </tr>
                  ))}
                  {r.staff.length === 0 && (
                    <tr>
                      <td colSpan={12} className="px-3 py-6 text-center text-muted-foreground">
                        مفيش مكالمات في الفترة دي.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-3">
            <section className="vx-card p-5">
              <h2 className="mb-3 font-semibold">العملاء المحتملين في كل مرحلة</h2>
              <Funnel stages={r.stages} />
            </section>
            {canManage && (
              <section className="vx-card overflow-hidden">
                <h2 className="border-b px-5 py-3 font-semibold">حسب المصدر</h2>
                <table className="w-full text-sm tabular-nums">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 text-start font-medium">المصدر</th>
                      <th className="px-2 py-2 text-start font-medium">العدد</th>
                      <th className="px-2 py-2 text-start font-medium">اتقفلوا</th>
                      <th className="px-2 py-2 text-start font-medium">شغالين</th>
                      <th className="px-2 py-2 text-start font-medium">التحويل</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.sources.map((s) => (
                      <tr key={s.source} className="border-t">
                        <td className="px-4 py-1.5">{s.source || "من غير مصدر"}</td>
                        <td className="px-2 py-1.5">{s.leads}</td>
                        <td className="px-2 py-1.5 font-semibold">{s.won}</td>
                        <td className="px-2 py-1.5">{s.open}</td>
                        <td className="px-2 py-1.5">{pct(s.won, s.leads)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
            {canManage && (
              <section className="vx-card p-5">
                <h2 className="mb-3 font-semibold">ليه مش مهتمين؟</h2>
                {r.reasons.length === 0 ? (
                  <p className="text-sm text-muted-foreground">مفيش أسباب متسجلة.</p>
                ) : (
                  <ul className="space-y-2">
                    {r.reasons.map((x) => {
                      const max = Math.max(...r.reasons.map((y) => y.count));
                      return (
                        <li key={x.reason} className="text-sm">
                          <div className="flex justify-between gap-2">
                            <span className="truncate">{x.reason}</span>
                            <span className="tabular-nums text-muted-foreground">{x.count}</span>
                          </div>
                          <div className="mt-1 h-1.5 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-rose-500"
                              style={{ width: `${(100 * x.count) / max}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Tile({
  label,
  value,
  sub,
  strong,
}: {
  label: string;
  value: number;
  sub?: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        strong ? "border-emerald-600 bg-emerald-600 text-white" : "bg-card",
      )}
    >
      <p className={cn("text-sm", strong ? "text-white/85" : "text-muted-foreground")}>{label}</p>
      <p className="tabular mt-1 text-2xl font-bold">{value}</p>
      {sub && (
        <p className={cn("mt-0.5 text-xs", strong ? "text-white/80" : "text-muted-foreground")}>
          {sub}
        </p>
      )}
    </div>
  );
}

function Funnel({ stages }: { stages: Partial<Record<Stage, number>> }) {
  const max = Math.max(1, ...STAGES.map((s) => stages[s.key] ?? 0));
  return (
    <ul className="space-y-2">
      {STAGES.map((s) => {
        const n = stages[s.key] ?? 0;
        return (
          <li key={s.key} className="flex items-center gap-2 text-sm">
            <span className="w-32 shrink-0 truncate">{s.label}</span>
            <span className="h-5 flex-1 rounded bg-muted">
              <span
                className={cn("block h-full rounded", dotTone(s.key))}
                style={{ width: `${(100 * n) / max}%` }}
              />
            </span>
            <span className="w-8 text-end tabular-nums">{n}</span>
          </li>
        );
      })}
      <li className="flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
        <UserRoundCheck className="size-3.5" />
        «اتقفل» = اتحول لعميل في السيستم ويقدر يتحجز له.
      </li>
    </ul>
  );
}

/** Offer the browser's own notifications once, so call reminders show even in another tab. */
function BrowserAlerts() {
  const [perm, setPerm] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );
  if (perm !== "default") return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed p-3 text-sm">
      <span>عايز السيستم يفكّرك بالمكالمة حتى لو فاتح صفحة تانية؟</span>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          void Notification.requestPermission().then(setPerm, () => setPerm("denied"));
        }}
      >
        <BellRing className="size-4" />
        شغّل تنبيهات المتصفح
      </Button>
    </div>
  );
}
