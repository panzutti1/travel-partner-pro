// «الحد الأدنى للمكسب»: the general manager sets the least profit on every outside («خارجي») service.
// An outside line booked under it is held for the GM's approval (same flow as selling under the minimum).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { FormError, NoAccess } from "@/features/master-data/components";
import { useAuth } from "@/lib/auth";
import { dateTimeAr, formatMoney } from "@/features/operations/model";
import { marginKeys, marginsQuery, saveMargins } from "./api";
import {
  changedItems,
  MARGIN_LABEL,
  readAmount,
  requiredProfit,
  UNIT_LABEL,
  type MarginKind,
  type MarginRule,
} from "./model";

export const MARGIN_PERMISSIONS = [
  "discounts.approve",
  "sell_prices.manage",
  "hotel_bookings.manage",
  "finance.view",
] as const;

function example(r: MarginRule, amount: number) {
  if (amount <= 0) return "مفيش حد — أي مكسب ينفع";
  const x = { amount, unit: r.unit };
  if (r.unit === "person_night")
    return `مثال: 2 فرد × 3 ليالي = مكسب ${formatMoney(requiredProfit(x, 2, 3), "EGP")} على الأقل`;
  if (r.unit === "person")
    return `مثال: 3 أفراد = مكسب ${formatMoney(requiredProfit(x, 3, 1), "EGP")} على الأقل`;
  return `كل حجز مكسبه ${formatMoney(amount, "EGP")} على الأقل`;
}

export function MarginsPage() {
  const { allows } = useAuth();
  const can = MARGIN_PERMISSIONS.some((p) => allows(p));
  const q = useQuery({ ...marginsQuery(), enabled: can });
  const qc = useQueryClient();
  const [typed, setTyped] = useState<Partial<Record<MarginKind, string>>>({});
  const save = useMutation({
    mutationFn: () => {
      const items = changedItems(q.data?.items ?? [], typed);
      if (!items.length) throw new Error("مفيش حاجة اتغيرت");
      return saveMargins(items);
    },
    onSuccess: (d) => {
      qc.setQueryData(marginKeys.all, d);
      setTyped({});
      toast.success("اتحفظ الحد الأدنى للمكسب");
    },
  });
  if (!can) return <NoAccess what="الحد الأدنى للمكسب" />;
  const edit = q.data?.can_edit ?? false;
  const dirty = Object.keys(typed).length > 0;
  return (
    <div className="space-y-5">
      <PageHeader
        title="الحد الأدنى للمكسب"
        description="للخدمات «الخارجي» اللي الموظف بيكلم فيها الشركة ويكتب سعرها: أقل مكسب مسموح بالجنيه. لو اتباعت بمكسب أقل، الحجز يتسجل ويستنى موافقة المدير العام زي البيع بأقل من الحد الأدنى. العروض والفنادق المتعاقدة ليها حدودها في الأسعار نفسها."
      />
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label="بنجيب الحد الأدنى للمكسب" />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">الخدمة</th>
                  <th className="px-3 py-2 text-start font-medium">أقل مكسب (جنيه)</th>
                  <th className="px-3 py-2 text-start font-medium">بيتحسب</th>
                  <th className="px-3 py-2 text-start font-medium">آخر تعديل</th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((r) => {
                  const text = typed[r.kind] ?? (r.amount ? String(r.amount) : "");
                  const n = readAmount(text);
                  return (
                    <tr key={r.kind} className="border-t align-top">
                      <td className="px-3 py-2 font-medium">{MARGIN_LABEL[r.kind]}</td>
                      <td className="px-3 py-2">
                        {edit ? (
                          <Input
                            inputMode="decimal"
                            aria-label={`أقل مكسب — ${MARGIN_LABEL[r.kind]}`}
                            className="w-32 tabular-nums"
                            placeholder="0"
                            value={text}
                            onChange={(e) => setTyped((t) => ({ ...t, [r.kind]: e.target.value }))}
                          />
                        ) : (
                          <span className="tabular-nums">{formatMoney(r.amount, "EGP")}</span>
                        )}
                        {n === null ? (
                          <p className="mt-1 text-xs text-bad">اكتب رقم</p>
                        ) : (
                          <p className="mt-1 text-xs text-muted-foreground">{example(r, n)}</p>
                        )}
                      </td>
                      <td className="px-3 py-2">{UNIT_LABEL[r.unit]}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">
                        {r.updated_by ? `${r.updated_by} — ${dateTimeAr(r.updated_at)}` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            الحجز بعملة تانية بيتحول بسعر صرف النهارده. تعديل حجز اتعمل قبل كده مش بيتراجع على الحد
            ده.
          </p>
          {edit ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={!dirty || save.isPending}>
                احفظ
              </Button>
              {dirty ? (
                <Button type="button" variant="ghost" onClick={() => setTyped({})}>
                  رجّع زي ما كان
                </Button>
              ) : null}
              {save.error ? <FormError message={save.error.message} /> : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">المدير العام بس اللي بيغيّر الأرقام دي.</p>
          )}
        </form>
      )}
    </div>
  );
}
