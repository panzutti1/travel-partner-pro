// «شروط الدفع» for a hotel or a supplier: the minimum paid to us before sending, collection on
// arrival in one of our cashboxes, and paying part / all of the hotel's due at the hotel.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Banknote,
  Building2,
  CalendarClock,
  Check,
  Landmark,
  Plus,
  Trash2,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { NativeSelect } from "@/components/app/ui";
import { saveTerms, termsQuery, type HotelPay, type PaymentTerms, type SupRule } from "./api";
import {
  SUP_PRESETS,
  SUP_WHEN,
  ruleFrom,
  scheduleProblem,
  scheduleText,
  termsText,
  whenOf,
  type SupWhen,
} from "./model";

type Form = {
  pre: string;
  arrival: boolean;
  box: string;
  hotel: HotelPay;
  max: string;
  notes: string;
  sched: SupRule[];
};
const toForm = (t: PaymentTerms | null): Form => ({
  pre: t ? String(t.min_prepay_pct) : "0",
  arrival: Boolean(t?.arrival_account_id),
  box: t?.arrival_account_id ?? "",
  hotel: t?.hotel_pay ?? "none",
  max: t && t.hotel_pay === "part" ? String(t.hotel_max_pct) : "",
  notes: t?.notes ?? "",
  sched: t?.supplier_schedule ?? [],
});

