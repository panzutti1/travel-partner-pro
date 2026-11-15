// «العروض والباقات» — priced offers for flights, visas, hajj, umrah, transport and day trips. Contracting/pricing
// (rates.manage or sell_prices.manage) edit them; the booking team sees prices (not costs) and books
// them from «حجز جديد».
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Field, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import {
  FormError,
  NoAccess,
  TextAreaField,
  useDebounced,
} from "@/features/master-data/components";
import { currenciesListQuery } from "@/features/finance/api";
import { formatMoney } from "@/features/operations/model";
import {
  OFFER_FIELDS,
  OFFER_KINDS,
  OFFER_KIND_ORDER,
  offerCanEditQuery,
  offersQuery,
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

export const Route = createFileRoute("/_authenticated/service-offers")({
  head: () => ({
    meta: [
      { title: "العروض والباقات — Valley X" },
      { name: "description", content: "عروض الطيران والتأشيرات والحج والعمرة والنقل بأسعارها." },
    ],
  }),
  component: ServiceOffersPage,
});

const suppliersQuery = queryOptions({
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

const dateAr = (d: string | null) =>
  d ? new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short" }).format(new Date(d)) : "";

function ServiceOffersPage() {
  const { allows } = useAuth();
  const canSee =
    allows("hotel_bookings.manage") || allows("rates.manage") || allows("sell_prices.manage");
  const canEdit = useQuery(offerCanEditQuery).data === true;
  const [kind, setKind] = useState<OfferKind | "">("");
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState<Offer | "new" | null>(null);
  const dq = useDebounced(q, 250);
  const offers = useQuery({ ...offersQuery({ kind, on: "", all, q: dq.trim() }), enabled: canSee });
  if (!canSee) return <NoAccess what="العروض والباقات" />;
  const showCost = (offers.data ?? []).some((o) => o.cost !== null);

  return (
    <>
      <PageHeader
        title="العروض والباقات"
        description="عروض جاهزة بسعرها: طيران، تأشيرات، حج، عمرة ونقل. فريق الحجز بيختارها من «حجز جديد» والسعر بينزل لوحده."
        actions={
          canEdit ? (
            <Button onClick={() => setEdit("new")}>
              <Plus className="size-4" /> عرض جديد
            </Button>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        {(["", ...OFFER_KIND_ORDER] as const).map((k) => (
          <button
            key={k || "all"}
            type="button"
            onClick={() => setKind(k)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm transition-colors",
              kind === k ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
            )}
          >
            {k ? OFFER_KINDS[k] : "الكل"}
          </button>
        ))}
        <label className="relative ms-auto block w-60">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ابحث في العروض"
            className="h-9 pe-8"
          />
        </label>
        <label className="inline-flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAll(e.target.checked)}
            className="size-4"
          />
          الموقوفة كمان
        </label>
      </div>

      {offers.error ? (
        <ErrorBox error={offers.error} />
      ) : !offers.data ? (
        <Loading label="جارٍ تحميل العروض" />
      ) : offers.data.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          مفيش عروض{canEdit ? " — اضغط «عرض جديد»" : ""}.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">العرض</th>
                <th className="px-3 py-2 text-start font-medium">النوع</th>
                <th className="px-3 py-2 text-start font-medium">المورد</th>
                <th className="px-3 py-2 text-end font-medium">سعر البيع</th>
                <th className="px-3 py-2 text-end font-medium">الحد الأدنى</th>
                {showCost && <th className="px-3 py-2 text-end font-medium">التكلفة</th>}
                <th className="px-3 py-2 text-start font-medium">ساري</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {offers.data.map((o) => (
                <tr key={o.id} className={cn("border-t", !o.is_active && "opacity-50")}>
                  <td className="px-3 py-2">
                    <p className="font-medium">{o.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {Object.values(o.details).filter(Boolean).join(" · ")}
                    </p>
                  </td>
                  <td className="px-3 py-2">{OFFER_KINDS[o.kind]}</td>
                  <td className="px-3 py-2">{o.supplier_name}</td>
                  <td className="px-3 py-2 text-end tabular-nums">
                    {formatMoney(o.sell, o.currency)}
                    <span className="block text-[11px] text-muted-foreground">
                      {o.pricing === "person" ? "للفرد" : "للحجز"}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums">
                    {o.min_sell !== null ? formatMoney(o.min_sell, o.currency) : "—"}
                  </td>
                  {showCost && (
                    <td className="px-3 py-2 text-end tabular-nums">
                      {o.cost !== null ? formatMoney(o.cost, o.currency) : "—"}
                    </td>
                  )}
                  <td className="px-3 py-2 text-xs">
                    {!o.is_active
                      ? "موقوف"
                      : o.valid_from || o.valid_to
                        ? `${dateAr(o.valid_from) || "…"} ← ${dateAr(o.valid_to) || "…"}`
                        : "دايمًا"}
                  </td>
                  {canEdit && (
                    <td className="px-2">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        aria-label={`تعديل ${o.title}`}
                        onClick={() => setEdit(o)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {edit && (
        <OfferDialog
          offer={edit === "new" ? null : edit}
          kind={kind || "flight"}
          onClose={() => setEdit(null)}
        />
      )}
    </>
  );
}

function OfferDialog({
  offer,
  kind,
  onClose,
}: {
  offer: Offer | null;
  kind: OfferKind;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const suppliers = useQuery(suppliersQuery);
  const currencies = useQuery(currenciesListQuery);
  const [f, setF] = useState({
    kind: offer?.kind ?? kind,
    title: offer?.title ?? "",
    supplier_id: offer?.supplier_id ?? "",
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
      });
    },
    onSuccess: () => {
      toast.success("اتحفظ العرض");
      void qc.invalidateQueries({ queryKey: ["nb", "offers"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>{offer ? "تعديل العرض" : "عرض جديد"}</DialogTitle>
        <DialogDescription>
          السعر اللي هنا هو اللي بينزل في «حجز جديد». التكلفة مش بتظهر لفريق الحجز.
        </DialogDescription>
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
            <SelectField
              label="المورد"
              value={f.supplier_id}
              onChange={(e) => set({ supplier_id: e.target.value })}
              className="sm:col-span-2"
            >
              <option value="">اختار…</option>
              {(suppliers.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectField>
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
            <TripEditor f={trip} onChange={setTrip} />
          ) : isProgram ? (
            <ProgramEditor f={prog} onChange={setProg} />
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
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "جارٍ الحفظ…" : "حفظ"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
