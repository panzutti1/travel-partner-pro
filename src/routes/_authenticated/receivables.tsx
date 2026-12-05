import { createFileRoute } from "@tanstack/react-router";
import { CollectionBoard } from "@/features/receivables/CollectionBoard";

// «متابعة التحصيل»: who owes us, how late (aging), reminders on WhatsApp, promises, instalments and payments —
// the page lives in `features/receivables/CollectionBoard.tsx` (owner's reference look, 2026-12-05).
export const Route = createFileRoute("/_authenticated/receivables")({
  head: () => ({
    meta: [
      { title: "متابعة التحصيل — Valley X" },
      { name: "description", content: "أعمار ديون العملاء والتذكير بالواتساب." },
    ],
  }),
  component: CollectionBoard,
});
