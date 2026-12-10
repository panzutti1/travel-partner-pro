// Transport, flights, visas, hajj / umrah and day trips in «حجز جديد»: pick an offer from the catalog (price ready),
// or book an outside service priced by phone (supplier + cost + sell).
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Field, Loading, SelectField, TextField } from "@/components/app/ui";
import { currenciesListQuery } from "@/features/finance/api";
import { formatMoney, earliestBookDate } from "@/features/operations/model";
import { serviceSuppliersQuery } from "@/features/hotel-bookings/api";
import { SERVICE_FIELDS } from "@/features/hotel-bookings/model";
import { offersQuery, type Offer } from "./api";
import { NB_LABEL, transportTotals, type NbKind, type Pax, type ServiceLine } from "./model";
import { TransportStepper } from "./transport-look";
import { HEAD_CSS } from "./ExternalHotelHead";
import { LineCard, PaxChips, SupplierConfirmBox, Toggle } from "./shared";
import { AddonsBox } from "./AddonsBox";
import { TransportBooking } from "./TransportBooking";
import { FlightBooking } from "./FlightBooking";
import { VisaBooking } from "./VisaBooking";
import { PilgrimageExternal, ProgramBooking } from "./Pilgrimage";
import { programForm } from "./ProgramEditor";
import { emptyPick } from "./program";
import { TripBooking, TripExternal } from "./DayTrip";
import { emptyTripPick, tripForm } from "./trip";

export const emptyService = (
  key: number,
  kind: ServiceLine["kind"],
  date: string,
): ServiceLine => ({
  key,
  type: "service",
  kind,
  source: "offer",
  offerId: "",
  supplierId: "",
  title: "",
  date,
  currency: "EGP",
  cost: "",
  sell: "",
  details: {},
  pax: null,
  offer: null,
});

const offerLine = (o: Offer) =>
  Object.values(o.details)
    .filter((v) => typeof v === "string" && v.trim() !== "")
    .join(" · ");

