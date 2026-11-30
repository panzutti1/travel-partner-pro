import { createFileRoute } from "@tanstack/react-router";
import { ChequesPage, CHEQUE_TABS } from "@/features/cheques/ChequesPage";

type SearchParams = { status?: string };

export const Route = createFileRoute("/_authenticated/cheques")({
  validateSearch: (s: Record<string, unknown>): SearchParams =>
    typeof s["status"] === "string" && CHEQUE_TABS.some((t) => t.key === s["status"])
      ? { status: s["status"] }
      : {},
  head: () => ({
    meta: [
      { title: "الشيكات — Valley X" },
      {
        name: "description",
        content: "شيكات العملاء: الاستلام، الحافظة، الإيداع، الصرف والارتداد.",
      },
    ],
  }),
  component: ChequesRoute,
});

function ChequesRoute() {
  const { status = "" } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ChequesPage
      status={status}
      onStatus={(s) => void navigate({ search: s ? { status: s } : {}, replace: true })}
    />
  );
}
