// «إيصالات صرف نقدية»: every money-out of a cashbox with its printable cash disbursement receipt.
import { createFileRoute } from "@tanstack/react-router";
import { CashPaymentsPage } from "@/features/cash-payments/CashPaymentsPage";

export const Route = createFileRoute("/_authenticated/cash-payments")({
  head: () => ({
    meta: [
      { title: "إيصالات صرف نقدية — Valley X" },
      { name: "description", content: "كل فلوس خرجت من الخزن الكاش، وإيصال صرف نقدية لكل واحدة." },
    ],
  }),
  component: CashPaymentsPage,
});
