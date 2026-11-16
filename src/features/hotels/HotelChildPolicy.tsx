// «سياسة الأطفال» on the hotel page: one policy for the hotel and every season (owner, 2026-11-16).
// Without a policy the season child prices still apply. Saving never re-prices booked stays (each stay
// keeps the policy it was priced with).
import { useEffect, useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/app/ui";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { ChildPolicyEditor } from "./ChildPolicyEditor";
import {
  formPolicy,
  policyForm,
  policyProblem,
  readPolicy,
  ruleLabel,
  type ChildPolicy,
  type ChildOrder,
  type PolicyForm,
} from "./child-policy";

export const childPolicyQuery = (hotel: string) =>
  queryOptions({
    queryKey: ["hotel", "child-policy", hotel] as const,
    queryFn: async (): Promise<{ policy: ChildPolicy | null; order: ChildOrder }> => {
      const r = await supabase.rpc("hotel_child_policy", { _hotel: hotel });
      if (r.error) throw new Error(r.error.message || "تعذر تحميل سياسة الأطفال.");
      const d = (r.data ?? {}) as Record<string, unknown>;
      const order: ChildOrder = d["order"] === "youngest_first" ? "youngest_first" : "oldest_first";
      const p = readPolicy(d);
      return { policy: p ? { ...p, order } : null, order };
    },
    enabled: Boolean(hotel),
    staleTime: 60_000,
  });

export async function saveChildPolicy(hotel: string, p: ChildPolicy | null) {
  const body = p ? { max_age: p.max_age, rules: p.rules } : {};
  const r = await supabase.rpc("hotel_child_policy_save", {
    _hotel: hotel,
    _policy: body as unknown as Json,
  });
  if (r.error) throw new Error(r.error.message || "تعذر حفظ سياسة الأطفال.");
}

export function HotelChildPolicy({
  hotelId,
  canEdit,
  showCost,
}: {
  hotelId: string;
  canEdit: boolean;
  showCost: boolean;
}) {
  const qc = useQueryClient();
  const q = useQuery(childPolicyQuery(hotelId));
  const [f, setF] = useState<PolicyForm | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data && !f) setF(policyForm(q.data.policy, q.data.order));
  }, [q.data, f]);
  if (!q.data || !f) return <Loading label="سياسة الأطفال" />;
  const problem = policyProblem(f, showCost);
  const save = async () => {
    setBusy(true);
    try {
      await saveChildPolicy(hotelId, formPolicy(f));
      toast.success(
        f.rules.length
          ? "اتحفظت سياسة الأطفال"
          : "اتشالت السياسة — أسعار الأطفال في المواسم هي اللي شغالة",
      );
      void qc.invalidateQueries({ queryKey: ["hotel", "child-policy", hotelId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        سياسة واحدة للفندق في كل المواسم. النسبة بتتحسب من سعر الغرفة نفسها في الليلة (التكلفة من
        سعر التكلفة والبيع من سعر البيع). الحجوزات اللي اتعملت قبل التعديل بتفضل بسعرها.
        {f.order === "youngest_first"
          ? " «الطفل الأول» = الأصغر سنًا"
          : " «الطفل الأول» = الأكبر سنًا"}{" "}
        (من بيانات الفندق).
      </p>
      {canEdit ? (
        <>
          <ChildPolicyEditor f={f} onChange={setF} showCost={showCost} />
          <div className="flex justify-end">
            <Button type="button" disabled={busy || Boolean(problem)} onClick={() => void save()}>
              <Save className="size-4" /> احفظ سياسة الأطفال
            </Button>
          </div>
        </>
      ) : q.data.policy ? (
        <ul className="list-inside list-disc text-sm">
          {q.data.policy.rules
            .filter((r) => r.active)
            .map((r, i) => (
              <li key={i}>{ruleLabel(r)}</li>
            ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          مفيش سياسة — بتتحسب أسعار الأطفال من المواسم.
        </p>
      )}
    </div>
  );
}
