import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { Loading } from "@/components/app/ui";
import { CompanyDashboard } from "@/features/kpis/CompanyDashboard";
import { HomeTop } from "@/features/home/HomeTop";
import { Card, MonthPicker, PersonPanel } from "@/features/kpis/components";
import { myDeptQuery } from "@/features/kpis/api";
import { MyTargets } from "@/features/strategy/MyTargets";
import { MyDecisions } from "@/features/strategy/MyDecisions";
import { MarksToday } from "@/features/hr/MarksToday";
import { deptLabel, monthLabel, monthStart } from "@/features/kpis/model";

export const Route = createFileRoute("/_authenticated/workspace")({
  head: () => ({
    meta: [
      { title: "الرئيسية — Valley X" },
      { name: "description", content: "لوحة الشركة ومؤشرات الأداء." },
    ],
  }),
  component: Workspace,
});

function Workspace() {
  const { profile, allows } = useAuth();
  const name = profile?.full_name ?? "";
  return (
    <div className="space-y-8">
      <HomeTop name={name} />
      {/* «حضور النهارده» for whoever is responsible for staff without an account (owner 2026-12-02) */}
      <MarksToday />
      {allows("kpis.view_all") ? <CompanyDashboard name={name} inHome /> : <MyDashboard />}
    </div>
  );
}

/** An employee's home: his own performance only — no colleagues, no ranking, no department figures (owner 2026-11-30:
 *  «هو ما يشوفش شغل موظفين تانيين، هو بس وشغله بس»). What the GM asks of him and his plan targets sit on top. */
function MyDashboard() {
  const { profile } = useAuth();
  const { tr } = useI18n();
  const max = monthStart();
  const [month, setMonth] = useState(max);
  const dept = useQuery(myDeptQuery);
  const first = (profile?.full_name ?? "").split(/\s+/)[0];
  return (
    <div className="space-y-5">
      <MyDecisions />
      <MyTargets />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold leading-tight">
            {tr(`أداؤك يا ${first}`, `Your performance, ${first}`)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {tr("أداؤك في", "Your performance in")} {monthLabel(month)}
            {dept.data && ` — ${deptLabel(dept.data)}`}
          </p>
        </div>
        <MonthPicker month={month} onChange={setMonth} max={max} />
      </div>
      {dept.isLoading ? (
        <Loading label={tr("جارٍ التحميل", "Loading")} />
      ) : !dept.data ? (
        <Card>
          <p className="text-sm text-muted-foreground">
            {tr(
              "حسابك غير مرتبط بإدارة لها مؤشرات أداء بعد. اطلب من المدير العام تحديد إدارتك.",
              "Your account is not linked to a department with KPIs yet. Ask the general manager to set it.",
            )}
          </p>
        </Card>
      ) : (
        <div className="vx-card">
          <PersonPanel userId={null} month={month} />
        </div>
      )}
    </div>
  );
}
