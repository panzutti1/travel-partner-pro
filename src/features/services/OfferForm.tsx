// «داخلي» services = offers with fixed prices (cost + sell) that the booking team books from «عروضنا».
// Moved here from «العروض والباقات» so «إضافة خدمة» and the supplier page share one form.
import { useMemo, useState } from "react";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextField } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { currenciesListQuery } from "@/features/finance/api";
import { supabase } from "@/integrations/supabase/client";
import {
  OFFER_FIELDS,
  OFFER_KINDS,
  OFFER_KIND_ORDER,
  saveOffer,
  type Offer,
  type OfferKind,
} from "@/features/new-booking/api";
import {
  ProgramEditor,
  programForm,
  programPayload,
  type ProgramForm,
} from "@/features/new-booking/ProgramEditor";
import { TripEditor } from "@/features/new-booking/DayTrip";
import { tripForm, tripFormProblem, tripPayload, type TripForm } from "@/features/new-booking/trip";
import { serviceSuppliersQuery } from "@/features/hotel-bookings/api";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { ProgramWebEditor, WebFields, type WebKind } from "./ProgramWebEditor";
import { webForm, webPayload, type WebForm } from "@/features/new-booking/program";
import type { Offer as CompanyOffer, SvcRow } from "@/features/suppliers/company";

export const offerSuppliersQuery = queryOptions({
  queryKey: ["nb", "offer-suppliers"] as const,
  queryFn: async () => {
    const r = await supabase
      .from("parties")
      .select("id,name")
      .eq("is_supplier", true)
      .eq("status", "active")
      .order("name")
      .limit(1000);
    if (r.error) throw new Error("تعذر تحميل الموردين.");
    return r.data;
  },
  staleTime: 60_000,
});

/**
 * Pick the supplier giving this service: the ones already registered for the kind first, then every
 * supplier; «شركة مش موجودة» adds one on the spot (with the service ticked) and picks it.
 */
