// «تأكيد التحويلات»: the page lives in `features/transfer-checks/ChecksPage.tsx` (the «طلبات التحويل» look).
import { createFileRoute } from "@tanstack/react-router";
import type { TransferStatus } from "@/features/hotel-bookings/api";
import { TransferChecksPage } from "@/features/transfer-checks/ChecksPage";

type SearchParams = { status?: TransferStatus };

export const Route = createFileRoute("/_authenticated/transfer-checks")({
  validateSearch: (s: Record<string, unknown>): SearchParams =>
    s["status"] === "confirmed" || s["status"] === "rejected" || s["status"] === "pending"
      ? { status: s["status"] }
      : {},
  head: () => ({
    meta: [
      { title: "تأكيد التحويلات — Valley X" },
      {
        name: "description",
        content: "الحسابات تؤكد وصول التحويلات البنكية المسجلة على حجوزات الفنادق.",
      },
    ],
  }),
  component: Page,
});

function Page() {
  const { status } = Route.useSearch();
  return <TransferChecksPage initial={status ?? "pending"} />;
}
