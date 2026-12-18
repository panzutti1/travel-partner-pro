// Day trips («رحلات اليوم») in «إنشاء حجز» and on «العروض والباقات» — kept as simple as the Umrah
// programs (owner, 2026-11-15: «برنامج معمول وسعر كدا وشامل كدا بس مش اكثر»):
//  • TripEditor — the program: category, destination, times, meeting point, run days, seats per
//    day, what's included / not, pickup points and the options with their prices (and costs).
//  • TripBooking — one of our trips: pick the trip → the day (seats left) → option → adults /
//    children / infants → pickup point → names (optional). Priced again on the server.
//  • TripExternal — another company's trip, the simple way (owner 2026-11-28): company → name, date, place,
//    departure, description → price per person or for the whole group (+ max) and our cost → included /
//    not included → booked under one name or everybody's names; booked as an outside service.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Ban,
  CalendarDays,
  Check,
  Clock,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Sailboat,
  Trash2,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/app/ui";
import { TextAreaField } from "@/features/master-data/components";
import { formatMoney, earliestBookDate, todayIso } from "@/features/operations/model";
import { serviceSuppliersQuery, servicesOf } from "@/features/hotel-bookings/api";
import { daytripSeatsQuery, offersQuery, type Offer } from "./api";
import { simpleTrip, syncTrip, type Pax, type ServiceLine, onlyPicked } from "./model";
import { Counter, Price } from "./Pilgrimage";
import {
  TRIP_CATEGORIES,
  TRIP_INCLUDES,
  WEEK,
  daysText,
  emptyTripPick,
  newPickup,
  newTripOption,
  runsOn,
  timesText,
  tripFrom,
  tripPersons,
  tripPickText,
  tripTotal,
  type Trip,
  type TripForm,
  type TripPick,
} from "./trip";
import { Label, Step } from "./trip-parts";

const small = "h-8 text-sm";

