import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { listAudit } from "@/features/access/access.functions";
import { DataTable } from "@/components/app/ui";

const options = queryOptions({ queryKey: ["access-audit"], queryFn: () => listAudit() });
export const Route = createFileRoute("/_authenticated/audit")({
  loader: ({ context }) => context.queryClient.ensureQueryData(options),
  head: () => ({
    meta: [
      { title: "سجل التدقيق — Valley X" },
      { name: "description", content: "سجل إجراءات الحسابات والصلاحيات." },
      { property: "og:title", content: "سجل التدقيق — Valley X" },
      { property: "og:description", content: "سجل إجراءات الحسابات والصلاحيات." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Audit,
});
function Audit() {
  const { data } = useSuspenseQuery(options);
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">سجل التدقيق</h1>
      <DataTable
        rows={data}
        empty={<p className="py-10 text-muted-foreground">لا توجد إجراءات مسجلة.</p>}
        columns={[
          { key: "action", header: "الإجراء", cell: (r) => r.action },
          { key: "actor", header: "المستخدم", cell: (r) => r.actor?.full_name ?? "—" },
          { key: "entity", header: "السجل", cell: (r) => r.entity },
          {
            key: "time",
            header: "التاريخ",
            cell: (r) => new Date(r.created_at).toLocaleString("ar-EG"),
          },
        ]}
      />
    </>
  );
}
