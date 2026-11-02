// «شروط الدفع» for a hotel or a supplier: the minimum paid to us before sending, collection on
// arrival in one of our cashboxes, and paying part / all of the hotel's due at the hotel.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Banknote, Building2, Check, Landmark, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { saveTerms, termsQuery, type HotelPay, type PaymentTerms } from "./api";
import { termsText } from "./model";

type Form = {
  pre: string;
  arrival: boolean;
  box: string;
  hotel: HotelPay;
  max: string;
  notes: string;
};
const toForm = (t: PaymentTerms | null): Form => ({
  pre: t ? String(t.min_prepay_pct) : "0",
  arrival: Boolean(t?.arrival_account_id),
  box: t?.arrival_account_id ?? "",
  hotel: t?.hotel_pay ?? "none",
  max: t && t.hotel_pay === "part" ? String(t.hotel_max_pct) : "",
  notes: t?.notes ?? "",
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
      return saveTerms({
        ...(accommodationId ? { accommodation_id: accommodationId } : { party_id: partyId! }),
        min_prepay_pct: pre,
        arrival_account_id: f.arrival ? f.box : null,
        hotel_pay: f.hotel,
        hotel_max_pct: f.hotel === "part" ? Number(f.max) : f.hotel === "full" ? 100 : 0,
        notes: f.notes,
      });
    },
    onSuccess: () => {
      toast.success("اتحفظت شروط الدفع");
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
          <Check className="size-4" /> حفظ شروط الدفع
        </Button>
      </div>
    </form>
  );
}
