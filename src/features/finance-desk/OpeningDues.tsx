// «التحصيل»: customers who still owe an opening balance / an addition (owner 2026-11-29: «عملت عليه 50,000 … ال50,000
// دي تروح على التحصيل»). Not a booking, so it is collected as a deposit on the customer (his page → «إيداع»): the deposit
// settles it by itself and, for a credit customer, gives the limit back.
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ErrorBox } from "@/components/app/ui";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { dateAr, formatMoney } from "@/features/operations/model";

export type OpeningDue = {
  customer_id: string;
  customer: string;
  currency: string;
  mode: string;
  credit_limit: number | null;
  total: number;
  owed: number;
  since: string | null;
  reasons: string | null;
};

export const openingDuesQuery = queryOptions({
  queryKey: ["collections", "opening-dues"] as const,
  queryFn: async (): Promise<OpeningDue[]> => {
    const r = await supabase.rpc("customer_opening_dues" as never);
    if (r.error) throw new Error(r.error.message || "تعذر تحميل الأرصدة الافتتاحية.");
    return ((r.data ?? []) as unknown as OpeningDue[]).map((x) => ({
      ...x,
      total: Number(x.total),
      owed: Number(x.owed),
      credit_limit: x.credit_limit === null ? null : Number(x.credit_limit),
    }));
  },
});

export function OpeningDues({ q }: { q: string }) {
  const res = useQuery(openingDuesQuery);
  if (res.error) return <ErrorBox error={res.error} />;
  const needle = q.trim().toLowerCase();
  const rows = (res.data ?? []).filter((r) => !needle || r.customer.toLowerCase().includes(needle));
  if (!rows.length) return null;
  return (
    <section className="mb-4 overflow-hidden rounded-xl border border-bad/25">
      <h3 className="flex items-center gap-2 border-b bg-bad/5 px-4 py-2.5 font-semibold">
        <Landmark className="size-4 text-bad" /> رصيد افتتاحي / مديونية سابقة على العملاء (
        {rows.length})
      </h3>
      <p className="px-4 pt-2 text-xs text-muted-foreground">
        فلوس على العميل مش على حجز. بتتحصل كإيداع من صفحة العميل («إيداع»)، والإيداع بيسددها لوحده.
        لو العميل كريدت، المديونية دي بتتخصم من حده الائتماني لحد ما يدفعها.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-start font-medium">العميل</th>
              <th className="px-4 py-2 text-start font-medium">السبب</th>
              <th className="px-4 py-2 text-end font-medium">الأصل</th>
              <th className="px-4 py-2 text-end font-medium">الباقي عليه</th>
              <th className="px-4 py-2 text-start font-medium">الكريدت</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={`${r.customer_id}-${r.currency}`}>
                <td className="px-4 py-2 font-medium">
                  <CustomerLink id={r.customer_id} name={r.customer} />
                </td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {r.reasons || "رصيد افتتاحي"}
                  {r.since && <> · من {dateAr(r.since)}</>}
                </td>
                <td className="px-4 py-2 text-end tabular-nums">
                  {formatMoney(r.total, r.currency)}
                </td>
                <td className="px-4 py-2 text-end font-semibold tabular-nums text-bad">
                  {formatMoney(r.owed, r.currency)}
                </td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {r.mode === "credit" && r.credit_limit !== null
                    ? `حده ${formatMoney(r.credit_limit, r.currency)} — المديونية دي واكلة منه`
                    : "كاش"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ suppliers
export type SupplierOpeningDue = {
  supplier_id: string;
  supplier: string;
  currency: string;
  total: number;
  owed: number;
  since: string | null;
  reasons: string | null;
};

export const supplierOpeningDuesQuery = queryOptions({
  queryKey: ["payables", "opening-dues"] as const,
  queryFn: async (): Promise<SupplierOpeningDue[]> => {
    const r = await supabase.rpc("supplier_opening_dues" as never);
    if (r.error) throw new Error(r.error.message || "تعذر تحميل الأرصدة الافتتاحية للموردين.");
    return ((r.data ?? []) as unknown as SupplierOpeningDue[]).map((x) => ({
      ...x,
      total: Number(x.total),
      owed: Number(x.owed),
    }));
  },
});

/** «مستحقات الدفع»: suppliers we still owe an opening balance / addition (owner 2026-11-29). */
export function SupplierOpeningDues({ q }: { q: string }) {
  const res = useQuery(supplierOpeningDuesQuery);
  if (res.error) return <ErrorBox error={res.error} />;
  const needle = q.trim().toLowerCase();
  const rows = (res.data ?? []).filter((r) => !needle || r.supplier.toLowerCase().includes(needle));
  if (!rows.length) return null;
  return (
    <section className="mb-4 overflow-hidden rounded-xl border border-bad/25">
      <h3 className="flex items-center gap-2 border-b bg-bad/5 px-4 py-2.5 font-semibold">
        <Landmark className="size-4 text-bad" /> رصيد افتتاحي / مديونية سابقة للموردين علينا (
        {rows.length})
      </h3>
      <p className="px-4 pt-2 text-xs text-muted-foreground">
        فلوس علينا للمورد مش على حجز. بتتدفع بطلب تحويل «رصيد عند مورد»، والتحويل بيسددها لوحده قبل
        ما تتحسب رصيد لينا عنده.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-start font-medium">المورد</th>
              <th className="px-4 py-2 text-start font-medium">السبب</th>
              <th className="px-4 py-2 text-end font-medium">الأصل</th>
              <th className="px-4 py-2 text-end font-medium">الباقي علينا</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={`${r.supplier_id}-${r.currency}`}>
                <td className="px-4 py-2 font-medium">
                  <SupplierLink id={r.supplier_id} name={r.supplier} />
                </td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {r.reasons || "رصيد افتتاحي"}
                  {r.since && <> · من {dateAr(r.since)}</>}
                </td>
                <td className="px-4 py-2 text-end tabular-nums">
                  {formatMoney(r.total, r.currency)}
                </td>
                <td className="px-4 py-2 text-end font-semibold tabular-nums text-bad">
                  {formatMoney(r.owed, r.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
