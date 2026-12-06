// What a service needs from the customer (contracting): a short list per scope — a service kind
// (visas also per country), extras for one supplier, or extras for one hotel.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, FileCheck2, Plus, Trash2, Users, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import {
  inScope,
  requirementsQuery,
  saveRequirements,
  type ReqScope,
  type Requirement,
} from "./api";

type Row = {
  key: number;
  id?: string;
  label: string;
  per: Requirement["per"];
  required: boolean;
  hint: string;
};
let seq = 1;
const toRows = (list: Requirement[]): Row[] =>
  list.map((r) => ({
    key: seq++,
    id: r.id,
    label: r.label,
    per: r.per,
    required: r.required,
    hint: r.hint,
  }));

export const REQ_SUGGEST: Record<string, string[]> = {
  visa: [
    "صورة جواز السفر",
    "صورة شخصية خلفية بيضاء",
    "كشف حساب بنكي",
    "خطاب جهة العمل",
    "حجز فندق وطيران",
  ],
  flight: ["صورة جواز السفر", "صورة البطاقة"],
  hotel: ["صورة البطاقة / الباسبور", "قسيمة الزواج"],
  umrah: ["صورة جواز السفر", "صورة شخصية خلفية بيضاء", "شهادة التطعيم"],
  hajj: ["صورة جواز السفر", "صورة شخصية خلفية بيضاء", "شهادة التطعيم"],
  transport: ["صورة البطاقة"],
  daytrip: ["صورة البطاقة / الباسبور"],
  other: [],
};

export function RequirementsEditor({
  scope,
  canEdit,
  title,
}: {
  scope: ReqScope;
  canEdit: boolean;
  title?: string;
}) {
  const qc = useQueryClient();
  const q = useQuery(requirementsQuery);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const key = JSON.stringify(scope);
  useEffect(() => {
    if (q.data) setRows(toRows(inScope(q.data, scope)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, key]);
  const save = useMutation({
    mutationFn: () =>
      saveRequirements(
        scope,
        rows.filter((r) => r.label.trim().length >= 2).map(({ key: _k, ...r }) => r),
      ),
    onSuccess: () => {
      toast.success("اتحفظت المتطلبات");
      void qc.invalidateQueries({ queryKey: ["docs"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const set = (k: number, p: Partial<Row>) =>
    setRows((l) => l.map((r) => (r.key === k ? { ...r, ...p } : r)));
  const add = (label = "") =>
    setRows((l) => [...l, { key: seq++, label, per: "person", required: true, hint: "" }]);

  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const suggest = (REQ_SUGGEST[scope.kind] ?? []).filter((x) => !rows.some((r) => r.label === x));

  return (
    <div className="space-y-2">
      {title && (
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <FileCheck2 className="size-4 text-primary" /> {title}
        </p>
      )}
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">مفيش متطلبات — ضيف اللي محتاجينه من العميل.</p>
      )}
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li
            key={r.key}
            className="grid grid-cols-[minmax(0,1fr)_auto_auto_2rem] items-center gap-1.5"
          >
            <Input
              aria-label="المطلوب"
              className="h-8 text-sm"
              maxLength={120}
              disabled={!canEdit}
              placeholder="مثلًا: صورة جواز السفر"
              value={r.label}
              onChange={(e) => set(r.key, { label: e.target.value })}
            />
            <div
              className="inline-flex h-8 rounded-md border p-0.5 text-xs"
              role="radiogroup"
              aria-label="لكل"
            >
              {(
                [
                  ["person", "لكل مسافر", Users],
                  ["booking", "مرة للحجز", User],
                ] as const
              ).map(([k, l, I]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={r.per === k}
                  disabled={!canEdit}
                  onClick={() => set(r.key, { per: k })}
                  className={cn(
                    "inline-flex items-center gap-1 rounded px-2",
                    r.per === k ? "bg-primary-solid text-primary-foreground" : "hover:bg-muted",
                  )}
                >
                  <I className="size-3" /> {l}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={r.required}
                disabled={!canEdit}
                onChange={(e) => set(r.key, { required: e.target.checked })}
              />
              إجباري
            </label>
            {canEdit ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8 text-muted-foreground"
                aria-label="شيل"
                onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))}
              >
                <Trash2 className="size-4" />
              </Button>
            ) : (
              <span />
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => add()}
          >
            <Plus className="size-3.5" /> مطلوب
          </Button>
          {suggest.map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => add(x)}
              className="rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
            >
              + {x}
            </button>
          ))}
          <Button
            type="button"
            size="sm"
            className="ms-auto h-7 text-xs"
            disabled={save.isPending}
            onClick={() => {
              setError("");
              save.mutate();
            }}
          >
            <Check className="size-3.5" /> حفظ
          </Button>
        </div>
      )}
      <FormError message={error} />
    </div>
  );
}
