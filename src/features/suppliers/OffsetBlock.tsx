// «المقاصة مع المورد» (owner 2026-11-24): our free credit with a supplier (never his insurance) is set against
// what we owe him — automatically after a collection at the hotel and when a new booking is sent to / confirmed
// by him; finance can also run it now. Every step is logged (`supplier_offset_log`).
import { useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { dateAr, formatMoney } from "@/features/operations/model";
import { Block } from "./SupplierProfile";

export type OffsetRow = {
  id: string;
  at: string;
  kind: "hotel_excess" | "auto_offset";
  amount: number;
  currency: string;
  document: string;
  from_ref: string | null;
  to_ref: string;
  note: string;
  by: string | null;
};

export const OFFSET_KIND: Record<OffsetRow["kind"], string> = {
  hotel_excess: "زيادة حصّلها من العميل",
  auto_offset: "رصيدنا عنده",
};

function offsetsQuery(supplier: string) {
  return queryOptions({
    queryKey: ["supplier", supplier, "offsets"] as const,
    retry: false,
    queryFn: async (): Promise<OffsetRow[]> => {
      const r = await supabase.rpc(
        "supplier_offset_history" as never,
        { _supplier: supplier } as never,
      );
      if (r.error) throw new Error(r.error.message || "تعذر تحميل سجل المقاصة");
      return ((r.data ?? []) as unknown as OffsetRow[]).map((x) => ({
        ...x,
        amount: Number(x.amount),
      }));
    },
  });
}

export function OffsetBlock({ supplier, currencies }: { supplier: string; currencies: string[] }) {
  const qc = useQueryClient();
  const { allows } = useAuth();
  const q = useQuery(offsetsQuery(supplier));
  const [busy, setBusy] = useState(false);
  const canRun = allows("supplier_payments.create") && allows("supplier_costs.view");
  if (q.isError) return null;

  async function run() {
    setBusy(true);
    try {
      let total = 0;
      for (const cur of currencies) {
        const r = await supabase.rpc(
          "supplier_offset_run" as never,
          { _supplier: supplier, _currency: cur } as never,
        );
        if (r.error) throw new Error(r.error.message || "تعذر عمل المقاصة");
        total += Number(r.data ?? 0);
      }
      toast[total > 0 ? "success" : "info"](
        total > 0
          ? `اتعملت مقاصة بـ ${total.toLocaleString("ar-EG")}`
          : "مفيش رصيد حر عنده أو مفيش مستحقات تتخصم منه",
      );
      await qc.invalidateQueries({ queryKey: ["supplier"] });
      await qc.invalidateQueries({ queryKey: ["md"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر عمل المقاصة");
    } finally {
      setBusy(false);
    }
  }

  const rows = q.data ?? [];
  return (
    <Block
      title={`المقاصة مع المورد (${rows.length})`}
      icon={<Scale className="size-4" />}
      actions={
        canRun ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void run()}>
            اعمل مقاصة دلوقتي
          </Button>
        ) : undefined
      }
    >
      <p className="mb-2 text-xs text-muted-foreground">
        رصيدنا الحر عنده (من غير التأمين) بيتخصم لوحده من اللي علينا له: بعد أي تحصيل عنده، وأول ما
        حجز جديد يتبعتله أو يتأكد.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">مفيش مقاصة اتعملت معاه لسه.</p>
      ) : (
        <ul className="divide-y rounded-xl border text-sm">
          {rows.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="text-xs text-muted-foreground">{dateAr(x.at.slice(0, 10))}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">
                {OFFSET_KIND[x.kind]}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {x.from_ref ? `من ${x.from_ref} ← ` : ""}على {x.to_ref}
                <span className="ms-1 text-xs text-muted-foreground" dir="ltr">
                  ({x.document})
                </span>
              </span>
              <span className="font-semibold tabular-nums">
                {formatMoney(x.amount, x.currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}
