// A payment on one service of a booking that has several (periods / services) is spread over all of them,
// in order, each up to what is still owed to us on it (owner 2026-11-24: «الفلوس تتعامل كأنها حجز واحد»).
export type PayPart = { id: string; amount: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

export function splitPayment(
  amount: number,
  members: readonly { id: string; ours: number }[],
): PayPart[] {
  let left = r2(amount);
  const out: PayPart[] = [];
  for (const m of members) {
    if (left <= 0) break;
    const take = r2(Math.min(left, Math.max(m.ours, 0)));
    if (take <= 0) continue;
    out.push({ id: m.id, amount: take });
    left = r2(left - take);
  }
  return out;
}
