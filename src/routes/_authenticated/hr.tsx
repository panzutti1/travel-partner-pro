import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/ui";
import { HrPage } from "@/features/hr/HrPage";

// الموارد البشرية: attendance by location, leaves, employee files, settings.
export const Route = createFileRoute("/_authenticated/hr")({
  head: () => ({
    meta: [
      { title: "الموارد البشرية — Valley X" },
      { name: "description", content: "الحضور والانصراف بالموقع، الإجازات، وملفات الموظفين." },
    ],
  }),
  component: HrRoute,
});

function HrRoute() {
  return (
    <>
      <PageHeader
        title="الموارد البشرية"
        description="سجّل حضورك وانصرافك من موبايلك (بالموقع)، اطلب إجازة، وشوف رصيدك. المديرين بيتابعوا فريقهم ويوافقوا على الطلبات، والإدارة بتظبط الدوام وموقع الشركة."
      />
      <HrPage />
    </>
  );
}
