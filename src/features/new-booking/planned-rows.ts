// What the employee planned comes back as he typed it (owner 2026-12-18: «يعمل إن العميل هيدفع بزيادة في تاريخ
// معين … يحفظ ويخرج … لما يخش يلاقي … المبلغ مش موجود زي ما هو كتب»). The server keeps a planned amount above what
// is left APART from the schedule (`reservation_payment_plans.extra_planned / extra_way`, `extra_left`): the
// schedule rows hold only the booking's part. Re-opening the editor puts the extra back on the row of its way (the
// last one; a «عند المورد» extra on that service's line), so the form shows the amounts that were saved.
import type { CollectionOption } from "./collection-targets";
import type { Installment } from "./payment";

export type PlannedExtra = {
  reservation_id: string;
  amount: number;
  way: Installment["way"] | null;
};

const money = (v: number) => String(Math.round(v * 100) / 100);
const num = (s: string | undefined) => Number((s ?? "").replace(/,/g, "")) || 0;

export function withPlannedExtra(
  rows: readonly Installment[],
  extras: readonly PlannedExtra[],
  options: readonly CollectionOption[] = [],
  fallbackDate = "",
): Installment[] {
  const out = rows.map((r) => ({
    ...r,
    ...(r.targets ? { targets: r.targets.map((t) => ({ ...t })) } : {}),
  }));
  for (const x of extras) {
    if (!(x.amount > 0.005)) continue;
    const way = x.way ?? out[out.length - 1]?.way ?? "transfer";
    let row = [...out].reverse().find((r) => r.way === way);
    if (!row) {
      row = {
        key: Math.max(0, ...out.map((r) => r.key)) + 1,
        date: out[out.length - 1]?.date ?? fallbackDate,
        amount: "0",
        way,
      };
      out.push(row);
    }
    row.amount = money(num(row.amount) + x.amount);
    if (way === "hotel") {
      const targets = (row.targets ??= []);
      const t = targets.find((y) => y.key === x.reservation_id);
      if (t) t.amount = money(num(t.amount) + x.amount);
      else
        targets.push({
          key: x.reservation_id,
          amount: money(x.amount),
          supplierId: options.find((o) => o.key === x.reservation_id)?.supplier_id ?? "",
        });
    }
  }
  return out;
}

/** «المتبقي» in the booking's summary with what was planned: the extra to come and the debt with no date. */
export function plannedLeft(out: number, extra: number, debt: number) {
  return {
    left: Math.round((Math.max(0, out) + Math.max(0, extra)) * 100) / 100,
    extra: Math.max(0, extra),
    debt: Math.min(Math.max(0, debt), Math.max(0, out)),
  };
}

/** The planned extras of a booking's services, from their payment plans (`extra_left`, `extra_way`). */
export function extrasOf(
  list: readonly {
    reservation_id: string;
    plan: { extra_left?: number | null; extra_way?: Installment["way"] | null } | null | undefined;
  }[],
): PlannedExtra[] {
  return list
    .filter((x) => (x.plan?.extra_left ?? 0) > 0.005)
    .map((x) => ({
      reservation_id: x.reservation_id,
      amount: Number(x.plan?.extra_left ?? 0),
      way: x.plan?.extra_way ?? null,
    }));
}
