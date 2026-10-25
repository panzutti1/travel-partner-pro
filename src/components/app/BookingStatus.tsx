import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { StatusPill } from "./ui";

type Track = { label: string; steps: string[]; current: string; failed?: string[]; detail?: string | undefined };

const SALES_STEPS = ["draft", "finance_review", "approved"];
const PAY_STEPS = ["unpaid", "partially_paid", "paid"];
const RES_STEPS = ["awaiting_reservation", "contacting_hotel", "awaiting_hotel_response", "confirmed"];
const STEP_LABEL: Record<string, string> = {
  draft: "Draft",
  finance_review: "Finance",
  approved: "Approved",
  unpaid: "Unpaid",
  partially_paid: "Part paid",
  paid: "Paid",
  awaiting_reservation: "Queued",
  contacting_hotel: "Contacting",
  awaiting_hotel_response: "Waiting",
  confirmed: "Confirmed",
};

function position(steps: string[], current: string) {
  const map: Record<string, string> = {
    submitted: "finance_review",
    returned: "draft",
    on_credit: "paid",
    pending_verification: "partially_paid",
    overdue: "unpaid",
    not_started: "awaiting_reservation",
  };
  const i = steps.indexOf(map[current] ?? current);
  return i < 0 ? 0 : i;
}

function TrackRow({ t }: { t: Track }) {
  const pos = position(t.steps, t.current);
  const bad = t.failed?.includes(t.current);
  return (
    <div className="min-w-0 rounded-lg border bg-card p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[0.8rem] font-medium text-muted-foreground">{t.label}</span>
        <StatusPill status={t.current} />
      </div>
      <ol className="flex items-center gap-1" aria-label={`${t.label} progress`}>
        {t.steps.map((s, i) => {
          const done = !bad && i < pos;
          const here = i === pos;
          return (
            <li key={s} className="flex min-w-0 flex-1 flex-col gap-1">
              <span
                className={cn(
                  "h-1.5 rounded-full",
                  bad ? "bg-bad/40" : done ? "bg-primary" : here ? "bg-primary/60" : "bg-muted",
                  here && t.current === t.steps[t.steps.length - 1] && !bad && "bg-good",
                )}
              />
              <span className={cn("truncate text-[0.68rem]", here ? "text-foreground" : "text-muted-foreground")}>
                {done && <Check className="mr-0.5 inline size-3 text-primary" />}
                {STEP_LABEL[s]}
              </span>
            </li>
          );
        })}
      </ol>
      {t.detail && <p className="mt-2 text-xs text-muted-foreground">{t.detail}</p>}
    </div>
  );
}

/** The three independent tracks every booking moves along. */
export function BookingTracks({
  sales,
  payment,
  reservation,
  paymentDetail,
}: {
  sales: string;
  payment: string;
  reservation: string;
  paymentDetail?: string | undefined;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <TrackRow t={{ label: "Sales & finance approval", steps: SALES_STEPS, current: sales, failed: ["rejected", "cancelled"] }} />
      <TrackRow t={{ label: "Customer payment", steps: PAY_STEPS, current: payment, failed: ["refunded"], detail: paymentDetail }} />
      <TrackRow
        t={{
          label: "Hotel confirmation",
          steps: RES_STEPS,
          current: reservation,
          failed: ["unavailable", "alternative_required", "cancelled"],
        }}
      />
    </div>
  );
}
