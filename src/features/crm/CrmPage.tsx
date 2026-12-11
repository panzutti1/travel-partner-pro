// «العملاء المحتملين» (owner 2026-11-21): the sales team's call list. Lists come from sheets or one by one,
// every lead has one owner, each call is one tap, follow-ups come first, and a closed deal becomes a customer.
// Redesign 2026-12-11 (owner's orange-and-white reference): five views on one page — نظرة عامة · العملاء
// المحتملين (`?tab=list`, the default) · مراحل البيع · المتابعات · التقارير (`?tab=report`) — and the lead drawer
// (`?open=`). UI only: every read and write is still the crm_* RPCs, every rule stays on the server.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarClock,
  FileSpreadsheet,
  KanbanSquare,
  LayoutDashboard,
  List,
  Plus,
  RefreshCw,
  Shuffle,
  UsersRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ErrorBox, Loading } from "@/components/app/ui";
import { crmKeys, leadsQuery } from "./api";
import { EMPTY_FILTER, type LeadFilter, type MoveIntent } from "./model";
import { LeadPanel } from "./LeadPanel";
import { LeadForm } from "./LeadForm";
import { ImportDialog } from "./ImportDialog";
import { DistributeDialog } from "./DistributeDialog";
import { LeadsList } from "./LeadsList";
import { Overview } from "./Overview";
import { Pipeline } from "./Pipeline";
import { FollowUps } from "./FollowUps";
import { ReportView } from "./Reports";
import { clock, useCrmText } from "./ui";

