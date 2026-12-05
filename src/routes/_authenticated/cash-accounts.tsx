import { createFileRoute } from "@tanstack/react-router";
import { AccountsPage } from "@/features/cash-accounts/AccountsPage";

export const Route = createFileRoute("/_authenticated/cash-accounts")({
  head: () => ({
    meta: [
      { title: "الخزن والحسابات — Valley X" },
      { name: "description", content: "الخزن النقدية والحسابات البنكية والمحافظ وماكينات الفيزا." },
      { property: "og:title", content: "الخزن والحسابات — Valley X" },
      {
        property: "og:description",
        content: "الخزن النقدية والحسابات البنكية والمحافظ وماكينات الفيزا.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountsPage,
});