// ------------------------------------------------------------------ editor
export function TripEditor({
  f,
  onChange,
  costWord = "التكلفة",
}: {
  f: TripForm;
  onChange: (f: TripForm) => void;
  /** «التكلفة» for our trips, «سعر الشركة» for another company's */
  costWord?: string;
}) {
  const set = (p: Partial<TripForm>) => onChange({ ...f, ...p });
  const setOpt = (i: number, p: Partial<TripForm["options"][number]>) =>
    set({ options: f.options.map((o, j) => (j === i ? { ...o, ...p } : o)) });
  const text = (k: keyof TripForm, label: string, ph = "", ltr = false, type = "text") => (
    <label>
      <Label>{label}</Label>
      <Input
        aria-label={label}
        dir={ltr ? "ltr" : undefined}
        type={type}
        className={small}
        placeholder={ph}
        value={f[k] as string}
        onChange={(e) => set({ [k]: e.target.value } as Partial<TripForm>)}
      />
    </label>
  );
  const listId = "trip-categories";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="col-span-2">
          <Label>نوع الرحلة</Label>
          <datalist id={listId}>
            {TRIP_CATEGORIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <Input
            aria-label="نوع الرحلة"
            list={listId}
            className={small}
            placeholder="رحلات يخت، سفاري، داي يوز…"
            value={f.category}
            onChange={(e) => set({ category: e.target.value })}
          />
        </label>
        <div className="col-span-2">{text("destination", "المكان", "الغردقة — جزيرة الجفتون")}</div>
        {text("start_time", "بتبدأ", "", true, "time")}
        {text("end_time", "بتخلص", "", true, "time")}
        <div className="col-span-2">{text("meeting_point", "مكان التجمع", "مارينا الغردقة")}</div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <div>
          <Label>بتطلع أيام (ولا حاجة = كل يوم)</Label>
          <div className="flex flex-wrap gap-1.5">
            {WEEK.map((w) => {
              const on = f.days.includes(w.iso);
              return (
                <button
                  key={w.iso}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set({ days: on ? f.days.filter((d) => d !== w.iso) : [...f.days, w.iso] })
                  }
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs transition-colors",
                    on
                      ? "border-cyan-500/50 bg-cyan-500/12 text-cyan-800 dark:text-cyan-200"
                      : "hover:bg-muted",
                  )}
                >
                  {w.label}
                </button>
              );
            })}
          </div>
        </div>
        {text("capacity", "أماكن في اليوم (اختياري)", "40", true)}
      </div>

      <div>
        <Label>الرحلة بتشمل</Label>
        <div className="flex flex-wrap gap-1.5">
          {[...new Set([...TRIP_INCLUDES, ...f.includes])].map((x) => {
            const on = f.includes.includes(x);
            return (
              <button
                key={x}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set({ includes: on ? f.includes.filter((y) => y !== x) : [...f.includes, x] })
                }
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs transition-colors",
                  on
                    ? "border-cyan-500/50 bg-cyan-500/12 text-cyan-800 dark:text-cyan-200"
                    : "hover:bg-muted",
                )}
              >
                {x}
              </button>
            );
          })}
          <AddChip
            onAdd={(x) => !f.includes.includes(x) && set({ includes: [...f.includes, x] })}
          />
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">اختيارات الرحلة والأسعار</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => set({ options: [...f.options, newTripOption()] })}
          >
            <Plus className="size-4" /> اختيار
          </Button>
        </div>
        {f.options.map((o, i) => (
          <div key={o.key} className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="grid size-7 place-items-center rounded-md bg-cyan-500/12 text-xs font-bold text-cyan-800 dark:text-cyan-200">
                {i + 1}
              </span>
              <Input
                aria-label={`اسم الاختيار ${i + 1}`}
                className={cn(small, "min-w-40 flex-1")}
                placeholder="بدون نقل / شامل النقل / يخت خاص"
                value={o.name}
                onChange={(e) => setOpt(i, { name: e.target.value })}
              />
              <span className="inline-flex rounded-md border p-0.5 text-xs">
                {(
                  [
                    ["person", "للفرد"],
                    ["booking", "للحجز كله"],
                  ] as const
                ).map(([v, l]) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={o.per === v}
                    onClick={() => setOpt(i, { per: v })}
                    className={cn(
                      "rounded px-2 py-1",
                      o.per === v
                        ? "bg-primary-solid text-primary-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {l}
                  </button>
                ))}
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={o.transport}
                  onChange={(e) => setOpt(i, { transport: e.target.checked })}
                />
                شامل النقل
              </label>
              {f.options.length > 1 && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-bad"
                  aria-label={`شيل الاختيار ${i + 1}`}
                  onClick={() => set({ options: f.options.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="py-1 text-start font-medium" />
                  {(o.per === "booking"
                    ? [["group", "الحجز كله"]]
                    : [
                        ["adult", "كبير"],
                        ["child", `طفل${f.child_age ? ` (${f.child_age})` : ""}`],
                        ["infant", "رضيع (0–2)"],
                      ]
                  ).map(([k, l]) => (
                    <th key={k} className="py-1 text-start font-medium">
                      {l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(["price", "cost"] as const).map((row) => (
                  <tr key={row}>
                    <td className="pe-2 text-xs text-muted-foreground">
                      {row === "price" ? "سعر البيع" : costWord}
                    </td>
                    {(o.per === "booking"
                      ? (["group"] as const)
                      : (["adult", "child", "infant"] as const)
                    ).map((k) => (
                      <td key={k} className="p-0.5">
                        <Input
                          aria-label={`${row === "price" ? "سعر" : costWord} ${k} ${i + 1}`}
                          type="number"
                          dir="ltr"
                          min={0}
                          className={cn(small, "tabular-nums")}
                          placeholder={row === "price" && k === "infant" ? "0 = مجانًا" : ""}
                          value={o[row][k]}
                          onChange={(e) => setOpt(i, { [row]: { ...o[row], [k]: e.target.value } })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {text("child_age", "سن الطفل", "6 – 11")}
        </div>
      </div>

      <div className="space-y-2 rounded-lg border p-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">نقط التجمع (اختياري)</p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            onClick={() => set({ pickups: [...f.pickups, newPickup()] })}
          >
            <Plus className="size-3.5" /> نقطة
          </Button>
        </div>
        {f.pickups.length === 0 && (
          <p className="text-xs text-muted-foreground">
            لو الرحلة بتلم الناس من أماكن (فنادق، ميادين) اكتبها هنا بالمعاد.
          </p>
        )}
        {f.pickups.map((p, i) => (
          <div key={p.key} className="grid grid-cols-[minmax(0,1fr)_7rem_2rem] gap-1.5">
            <Input
              aria-label={`نقطة التجمع ${i + 1}`}
              className={small}
              placeholder="فندق الشيراتون / ميدان الدهار"
              value={p.name}
              onChange={(e) =>
                set({
                  pickups: f.pickups.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                })
              }
            />
            <Input
              aria-label={`معاد نقطة التجمع ${i + 1}`}
              type="time"
              dir="ltr"
              className={small}
              value={p.time}
              onChange={(e) =>
                set({
                  pickups: f.pickups.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)),
                })
              }
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-8 text-muted-foreground"
              aria-label={`شيل نقطة التجمع ${i + 1}`}
              onClick={() => set({ pickups: f.pickups.filter((_, j) => j !== i) })}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <TextAreaField
          label="مش شامل (سطر لكل حاجة)"
          rows={3}
          value={f.excludes}
          onChange={(e) => set({ excludes: e.target.value })}
        />
        <TextAreaField
          label="ملاحظات وشروط"
          rows={3}
          value={f.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </div>
    </div>
  );
}

function AddChip({ onAdd }: { onAdd: (x: string) => void }) {
  const [v, setV] = useState("");
  return (
    <span className="inline-flex items-center gap-1">
      <Input
        aria-label="حاجة تانية الرحلة بتشملها"
        className="h-7 w-32 text-xs"
        placeholder="حاجة تانية…"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (v.trim()) onAdd(v.trim());
            setV("");
          }
        }}
      />
    </span>
  );
}

// ------------------------------------------------------------------ card
type CardInfo = {
  title: string;
  currency: string;
  trip: Trip;
  supplierName: string;
  supplierPhone: string | null;
};

const offerCard = (o: Offer): CardInfo => ({
  title: o.title,
  currency: o.currency,
  trip: o.trip!,
  supplierName: o.supplier_name,
  supplierPhone: o.supplier_phone,
});

function TripCard({
  info: o,
  onPick,
  compact,
  action,
}: {
  info: CardInfo;
  onPick?: () => void;
  compact?: boolean;
  action?: { label: string; outline?: boolean; icon?: boolean };
}) {
  const t = o.trip;
  const from = tripFrom(t);
  const times = timesText(t);
  return (
    <article className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <header className="flex flex-wrap items-center gap-4 bg-[linear-gradient(120deg,#08506b,#0f7f9c_55%,#e0a43a)] px-4 py-4 text-white">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/30 max-sm:hidden">
          <Sailboat className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="text-lg font-bold leading-snug">{o.title || "اسم الرحلة"}</h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
            {t.category && (
              <span className="rounded-full bg-white/15 px-2.5 py-0.5">{t.category}</span>
            )}
            {t.destination && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5">
                <MapPin className="size-3.5" /> {t.destination}
              </span>
            )}
            {times && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5"
                dir="ltr"
              >
                <Clock className="size-3.5" /> {times}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5">
              <CalendarDays className="size-3.5" /> {daysText(t.days)}
            </span>
          </div>
        </div>
        {from && (
          <div className="rounded-xl bg-white px-3 py-2 text-end text-foreground shadow-sm max-sm:flex max-sm:w-full max-sm:items-center max-sm:justify-between">
            <p className="text-[11px] text-muted-foreground">
              يبدأ من / {from.per === "booking" ? "للحجز" : "للفرد"}
            </p>
            <p className="text-2xl font-extrabold text-[#0f7f9c]">
              <Price v={from.v} currency={o.currency} />
            </p>
          </div>
        )}
      </header>

      {!compact && (
        <div className="space-y-4 p-4">
          <div className="overflow-hidden rounded-xl border">
            {t.options.map((x, i) => (
              <div
                key={i}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3 p-3",
                  i > 0 && "border-t",
                  i % 2 === 1 && "bg-muted/30",
                )}
              >
                <p className="text-sm font-semibold">
                  {x.name || `اختيار ${i + 1}`}
                  {x.transport && (
                    <span className="ms-2 rounded bg-cyan-500/12 px-1.5 text-[11px] font-medium text-cyan-800 dark:text-cyan-200">
                      شامل النقل
                    </span>
                  )}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(x.per === "booking"
                    ? [["الحجز كله", x.prices.group]]
                    : [
                        ["كبير", x.prices.adult],
                        [`طفل${t.child_age ? ` (${t.child_age})` : ""}`, x.prices.child],
                        ["رضيع", x.prices.infant],
                      ]
                  ).map(([l, v]) => (
                    <span
                      key={l as string}
                      className="rounded-lg bg-background px-2.5 py-1 text-center ring-1 ring-border"
                    >
                      <span className="block text-[11px] text-muted-foreground">{l}</span>
                      <span className="block text-sm font-bold">
                        {v === undefined ? (
                          "—"
                        ) : v === 0 ? (
                          "مجانًا"
                        ) : (
                          <Price v={v as number} currency={o.currency} />
                        )}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {(t.includes.length > 0 || t.excludes.length > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {t.includes.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-muted-foreground">بتشمل</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {t.includes.map((x) => (
                      <li
                        key={x}
                        className="flex items-center gap-1 rounded-full border border-cyan-500/30 bg-cyan-500/8 px-2.5 py-1 text-xs font-medium text-cyan-900 dark:text-cyan-100"
                      >
                        <Check className="size-3.5" /> {x}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {t.excludes.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-muted-foreground">مش شامل</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {t.excludes.map((x) => (
                      <li
                        key={x}
                        className="flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs text-muted-foreground"
                      >
                        <Ban className="size-3.5" /> {x}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {(t.meeting_point || t.capacity !== null) && (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {t.meeting_point && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5" /> التجمع: {t.meeting_point}
                </span>
              )}
              {t.capacity !== null && (
                <span className="inline-flex items-center gap-1">
                  <Users className="size-3.5" /> {t.capacity} مكان في اليوم
                </span>
              )}
            </p>
          )}
        </div>
      )}

      <footer className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-4 py-2.5">
        <span className="min-w-0 flex-1 text-sm">
          <span className="text-xs text-muted-foreground">الشركة: </span>
          <b className="font-medium">{o.supplierName}</b>
        </span>
        {o.supplierPhone && (
          <a
            href={`tel:${o.supplierPhone}`}
            dir="ltr"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium tabular-nums hover:bg-muted"
          >
            <Phone className="size-4 text-primary" /> {o.supplierPhone}
          </a>
        )}
        {onPick && (
          <Button
            type="button"
            variant={(action?.outline ?? compact) ? "outline" : "default"}
            className="h-9 px-5"
            onClick={onPick}
          >
            {action?.icon && <Pencil className="size-4" />}
            {action?.label ?? (compact ? "غيّر الرحلة" : "احجز الرحلة دي")}
          </Button>
        )}
      </footer>
    </article>
  );
}

// ------------------------------------------------------------------ booking steps
/** Names follow the head count; optional on a trip. */
const fitTo = (names: readonly string[], count: number) => {
  const next = names.slice(0, count);
  while (next.length < count) next.push("");
  return next;
};

function PickSteps({
  n0,
  trip,
  currency,
  date,
  onDate,
  seats,
  pick,
  names,
  pax,
  listId,
  agreed,
  cost,
  onPick,
  onNames,
  onAgreed,
}: {
  n0: number;
  trip: Trip;
  currency: string;
  date: string;
  onDate: (d: string) => void;
  /** seats left that day (our trips with a capacity) */
  seats?: { left: number | null; capacity: number | null } | undefined;
  pick: TripPick;
  names: string[];
  pax: readonly Pax[];
  listId: string;
  agreed: string;
  cost?: number | null;
  onPick: (pk: TripPick) => void;
  onNames: (n: string[]) => void;
  onAgreed: (v: string) => void;
}) {
  const opt = trip.options[pick.option];
  const total = tripTotal(trip, pick);
  const persons = tripPersons(pick);
  const agreedN = agreed.trim() === "" ? null : Number(agreed);
  const sellN = agreedN !== null && Number.isFinite(agreedN) ? agreedN : total;
  const runs = runsOn(trip, date);
  const full = seats?.left !== null && seats?.left !== undefined && persons > seats.left;
  const price = (k: "adult" | "child" | "infant") => {
    if (!opt || opt.per === "booking") return "";
    const v = opt.prices[k];
    return v === undefined ? "مش متاح" : v === 0 ? "مجانًا" : `${formatMoney(v, currency)} للفرد`;
  };
  return (
    <>
      <Step n={n0} title="يوم الرحلة" done={Boolean(date) && runs}>
        <div className="flex flex-wrap items-end gap-3">
          <label>
            <Label>التاريخ</Label>
            <Input
              type="date"
              dir="ltr"
              aria-label="يوم الرحلة"
              min={earliestBookDate()}
              className="h-9 w-44"
              value={date}
              onChange={(e) => onDate(e.target.value)}
            />
          </label>
          <p className="pb-2 text-xs text-muted-foreground">بتطلع: {daysText(trip.days)}</p>
          {date && !runs && (
            <p className="pb-2 text-xs font-medium text-bad">الرحلة مش بتطلع اليوم ده</p>
          )}
          {date && runs && seats?.capacity != null && (
            <p
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-medium tabular-nums",
                seats.left === 0 ? "bg-bad/12 text-bad" : "bg-good/12 text-good",
              )}
            >
              {seats.left === 0
                ? `اليوم ده كامل (${seats.capacity} مكان)`
                : `فاضل ${seats.left} من ${seats.capacity}`}
            </p>
          )}
        </div>
      </Step>

      <Step n={n0 + 1} title="اختار نوع الرحلة" done={Boolean(opt)}>
        <div className="flex flex-wrap gap-2">
          {trip.options.map((o, i) => {
            const on = i === pick.option;
            const from = o.per === "booking" ? o.prices.group : o.prices.adult;
            return (
              <button
                key={i}
                type="button"
                aria-pressed={on}
                onClick={() => onPick({ ...pick, option: i })}
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-3 py-2 text-start text-sm transition-colors",
                  on
                    ? "border-primary bg-primary/6 ring-1 ring-primary/40"
                    : "hover:border-primary/40",
                )}
              >
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full border",
                    on && "border-primary bg-primary-solid text-primary-foreground",
                  )}
                >
                  {on && <Check className="size-3" />}
                </span>
                <span>
                  <b className="block font-semibold">{o.name || `اختيار ${i + 1}`}</b>
                  {from !== undefined && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatMoney(from, currency)} {o.per === "booking" ? "للحجز" : "للفرد"}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </Step>

      {opt && (
        <Step n={n0 + 2} title="عدد الأفراد" done={persons > 0}>
          <div className="grid grid-cols-3 gap-2 sm:max-w-lg">
            <Counter
              label="كبار"
              hint={price("adult")}
              value={pick.adults}
              disabled={opt.per === "person" && opt.prices.adult === undefined}
              onChange={(n) => onPick({ ...pick, adults: Math.max(0, n) })}
            />
            <Counter
              label={`أطفال${trip.child_age ? ` (${trip.child_age})` : ""}`}
              hint={price("child")}
              value={pick.children}
              disabled={opt.per === "person" && opt.prices.child === undefined}
              onChange={(n) => onPick({ ...pick, children: Math.max(0, n) })}
            />
            <Counter
              label="رضع (0–2)"
              hint={price("infant")}
              value={pick.infants}
              disabled={opt.per === "person" && opt.prices.infant === undefined}
              onChange={(n) => onPick({ ...pick, infants: Math.max(0, n) })}
            />
          </div>
          {full && (
            <p className="mt-2 rounded-lg bg-warn/12 px-3 py-2 text-xs text-warn">
              العدد أكبر من الأماكن الفاضية ({seats?.left}) — الحجز هيترفض إلا لو معاك صلاحية
              الموافقة.
            </p>
          )}
          {persons > 0 && (
            <div className="mt-2 flex flex-wrap items-end justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2">
              <div>
                <p className="text-xs text-muted-foreground">
                  {tripPickText(pick)}
                  {opt.per === "booking" && " · سعر الحجز كله"}
                </p>
                <p className="text-lg font-bold tabular-nums">
                  {total !== null ? formatMoney(total, currency) : "—"}
                </p>
                {cost !== undefined && (
                  <p className="text-xs tabular-nums text-muted-foreground">
                    سعر الشركة {cost !== null ? formatMoney(cost, currency) : "— (اكتبه في الرحلة)"}
                    {cost !== null && sellN !== null && sellN < cost && (
                      <span className="ms-2 text-bad">البيع أقل من سعر الشركة</span>
                    )}
                  </p>
                )}
              </div>
              <label className="w-44">
                <Label>السعر المتفق عليه</Label>
                <Input
                  type="number"
                  dir="ltr"
                  min={0}
                  aria-label="السعر المتفق عليه للرحلة"
                  placeholder={total !== null ? String(total) : ""}
                  className="h-9 tabular-nums"
                  value={agreed}
                  onChange={(e) => onAgreed(e.target.value)}
                />
              </label>
            </div>
          )}
        </Step>
      )}

      {opt && trip.pickups.length > 0 && (
        <Step n={n0 + 3} title="هيركبوا منين" done={Boolean(pick.pickup)}>
          <div className="flex flex-wrap gap-2">
            {[{ name: "", time: "" }, ...trip.pickups].map((p) => {
              const on = pick.pickup === p.name;
              return (
                <button
                  key={p.name || "none"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onPick({ ...pick, pickup: p.name })}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-sm transition-colors",
                    on
                      ? "border-primary bg-primary-solid text-primary-foreground"
                      : "hover:bg-muted",
                  )}
                >
                  {p.name ? (
                    <>
                      {p.name}
                      {p.time && (
                        <span className="ms-1.5 text-xs opacity-80" dir="ltr">
                          {p.time}
                        </span>
                      )}
                    </>
                  ) : (
                    "هيروحوا لوحدهم"
                  )}
                </button>
              );
            })}
          </div>
        </Step>
      )}

      {persons > 0 && (
        <Step n={n0 + (trip.pickups.length > 0 ? 4 : 3)} title="الأسماء (اختياري)" done>
          <datalist id={listId}>
            {pax
              .filter((p) => p.name.trim())
              .map((p) => (
                <option key={p.key} value={p.name.trim()} />
              ))}
          </datalist>
          <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {names.map((name, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-cyan-500/12 text-xs font-bold text-cyan-800 tabular-nums dark:text-cyan-200">
                  {i + 1}
                </span>
                <Input
                  aria-label={`اسم الفرد ${i + 1}`}
                  list={listId}
                  maxLength={120}
                  placeholder={i === 0 ? "اسم المسؤول عن الحجز" : "الاسم"}
                  className="h-9"
                  value={name}
                  onChange={(e) => {
                    const next = [...names];
                    next[i] = e.target.value;
                    onNames(next);
                  }}
                />
              </li>
            ))}
          </ol>
        </Step>
      )}

      {trip.notes && (
        <div className="rounded-lg border border-dashed p-3 text-sm">
          <p className="mb-1 font-medium">ملاحظات وشروط</p>
          <p className="whitespace-pre-line text-muted-foreground">{trip.notes}</p>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ our trips
export function TripBooking({
  line,
  pax,
  onChange,
}: {
  line: ServiceLine;
  pax: readonly Pax[];
  onChange: (l: ServiceLine) => void;
}) {
  const offers = useQuery(offersQuery({ kind: "daytrip", on: "" }));
  const trips = (offers.data ?? []).filter((o) => o.trip);
  const picked = trips.find((o) => o.id === line.offerId) ?? null;
  const trip = line.offer?.trip ?? picked?.trip ?? null;
  const pick = line.tripPick ?? emptyTripPick();
  const names = line.seatNames ?? [];
  const seats = useQuery({
    ...daytripSeatsQuery(line.offerId, line.date),
    enabled: Boolean(line.offerId && line.date && trip?.capacity),
  });

  const choose = (o: Offer) =>
    onChange({
      ...line,
      offerId: o.id,
      supplierId: "",
      title: o.title,
      currency: o.currency,
      sell: "",
      date: o.valid_from && o.valid_from >= todayIso() ? o.valid_from : line.date,
      offer: {
        sell: o.sell,
        min: null,
        pricing: "person",
        currency: o.currency,
        trip: o.trip,
        supplier: o.supplier_id,
      },
      tripPick: emptyTripPick(),
      seatNames: [],
      pax: null,
    });

  if (!picked || !trip)
    return (
      <Step n={1} title="اختار الرحلة">
        {offers.isLoading ? (
          <Loading label="جارٍ تحميل الرحلات" />
        ) : trips.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            مفيش رحلات متسجلة — التعاقدات بتضيفها من «العروض والباقات»، أو اختار «خارجي».
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-4 [&>li]:min-w-0">
            {trips.map((o) => (
              <li key={o.id}>
                <TripCard info={offerCard(o)} onPick={() => choose(o)} />
              </li>
            ))}
          </ul>
        )}
      </Step>
    );

  const setPick = (pk: TripPick) =>
    onChange({ ...line, tripPick: pk, seatNames: fitTo(names, tripPersons(pk)) });
  return (
    <div className="space-y-5">
      <Step n={1} title="الرحلة" done>
        <TripCard
          info={offerCard(picked)}
          compact
          onPick={() =>
            onChange({
              ...line,
              offerId: "",
              offer: null,
              tripPick: undefined,
              seatNames: undefined,
            })
          }
        />
      </Step>
      <PickSteps
        n0={2}
        trip={trip}
        currency={picked.currency}
        date={line.date}
        onDate={(d) => onChange({ ...line, date: d })}
        seats={seats.data}
        pick={pick}
        names={names}
        pax={pax}
        listId={`trip-names-${line.key}`}
        agreed={line.sell}
        onPick={setPick}
        onNames={(n) => onChange({ ...line, seatNames: n })}
        onAgreed={(v) => onChange({ ...line, sell: v })}
      />
    </div>
  );
}

// ------------------------------------------------------------------ another company's trip
const typedNum = (v: string) => {
  const t = v.trim();
  if (t === "") return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};

export function TripExternal({
  line,
  pax,
  onChange,
}: {
  line: ServiceLine;
  pax: readonly Pax[];
  onChange: (l: ServiceLine) => void;
}) {
  // the simple shape (owner 2026-11-28): date, name, place, departure, price per person or for the group,
  // cost, included / not included, the name it is booked under (or everybody's names)
  const d = line.details;
  const t = simpleTrip(d);
  const names = line.seatNames ?? [];
  const name = (d["trip"] ?? "").trim();
  const namesMode = d["names_mode"] === "all" ? "all" : "one";
  const lead = pax.find((p) => p.name.trim())?.name.trim() ?? "";
  const update = (p: Partial<ServiceLine>) => {
    const next = syncTrip({ ...line, ...p });
    // booked under the receiver unless another name is typed
    const ns = next.seatNames ?? [];
    if (ns.length > 0 && !ns[0]!.trim() && lead && p.seatNames === undefined)
      onChange({ ...next, seatNames: [lead, ...ns.slice(1)] });
    else onChange(next);
  };
  const setD = (p: Record<string, string>) => update({ details: { ...line.details, ...p } });
  const setName = (i: number, v: string) => {
    const next = [...names];
    next[i] = v;
    update({ seatNames: next });
  };
  const money = (n: number) => formatMoney(n, line.currency);
  const companies = useQuery(
    serviceSuppliersQuery({ kind: "daytrip", q: "", country: "", from: "", to: "" }),
  );

  return (
    <div className="space-y-5">
      <Step n={1} title="شركات الرحلات — اتصل وخد البرنامج والسعر" done={Boolean(line.supplierId)}>
        <QuickAddCompany
          offer="daytrip"
          onAdded={(id) => update({ supplierId: id })}
          className="mb-2"
        />
        {!companies.data ? (
          <Loading label="بندوّر على الشركات" />
        ) : companies.data.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            مفيش شركات رحلات متسجلة — التعاقدات بتضيفها من «إضافة خدمة» أو زرار «شركة مش موجودة».
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>li]:min-w-0">
            {onlyPicked(companies.data, line.supplierId).map((c) => {
              const on = c.party_id === line.supplierId;
              const what = servicesOf(c)
                .filter((s) => s.kind === "daytrip")
                .map((s) => s.title)
                .filter(Boolean);
              return (
                <li key={c.party_id}>
                  <div
                    className={cn(
                      "flex h-full flex-col gap-2 rounded-xl border p-3 transition-colors",
                      on
                        ? "border-primary bg-primary/6 ring-1 ring-primary/40"
                        : "hover:border-primary/40",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-cyan-500/12 text-cyan-700 dark:text-cyan-300">
                        <Sailboat className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-snug">
                          <SupplierLink id={c.party_id} name={c.name} newTab />
                        </p>
                        {what.length > 0 && (
                          <p className="text-xs text-muted-foreground">{what.join(" · ")}</p>
                        )}
                      </div>
                      {on && <Check className="size-5 shrink-0 text-primary" />}
                    </div>
                    <div className="mt-auto flex items-center gap-2">
                      {c.phone ? (
                        <a
                          href={`tel:${c.phone}`}
                          dir="ltr"
                          className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border bg-background px-2 text-sm font-medium tabular-nums hover:bg-muted"
                        >
                          <Phone className="size-3.5 text-primary" /> {c.phone}
                        </a>
                      ) : (
                        <span className="flex-1 text-xs text-muted-foreground">مفيش تليفون</span>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant={on ? "default" : "outline"}
                        onClick={() => update({ supplierId: on ? "" : c.party_id })}
                      >
                        {on ? "إلغاء الاختيار" : "اختار"}
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Step>

      {line.supplierId && (
        <>
          <Step n={2} title="الرحلة" done={Boolean(name.length >= 2 && line.date)}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <Label>اسم الرحلة</Label>
                <Input
                  aria-label="اسم الرحلة"
                  maxLength={120}
                  placeholder="رحلة جزيرة الجفتون باليخت"
                  value={d["trip"] ?? ""}
                  onChange={(e) => setD({ trip: e.target.value })}
                />
              </label>
              <label className="block">
                <Label>تاريخ الرحلة</Label>
                <Input
                  type="date"
                  dir="ltr"
                  aria-label="تاريخ الرحلة"
                  min={earliestBookDate()}
                  value={line.date}
                  onChange={(e) => update({ date: e.target.value })}
                />
              </label>
              <label className="block">
                <Label>مكان الرحلة</Label>
                <Input
                  aria-label="مكان الرحلة"
                  maxLength={120}
                  placeholder="الغردقة"
                  value={d["destination"] ?? ""}
                  onChange={(e) => setD({ destination: e.target.value })}
                />
              </label>
              <label className="block">
                <Label>مكان التحرك</Label>
                <Input
                  aria-label="مكان التحرك"
                  maxLength={150}
                  placeholder="مرسى الممشى السياحي"
                  value={d["meeting_point"] ?? ""}
                  onChange={(e) => setD({ meeting_point: e.target.value })}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <Label>ميعاد التحرك</Label>
                  <Input
                    type="time"
                    dir="ltr"
                    aria-label="ميعاد التحرك"
                    value={d["start_time"] ?? ""}
                    onChange={(e) => setD({ start_time: e.target.value })}
                  />
                </label>
                <label className="block">
                  <Label>ميعاد الرجوع</Label>
                  <Input
                    type="time"
                    dir="ltr"
                    aria-label="ميعاد الرجوع"
                    value={d["end_time"] ?? ""}
                    onChange={(e) => setD({ end_time: e.target.value })}
                  />
                </label>
              </div>
              <div className="sm:col-span-2">
                <TextAreaField
                  label="وصف الرحلة"
                  value={d["description"] ?? ""}
                  onChange={(e) => setD({ description: e.target.value })}
                />
              </div>
            </div>
          </Step>

          <Step n={3} title="السعر" done={line.sell !== "" && line.cost !== ""}>
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="السعر إزاي">
                {(
                  [
                    ["person", "سعر بالفرد"],
                    ["group", "سعر الرحلة كلها (جروب)"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={t.mode === v}
                    onClick={() => setD({ price_mode: v })}
                    className={cn(
                      "rounded-full border px-4 py-1.5 text-sm font-semibold",
                      t.mode === v
                        ? "border-primary bg-primary-solid text-primary-foreground"
                        : "hover:bg-muted",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block">
                  <Label>عدد الأفراد</Label>
                  <Input
                    inputMode="numeric"
                    dir="ltr"
                    aria-label="عدد الأفراد"
                    value={d["persons"] ?? ""}
                    onChange={(e) => setD({ persons: e.target.value.replace(/[^\d٠-٩]/g, "") })}
                  />
                </label>
                <label className="block">
                  <Label>{t.mode === "person" ? "سعر البيع للفرد" : "سعر البيع للرحلة كلها"}</Label>
                  <Input
                    inputMode="decimal"
                    dir="ltr"
                    aria-label="سعر البيع"
                    value={d["unit_sell"] ?? ""}
                    onChange={(e) => setD({ unit_sell: e.target.value })}
                  />
                </label>
                <label className="block">
                  <Label>
                    {t.mode === "person" ? "التكلفة علينا للفرد" : "التكلفة علينا للرحلة كلها"}
                  </Label>
                  <Input
                    inputMode="decimal"
                    dir="ltr"
                    aria-label="التكلفة علينا"
                    value={d["unit_cost"] ?? ""}
                    onChange={(e) => setD({ unit_cost: e.target.value })}
                  />
                </label>
                {t.mode === "group" && (
                  <label className="block">
                    <Label>أقصى عدد للجروب</Label>
                    <Input
                      inputMode="numeric"
                      dir="ltr"
                      aria-label="أقصى عدد للجروب"
                      placeholder="مثلًا 20"
                      value={d["max_group"] ?? ""}
                      onChange={(e) => setD({ max_group: e.target.value.replace(/[^\d٠-٩]/g, "") })}
                    />
                  </label>
                )}
              </div>
              {t.sell !== null && (
                <p className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
                  {t.mode === "person" && t.unitSell !== null
                    ? `${money(t.unitSell)} × ${t.persons} = `
                    : ""}
                  <b className="tabular-nums">{money(t.sell)}</b> سعر البيع
                  {t.cost !== null && (
                    <>
                      {" "}
                      · التكلفة <b className="tabular-nums">{money(t.cost)}</b> · المكسب{" "}
                      <b
                        className={cn(
                          "tabular-nums",
                          t.sell < t.cost
                            ? "text-destructive"
                            : "text-emerald-700 dark:text-emerald-400",
                        )}
                      >
                        {money(t.sell - t.cost)}
                      </b>
                    </>
                  )}
                </p>
              )}
              {t.mode === "group" && t.max !== null && t.persons > t.max && (
                <p className="text-sm text-destructive">
                  عدد الأفراد أكتر من أقصى عدد للجروب ({t.max})
                </p>
              )}
            </div>
          </Step>

          <Step n={4} title="الرحلة شاملة إيه" done={Boolean(d["includes"])}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextAreaField
                label="شاملة (Included)"
                hint="كل حاجة في سطر: الغدا، المعدات، التصوير"
                value={d["includes"] ?? ""}
                onChange={(e) => setD({ includes: e.target.value })}
              />
              <TextAreaField
                label="مش شاملة (Not included)"
                value={d["excludes"] ?? ""}
                onChange={(e) => setD({ excludes: e.target.value })}
              />
            </div>
          </Step>

          <Step n={5} title="الحجز باسم مين" done={names.some((n) => n.trim())}>
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="الأسماء">
                {(
                  [
                    ["one", "باسم واحد"],
                    ["all", "أسماء كل الأفراد"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={namesMode === v}
                    onClick={() => setD({ names_mode: v })}
                    className={cn(
                      "rounded-full border px-4 py-1.5 text-sm font-semibold",
                      namesMode === v
                        ? "border-primary bg-primary-solid text-primary-foreground"
                        : "hover:bg-muted",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {t.persons < 1 ? (
                <p className="text-sm text-muted-foreground">اكتب عدد الأفراد الأول.</p>
              ) : namesMode === "one" ? (
                <label className="block max-w-md">
                  <Label>الحجز باسم</Label>
                  <Input
                    aria-label="الحجز باسم"
                    list={`trip-x-names-${line.key}`}
                    placeholder={lead || "اسم العميل"}
                    value={names[0] ?? ""}
                    onChange={(e) => setName(0, e.target.value)}
                  />
                </label>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {names.map((n, i) => (
                    <Input
                      key={i}
                      aria-label={`اسم الفرد ${i + 1}`}
                      list={`trip-x-names-${line.key}`}
                      placeholder={`الفرد ${i + 1}`}
                      value={n}
                      onChange={(e) => setName(i, e.target.value)}
                    />
                  ))}
                </div>
              )}
              <datalist id={`trip-x-names-${line.key}`}>
                {pax
                  .map((p) => p.name.trim())
                  .filter(Boolean)
                  .map((n) => (
                    <option key={n} value={n} />
                  ))}
              </datalist>
            </div>
          </Step>
        </>
      )}
    </div>
  );
}
