// «إيصالات استلام نقدية»: every money-in to a cashbox with its printable cash receipt.
import { createFileRoute } from "@tanstack/react-router";
import { CashReceiptsPage } from "@/features/cash-receipts/CashReceiptsPage";

export const Route = createFileRoute("/_authenticated/cash-receipts")({
  head: () => ({
    meta: [
      { title: "إيصالات استلام نقدية — Valley X" },
      { name: "description", content: "كل فلوس دخلت الخزن الكاش، وإيصال استلام نقدية لكل واحدة." },
    ],
  }),
  component: CashReceiptsPage,
});
