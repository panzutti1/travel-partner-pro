// The check-in gate for the screens that confirm «تم التسكين» without the booking page («كشف الوصول», «الساكنين»):
// it loads the booking and its other services, and applies the same rule as the booking page (rooming-gate.ts).
import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { formatMoney } from "@/features/operations/model";
import { readPlan } from "@/features/payments/api";
import { detailQuery } from "./api";
import { checkInGate, poolCoverage } from "./rooming-gate";
import { CoverageRooms, coverageQuery, coverageSummary } from "./coverage";
import { PaymentsPanel } from "./PaymentsPanel";

export function useCheckInGuard(id: string) {
  const [atMorad, setAtMorad] = useState(false);
  const own = useQuery(detailQuery(id));
  const b = own.data;
  const otherIds = (b?.group?.members ?? []).map((m) => m.reservation_id).filter((x) => x !== id);
  const qs = useQueries({ queries: otherIds.map((x) => detailQuery(x)) });
  const sibs = qs
    .map((q) => q.data)
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .filter((x) => b && x.currency === b.currency && x.stage !== "cancelled");
  const loading = !b || qs.some((q) => !q.data);
  const labelOf = new Map(
    (b?.group?.members ?? []).map((m) => [m.reservation_id, m.title ?? m.ref]),
  );
  // the server's room-by-room coverage (our share only; waiting transfers and GM exceptions count);
  // until the server has it, the older client pool
  const cov = useQuery(coverageQuery(id));
  const pool = cov.data
    ? coverageSummary(cov.data, id)
    : poolCoverage(
        b
          ? [b, ...sibs].map((x) => ({
              id: x.reservation_id,
              day: x.check_in,
              due: x.due,
              paid: x.paid,
              label: labelOf.get(x.reservation_id) ?? x.hotel.name,
            }))
          : [],
        id,
      );
  const atMoradAmount = b && atMorad ? Math.min(pool.shortfall, Math.max(b.outstanding, 0)) : 0;
  const plan = b ? readPlan(b.payment_plan) : null;
  const gate = checkInGate({
    loading: loading || cov.isPending,
    outstanding: pool.shortfall,
    mode: b?.customer.mode === "credit" ? "credit" : "cash",
    creditOk: !b?.payment_block || Boolean(b?.credit_approved_at),
    hotelAmount: plan?.hotel_recorded ? (plan.hotel_amount ?? 0) : 0,
    collected: atMoradAmount > 0 ? String(atMoradAmount) : "",
  });
  return {
    id,
    b,
    loading,
    pool,
    gate,
    atMorad,
    setAtMorad,
    atMoradAmount,
    hotelRecorded: Boolean(plan?.hotel_recorded),
    /** planned ABOVE the booking at the supplier, not paid yet (owner 2026-12-15) */
    hotelExtra: plan?.extra_way === "hotel" ? plan.extra_left : 0,
    server: Boolean(cov.data),
  };
}
export type CheckInGuard = ReturnType<typeof useCheckInGuard>;

/** What the employee sees: why it is blocked, the «paid at the hotel» box, and the note about the other periods. */
export function CheckInGuardPanel({ g, word }: { g: CheckInGuard; word: string }) {
  const cur = g.b?.currency ?? "EGP";
  if (g.loading) return <p className="text-sm text-muted-foreground">جارٍ حساب إجمالي الحجز…</p>;
  return (
    <div className="space-y-2" data-testid="checkin-guard">
      {g.server && <CoverageRooms id={g.id} />}
      {g.server && <PaymentsPanel id={g.id} open />}
      {g.pool.shortfall > 0 && !g.gate.ok && (
        <p className="rounded-md bg-bad/10 p-2 text-sm text-bad" role="alert">
          المدفوع على الحجز مش مغطّي الفترة دي: ناقص {formatMoney(g.pool.shortfall, cur)}.{" "}
          {g.gate.reason}
        </p>
      )}
      {g.pool.shortfall > 0 && !g.hotelRecorded && (
        <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={g.atMorad}
            onChange={(e) => g.setAtMorad(e.target.checked)}
          />
          <span>
            العميل دفع الناقص (
            {formatMoney(Math.min(g.pool.shortfall, Math.max(g.b?.outstanding ?? 0, 0)), cur)}) عند{" "}
            {word}
            <span className="block text-xs text-muted-foreground">
              النظام هيسجّل المبلغ ده لوحده على الفترة دي بس.
            </span>
          </span>
        </label>
      )}
      {g.pool.rest > 0 && (
        <p className="rounded-md bg-warn/15 p-2 text-sm">
          لسه متبقي على الحجز كله {formatMoney(g.pool.rest, cur)}
          {g.pool.later.length > 0 ? ` — على: ${g.pool.later.join("، ")}` : ""}. هيتكتب مع التسكين.
        </p>
      )}
    </div>
  );
}

/** The line saved with the check-in when other periods are still unpaid. */
export function restNote(g: CheckInGuard): string {
  if (!(g.pool.rest > 0)) return "";
  const cur = g.b?.currency ?? "EGP";
  return `متبقي على الحجز ${formatMoney(g.pool.rest, cur)}${g.pool.later.length > 0 ? ` (${g.pool.later.join("، ")})` : ""}`;
}
