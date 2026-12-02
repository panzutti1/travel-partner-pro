// «عهدتي» — the employee's own custodies (owner 2026-12-02): what he holds, by when to settle, every line he recorded.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HandCoins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { myCustodiesQuery } from "./api";
import { CustodyRequestDialog } from "./dialogs";
import { CustodyView } from "./CustodyView";

export function MyCustodyPage() {
  const q = useQuery(myCustodiesQuery);
  const [asking, setAsking] = useState(false);
  const list = q.data ?? [];
  const open = list.filter((c) => c.status === "open");
  const held = open.reduce((s, c) => s + c.left, 0);
  const late = open.filter((c) => c.overdue).length;
  return (
    <div className="space-y-4">
      <PageHeader
        title="عهدتي"
        description="الفلوس اللي معاك من الشركة: سجّل اللي صرفته (والفاتورة لو موجودة) واللي رجّعته للخزنة قبل ميعاد التسوية."
        actions={
          <Button onClick={() => setAsking(true)}>
            <HandCoins className="size-4" /> طلب عهدة
          </Button>
        }
      />
      {asking && <CustodyRequestDialog onClose={() => setAsking(false)} />}
      {open.length > 0 && (
        <div className="flex flex-wrap gap-3 rounded-xl border bg-card p-3 text-sm">
          <span>
            معاك دلوقتي: <b dir="ltr">{formatMoney(held, "EGP")}</b> في {open.length} عهدة
          </span>
          {late > 0 && <span className="font-semibold text-bad">{late} عهدة عدّى ميعادها — مش هتقدر تطلب عهدة جديدة لحد ما تسوّيها</span>}
        </div>
      )}
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : q.isLoading ? (
        <Loading label="جارٍ التحميل" />
      ) : list.length === 0 ? (
        <Empty title="مفيش عهد">لما تحتاج فلوس لشغل الشركة اطلب عهدة، والمدير العام يوافق والحسابات تصرفها.</Empty>
      ) : (
        list.map((c) => (
          <section key={c.id} className="rounded-2xl border bg-card p-4 shadow-sm">
            <CustodyView c={c} mine reviewer={false} gm={false} />
          </section>
        ))
      )}
    </div>
  );
}
