// «صنّف الشركات» (owner 2026-11-28, decision P4): companies registered before company types existed (or added
// from paths that don't ask yet) are listed for the General Manager, who marks each one «شركة سياحة»,
// «شركة لموظفيها» or «هيئة». Until then they count as «غير مصنّف» in the strategy figures.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Landmark, Plane, Tags } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/app/FormDialog";
import { Empty, ErrorBox, Loading } from "@/components/app/ui";
import { dateAr } from "@/features/operations/model";
import { customerKeys, setCustomerKind, type ClassifyKind } from "./api";
import { COMPANY_TYPE_TEXT } from "./model";

export type ToClassify = {
  id: string;
  name: string;
  code: string;
  is_demo: boolean;
  is_supplier: boolean;
  created_at: string;
  bookings: number;
};

export const toClassifyQuery = {
  queryKey: ["customers", "to-classify"] as const,
  queryFn: async (): Promise<ToClassify[]> => {
    const r = await supabase.rpc("customers_to_classify" as never);
    if (r.error) throw new Error(r.error.message || "تعذر تحميل الشركات");
    return (r.data ?? []) as unknown as ToClassify[];
  },
};

const CHOICES: [ClassifyKind, string, typeof Plane][] = [
  ["travel_agency", COMPANY_TYPE_TEXT.travel_agency, Plane],
  ["staff_travel", COMPANY_TYPE_TEXT.staff_travel, Briefcase],
  ["authority", "هيئة", Landmark],
];

/** The page button with the count; shown to the General Manager only, hidden when nothing is left. */
export function ClassifyButton({ onOpen }: { onOpen: () => void }) {
  const q = useQuery(toClassifyQuery);
  const n = q.data?.length ?? 0;
  if (!n) return null;
  return (
    <Button variant="outline" className="h-10 border-warn/50" onClick={onOpen}>
      <Tags className="size-4" /> صنّف الشركات <span className="tabular-nums">({n})</span>
    </Button>
  );
}

export function ClassifyCompaniesDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery(toClassifyQuery);
  const save = useMutation({
    mutationFn: (v: { id: string; kind: ClassifyKind }) => setCustomerKind(v.id, v.kind),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: toClassifyQuery.queryKey });
      void qc.invalidateQueries({ queryKey: customerKeys.list });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر حفظ النوع"),
  });
  const rows = q.data ?? [];
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="صنّف الشركات"
      description="كل شركة لسه ماتحددش نوعها: شركة سياحة بتشتري مننا وتبيع (B2B)، ولا شركة بتسفّر موظفيها، ولا هي هيئة. التصنيف بيدخل في مؤشرات المبيعات حسب نوع الشغل."
      submitLabel="تمام"
      onSubmit={onClose}
    >
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : rows.length === 0 ? (
        <Empty title="كل الشركات متصنّفة" />
      ) : (
        <ul className="divide-y rounded-xl border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 p-3">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {r.name}
                  {r.is_demo && (
                    <span className="ms-2 rounded-full bg-muted px-2 py-0.5 text-xs">تجريبي</span>
                  )}
                </span>
                <span className="block text-xs text-muted-foreground">
                  <span dir="ltr">{r.code}</span> · {r.bookings} حجز
                  {r.is_supplier ? " · مورد كمان" : ""} · من {dateAr(r.created_at.slice(0, 10))}
                </span>
              </span>
              <span className="inline-flex flex-wrap gap-1" role="group" aria-label={`نوع ${r.name}`}>
                {CHOICES.map(([k, label, Icon]) => (
                  <Button
                    key={k}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={save.isPending}
                    onClick={() => save.mutate({ id: r.id, kind: k })}
                  >
                    <Icon className="size-3.5" /> {label}
                  </Button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  );
}