export function ServiceLineCard({
  line,
  pax,
  onChange,
  onRemove,
}: {
  line: ServiceLine;
  pax: readonly Pax[];
  onChange: (l: ServiceLine) => void;
  onRemove: () => void;
}) {
  const set = (p: Partial<ServiceLine>) => onChange({ ...line, ...p });
  const view = line.source;
  const offers = useQuery({
    ...offersQuery({ kind: line.kind, on: line.date }),
    enabled:
      view === "offer" && line.kind !== "umrah" && line.kind !== "hajj" && line.kind !== "daytrip",
  });
  const persons = (line.pax ?? pax.map((p) => p.key)).length;
  const label = NB_LABEL[line.kind as NbKind] ?? "خدمة";
  const transport = line.kind === "transport" && view === "manual";
  const flight = line.kind === "flight" && view === "manual";
  const visa = line.kind === "visa" && view === "manual";
  const pilgrimage = line.kind === "umrah" || line.kind === "hajj";
  const daytrip = line.kind === "daytrip";
  /** «حج وعمرة» is one tile: switching keeps the source and starts the program over */
  const setPilgrimKind = (k: "umrah" | "hajj") =>
    k !== line.kind &&
    set({
      kind: k,
      addons: undefined,
      offerId: "",
      offer: null,
      supplierId: "",
      title: "",
      cost: "",
      sell: "",
      details: {},
      pax: null,
      programPick: view === "manual" ? emptyPick() : undefined,
      extProgram: view === "manual" ? programForm(null, null) : undefined,
      seatNames: view === "manual" ? [] : undefined,
    });

  return (
    <LineCard
      kind={line.kind as NbKind}
      title={pilgrimage ? "حج وعمرة" : daytrip ? "رحلات اليوم" : label}
      onRemove={onRemove}
      look={line.kind === "flight" ? "flight" : undefined}
      middle={
        line.kind === "transport" && view === "manual" ? (
          <TransportStepper
            done={[
              Boolean(line.details["from"] && line.details["to"] && line.supplierId),
              Boolean(line.supplierId && line.date && transportTotals(line).ready),
              Boolean(line.supplierConfirmed || line.confirmationNo?.trim()),
            ]}
          />
        ) : undefined
      }
      aside={
        <Toggle
          look={line.kind === "flight" ? "flight" : undefined}
          label={`مصدر ${label}`}
          value={view}
          options={[
            ["offer", pilgrimage ? "برامجنا" : daytrip ? "رحلاتنا" : "من العروض"],
            ["manual", "خارجي"],
          ]}
          onChange={(v) =>
            set({
              source: v,
              addons: undefined,
              offerId: "",
              offer: null,
              supplierId: "",
              title: "",
              cost: "",
              sell: "",
              // outside transport/flight/visa: one seat/ticket per passenger to start with
              ...(v === "manual" && daytrip
                ? {
                    // another company's trip, typed in the same shape as ours
                    pax: null,
                    seatNames: [],
                    details: {},
                    tripPick: emptyTripPick(),
                    extTrip: tripForm(null, null),
                  }
                : v === "manual" && pilgrimage
                  ? {
                      // another company's program, typed in the same shape as ours
                      pax: null,
                      seatNames: [],
                      details: {},
                      programPick: emptyPick(),
                      extProgram: programForm(null, null),
                    }
                  : v === "manual" &&
                      (line.kind === "transport" || line.kind === "flight" || line.kind === "visa")
                    ? {
                        pax: null,
                        seatNames: pax.map((p) => p.name),
                        details:
                          line.kind === "flight"
                            ? { trip: "one_way", class: "سياحية" }
                            : line.kind === "visa"
                              ? {
                                  visa_type: "سياحية",
                                  entries: "سفرة واحدة",
                                  processing: "عادي",
                                  papers: "صورة الباسبور|صورة شخصية خلفية بيضاء",
                                }
                              : { trip: "one_way" },
                        programPick: undefined,
                        extProgram: undefined,
                      }
                    : {
                        pax: null,
                        seatNames: undefined,
                        details: {},
                        programPick: undefined,
                        extProgram: undefined,
                        tripPick: undefined,
                        extTrip: undefined,
                      }),
            })
          }
        />
      }
    >
      {/* visa, umrah / hajj, day trips and other services take the hotel card's look (owner 2026-11-28: «نفس هوية
          الـ UX … على كل أنواع الحجوزات»); flight and transport keep their own */}
      {line.kind !== "flight" && line.kind !== "transport" && (
        <>
          <span className="vxh-skin hidden" aria-hidden="true" />
          <style>{HEAD_CSS}</style>
        </>
      )}
      {pilgrimage && (
        <div
          role="radiogroup"
          aria-label="حج ولا عمرة"
          className="inline-flex rounded-xl border bg-muted/40 p-1"
        >
          {(
            [
              ["umrah", "عمرة"],
              ["hajj", "حج"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={line.kind === k}
              onClick={() => setPilgrimKind(k)}
              className={cn(
                "rounded-lg px-5 py-1.5 text-sm font-medium transition-colors",
                line.kind === k ? "bg-background shadow-sm" : "text-muted-foreground",
              )}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      {daytrip && view === "offer" ? (
        <TripBooking line={line} pax={pax} onChange={onChange} />
      ) : daytrip ? (
        <TripExternal line={line} pax={pax} onChange={onChange} />
      ) : pilgrimage && view === "offer" ? (
        <ProgramBooking line={line} pax={pax} onChange={onChange} />
      ) : pilgrimage ? (
        <PilgrimageExternal line={line} pax={pax} onChange={onChange} />
      ) : transport ? (
        <TransportBooking line={line} pax={pax} onChange={onChange} />
      ) : flight ? (
        <FlightBooking line={line} pax={pax} onChange={onChange} />
      ) : visa ? (
        <VisaBooking line={line} pax={pax} onChange={onChange} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <TextField
              label="التاريخ"
              type="date"
              dir="ltr"
              min={earliestBookDate()}
              value={line.date}
              onChange={(e) => set({ date: e.target.value })}
            />
            <div className="sm:col-span-3">
              <Field label="مين رايح">
                <PaxChips pax={pax} value={line.pax} onChange={(v) => set({ pax: v })} />
              </Field>
            </div>
          </div>

          {view === "offer" ? (
            <OfferList
              offers={offers.data}
              loading={offers.isLoading}
              selected={line.offerId}
              persons={persons}
              onPick={(o) =>
                set({
                  offerId: o.id,
                  supplierId: "",
                  title: "",
                  currency: o.currency,
                  sell: "",
                  offer: {
                    sell: o.sell,
                    min: o.min_sell,
                    pricing: o.pricing,
                    currency: o.currency,
                    supplier: o.supplier_id,
                  },
                })
              }
              empty={`مفيش عروض ${label} سارية في التاريخ ده — اختار «خارجي» واكتب السعر.`}
            />
          ) : (
            <ManualService line={line} onChange={onChange} />
          )}
        </>
      )}

      {view === "offer" && line.offer && !line.offer.program && !line.offer.trip && (
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <div className="rounded-md bg-muted/60 px-3 py-2">
            <p className="text-xs text-muted-foreground">
              {line.offer.pricing === "person"
                ? `${persons} × ${formatMoney(line.offer.sell, line.offer.currency)}`
                : "سعر الحجز"}
            </p>
            <p className="font-semibold tabular-nums">
              {formatMoney(
                line.offer.sell * (line.offer.pricing === "person" ? persons : 1),
                line.offer.currency,
              )}
            </p>
          </div>
          {line.offer.min !== null && line.offer.min < line.offer.sell ? (
            <div className="rounded-md bg-warn/10 px-3 py-2">
              <p className="text-xs text-muted-foreground">الحد الأدنى</p>
              <p className="font-semibold tabular-nums">
                {formatMoney(
                  line.offer.min * (line.offer.pricing === "person" ? persons : 1),
                  line.offer.currency,
                )}
              </p>
            </div>
          ) : (
            <span />
          )}
          <TextField
            label="السعر المتفق عليه"
            type="number"
            dir="ltr"
            step="0.01"
            min={0}
            value={line.sell}
            onChange={(e) => set({ sell: e.target.value })}
            hint="فاضي = سعر العرض"
          />
        </div>
      )}
      {/* extras and both discounts, like a hotel (owner 2026-12-11) */}
      {(view === "manual" || line.offerId) && (
        <AddonsBox
          value={line.addons}
          onChange={(a) => set({ addons: a })}
          currency={line.offer?.currency ?? line.currency}
          who="المورد"
        />
      )}
      {/* outside transport asks it inside its own trip form */}
      {!transport && (
        <SupplierConfirmBox
          value={line}
          onChange={(c) => set(c)}
          look={line.kind === "flight" ? "flight" : undefined}
        />
      )}
    </LineCard>
  );
}

function OfferList({
  offers,
  loading,
  selected,
  persons,
  onPick,
  empty,
}: {
  offers: Offer[] | undefined;
  loading: boolean;
  selected: string;
  persons: number;
  onPick: (o: Offer) => void;
  empty: string;
}) {
  if (loading || !offers) return <Loading label="جارٍ تحميل العروض" />;
  if (offers.length === 0)
    return (
      <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
        {empty}
      </p>
    );
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {offers.map((o) => {
        const on = o.id === selected;
        return (
          <li key={o.id} className="min-w-0">
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(o)}
              className={cn(
                "flex w-full items-start gap-3 rounded-lg border p-3 text-start transition-colors",
                on
                  ? "border-primary bg-primary/8 ring-1 ring-primary/40"
                  : "hover:border-primary/40 hover:bg-muted/50",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                  on && "border-primary bg-primary-solid text-primary-foreground",
                )}
              >
                {on && <Check className="size-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{o.title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {offerLine(o) || o.supplier_name}
                </span>
                <span className="block text-xs text-muted-foreground">{o.supplier_name}</span>
              </span>
              <span className="shrink-0 text-end">
                <span className="block font-semibold tabular-nums">
                  {formatMoney(o.sell, o.currency)}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {o.pricing === "person"
                    ? `للفرد${persons > 1 ? ` · ${formatMoney(o.sell * persons, o.currency)}` : ""}`
                    : "للحجز"}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ManualService({
  line,
  onChange,
}: {
  line: ServiceLine;
  onChange: (l: ServiceLine) => void;
}) {
  const set = (p: Partial<ServiceLine>) => onChange({ ...line, ...p });
  const suppliers = useQuery(
    serviceSuppliersQuery({ kind: line.kind, q: "", country: "", from: "", to: "" }),
  );
  const currencies = useQuery(currenciesListQuery);
  const fields = SERVICE_FIELDS[line.kind] ?? [];
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <SelectField
          label="الشركة المقدمة"
          value={line.supplierId}
          onChange={(e) => set({ supplierId: e.target.value })}
          className="sm:col-span-2"
        >
          <option value="">اختار الشركة…</option>
          {(suppliers.data ?? []).map((s) => (
            <option key={s.party_id} value={s.party_id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="الوصف"
          value={line.title}
          maxLength={300}
          placeholder={line.kind === "flight" ? "القاهرة ⇄ جدة — مصر للطيران" : "وصف الخدمة"}
          onChange={(e) => set({ title: e.target.value })}
          className="sm:col-span-2"
        />
        <SelectField
          label="العملة"
          value={line.currency}
          onChange={(e) => set({ currency: e.target.value })}
        >
          {(currencies.data ?? [{ code: "EGP", name_ar: "" }]).map((c) => (
            <option key={c.code} value={c.code}>
              {c.code}
            </option>
          ))}
        </SelectField>
        <TextField
          label="التكلفة (إجمالي)"
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          value={line.cost}
          onChange={(e) => set({ cost: e.target.value })}
        />
        <TextField
          label="سعر البيع (إجمالي)"
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          value={line.sell}
          onChange={(e) => set({ sell: e.target.value })}
        />
      </div>
      {fields.length > 0 && (
        <details className="rounded-lg border px-3 py-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground">تفاصيل (اختياري)</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            {fields.map((f) => (
              <TextField
                key={f.key}
                label={f.label}
                type={f.type ?? "text"}
                dir={f.ltr ? "ltr" : undefined}
                value={line.details[f.key] ?? ""}
                onChange={(e) => set({ details: { ...line.details, [f.key]: e.target.value } })}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
