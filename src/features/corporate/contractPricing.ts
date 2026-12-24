import type { Rate, Rule } from "../../../supabase/functions/_shared/pickalbatros";

export type Pricing = {
  cost: "" | "gross" | "net";
  internal: string;
  corporate: string;
};

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function sellingPrice(cost: number, markup: string) {
  if (!markup.trim()) return null;
  const percent = Number(markup);
  return Number.isFinite(percent) && percent >= 0 ? round(cost * (1 + percent / 100)) : null;
}

export function simulateRate(rate: Rate, pricing: Pricing, rules: Rule[]) {
  const empty = { cost: null, internal: null, corporate: null };
  const exception = rules.some((rule) =>
    rule.kind === "commission" && rule.status === "review" &&
    (!rule.hotel || rule.hotel === rate.hotel) && (!rule.room || rule.room === rate.room) &&
    (!rule.from || rule.from <= rate.to) && (!rule.to || rule.to >= rate.from),
  );
  if (rate.status !== "explicit" || !Number.isFinite(rate.amount) || rate.amount <= 0 ||
      (pricing.cost === "net" && (exception || rate.commission == null ||
        !Number.isFinite(rate.commission) || rate.commission < 0 || rate.commission > 100))) {
    return { ...empty, review: true };
  }
  if (!pricing.cost) return { ...empty, review: false };
  const cost = round(pricing.cost === "net" ? rate.amount * (1 - rate.commission! / 100) : rate.amount);
  return {
    cost, internal: sellingPrice(cost, pricing.internal),
    corporate: sellingPrice(cost, pricing.corporate), review: false,
  };
}