function Choice({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-sm transition-colors",
        on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

export function TermsEditor({
  accommodationId,
  partyId,
  canEdit,
  hotelWord = "الفندق",
}: {
  accommodationId?: string;
  partyId?: string;
  canEdit: boolean;
  /** «الفندق» or «المورد» */
  hotelWord?: string;
}) {
  const qc = useQueryClient();
  const q = useQuery(
    termsQuery(accommodationId ? [accommodationId] : [], partyId ? [partyId] : []),
  );
  const own = q.data
    ? ((accommodationId ? q.data.hotels[accommodationId] : q.data.parties[partyId ?? ""]) ?? null)
    : null;
  // a hotel without its own terms may inherit its supplier's
  const inherited = Boolean(own && accommodationId && own.accommodation_id !== accommodationId);
  const [f, setF] = useState<Form>(toForm(null));
  const [error, setError] = useState("");
  useEffect(() => {
    if (q.data) setF(toForm(own));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));

  const save = useMutation({
    mutationFn: async () => {
      const pre = Number(f.pre || 0);
      if (!(pre >= 0 && pre <= 100)) throw new Error("نسبة المقدم من 0 لحد 100");
      if (f.arrival && !f.box) throw new Error("اختار الخزنة اللي هتحصّل عند الوصول");
      if (f.hotel === "part" && !(Number(f.max) > 0 && Number(f.max) < 100))
        throw new Error(`اكتب أقصى نسبة تتدفع في ${hotelWord} (من 1 لحد 99)`);
      const bad = scheduleProblem(f.sched);
      if (bad) throw new Error(`جدول الدفع لـ${hotelWord}: ${bad}`);
      return saveTerms({
        ...(accommodationId ? { accommodation_id: accommodationId } : { party_id: partyId! }),
        min_prepay_pct: pre,
        arrival_account_id: f.arrival ? f.box : null,
        hotel_pay: f.hotel,
        hotel_max_pct: f.hotel === "part" ? Number(f.max) : f.hotel === "full" ? 100 : 0,
        notes: f.notes,
        supplier_schedule: f.sched,
      });
    },
    onSuccess: () => {
      toast.success("اتحفظت شروط التعامل");
      void qc.invalidateQueries({ queryKey: ["pay", "terms"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ تحميل شروط الدفع" />;
  const boxes = q.data.cashboxes;

  if (!canEdit)
    return (
      <p className="text-sm text-muted-foreground">
        {termsText(own) || "مفيش شروط دفع — أي دفعة لينا تكفي قبل الإرسال."}
        {own && own.supplier_schedule.length > 0 && (
          <span className="mt-1 block">
            بندفع لـ{hotelWord}: {scheduleText(own.supplier_schedule)}
          </span>
        )}
      </p>
    );

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      {inherited && (
        <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          الشروط دي جاية من المورد بتاع {hotelWord}؛ لو حفظت هنا هتبقى خاصة بـ{hotelWord} ده.
        </p>
      )}
      <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <span className="flex items-center gap-2 font-medium">
          <Landmark className="size-4 text-primary" /> المقدم لينا قبل الإرسال
        </span>
        <label className="flex items-center gap-2 text-sm">
          <Input
            aria-label="نسبة المقدم"
            type="number"
            dir="ltr"
            min={0}
            max={100}
            className="h-9 w-24 tabular-nums"
            value={f.pre}
            onChange={(e) => set({ pre: e.target.value })}
          />
          % من قيمة الحجز — لازم يتدفع ويتأكد التحويل قبل ما الحجز يتبعت لـ{hotelWord}
        </label>
      </div>

      <div className="space-y-2 rounded-lg border p-3">
        <label className="flex items-center gap-2 font-medium">
          <input
            type="checkbox"
            className="size-4 accent-[var(--primary)]"
            checked={f.arrival}
            onChange={(e) => set({ arrival: e.target.checked })}
          />
          <Wallet className="size-4 text-primary" /> الباقي ممكن يتحصّل عند الوصول في خزنتنا
        </label>
        {f.arrival &&
          (boxes.length === 0 ? (
            <p className="text-sm text-bad">مفيش خزن متسجلة — الحسابات تضيف خزنة الأول.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="خزنة الوصول">
              {boxes.map((b) => (
                <Choice key={b.id} on={f.box === b.id} onClick={() => set({ box: b.id })}>
                  {b.name} <span className="text-xs opacity-70">{b.currency}</span>
                </Choice>
              ))}
            </div>
          ))}
      </div>

      <div className="space-y-2 rounded-lg border p-3">
        <p className="flex items-center gap-2 font-medium">
          <Building2 className="size-4 text-primary" /> الدفع في {hotelWord} نفسه
        </p>
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="radiogroup"
          aria-label={`الدفع في ${hotelWord}`}
        >
          <Choice on={f.hotel === "none"} onClick={() => set({ hotel: "none" })}>
            مش متاح
          </Choice>
          <Choice on={f.hotel === "part"} onClick={() => set({ hotel: "part" })}>
            جزء
          </Choice>
          <Choice on={f.hotel === "full"} onClick={() => set({ hotel: "full" })}>
            حقه كامل
          </Choice>
          {f.hotel === "part" && (
            <label className="ms-2 flex items-center gap-2 text-sm">
              لحد
              <Input
                aria-label="أقصى نسبة في الفندق"
                type="number"
                dir="ltr"
                min={1}
                max={99}
                className="h-9 w-20 tabular-nums"
                value={f.max}
                onChange={(e) => set({ max: e.target.value })}
              />
              % من قيمة الحجز
            </label>
          )}
        </div>
        {f.hotel !== "none" && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Banknote className="mt-0.5 size-3.5 shrink-0" /> اللي العميل يدفعه في {hotelWord}{" "}
            بيتخصم من حق {hotelWord} علينا ومن المطلوب من العميل، ويتسجل لوحده يوم التسكين. مينفعش
            يزيد عن حق {hotelWord} (التكلفة).
          </p>
        )}
      </div>

      <ScheduleEditor rules={f.sched} onChange={(sched) => set({ sched })} hotelWord={hotelWord} />

      <label className="block">
        <span className="mb-1 block text-xs text-muted-foreground">ملاحظات للحجوزات</span>
        <Input
          aria-label="ملاحظات شروط الدفع"
          maxLength={1000}
          value={f.notes}
          placeholder="مثلًا: التحويل على حساب CIB بس"
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>

      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {termsText(own) ? `الحالي: ${termsText(own)}` : "لسه مفيش شروط دفع."}
        </span>
        <Button type="submit" disabled={save.isPending}>
          <Check className="size-4" /> حفظ شروط التعامل
        </Button>
      </div>
    </form>
  );
}

const daysLabel: Record<string, string> = {
  after: "بعد كام يوم",
  before: "بكام يوم",
  day: "يوم في الشهر",
};

/** «إمتى بندفع للفندق / المورد»: instalments, each a % / an amount / «الباقي» with its date. */
function ScheduleEditor({
  rules,
  onChange,
  hotelWord,
}: {
  rules: SupRule[];
  onChange: (r: SupRule[]) => void;
  hotelWord: string;
}) {
  const put = (i: number, p: Partial<SupRule>) =>
    onChange(rules.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const problem = scheduleProblem(rules);
  const hasRest = rules.some((r) => r.kind === "rest");
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div>
        <p className="flex items-center gap-2 font-medium">
          <CalendarClock className="size-4 text-primary" /> إمتى بندفع لـ{hotelWord}
        </p>
        <p className="text-xs text-muted-foreground">
          كل حجز بيتبعت لـ{hotelWord} بياخد الأقساط دي بتواريخها، والحسابات بتشوفها في «مستحقات
          الدفع» وتطلب التحويل.
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {SUP_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => onChange(p.rules.map((r) => ({ ...r })))}
            className={cn(
              "rounded-full border px-3 py-1 text-xs transition-colors",
              scheduleText(p.rules) === scheduleText(rules)
                ? "border-primary bg-primary text-primary-foreground"
                : "hover:bg-muted",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      {rules.length > 0 && (
        <ol className="space-y-2">
          {rules.map((r, i) => {
            const when = whenOf(r);
            const opt = SUP_WHEN.find((w) => w.key === when)!;
            const n = Math.abs(r.days);
            return (
              <li
                key={i}
                className="grid items-end gap-2 rounded-md bg-muted/40 p-2 sm:grid-cols-[1.25rem_8rem_5.5rem_minmax(11rem,1fr)_5.5rem_auto]"
              >
                <span className="self-center text-center text-xs tabular-nums text-muted-foreground">
                  {i + 1}
                </span>
                <label className="block">
                  <span className="mb-1 block text-xs text-muted-foreground">القسط</span>
                  <NativeSelect
                    aria-label={`نوع القسط ${i + 1}`}
                    value={r.kind}
                    onChange={(e) =>
                      put(i, {
                        kind: e.target.value as SupRule["kind"],
                        value: e.target.value === "rest" ? 0 : r.value,
                      })
                    }
                  >
                    <option value="pct">نسبة %</option>
                    <option value="fixed">مبلغ ثابت</option>
                    <option value="rest" disabled={hasRest && r.kind !== "rest"}>
                      الباقي كله
                    </option>
                  </NativeSelect>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-muted-foreground">
                    {r.kind === "pct" ? "النسبة %" : r.kind === "fixed" ? "المبلغ" : " "}
                  </span>
                  <Input
                    aria-label={`قيمة القسط ${i + 1}`}
                    type="number"
                    dir="ltr"
                    min={0}
                    className="h-9 tabular-nums"
                    disabled={r.kind === "rest"}
                    value={r.kind === "rest" ? "" : String(r.value || "")}
                    onChange={(e) => put(i, { value: Number(e.target.value) })}
                  />
                </label>
                <label className="block min-w-0">
                  <span className="mb-1 block text-xs text-muted-foreground">إمتى</span>
                  <NativeSelect
                    aria-label={`ميعاد القسط ${i + 1}`}
                    value={when}
                    onChange={(e) => {
                      const w = e.target.value as SupWhen;
                      put(i, ruleFrom(w, w === "month" ? 10 : w === "before" ? n || 3 : n));
                    }}
                  >
                    {SUP_WHEN.map((w) => (
                      <option key={w.key} value={w.key}>
                        {w.label}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-muted-foreground">
                    {opt.days === "none" ? " " : daysLabel[opt.days]}
                  </span>
                  <Input
                    aria-label={`أيام القسط ${i + 1}`}
                    type="number"
                    dir="ltr"
                    min={opt.days === "day" ? 1 : 0}
                    max={opt.days === "day" ? 28 : 365}
                    className="h-9 tabular-nums"
                    disabled={opt.days === "none"}
                    value={opt.days === "none" ? "" : String(n)}
                    onChange={(e) => put(i, ruleFrom(when, Number(e.target.value)))}
                  />
                </label>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-9 text-muted-foreground"
                  aria-label={`احذف القسط ${i + 1}`}
                  onClick={() => onChange(rules.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            );
          })}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={rules.length >= 8}
          onClick={() =>
            onChange([
              ...rules,
              hasRest
                ? { anchor: "sent", days: 0, kind: "pct", value: 30 }
                : { anchor: "start", days: -3, kind: "rest", value: 0 },
            ])
          }
        >
          <Plus className="size-4" /> قسط
        </Button>
        {rules.length > 0 && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange([])}>
            امسح الجدول
          </Button>
        )}
      </div>
      <p className={cn("text-sm", problem ? "text-bad" : "text-muted-foreground")}>
        {problem ??
          (rules.length
            ? `الخلاصة: ${scheduleText(rules)}`
            : `مفيش جدول: الحساب كله بيتدفع قبل الوصول بعدد الأيام المتسجل على المورد (3 أيام لو مش متسجل).`)}
      </p>
    </div>
  );
}
