// B2B prices («أسعار الموقع» in the pricing section, owner 2026-11-18): a hotel's general sell seasons (per room: weekday + weekend B2B
// beside the sell and cost prices) and an offer (same shape as its own prices). The server refuses any
// B2B price below cost.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormError } from "@/features/master-data/components";
import { MEAL_PLANS, type MealPlan } from "@/features/operations/model";
import { date, num } from "@/lib/format";
import { offersQuery, type Offer } from "@/features/new-booking/api";
import {
  hotelSeasonsQuery,
  offerB2BQuery,
  rateRoomsQuery,
  saveOfferB2B,
  saveRateRooms,
  webKeys,
} from "./api";
import {
  PROGRAM_KEYS,
  TRIP_KEYS,
  offerPriceForm,
  offerPricePayload,
  offerPriceShape,
  type OfferPriceForm,
} from "./model";

const PriceInput = (p: { value: string; onChange: (v: string) => void; label: string }) => (
  <Input
    dir="ltr"
    inputMode="decimal"
    aria-label={p.label}
    className="h-9 w-28 text-end tabular-nums"
    value={p.value}
    onChange={(e) => p.onChange(e.target.value.replace(/[^\d.]/g, ""))}
  />
);

const toNum = (v: string) => (v.trim() === "" ? null : Number(v));
const show = (v: number | null) => (v === null ? "—" : num(v));

export function HotelB2BDialog({
  hotel,
  open,
  onOpenChange,
  canEdit,
}: {
  hotel: { id: string; name: string } | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  canEdit: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogTitle>أسعار B2B — {hotel?.name}</DialogTitle>
        <DialogDescription>{HOTEL_B2B_HINT}</DialogDescription>
        {open && hotel && <HotelB2BPanel hotelId={hotel.id} canEdit={canEdit} />}
      </DialogContent>
    </Dialog>
  );
}

export const HOTEL_B2B_HINT =
  "سعر الليلة للشركات لكل غرفة في كل موسم بيع. الويك إند اختياري (فاضي = نفس سعر الليلة العادية). الليالي الخاصة بتظهر على الموقع «السعر عند الطلب».";

/** A hotel's general sell seasons with the B2B price per room (used in the dialog and inline on «أسعار الموقع»). */
export function HotelB2BPanel({ hotelId, canEdit }: { hotelId: string; canEdit: boolean }) {
  const seasons = useQuery(hotelSeasonsQuery(hotelId));
  const [rate, setRate] = useState("");
  useEffect(() => {
    setRate((r) => r || seasons.data?.[0]?.id || "");
  }, [seasons.data]);
  if (seasons.isLoading) return <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>;
  if (!seasons.data?.length)
    return (
      <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        مفيش مواسم بيع شغالة للفندق ده. اعمل موسم البيع الأول من «تسعير البيع»، وبعدها اكتب سعر B2B
        هنا.
      </p>
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {seasons.data.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setRate(s.id)}
            className={`rounded-full border px-3 py-1 text-xs ${rate === s.id ? "border-primary bg-primary/10 font-semibold" : ""}`}
          >
            {date(s.valid_from)} ← {date(s.valid_to)} ·{" "}
            {MEAL_PLANS[(s.meal_plan ?? "") as MealPlan] ?? s.meal_plan} · {s.currency}
          </button>
        ))}
      </div>
      {rate && <SeasonRooms key={rate} rate={rate} canEdit={canEdit} />}
    </div>
  );
}

