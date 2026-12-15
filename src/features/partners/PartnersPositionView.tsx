// «كل العملاء والموردين» = the customers / suppliers section of «المركز المالي» (owner 2026-12-15: «تاخد نسخة … الموجودة
// في المركز المالي … تحطها مكان الموجود في كل العملاء والموردين»). The SAME three tabs (`PartyTabs.tsx`: العملاء ·
// الموردين · العملاء والموردين, one netted amount per party, zero parties hidden, under-1-EGP rows shown as 0) and the
// same data (`company_position_parties`, general manager only on the server) — nothing copied, «المركز المالي» unchanged.
// Readers without `company_position.view` keep the older sheet (`PartnersPage`), since the server refuses them.
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeftRight, Truck, Users, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { BothTab, CustomersTab, SuppliersTab } from "@/features/company-position/PartyTabs";
import type { DetailView } from "@/features/company-position/model";

const PILLS: { view: DetailView; label: string; icon: LucideIcon }[] = [
  { view: "customers", label: "العملاء", icon: Users },
  { view: "suppliers", label: "الموردين", icon: Truck },
  { view: "both", label: "العملاء والموردين", icon: ArrowLeftRight },
];

export function PartnersPositionView({ view }: { view: DetailView }) {
  const nav = useNavigate();
  return (
    <div className="space-y-5" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">كل العملاء والموردين</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          نفس أرقام «المركز المالي»: كل طرف بمبلغ واحد بعد المقاصة، واللي رصيده صفر مش بيظهر. دوس على أي صف تفتح
          صفحته.
        </p>
      </div>
      <nav role="tablist" aria-label="العملاء والموردين" className="flex flex-wrap gap-2">
        {PILLS.map((t) => {
          const on = view === t.view;
          return (
            <button
              key={t.view}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() =>
                void nav({
                  to: "/partners",
                  search: (t.view === "customers" ? {} : { view: t.view }) as never,
                })
              }
              className={cn(
                "inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold shadow-sm transition-colors",
                on
                  ? "border-orange-500 bg-orange-500 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-orange-50",
              )}
            >
              <t.icon className="size-4" />
              {t.label}
            </button>
          );
        })}
      </nav>
      {view === "suppliers" ? <SuppliersTab /> : view === "both" ? <BothTab /> : <CustomersTab />}
    </div>
  );
}
