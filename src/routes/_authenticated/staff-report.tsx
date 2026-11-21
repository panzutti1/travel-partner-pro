import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { StaffReportPage } from "@/features/staff/StaffReportPage";

type Search = { id?: string };

// «تقرير الموظفين» (owner 2026-11-21): the GM picks any employee and sees everything since he joined.
export const Route = createFileRoute("/_authenticated/staff-report")({
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s["id"] === "string" && /^[0-9a-f-]{36}$/i.test(s["id"]) ? { id: s["id"] } : {},
  head: () => ({
    meta: [
      { title: "تقرير الموظفين — Valley X" },
      {
        name: "description",
        content: "كل حاجة عن أي موظف من أول ما جه: مكالمات، حجوزات، فلوس، حضور.",
      },
    ],
  }),
  component: StaffReportRoute,
});

function StaffReportRoute() {
  const { allows } = useAuth();
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!(allows("kpis.view_all") || allows("crm.manage"))) return <NoAccess what="تقرير الموظفين" />;
  return <StaffReportPage id={s.id} onPick={(id) => void navigate({ search: { id } })} />;
}
