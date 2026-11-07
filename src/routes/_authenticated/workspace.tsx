import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { Loading } from "@/components/app/ui";
import { CompanyDashboard } from "@/features/kpis/CompanyDashboard";
import { HomeTop } from "@/features/home/HomeTop";
import {
  Card,
  Leaderboard,
  MonthPicker,
  PersonPanel,
  PersonSheet,
} from "@/features/kpis/components";
import { myDeptQuery, teamQuery } from "@/features/kpis/api";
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
      {allows("kpis.view_all") ? <CompanyDashboard name={name} inHome /> : <MyDashboard />}
    </div>
  );
}

function MyDashboard() {
  const { profile } = useAuth();
  const { tr } = useI18n();
  const max = monthStart();
  const [month, setMonth] = useState(max);
  const [open, setOpen] = useState<string | null>(null);
  const dept = useQuery(myDeptQuery);
  const team = useQuery({ ...teamQuery(dept.data ?? null, month, true), enabled: !!dept.data });
  const first = (profile?.full_name ?? "").split(/\s+/)[0];
  return (
    <div className="space-y-5">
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
        <div className="grid gap-5 xl:grid-cols-12">
          <div className="vx-card xl:col-span-8">
            <PersonPanel userId={null} month={month} />
          </div>
          <Card
            title={tr(`ترتيب ${deptLabel(dept.data)}`, `${deptLabel(dept.data)} ranking`)}
            className="xl:col-span-4"
            action={
              <Link
                to="/kpis"
                className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
              >
                {tr("الإدارة", "Department")} <ChevronLeft className="size-4 ltr:rotate-180" />
              </Link>
            }
          >
            {team.data ? (
              <Leaderboard
                rows={team.data}
                onOpen={(id) => id === profile?.id && setOpen(id)}
                limit={10}
              />
            ) : (
              <Loading label={tr("جارٍ التحميل", "Loading")} />
            )}
          </Card>
        </div>
      )}
      {open && <PersonSheet userId={open} month={month} onClose={() => setOpen(null)} />}
    </div>
  );
}
