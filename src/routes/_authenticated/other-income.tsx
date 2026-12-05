import { createFileRoute } from "@tanstack/react-router";
import { todayCairo } from "@/features/finance/model";
import { OtherIncomePage } from "@/features/other-income/OtherIncomePage";

// «إيرادات أخرى»: money in that is not a booking — bank interest, a supplier's commission, an asset sold.
export const Route = createFileRoute("/_authenticated/other-income")({
  validateSearch: (s: Record<string, unknown>) => ({
    ...(typeof s["from"] === "string" ? { from: s["from"] } : {}),
    ...(typeof s["to"] === "string" ? { to: s["to"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "إيرادات أخرى — Valley X" },
      { name: "description", content: "فلوس داخلة من غير الحجوزات." },
    ],
  }),
  component: Page,
});

function Page() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const from = s.from ?? `${today.slice(0, 4)}-01-01`;
  const to = s.to ?? today;
  return (
    <OtherIncomePage
      from={from}
      to={to}
      onPeriod={(f, t) => void navigate({ search: (o) => ({ ...o, from: f, to: t }) })}
    />
  );
}
