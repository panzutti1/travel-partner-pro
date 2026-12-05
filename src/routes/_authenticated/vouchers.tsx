import { createFileRoute } from "@tanstack/react-router";
import { FinVouchersPage } from "@/features/fin-vouchers/FinVouchersPage";

type Search = { doc?: string };

export const Route = createFileRoute("/_authenticated/vouchers")({
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s["doc"] === "string" ? { doc: s["doc"] } : {},
  head: () => ({
    meta: [
      { title: "سندات القبض والصرف — Valley X" },
      {
        name: "description",
        content: "تحصيل من العملاء، صرف للموردين، ردود، دفع مباشر للفنادق، تحويلات وقيود عكسية.",
      },
      { property: "og:title", content: "سندات القبض والصرف — Valley X" },
      {
        property: "og:description",
        content: "تحصيل من العملاء، صرف للموردين، ردود، دفع مباشر للفنادق، تحويلات وقيود عكسية.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Vouchers,
});

function Vouchers() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <FinVouchersPage
      doc={search.doc}
      onDoc={(id) => void navigate({ search: id ? { doc: id } : {}, replace: true })}
    />
  );
}
