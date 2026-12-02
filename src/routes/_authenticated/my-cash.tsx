import { createFileRoute } from "@tanstack/react-router";
import { MyCashPage } from "@/features/my-cash/MyCashPage";

// «خزنتي» (owner 2026-12-02): the employee the general manager made responsible for a cashbox / bank account.
// No permission gate here: the server returns only the caller's own accounts (an empty list for anyone else).
export const Route = createFileRoute("/_authenticated/my-cash")({
  head: () => ({
    meta: [
      { title: "خزنتي — Valley X" },
      { name: "description", content: "الخزنة أو الحساب اللي إنت مسؤول عنه: الرصيد والحركات وتأكيد الفلوس الداخلة." },
    ],
  }),
  component: MyCashPage,
});
