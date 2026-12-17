/** Stable service allocations: never choose a collecting supplier by card order. */
export type CollectionTarget = { key: string; amount: string; supplierId?: string };
export type CollectionOption = {
  key: string;
  supplier_id: string;
  supplier_key: string;
  supplier_name: string;
  title: string;
  period: string;
  currency: string;
  total: number;
  planned: number;
  version?: string;
};
export const collectionAmount = (value: string | undefined) => {
  const ascii = (value ?? "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[,٬]/g, "")
    .trim();
  return ascii ? Math.round(Number(ascii) * 100) / 100 : 0;
};
export function targetProblem(
  targets: readonly CollectionTarget[] | undefined,
  amount: number,
  options?: readonly CollectionOption[],
) {
  if (amount <= 0) return null;
  if (!targets?.length) return "اختار عند أنهي مورد، وحدد مبلغ كل خدمة";
  const seen = new Set<string>();
  let total = 0;
  for (const t of targets) {
    const n = collectionAmount(t.amount);
    if (!t.key || seen.has(t.key) || !Number.isFinite(n) || n <= 0)
      return "توزيع الدفعة على الخدمات مش مظبوط";
    seen.add(t.key);
    if (
      options &&
      !options.some((o) => o.key === t.key && (!t.supplierId || o.supplier_id === t.supplierId))
    )
      return "الخدمة أو المورد اتغير — راجع توزيع الدفعة";
    total += n;
  }
  return Math.abs(Math.round(total * 100) - Math.round(amount * 100)) > 0
    ? "مجموع مبالغ الخدمات لازم يساوي الدفعة عند المورد"
    : null;
}
export function fitTargets(
  targets: readonly CollectionTarget[] | undefined,
  amount: number,
): CollectionTarget[] {
  let left = Math.round(Math.max(0, amount) * 100);
  return (targets ?? []).flatMap((t) => {
    const take = Math.min(left, Math.round(Math.max(0, collectionAmount(t.amount)) * 100));
    left -= take;
    return take > 0 ? [{ ...t, amount: String(take / 100) }] : [];
  });
}
export function targetPayload(targets: readonly CollectionTarget[] | undefined) {
  return (targets ?? []).map((t) => ({
    key: t.key,
    amount: collectionAmount(t.amount),
    ...(t.supplierId ? { supplier_id: t.supplierId } : {}),
  }));
}
