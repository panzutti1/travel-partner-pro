// «الإلغاء»: the money of cancelled bookings, decided by finance or the general manager.
import { createFileRoute } from "@tanstack/react-router";
import { CancellationsPage } from "@/features/cancellations/CancellationsPage";

type SearchParams = { tab?: "done" };

export const Route = createFileRoute("/_authenticated/cancellations")({
  validateSearch: (s: Record<string, unknown>): SearchParams =>
    s["tab"] === "done" ? { tab: "done" } : {},
  head: () => ({
    meta: [
      { title: "الإلغاء — Valley X" },
      {
        name: "description",
        content: "تسوية فلوس الحجوزات الملغاة: الغرامة، المورد، ورد فلوس العميل.",
      },
    ],
  }),
  component: Page,
});

function Page() {
  const s = Route.useSearch();
  return <CancellationsPage tab={s.tab === "done" ? "done" : "pending"} />;
}