export function SupplierPick({
  kind,
  value,
  onChange,
  preset,
  className,
}: {
  kind: OfferKind;
  value: string;
  onChange: (id: string) => void;
  preset?: Partial<SvcRow>;
  className?: string;
}) {
  const all = useQuery(offerSuppliersQuery);
  const mine = useQuery(serviceSuppliersQuery({ kind, q: "", country: "", from: "", to: "" }));
  const ids = useMemo(() => new Set((mine.data ?? []).map((c) => c.party_id)), [mine.data]);
  const first = (all.data ?? []).filter((s) => ids.has(s.id));
  const rest = (all.data ?? []).filter((s) => !ids.has(s.id));
  return (
    <div className={className}>
      <SelectField
        label="المورد اللي بيقدمها"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        hint={all.isLoading ? "جارٍ التحميل…" : undefined}
      >
        <option value="">اختار…</option>
        {first.length > 0 && (
          <optgroup label={`بيقدموا ${OFFER_KINDS[kind]}`}>
            {first.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label={first.length ? "باقي الموردين" : "الموردين"}>
          {rest.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </optgroup>
      </SelectField>
      <QuickAddCompany
        offer={kind as CompanyOffer}
        {...(preset ? { preset } : {})}
        onAdded={onChange}
        className="mt-2"
      />
    </div>
  );
}

/**
 * The offer form («داخلي»: fixed prices with us). Used in «إضافة خدمة» (kind chosen before, `lockKind`)
 * and to edit an offer (`OfferDialog`, from the supplier page and «العروض والباقات»).
 */
export function OfferForm({
  offer,
  kind,
  lockKind = false,
  supplierId = "",
  onSaved,
  onCancel,
}: {
  offer: Offer | null;
  kind: OfferKind;
  lockKind?: boolean;
  supplierId?: string;
  onSaved: (supplierId: string) => void;
  onCancel: () => void;
}) {
  const qc = useQueryClient();
  const currencies = useQuery(currenciesListQuery);
  const [f, setF] = useState({
    kind: offer?.kind ?? kind,
    title: offer?.title ?? "",
    supplier_id: offer?.supplier_id ?? supplierId,
    currency: offer?.currency ?? "EGP",
    pricing: offer?.pricing ?? ("person" as "person" | "booking"),
    sell: offer ? String(offer.sell) : "",
    min_sell: offer?.min_sell != null ? String(offer.min_sell) : "",
    cost: offer?.cost != null ? String(offer.cost) : "",
    valid_from: offer?.valid_from ?? "",
    valid_to: offer?.valid_to ?? "",
    details: { ...(offer?.details ?? {}) } as Record<string, string>,
    notes: offer?.notes ?? "",
    is_active: offer?.is_active ?? true,
  });
  const [error, setError] = useState("");
  const [prog, setProg] = useState<ProgramForm>(() =>
    programForm(offer?.program ?? null, offer?.program_cost ?? null),
  );
  const [trip, setTrip] = useState<TripForm>(() =>
    tripForm(offer?.trip ?? null, offer?.trip_cost ?? null),
  );
  const [web, setWeb] = useState<WebForm>(() => webForm(offer?.web));
  const isProgram = f.kind === "umrah" || f.kind === "hajj";
  const isTrip = f.kind === "daytrip";
  const set = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  const save = useMutation({
    mutationFn: () => {
      if (isTrip) {
        if (f.title.trim().length < 2) throw new Error("اكتب اسم الرحلة");
        if (!f.supplier_id) throw new Error("اختار الشركة اللي بتنفذ الرحلة");
        const p = tripFormProblem(trip);
        if (p) throw new Error(p);
        return saveOffer({
          id: offer?.id ?? null,
          kind: f.kind,
          title: f.title.trim(),
          supplier_id: f.supplier_id,
          currency: f.currency,
          pricing: "person",
          sell: 1,
          min_sell: null,
          cost: 0,
          valid_from: f.valid_from || null,
          valid_to: f.valid_to || null,
          details: {},
          notes: f.notes.trim(),
          is_active: f.is_active,
          web: webPayload(web) ?? {},
          ...tripPayload(trip),
        });
      }
      if (isProgram) {
        if (f.title.trim().length < 2) throw new Error("اكتب اسم البرنامج");
        if (!f.supplier_id) throw new Error("اختار المورد");
        const pp = programPayload(prog);
        return saveOffer({
          id: offer?.id ?? null,
          kind: f.kind,
          title: f.title.trim(),
          supplier_id: f.supplier_id,
          currency: f.currency,
          pricing: "person",
          sell: 1,
          min_sell: null,
          cost: 0,
          valid_from: f.valid_from || null,
          valid_to: f.valid_to || null,
          details: {},
          notes: f.notes.trim(),
          is_active: f.is_active,
          ...pp,
        });
      }
      const sell = Number(f.sell);
      const cost = Number(f.cost);
      if (f.title.trim().length < 2) throw new Error("اكتب اسم العرض");
      if (!f.supplier_id) throw new Error("اختار المورد");
      if (f.cost.trim() === "" || !(cost >= 0)) throw new Error("اكتب التكلفة");
      if (!(sell > 0)) throw new Error("اكتب سعر البيع");
      return saveOffer({
        id: offer?.id ?? null,
        kind: f.kind,
        title: f.title.trim(),
        supplier_id: f.supplier_id,
        currency: f.currency,
        pricing: f.pricing,
        sell,
        min_sell: f.min_sell.trim() === "" ? null : Number(f.min_sell),
        cost,
        valid_from: f.valid_from || null,
        valid_to: f.valid_to || null,
        details: Object.fromEntries(
          OFFER_FIELDS[f.kind]
            .map((x) => [x.key, (f.details[x.key] ?? "").trim()] as const)
            .filter(([, v]) => v !== ""),
        ),
        notes: f.notes.trim(),
        is_active: f.is_active,
        web: webPayload(web) ?? {},
      });
    },
    onSuccess: () => {
      toast.success("اتحفظ العرض");
      void qc.invalidateQueries({ queryKey: ["nb", "offers"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      onSaved(f.supplier_id);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="النوع"
          value={f.kind}
          disabled={lockKind}
          onChange={(e) => set({ kind: e.target.value as OfferKind })}
        >
          {OFFER_KIND_ORDER.map((k) => (
            <option key={k} value={k}>
              {OFFER_KINDS[k]}
            </option>
          ))}
        </SelectField>
        <TextField
          label="اسم العرض"
          value={f.title}
          maxLength={200}
          onChange={(e) => set({ title: e.target.value })}
          className="sm:col-span-2"
        />
        <SupplierPick
          kind={f.kind}
          value={f.supplier_id}
          onChange={(supplier_id) => set({ supplier_id })}
          className="sm:col-span-2"
        />
        <SelectField
          label="العملة"
          value={f.currency}
          onChange={(e) => set({ currency: e.target.value })}
        >
          {(currencies.data ?? [{ code: "EGP", name_ar: "" }]).map((c) => (
            <option key={c.code} value={c.code}>
              {c.code}
            </option>
          ))}
        </SelectField>
        {isTrip ? (
          <>
            <TextField
              label="شغالة من (اختياري)"
              type="date"
              dir="ltr"
              value={f.valid_from}
              onChange={(e) => set({ valid_from: e.target.value })}
            />
            <TextField
              label="لحد (اختياري)"
              type="date"
              dir="ltr"
              value={f.valid_to}
              onChange={(e) => set({ valid_to: e.target.value })}
            />
          </>
        ) : isProgram ? (
          <>
            <TextField
              label="تاريخ الرحلة"
              type="date"
              dir="ltr"
              value={f.valid_from}
              onChange={(e) => set({ valid_from: e.target.value })}
            />
            <TextField
              label="آخر يوم للحجز (اختياري)"
              type="date"
              dir="ltr"
              value={f.valid_to}
              onChange={(e) => set({ valid_to: e.target.value })}
            />
          </>
        ) : (
          <>
            <SelectField
              label="السعر"
              value={f.pricing}
              onChange={(e) => set({ pricing: e.target.value as "person" | "booking" })}
            >
              <option value="person">للفرد</option>
              <option value="booking">للحجز كله</option>
            </SelectField>
            <TextField
              label="التكلفة"
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              value={f.cost}
              onChange={(e) => set({ cost: e.target.value })}
            />
            <TextField
              label="سعر البيع"
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              value={f.sell}
              onChange={(e) => set({ sell: e.target.value })}
            />
            <TextField
              label="الحد الأدنى (اختياري)"
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              value={f.min_sell}
              onChange={(e) => set({ min_sell: e.target.value })}
            />
            <TextField
              label="ساري من"
              type="date"
              dir="ltr"
              value={f.valid_from}
              onChange={(e) => set({ valid_from: e.target.value })}
            />
            <TextField
              label="لحد"
              type="date"
              dir="ltr"
              value={f.valid_to}
              onChange={(e) => set({ valid_to: e.target.value })}
            />
          </>
        )}
      </div>
      {isTrip ? (
        <div className="space-y-3">
          <TripEditor f={trip} onChange={setTrip} />
          <WebFields w={web} onChange={setWeb} kind="daytrip" />
        </div>
      ) : isProgram ? (
        <div className="space-y-3">
          <ProgramEditor f={prog} onChange={setProg} />
          <ProgramWebEditor f={prog} onChange={setProg} />
        </div>
      ) : (
        <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
          {OFFER_FIELDS[f.kind].map((x) => (
            <TextField
              key={x.key}
              label={x.label}
              dir={x.ltr ? "ltr" : undefined}
              value={f.details[x.key] ?? ""}
              onChange={(e) => set({ details: { ...f.details, [x.key]: e.target.value } })}
            />
          ))}
        </div>
      )}
      {!isTrip && !isProgram && <WebFields w={web} onChange={setWeb} kind={f.kind as WebKind} />}
      <TextAreaField
        label="ملاحظات"
        rows={2}
        maxLength={1000}
        value={f.notes}
        onChange={(e) => set({ notes: e.target.value })}
      />
      <Field label="الحالة">
        <label className="inline-flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.is_active}
            onChange={(e) => set({ is_active: e.target.checked })}
            className="size-4"
          />
          العرض شغال (يظهر في «حجز جديد»)
        </label>
      </Field>
      <FormError message={error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={save.isPending}>
          إلغاء
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "جارٍ الحفظ…" : offer ? "حفظ" : "حفظ الخدمة"}
        </Button>
      </div>
    </form>
  );
}

export function OfferDialog({
  offer,
  kind,
  onClose,
}: {
  offer: Offer | null;
  kind: OfferKind;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>{offer ? "تعديل العرض" : "عرض جديد"}</DialogTitle>
        <DialogDescription>
          السعر اللي هنا هو اللي بينزل في «حجز جديد». التكلفة مش بتظهر لفريق الحجز.
        </DialogDescription>
        <OfferForm offer={offer} kind={kind} onSaved={onClose} onCancel={onClose} />
      </DialogContent>
    </Dialog>
  );
}
