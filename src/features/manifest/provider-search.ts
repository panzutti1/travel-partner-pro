// Matching for the «كشف الوصول» hotel / company search box (`ProviderSearch.tsx`).
import { fold } from "@/features/new-booking/hotel-search";

export type ProviderOption = { key: string; provider: string; hint: string };

/** Names containing every typed word; names starting with it first. Empty text = all of them. */
export function providerMatches(list: readonly ProviderOption[], q: string): ProviderOption[] {
  const t = fold(q);
  if (!t) return [...list];
  const words = t.split(" ").filter(Boolean);
  const hit = list.filter((p) => {
    const f = fold(p.provider);
    return words.every((w) => f.includes(w));
  });
  return hit.sort(
    (a, b) =>
      Number(!fold(a.provider).startsWith(t)) - Number(!fold(b.provider).startsWith(t)) ||
      a.provider.localeCompare(b.provider, "ar"),
  );
}
