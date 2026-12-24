import type { Rate, Rule } from "../../../supabase/functions/_shared/pickalbatros";

export function contractPrice(rate: Rate, rules: Rule[]) {
  const ambiguous = rules.some((rule) =>
    rule.kind === "commission" && rule.status === "review" &&
    (!rule.hotel || rule.hotel === rate.hotel) && (!rule.room || rule.room === rate.room) &&
    (!rule.from || rule.from <= rate.to) && (!rule.to || rule.to >= rate.from),
  );
  if (rate.status !== "explicit" || !Number.isFinite(rate.amount) || rate.amount <= 0 ||
      ambiguous || rate.commission == null || !Number.isFinite(rate.commission) ||
      rate.commission < 0 || rate.commission > 100) return null;

  const saleCents = Math.round(rate.amount * 100);
  const profitCents = Math.round(saleCents * rate.commission / 100);
  return {
    profit: profitCents / 100,
    cost: (saleCents - profitCents) / 100,
    internal: saleCents / 100,
    corporate: saleCents / 100,
  };
}