function SeasonRooms({ rate, canEdit }: { rate: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery(rateRoomsQuery(rate));
  const [f, setF] = useState<Record<string, { wd: string; we: string }>>({});
  const [error, setError] = useState("");
  useEffect(() => {
    if (!q.data) return;
    setF(
      Object.fromEntries(
        q.data.rooms.map((r) => [
          r.room_type_id,
          {
            // no B2B price yet → start from the selling price (saved only with «احفظ»)
            ...(r.b2b_weekday === null && r.b2b_weekend === null
              ? {
                  wd: r.sell_weekday === null ? "" : String(r.sell_weekday),
                  we: r.sell_weekend === null ? "" : String(r.sell_weekend),
                }
              : {
                  wd: r.b2b_weekday === null ? "" : String(r.b2b_weekday),
                  we: r.b2b_weekend === null ? "" : String(r.b2b_weekend),
                }),
          },
        ]),
      ),
    );
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      saveRateRooms(
        rate,
        Object.entries(f).map(([room_type_id, v]) => ({
          room_type_id,
          weekday: toNum(v.wd),
          weekend: toNum(v.we),
        })),
      ),
    onSuccess: () => {
      toast.success("اتحفظت أسعار B2B");
      void qc.invalidateQueries({ queryKey: webKeys.all });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  if (q.isLoading || !q.data) return <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>;
  const costs = q.data.rooms.some((r) => r.cost_weekday !== null);
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="p-2 text-start">الغرفة</th>
              {costs && <th className="p-2 text-start">التكلفة (عادي / ويك إند)</th>}
              <th className="p-2 text-start">سعر البيع (عادي / ويك إند)</th>
              <th className="p-2 text-start">B2B ليلة عادية</th>
              <th className="p-2 text-start">B2B ويك إند</th>
            </tr>
          </thead>
          <tbody>
            {q.data.rooms.map((r) => {
              const v = f[r.room_type_id] ?? { wd: "", we: "" };
              const set = (p: Partial<typeof v>) =>
                setF((all) => ({ ...all, [r.room_type_id]: { ...v, ...p } }));
              return (
                <tr key={r.room_type_id} className="border-t">
                  <td className="p-2 font-medium">{r.name}</td>
                  {costs && (
                    <td className="p-2 tabular-nums text-muted-foreground" dir="ltr">
                      {show(r.cost_weekday)} / {show(r.cost_weekend)}
                    </td>
                  )}
                  <td className="p-2 tabular-nums text-muted-foreground" dir="ltr">
                    {show(r.sell_weekday)} / {show(r.sell_weekend)}
                  </td>
                  <td className="p-2">
                    {canEdit ? (
                      <PriceInput
                        label={`B2B ${r.name}`}
                        value={v.wd}
                        onChange={(wd) => set({ wd })}
                      />
                    ) : (
                      show(r.b2b_weekday)
                    )}
                  </td>
                  <td className="p-2">
                    {canEdit ? (
                      <PriceInput
                        label={`B2B ويك إند ${r.name}`}
                        value={v.we}
                        onChange={(we) => set({ we })}
                      />
                    ) : (
                      show(r.b2b_weekend)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        الأسعار بالـ {q.data.currency} لليلة. سعر B2B مينفعش يبقى أقل من التكلفة في أي ليلة من
        الموسم.
        {canEdit &&
          q.data.rooms.some((r) => r.b2b_weekday === null && r.b2b_weekend === null) &&
          " الغرف اللي مالهاش سعر B2B اتملت من سعر البيع — غيّرها لو عايز واضغط احفظ عشان تتسجل."}
      </p>
      <FormError message={error} />
      {canEdit && (
        <div className="flex justify-end">
          <Button
            type="button"
            disabled={save.isPending}
            onClick={() => {
              setError("");
              save.mutate();
            }}
          >
            {save.isPending ? "جارٍ الحفظ…" : "احفظ أسعار B2B"}
          </Button>
        </div>
      )}
    </div>
  );
}

export function OfferB2BDialog({
  offerId,
  open,
  onOpenChange,
  canEdit,
}: {
  offerId: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  canEdit: boolean;
}) {
  const offers = useQuery({ ...offersQuery({ kind: "", on: "", all: true }), enabled: open });
  const offer = offers.data?.find((o) => o.id === offerId) ?? null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogTitle>سعر B2B — {offer?.title ?? ""}</DialogTitle>
        <DialogDescription>
          السعر اللي هيظهر للشركات على الموقع، بنفس شكل أسعار العرض. مينفعش يبقى أقل من التكلفة.
        </DialogDescription>
        {!offer ? (
          <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>
        ) : (
          <OfferB2BForm
            key={offer.id}
            offer={offer}
            canEdit={canEdit}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function OfferB2BForm({
  offer,
  canEdit,
  onDone,
}: {
  offer: Offer;
  canEdit: boolean;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const cur = useQuery(offerB2BQuery(offer.id));
  const [f, setF] = useState<OfferPriceForm | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!cur.isLoading) setF(offerPriceForm(offer, cur.data?.prices ?? null));
  }, [cur.isLoading, cur.data, offer]);
  const save = useMutation({
    mutationFn: () => saveOfferB2B(offer.id, offerPricePayload(offer.kind, f!)),
    onSuccess: () => {
      toast.success("اتحفظ سعر B2B");
      void qc.invalidateQueries({ queryKey: webKeys.all });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  if (!f) return <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>;
  const shape = offerPriceShape(offer.kind);
  const setOpt = (i: number, k: string, v: string) =>
    setF({
      ...f,
      options: f.options.map((o, j) => (j === i ? { ...o, values: { ...o.values, [k]: v } } : o)),
    });
  const ro = !canEdit;
  return (
    <div className="space-y-4">
      {shape === "plain" ? (
        <label className="flex items-center gap-3 text-sm">
          <span className="min-w-28">
            {offer.pricing === "booking" ? "سعر الحجز كله" : "سعر الفرد"}
          </span>
          <PriceInput label="سعر B2B" value={f.price} onChange={(price) => setF({ ...f, price })} />
          <span className="text-xs text-muted-foreground">
            سعر البيع {num(offer.sell)} {offer.currency}
            {offer.cost !== null && ` · التكلفة ${num(offer.cost)}`}
          </span>
        </label>
      ) : (
        f.options.map((o, i) => (
          <div key={i} className="rounded-lg border p-3">
            <p className="mb-2 text-sm font-semibold">{o.name || `اختيار ${i + 1}`}</p>
            <div className="flex flex-wrap gap-3">
              {(o.group
                ? ([["group", "سعر المجموعة"]] as const)
                : shape === "program"
                  ? PROGRAM_KEYS
                  : TRIP_KEYS
              ).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <span>{label}</span>
                  <PriceInput
                    label={`${o.name} ${label}`}
                    value={o.values[k] ?? ""}
                    onChange={(v) => setOpt(i, k, v)}
                  />
                </label>
              ))}
            </div>
          </div>
        ))
      )}
      {shape === "program" && (
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm">
            <span>الطفل</span>
            <PriceInput label="الطفل" value={f.child} onChange={(child) => setF({ ...f, child })} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span>الرضيع</span>
            <PriceInput
              label="الرضيع"
              value={f.infant}
              onChange={(infant) => setF({ ...f, infant })}
            />
          </label>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        الأسعار بالـ {offer.currency}. فاضي = مش معروض على الموقع.
      </p>
      {canEdit && !(cur.data?.prices && Object.keys(cur.data.prices).length) && (
        <p className="text-xs text-muted-foreground">
          اتملت من سعر البيع — غيّرها لو عايز واضغط احفظ عشان تتسجل.
        </p>
      )}
      <FormError message={error} />
      {!ro && (
        <div className="flex justify-end">
          <Button
            type="button"
            disabled={save.isPending}
            onClick={() => {
              setError("");
              save.mutate();
            }}
          >
            {save.isPending ? "جارٍ الحفظ…" : "احفظ سعر B2B"}
          </Button>
        </div>
      )}
    </div>
  );
}