export type CrmTab = "overview" | "list" | "pipeline" | "followups" | "report";
export const CRM_TABS: CrmTab[] = ["overview", "list", "pipeline", "followups", "report"];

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
  const { tr, lang, dir } = useCrmText();
  const qc = useQueryClient();
  const q = useQuery(leadsQuery);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [sharing, setSharing] = useState<string[] | null>(null);
  const [filter, setFilter] = useState<LeadFilter>(EMPTY_FILTER);
  /** a pipeline move: open the lead with the matching action ready */
  const [intent, setIntent] = useState<MoveIntent | null>(null);
  const d = q.data;
  const openLead = (id: string | undefined, i: MoveIntent | null = null) => {
    setIntent(i);
    onOpen(id);
  };

  /** a card on another view opens the list with its filter */
  const showList = (p: Partial<LeadFilter>) => {
    setFilter({ ...EMPTY_FILTER, stage: "", ...p });
    onTab("list");
  };

  const tabs: [CrmTab, string, typeof List][] = [
    ["overview", tr("نظرة عامة", "Overview"), LayoutDashboard],
    ["list", tr("العملاء المحتملين", "Leads"), List],
    ["pipeline", tr("مراحل البيع", "Pipeline"), KanbanSquare],
    ["followups", tr("المتابعات", "Follow-ups"), CalendarClock],
    ["report", tr("التقارير", "Reports"), BarChart3],
  ];

  const [title, subtitle, TitleIcon] = (
    {
      overview: [
        tr("لوحة العملاء المحتملين", "Leads dashboard"),
        tr(
          "نظرة عامة على أداء المبيعات وتحويل العملاء المحتملين.",
          "An overview of sales and lead conversion.",
        ),
        LayoutDashboard,
      ],
      list: [
        tr("العملاء المحتملين", "Sales leads"),
        tr(
          "إدارة وتتبع العملاء المحتملين وتحويلهم إلى عملاء فعليين.",
          "Track your leads and turn them into real customers.",
        ),
        UsersRound,
      ],
      pipeline: [
        tr("مراحل البيع (Pipeline)", "Sales pipeline"),
        tr(
          "تابع تقدّم العملاء المحتملين عبر مراحل البيع حتى التحويل.",
          "Follow each lead through the sales stages to conversion.",
        ),
        KanbanSquare,
      ],
      followups: [
        tr("المتابعات", "Follow-ups"),
        tr(
          "المكالمات المطلوبة النهارده والمتأخرة والجاية.",
          "Calls due today, overdue and coming up.",
        ),
        CalendarClock,
      ],
      report: [
        tr("التقارير والأداء", "Reports & performance"),
        tr(
          "تحليل أداء المبيعات ومصادر العملاء ومعدل التحويل.",
          "Sales performance, lead sources and conversion.",
        ),
        BarChart3,
      ],
    } as const
  )[tab];

  return (
    <div dir={dir} className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-orange-50 text-primary dark:bg-primary/15">
              <TitleIcon className="size-5" aria-hidden />
            </span>
            <h1 className="text-xl font-extrabold leading-tight sm:text-2xl">{title}</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAdding(true)}
            disabled={!d}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:opacity-50"
          >
            <Plus className="size-4" aria-hidden />
            {tr("إضافة عميل محتمل", "Add lead")}
          </button>
          <button
            type="button"
            onClick={() => setImporting(true)}
            disabled={!d}
            className="inline-flex h-10 items-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold shadow-sm transition hover:border-primary/40 disabled:opacity-50"
          >
            <FileSpreadsheet className="size-4 text-emerald-600" aria-hidden />
            {tr("استيراد Excel", "Import Excel")}
          </button>
          {d?.can_manage && (
            <button
              type="button"
              onClick={() => setSharing([])}
              className="inline-flex h-10 items-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold shadow-sm transition hover:border-primary/40"
            >
              <Shuffle className="size-4 text-primary" aria-hidden />
              {tr("توزيع العملاء", "Distribute leads")}
            </button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b">
        <nav
          aria-label={tr("عرض العملاء المحتملين", "CRM views")}
          className="-mb-px flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none]"
        >
          {tabs.map(([k, label, I]) => (
            <button
              key={k}
              type="button"
              aria-current={tab === k ? "page" : undefined}
              onClick={() => onTab(k)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors",
                tab === k
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <I className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        {q.dataUpdatedAt > 0 && (
          <button
            type="button"
            onClick={() => void qc.invalidateQueries({ queryKey: crmKeys.all })}
            className="mb-1.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            title={tr("تحديث البيانات", "Refresh")}
          >
            <RefreshCw className={cn("size-3.5", q.isFetching && "animate-spin")} aria-hidden />
            {tr("آخر تحديث: اليوم", "Last updated: today")}{" "}
            {clock(new Date(q.dataUpdatedAt).toISOString(), lang)}
          </button>
        )}
      </div>

      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !d ? (
        <Loading label={tr("جارٍ التحميل", "Loading")} />
      ) : tab === "overview" ? (
        <Overview data={d} onOpen={openLead} onShow={showList} onTab={onTab} />
      ) : tab === "pipeline" ? (
        <Pipeline data={d} onOpen={openLead} />
      ) : tab === "followups" ? (
        <FollowUps data={d} onOpen={openLead} />
      ) : tab === "report" ? (
        <ReportView data={d} />
      ) : (
        <LeadsList
          data={d}
          filter={filter}
          onFilter={setFilter}
          onOpen={openLead}
          onDistribute={(ids) => setSharing(ids)}
        />
      )}

      {open && d && (
        <LeadPanel
          id={open}
          canManage={d.can_manage}
          staff={d.staff}
          sources={d.leads}
          intent={intent}
          onClose={() => openLead(undefined)}
        />
      )}
      {adding && d && (
        <LeadForm
          lead={null}
          canManage={d.can_manage}
          staff={d.staff}
          me={d.me}
          sources={d.leads}
          onClose={() => setAdding(false)}
          onSaved={(id) => openLead(id)}
        />
      )}
      {importing && d && (
        <ImportDialog
          canManage={d.can_manage}
          staff={d.staff}
          known={d.leads}
          onClose={() => setImporting(false)}
        />
      )}
      {sharing && d && (
        <DistributeDialog data={d} picked={sharing} onClose={() => setSharing(null)} />
      )}
    </div>
  );
}
