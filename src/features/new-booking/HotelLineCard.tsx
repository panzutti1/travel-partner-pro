// Hotel in «حجز جديد»: a contracted hotel (catalog prices, rooms, passengers in rooms, children by age)
// or an external hotel (typed cost and sell, booked through a supplier).
import {
  RoomPrice,
  RoomSheetProvider,
  RoomSheetTable,
  SheetLi,
  SheetSummary,
  usePublishRooms,
  useRoomSheet,
  type SheetItem,
} from "@/features/rooming-grid/RoomGrid";
import { perNight as perNightOf } from "@/features/rooming-grid/grid";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import {
  extKidsChange,
  extKidsOf,
  extSlots,
  moveExtRoom,
  removeExtRoom,
  retypeExtRoom,
} from "./ext-rooming";
import {
  Baby,
  Building2,
  Check,
  ChevronDown,
  Copy,
  Download,
  Handshake,
  Images,
  Loader2,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  SlidersHorizontal,
  StickyNote,
  Wand2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { nightsBetween } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Loading, NativeSelect, SelectField, TextField } from "@/components/app/ui";
import { roomTypesQuery } from "@/features/master-data/api";
import { useAuth } from "@/lib/auth";
import { amendQuote, bookingSourcesQuery, type QuickHotel } from "./api";
import { NewHotelDialog } from "./NewHotelDialog";
import { currenciesListQuery } from "@/features/finance/api";
import {
  MEAL_PLANS,
  addDays,
  dateAr,
  formatMoney,
  nights,
  todayIso,
} from "@/features/operations/model";
import { DraftGroupRooming } from "./DraftGroupRooming";
import { roomSummary } from "@/features/operations/api";
import {
  catalogQuery,
  hbKeys,
  offersOf,
  quoteChildren,
  type ChildQuote,
  quoteHotel,
  roomTypesOf,
  type CatalogHotel,
} from "@/features/hotel-bookings/api";
import { HotelCover, Stars } from "@/features/hotel-bookings/HotelCatalog";
import { HotelDetailsDialog } from "@/features/hotels/HotelDetails";
import { ChannelPick } from "@/features/hotels/ChannelPick";
import {
  NO_FILTERS,
  activeFilters,
  channelsById,
  cityCounts,
  filterHotels,
  type HotelChannel,
  type HotelFilters,
} from "./hotel-search";
import {
  addonsTotals,
  applyDraftSheet,
  autoAssign,
  childAges,
  EXT_WEEKEND,
  extTotals,
  hasUnits,
  soldFromUnits,
  keepAssign,
  newPax,
  nextKey,
  phoneOk,
  retypeRoomIn,
  roomStay,
  roomingDraft,
  roomSlots,
  type ExtRoom,
  type ExternalHotelLine,
  type HotelLine,
  type Pax,
  type RoomInfo,
  type RoomPick,
} from "./model";
import { LineCard, PaxChips, SupplierConfirmBox, Toggle } from "./shared";
import { AddonsBox } from "./AddonsBox";
import { UnitPrice } from "./UnitPrice";
import { ChildPolicyEditor } from "@/features/hotels/ChildPolicyEditor";
import { childPolicyQuery } from "@/features/hotels/HotelChildPolicy";
import { emptyPolicyForm, policyForm, type PolicyForm } from "@/features/hotels/child-policy";
import { CountInput } from "@/components/app/CountInput";

const mealLabel = (m: string) =>
  MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m || "بدون وجبات";

/** Editing a booked hotel: nights already booked keep their agreed price (server quote). */
export type AmendCtx = { reservationId: string; hotelId: string; currency: string };

type Props = {
  line: HotelLine | ExternalHotelLine;
  pax: readonly Pax[];
  customerId: string | null;
  onChange: (l: HotelLine | ExternalHotelLine) => void;
  onRemove?: (() => void) | undefined;
  /** «ضيف فترة تانية لنفس الفندق»: another line with the same hotel, other dates / rooms */
  onAddPeriod?: (() => void) | undefined;
  amend?: AmendCtx | undefined;
  /** change the people (children added / removed room by room in «شيت التسكين») */
  onPax?: ((f: (list: Pax[]) => Pax[]) => void) | undefined;
  /** for the rooming sheet sent to the customer before booking */
  customerName?: string | undefined;
  /** the card's other periods (same hotel, other dates), shown inside the card (owner 2026-11-19) */
  periods?: readonly (HotelLine | ExternalHotelLine)[] | undefined;
  onPeriodChange?: ((l: HotelLine | ExternalHotelLine) => void) | undefined;
  onPeriodRemove?: ((key: number) => void) | undefined;
  /** a booked period being edited (one reservation each): its own amend context */
  periodAmend?: ((key: number) => AmendCtx | undefined) | undefined;
  /** the travellers one period sees (editing several booked periods: each has its own) */
  paxFor?: ((key: number) => readonly Pax[]) | undefined;
  /** the card and its periods replaced at once (the whole-booking sheet read back) */
  onGroup?: ((lines: (HotelLine | ExternalHotelLine)[]) => void) | undefined;
  /** editing a booked hotel that is not in the sell catalog (no current offer): built from the booking */
  fallbackHotel?: CatalogHotel | undefined;
};

export function HotelLineCard({
  line,
  pax,
  customerId,
  onChange,
  onRemove,
  onAddPeriod,
  amend,
  onPax,
  customerName,
  periods = [],
  onPeriodChange,
  onPeriodRemove,
  periodAmend,
  paxFor,
  onGroup,
  fallbackHotel,
}: Props) {
  const toggle = (
    <Toggle
      label="نوع الفندق"
      value={line.type}
      options={[
        ["hotel", "متعاقد"],
        ["external_hotel", "خارجي"],
      ]}
      onChange={(v) => {
        if (v === line.type) return;
        if (v === "external_hotel")
          onChange(
            emptyExternal(line.key, {
              checkIn: line.checkIn,
              checkOut: line.checkOut,
              meal: line.meal,
              currency: line.currency,
            }),
          );
        else onChange(emptyHotel(line.key, line.checkIn, line.checkOut));
      }}
    />
  );
  const grouped = periods.length > 0;
  // one rooming sheet for every period: each period's ContractedHotel draws its rooms into this host
  const [host, setHost] = useState<HTMLElement | null>(null);
  // a room whose dates are changed in the sheet moves to the period with those dates (a new one when none)
  const moveExt =
    onGroup && line.type === "external_hotel"
      ? (key: number, slot: string, checkIn: string, checkOut: string) => {
          const all = [line, ...periods].filter(
            (x): x is ExternalHotelLine => x.type === "external_hotel",
          );
          const res = moveExtRoom(all, key, slot, checkIn, checkOut);
          for (const i of res.issues) toast.warning(i);
          if (res.moved) {
            onGroup(res.lines);
            toast.success("الغرفة اتنقلت للفترة بتواريخها — راجع السعر");
          }
        }
      : undefined;
  const moveRoom =
    onGroup && line.type === "hotel"
      ? (key: number, slot: string, checkIn: string, checkOut: string) => {
          // names come from the guests put in each room (by slot) and slots renumber when a room leaves —
          // so every room's name / phone is written into the room itself first, and travels with it
          const by = new Map<
            string,
            {
              key: string;
              name: string;
              phone: string;
              notes: string;
              checkIn: string;
              checkOut: string;
            }[]
          >();
          for (const l of [line, ...periods]) {
            if (l.type !== "hotel") continue;
            const guests = paxFor ? paxFor(l.key) : pax;
            by.set(
              `L${l.key}`,
              roomSlots(l.rooms).map((x) => {
                const inRoom = guests.filter(
                  (g) => l.assign[g.key] === x.slot && g.type === "adult",
                );
                const cur = l.roomInfo?.[x.slot];
                const move = l.key === key && x.slot === slot;
                return {
                  key: x.slot,
                  name:
                    (cur?.name ?? "").trim() ||
                    inRoom
                      .filter((g) => g.name.trim())
                      .map((g) => g.name.trim())
                      .join(" + "),
                  phone:
                    (cur?.phone ?? "").trim() ||
                    (inRoom.find((g) => g.phone.trim())?.phone.trim() ?? ""),
                  notes: "",
                  checkIn: move ? checkIn : "",
                  checkOut: move ? checkOut : "",
                };
              }),
            );
          }
          const res = applyDraftSheet([line, ...periods], by);
          for (const i of res.issues) toast.warning(i);
          if (res.moved) {
            onGroup(res.lines);
            toast.success("الغرفة اتنقلت للفترة بتواريخها — راجع السعر");
          }
        }
      : undefined;
  // «+ غرفة» under the sheet: one more room of the last room's type in the last period
  const addRoomToLast = () => {
    const target = periods.length ? periods[periods.length - 1]! : line;
    let next: HotelLine | ExternalHotelLine;
    if (target.type === "hotel") {
      const typeId = roomSlots(target.rooms).at(-1)?.typeId ?? target.rooms[0]?.id;
      if (!typeId) return;
      next = {
        ...target,
        rooms: target.rooms.map((r) => (r.id === typeId ? { ...r, qty: r.qty + 1 } : r)),
      };
    } else {
      if (target.rooms.length === 0) return;
      next = {
        ...target,
        rooms: target.rooms.map((r, i) => (i === target.rooms.length - 1 ? { ...r, qty: r.qty + 1 } : r)),
      };
    }
    if (periods.length) onPeriodChange?.(next);
    else onChange(next);
  };
  const named = Boolean(line.hotelId || (line.type === "external_hotel" && line.hotelName.trim()));
  // periods sit inside the card, before the extras / discounts (one set for every period)
  const extra = (
    <>
      {periods.map((p, i) => (
        <section
          key={p.key}
          id={`nb-line-${p.key}`}
          aria-label={`الفترة ${i + 2}`}
          className="scroll-mt-24 space-y-3 rounded-xl border-2 border-dashed border-primary/30 p-3"
        >
          {p.type === "hotel" ? (
            <ContractedHotel
              line={p}
              pax={paxFor ? paxFor(p.key) : pax}
              customerId={customerId}
              onChange={(n) => onPeriodChange?.(n)}
              onPax={onPax}
              customerName={customerName}
              part="period"
              periodNo={i + 2}
              amend={periodAmend?.(p.key)}
              fallbackHotel={fallbackHotel}
              onRemovePeriod={
                onPeriodRemove && !periodAmend?.(p.key) ? () => onPeriodRemove(p.key) : undefined
              }
              sheetHost={host}
              sheetOrder={i + 1}
              onMoveRoom={moveRoom}
            />
          ) : (
            <ExternalHotel
              line={p}
              pax={pax}
              onChange={(n) => onPeriodChange?.(n)}
              part="period"
              periodNo={i + 2}
              sheetHost={host}
              sheetOrder={i + 1}
              onMoveRoom={moveExt}
              onRemovePeriod={
                onPeriodRemove && !periodAmend?.(p.key) ? () => onPeriodRemove(p.key) : undefined
              }
            />
          )}
        </section>
      ))}
      {onAddPeriod && named && (
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onAddPeriod}
            title="غرف تانية في نفس الفندق بتواريخ مختلفة — شيت التسكين واحد، والإضافات والخصومات وتأكيد الفندق مرة واحدة للفترات كلها."
          >
            <Plus className="size-4" /> فترة تانية
          </Button>
        </div>
      )}
      {(line.type === "hotel" || line.type === "external_hotel") && (
        <SheetSection setHost={setHost} onAdd={addRoomToLast} />
      )}
      {onGroup && named && !amend && (
        <DraftGroupRooming
          group={[line, ...periods]}
          pax={pax}
          customerName={customerName ?? ""}
          onGroup={onGroup}
        />
      )}
    </>
  );
  return (
    <RoomSheetProvider>
      <LineCard
        kind="hotel"
        title={line.type === "hotel" ? "فندق" : "فندق خارجي"}
        aside={
          <>
            {onAddPeriod && named && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onAddPeriod}
                title="غرف تانية في نفس الفندق بتواريخ مختلفة"
              >
                <Plus className="size-4" /> فترة
              </Button>
            )}
            {toggle}
          </>
        }
        onRemove={onRemove}
      >
        {line.type === "hotel" ? (
          <ContractedHotel
            line={line}
            pax={paxFor ? paxFor(line.key) : pax}
            customerId={customerId}
            onChange={onChange}
            amend={amend && amend.hotelId === line.hotelId ? amend : undefined}
            fallbackHotel={fallbackHotel}
            onPax={onPax}
            customerName={customerName}
            periodNo={grouped ? 1 : undefined}
            extra={extra}
            sheetHost={host}
            onMoveRoom={moveRoom}
          />
        ) : (
          <ExternalHotel
            line={line}
            pax={pax}
            onChange={onChange}
            periodNo={grouped ? 1 : undefined}
            extra={extra}
            sheetHost={host}
            onMoveRoom={moveExt}
          />
        )}
        {/* while booking only (editing a booked hotel has no remove button and its own confirmation) */}
        {onRemove && (
          <SupplierConfirmBox
            who={line.type === "hotel" ? "الفندق" : "المورد"}
            value={line}
            onChange={(c) => onChange({ ...line, ...c })}
          />
        )}
      </LineCard>
    </RoomSheetProvider>
  );
}

export const emptyHotel = (
  key: number,
  checkIn = addDays(todayIso(), 1),
  checkOut = addDays(todayIso(), 3),
): HotelLine => ({
  key,
  type: "hotel",
  hotelId: "",
  checkIn,
  checkOut,
  meal: "",
  currency: "EGP",
  rooms: [],
  assign: {},
  sold: "",
  quoted: { total: null, min: null, ready: false },
});

/**
 * «فترة تانية لنفس الفندق» (owner 2026-11-19): a new line for the same hotel, bought the same way, same
 * meal and currency; dates start as the first period's and the rooms as one of each type — the agent sets
 * them. It is booked as its own service of the booking (own dates, nights, price and supplier confirmation).
 */
export function nextPeriod(
  line: HotelLine | ExternalHotelLine,
  key: number,
): HotelLine | ExternalHotelLine {
  if (line.type === "hotel")
    return {
      ...emptyHotel(key, line.checkIn, line.checkOut),
      hotelId: line.hotelId,
      meal: line.meal,
      currency: line.currency,
      rooms: line.rooms.map((r) => ({ ...r, qty: 1 })),
    };
  return {
    ...emptyExternal(key, line),
    channel: line.channel,
    hotelId: line.hotelId,
    hotelName: line.hotelName,
    city: line.city,
    address: line.address,
    supplierId: line.supplierId,
    weekendDays: line.weekendDays ? [...line.weekendDays] : [...EXT_WEEKEND],
    ...(line.childPolicy ? { childPolicy: line.childPolicy } : {}),
    rooms: line.rooms.map((r) => ({
      key: nextKey(),
      room: r.room,
      qty: 1,
      cost: r.cost,
      sell: r.sell,
      ...(r.costWeekend ? { costWeekend: r.costWeekend } : {}),
      ...(r.sellWeekend ? { sellWeekend: r.sellWeekend } : {}),
    })),
  };
}

function Dates({
  checkIn,
  checkOut,
  onChange,
}: {
  checkIn: string;
  checkOut: string;
  onChange: (d: { checkIn: string; checkOut: string }) => void;
}) {
  const n = nights(checkIn, checkOut);
  // typed nights (kept as text so the field can be cleared while typing)
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <>
      <TextField
        label="الوصول"
        type="date"
        dir="ltr"
        value={checkIn}
        min={todayIso()}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          // moving the arrival keeps the number of nights
          onChange({ checkIn: v, checkOut: addDays(v, n > 0 ? n : 1) });
        }}
      />
      <TextField
        label="الليالي"
        aria-label="عدد الليالي"
        type="number"
        dir="ltr"
        inputMode="numeric"
        min={1}
        max={60}
        value={typed ?? (n > 0 ? String(n) : "")}
        onChange={(e) => {
          setTyped(e.target.value);
          const k = Math.floor(Number(e.target.value));
          if (k >= 1 && k <= 60) onChange({ checkIn, checkOut: addDays(checkIn, k) });
        }}
        onBlur={() => setTyped(null)}
      />
      <TextField
        label="المغادرة"
        type="date"
        dir="ltr"
        value={checkOut}
        min={addDays(checkIn, 1)}
        hint={n > 0 ? undefined : "تاريخ غير صالح"}
        onChange={(e) => {
          setTyped(null);
          onChange({ checkIn, checkOut: e.target.value });
        }}
      />
    </>
  );
}

// ------------------------------------------------------------------ contracted hotel
/** «مباشر» / «عن طريق وسيط: <company>» with the company's contact and phone. */
export function ChannelBadge({
  ch,
  full = false,
}: {
  ch: HotelChannel | undefined;
  full?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  if (!ch) return null;
  if (ch.channel === "direct")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
        <Building2 className="size-3" /> مباشر مع الفندق
      </span>
    );
  const a = ch.agent;
  if (!full)
    return (
      <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-amber-500/14 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
        <Handshake className="size-3 shrink-0" />
        <span className="truncate">وسيط{a ? `: ${a.name}` : ""}</span>
      </span>
    );
  const copy = async () => {
    if (!a?.phone) return;
    try {
      await navigator.clipboard.writeText(a.phone);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the number is still on screen */
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2 text-sm">
      <span className="inline-flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-200">
        <Handshake className="size-4" /> عن طريق وسيط
      </span>
      <span className="font-semibold">
        {a ? <SupplierLink id={a.id} name={a.name} newTab /> : "شركة مش محددة"}
      </span>
      {a?.contact && <span className="text-muted-foreground">المسؤول: {a.contact}</span>}
      {a?.phone ? (
        <span className="inline-flex items-center gap-1">
          <a
            href={`tel:${a.phone}`}
            dir="ltr"
            className="inline-flex items-center gap-1 tabular-nums text-primary hover:underline"
          >
            <Phone className="size-3.5" /> {a.phone}
          </a>
          <button
            type="button"
            onClick={copy}
            aria-label="انسخ الرقم"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          </button>
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">مفيش رقم متسجل للشركة</span>
      )}
    </div>
  );
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
        on ? "border-primary bg-primary text-primary-foreground" : "bg-card/60 hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

const PAGE = 12;

function HotelSearch({ onPick }: { onPick: (h: CatalogHotel) => void }) {
  const catalog = useQuery(catalogQuery);
  const sources = useQuery(bookingSourcesQuery);
  const channels = useMemo(() => channelsById(sources.data), [sources.data]);
  const [f, setF] = useState<HotelFilters>(NO_FILTERS);
  const [more, setMore] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [info, setInfo] = useState<CatalogHotel | null>(null);
  const set = (p: Partial<HotelFilters>) => {
    setF((o) => ({ ...o, ...p }));
    setMore(false);
  };
  const all = useMemo(
    () =>
      (catalog.data ?? []).map((h) => ({
        ...h,
        meals: [...new Set(offersOf(h).map((o) => o.meal_plan))],
      })),
    [catalog.data],
  );
  const cities = useMemo(() => cityCounts(all), [all]);
  const meals = useMemo(() => [...new Set(all.flatMap((h) => h.meals))].sort(), [all]);
  const found = useMemo(() => filterHotels(all, f, channels), [all, f, channels]);
  const list = more ? found : found.slice(0, PAGE);
  const nFilters = activeFilters(f);
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <label className="relative block flex-1">
          <span className="sr-only">ابحث عن فندق</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={(el) => {
              // focus without scrolling the page down to the search box
              if (el && !el.dataset["focused"]) {
                el.dataset["focused"] = "1";
                el.focus({ preventScroll: true });
              }
            }}
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder="اسم الفندق أو المدينة أو الشركة الوسيط"
            className="h-10 pe-9"
            onKeyDown={(e) => {
              if (e.key === "Enter" && found[0]) {
                e.preventDefault();
                onPick(found[0]);
              }
            }}
          />
        </label>
        <Button
          type="button"
          variant={showFilters || nFilters ? "secondary" : "outline"}
          className="h-10 shrink-0"
          aria-expanded={showFilters}
          onClick={() => setShowFilters((v) => !v)}
        >
          <SlidersHorizontal className="size-4" /> فلاتر{nFilters ? ` (${nFilters})` : ""}
        </Button>
      </div>

      {cities.length > 1 && (
        <div
          className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1"
          role="group"
          aria-label="المدينة"
        >
          <Chip on={!f.city} onClick={() => set({ city: "" })}>
            كل المدن
          </Chip>
          {cities.map(([c, n]) => (
            <Chip key={c} on={f.city === c} onClick={() => set({ city: f.city === c ? "" : c })}>
              {c} <span className="opacity-70">{n}</span>
            </Chip>
          ))}
        </div>
      )}

      {showFilters && (
        <div className="grid gap-3 rounded-xl border bg-muted/30 p-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">بنحجز إزاي</p>
            <div className="flex flex-wrap gap-1.5">
              <Chip on={!f.channel} onClick={() => set({ channel: "" })}>
                الكل
              </Chip>
              <Chip on={f.channel === "direct"} onClick={() => set({ channel: "direct" })}>
                مباشر مع الفندق
              </Chip>
              <Chip
                on={f.channel === "intermediary"}
                onClick={() => set({ channel: "intermediary" })}
              >
                عن طريق وسيط
              </Chip>
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">النجوم</p>
            <div className="flex flex-wrap gap-1.5">
              <Chip on={!f.stars} onClick={() => set({ stars: 0 })}>
                الكل
              </Chip>
              {[5, 4, 3].map((n) => (
                <Chip key={n} on={f.stars === n} onClick={() => set({ stars: n })}>
                  {n} نجوم
                </Chip>
              ))}
            </div>
          </div>
          {meals.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">الوجبات</p>
              <div className="flex flex-wrap gap-1.5">
                <Chip on={!f.meal} onClick={() => set({ meal: "" })}>
                  الكل
                </Chip>
                {meals.map((m) => (
                  <Chip key={m || "none"} on={f.meal === m} onClick={() => set({ meal: m })}>
                    {mealLabel(m)}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">الترتيب</p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["cheap", "الأرخص"],
                  ["dear", "الأغلى"],
                  ["stars", "النجوم"],
                  ["name", "الاسم"],
                ] as const
              ).map(([k, l]) => (
                <Chip key={k} on={f.sort === k} onClick={() => set({ sort: k })}>
                  {l}
                </Chip>
              ))}
            </div>
          </div>
          {nFilters > 0 && (
            <button
              type="button"
              onClick={() => set({ ...NO_FILTERS, q: f.q, sort: f.sort })}
              className="justify-self-start text-xs text-primary hover:underline"
            >
              امسح الفلاتر
            </button>
          )}
        </div>
      )}

      {!catalog.data ? (
        <Loading label="جارٍ تحميل الفنادق" />
      ) : (
        <>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {found.length} فندق{f.city ? ` في ${f.city}` : ""}
          </p>
          {/* Owner 2026-11-18: hotels as a sheet (no big photos); a row opens the photos and details,
              «اختار» picks it straight away. */}
          {found.length === 0 ? (
            <p className="rounded-xl border border-dashed py-4 text-center text-sm text-muted-foreground">
              مفيش فندق متعاقد بالبحث ده{nFilters ? " — جرّب تمسح الفلاتر" : ""}، أو اختار «خارجي»
              فوق.
            </p>
          ) : (
            <div className="overflow-hidden rounded-xl border">
              <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)_auto] gap-3 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground md:grid">
                <span>الفندق</span>
                <span>المدينة</span>
                <span>بنحجز إزاي</span>
                <span>يبدأ من</span>
                <span className="w-[11.5rem]" />
              </div>
              <ul className="divide-y">
                {list.map((h) => (
                  <li
                    key={h.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setInfo(h)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setInfo(h);
                      }
                    }}
                    aria-label={`صور وتفاصيل ${h.name}`}
                    className="grid cursor-pointer grid-cols-1 gap-x-3 gap-y-1 px-3 py-2.5 text-sm transition-colors hover:bg-primary/5 focus-visible:bg-primary/5 focus-visible:outline-none md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)_auto] md:items-center"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-semibold">{h.name}</span>
                      <Stars n={h.stars} className="shrink-0 [&_svg]:size-3" />
                    </span>
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="size-3 shrink-0" />
                      <span className="truncate">{h.destination ?? h.governorate ?? "—"}</span>
                    </span>
                    <span className="min-w-0" onClick={(e) => e.stopPropagation()}>
                      <ChannelBadge ch={channels.get(h.id)} />
                    </span>
                    <span className="text-xs">
                      {h.from_price !== null ? (
                        <span className="font-semibold tabular-nums text-primary">
                          {formatMoney(h.from_price, h.from_currency ?? "EGP")}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">بدون سعر</span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5 md:justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-xs text-primary"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInfo(h);
                        }}
                      >
                        <Images className="size-3.5" /> صور وتفاصيل
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 px-3 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPick(h);
                        }}
                      >
                        <Check className="size-3.5" /> اختار
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {found.length > PAGE && (
            <div className="text-center">
              <Button type="button" variant="ghost" size="sm" onClick={() => setMore((v) => !v)}>
                {more ? "أقل" : `اعرض الكل (${found.length})`}
              </Button>
            </div>
          )}
        </>
      )}
      {info && (
        <HotelDetailsDialog
          hotelId={info.id}
          onClose={() => setInfo(null)}
          footer={
            <Button
              type="button"
              onClick={() => {
                onPick(info);
                setInfo(null);
              }}
            >
              <Check className="size-4" /> اختار الفندق ده
            </Button>
          }
        />
      )}
    </div>
  );
}

function ContractedHotel({
  line,
  pax,
  customerId,
  onChange,
  amend,
  onPax,
  customerName,
  part = "card",
  periodNo,
  extra,
  sheetHost,
  sheetOrder = 0,
  onMoveRoom,
  onRemovePeriod,
  fallbackHotel,
}: {
  fallbackHotel?: CatalogHotel | undefined;
  line: HotelLine;
  pax: readonly Pax[];
  customerId: string | null;
  onChange: (l: HotelLine) => void;
  amend?: AmendCtx | undefined;
  onPax?: ((f: (list: Pax[]) => Pax[]) => void) | undefined;
  customerName?: string | undefined;
  /** "period": another period of the card above — its dates, rooms, rooming and price only */
  part?: "card" | "period";
  /** «الفترة n» when the card has more than one period */
  periodNo?: number | undefined;
  /** shown before the extras / discounts (the card's other periods) */
  extra?: ReactNode;
  onRemovePeriod?: (() => void) | undefined;
  /** one rooming sheet for every period (owner 2026-11-21): this period's rooms are drawn into the card's host */
  sheetHost?: HTMLElement | null | undefined;
  /** the period's place in the host (0 = the card's first period) */
  sheetOrder?: number | undefined;
  /** a room's dates changed in the sheet: it moves to the period with those dates */
  onMoveRoom?: ((key: number, slot: string, checkIn: string, checkOut: string) => void) | undefined;
}) {
  const catalog = useQuery(catalogQuery);
  const [byPerson, setByPerson] = useState(false);
  const sources = useQuery(bookingSourcesQuery);
  const channels = useMemo(() => channelsById(sources.data), [sources.data]);
  const roomTypes = useQuery(roomTypesQuery);
  const hotel =
    catalog.data?.find((h) => h.id === line.hotelId) ??
    (fallbackHotel && fallbackHotel.id === line.hotelId ? fallbackHotel : null);
  const [info, setInfo] = useState(false);
  const [manual, setManual] = useState(Boolean(amend));
  const set = (p: Partial<HotelLine>) => onChange({ ...line, ...p });

  const pick = (h: CatalogHotel) => {
    const offers = offersOf(h);
    const currency = offers[0]?.currency ?? h.from_currency ?? "EGP";
    const meals = offers.filter((o) => o.currency === currency).map((o) => o.meal_plan);
    const types = roomTypesOf(h);
    const adults = Math.max(1, pax.filter((p) => p.type === "adult").length);
    const main = types.find((t) => t.occupancy === 2) ?? types[0];
    const rooms: RoomPick[] = types.map((t) => ({
      id: t.id,
      name: t.name,
      code: t.code,
      occupancy: t.occupancy,
      qty: main && t.id === main.id ? Math.ceil(adults / Math.max(1, t.occupancy)) : 0,
    }));
    setManual(false);
    onChange({
      ...line,
      hotelId: h.id,
      currency,
      meal: meals.includes("BB") ? "BB" : (meals[0] ?? ""),
      rooms,
      assign: autoAssign(pax, rooms),
      sold: "",
      quoted: { total: null, min: null, ready: false },
    });
  };

  // passengers follow the rooms unless the agent moved someone by hand
  const paxSig = pax.map((p) => `${p.key}:${p.type}`).join(",");
  const roomSig = line.rooms.map((r) => `${r.id}:${r.qty}`).join(",");
  useEffect(() => {
    const next = manual ? keepAssign(line.assign, line.rooms) : autoAssign(pax, line.rooms);
    if (JSON.stringify(next) !== JSON.stringify(line.assign)) set({ assign: next });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paxSig, roomSig, manual]);

  const n = nights(line.checkIn, line.checkOut);
  const valid = Boolean(hotel) && n > 0 && n <= 60;
  const quote = useQuery({
    queryKey: hbKeys.quote(
      [line.hotelId, line.checkIn, line.checkOut, line.meal, line.currency, customerId ?? ""].join(
        "|",
      ),
    ),
    queryFn: () =>
      quoteHotel({
        hotel: line.hotelId,
        checkIn: line.checkIn,
        checkOut: line.checkOut,
        meal: line.meal,
        currency: line.currency,
        customer: customerId,
      }),
    enabled: valid,
  });
  const picked = line.rooms.filter((r) => r.qty > 0);
  const kidRooms = picked
    .map((r) => ({ room_type_id: r.id, qty: r.qty, children: childAges(line, pax, r.id, r.qty) }))
    .filter((r) => r.children.some((c) => c.length > 0));
  const kidSig = JSON.stringify(kidRooms);
  const kidQuote = useQuery({
    queryKey: hbKeys.quote(
      [
        "kids",
        line.hotelId,
        line.checkIn,
        line.checkOut,
        line.meal,
        line.currency,
        customerId ?? "",
        kidSig,
      ].join("|"),
    ),
    queryFn: () =>
      quoteChildren({
        hotel: line.hotelId,
        checkIn: line.checkIn,
        checkOut: line.checkOut,
        meal: line.meal,
        currency: line.currency,
        customer: customerId,
        rooms: kidRooms,
      }),
    enabled: valid && kidRooms.length > 0,
  });

  // editing a booked stay: the server prices it (old nights at their agreed price, new ones today)
  const amendRooms = line.rooms
    .filter((r) => r.qty > 0)
    .map((r) => ({ room_type_id: r.id, qty: r.qty }));
  const amendQ = useQuery({
    queryKey: [
      "hb",
      "amend-quote",
      amend?.reservationId ?? "",
      line.checkIn,
      line.checkOut,
      line.meal,
      JSON.stringify(amendRooms),
    ],
    queryFn: () =>
      amendQuote(amend!.reservationId, {
        check_in: line.checkIn,
        check_out: line.checkOut,
        meal_plan: line.meal,
        rooms: amendRooms,
      }),
    enabled: Boolean(amend) && valid && amendRooms.length > 0,
  });
  const priced = line.rooms.map((r) => {
    const a = amend && r.qty > 0 ? amendQ.data?.rooms?.[r.code] : undefined;
    if (amend && r.qty > 0 && !amendQ.data) {
      const av0 = quote.data?.availability?.[r.code];
      return {
        ...r,
        total: null,
        min: null,
        avg: null,
        kept: 0,
        available: av0?.tracked ? av0.available : null,
        stopSale: Boolean(av0?.stop_sale),
      };
    }
    if (a) {
      const av1 = quote.data?.availability?.[r.code];
      return {
        ...r,
        total: a.complete ? a.total : null,
        min: a.complete ? a.min_total : null,
        avg: a.complete && a.total !== null ? a.total / Math.max(1, n) : null,
        kept: a.kept_nights,
        available: av1?.tracked ? av1.available : null,
        stopSale: Boolean(av1?.stop_sale),
      };
    }
    const s = roomSummary(quote.data?.sell, r.code);
    const av = quote.data?.availability?.[r.code];
    return {
      ...r,
      total: s?.complete ? (s.total ?? null) : null,
      min: s?.complete ? (s.min_total ?? s.total ?? null) : null,
      avg: s?.complete ? (s.avg ?? null) : null,
      kept: 0,
      available: av?.tracked ? av.available : null,
      stopSale: Boolean(av?.stop_sale),
    };
  });
  const ready =
    Boolean(quote.data) &&
    (kidRooms.length === 0 || Boolean(kidQuote.data)) &&
    (!amend || amendRooms.length === 0 || Boolean(amendQ.data));
  const roomsOk = picked.length > 0 && priced.every((r) => r.qty === 0 || r.total !== null);
  const kidsOk = kidRooms.length === 0 || kidQuote.data?.complete !== false;
  const kidsTotal = kidRooms.length ? (kidQuote.data?.total ?? 0) : 0;
  const total =
    ready && roomsOk && kidsOk
      ? priced.reduce((s, r) => s + r.qty * (r.total ?? 0), 0) + kidsTotal
      : null;
  const min =
    ready && roomsOk && kidsOk
      ? priced.reduce((s, r) => s + r.qty * (r.min ?? 0), 0) +
        (kidRooms.length ? (kidQuote.data?.min_total ?? 0) : 0)
      : null;
  const roomMin = Object.fromEntries(
    priced.filter((r) => r.qty > 0 && r.min !== null).map((r) => [r.id, r.min as number]),
  );
  const q = {
    total: total === null ? null : Math.round(total * 100) / 100,
    min: min === null ? null : Math.round(min * 100) / 100,
    ready: ready || picked.length === 0,
    roomMin,
  };
  const roomMinSig = JSON.stringify(roomMin);
  useEffect(() => {
    if (
      q.total !== line.quoted.total ||
      q.min !== line.quoted.min ||
      q.ready !== line.quoted.ready ||
      roomMinSig !== JSON.stringify(line.quoted.roomMin ?? {})
    )
      set({ quoted: q });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.total, q.min, q.ready, roomMinSig]);
  // the stay total follows the per-night prices the seller typed (nothing typed = list / agreed price)
  const soldAuto =
    ready && roomsOk && kidsOk
      ? (soldFromUnits(line.units, priced, n, kidsTotal)?.toString() ?? "")
      : line.sold;
  useEffect(() => {
    if (soldAuto !== line.sold) set({ sold: soldAuto });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soldAuto]);

  if (!hotel)
    return part === "period" ? <Loading label="جارٍ التحميل" /> : <HotelSearch onPick={pick} />;

  const offers = offersOf(hotel);
  const currencies = [...new Set(offers.map((o) => o.currency))];
  const meals = [
    ...new Set(offers.filter((o) => o.currency === line.currency).map((o) => o.meal_plan)),
  ];
  const slots = roomSlots(line.rooms);
  const maxKids = (id: string) => roomTypes.data?.find((t) => t.id === id)?.max_children ?? 2;
  const setQty = (id: string, qty: number) =>
    set({
      rooms: line.rooms.map((r) => (r.id === id ? { ...r, qty: Math.max(0, qty) } : r)),
    });

  // «إلغاء غرفة» from the sheet: the room goes, later rooms of its type move up one (names, notes, children)
  const removeRoom = (slot: string) => {
    const [typeId = "", at = "0"] = slot.split("#");
    const n = Number(at);
    const shift = (sl: string) => {
      const [t = "", m = "0"] = sl.split("#");
      return t === typeId && Number(m) > n ? `${t}#${Number(m) - 1}` : sl;
    };
    const roomInfo: Record<string, RoomInfo> = {};
    for (const [k, v] of Object.entries(line.roomInfo ?? {}))
      if (k !== slot) roomInfo[shift(k)] = v;
    const assign: Record<number, string> = {};
    const gone: number[] = [];
    for (const [k, v] of Object.entries(line.assign)) {
      if (v === slot) {
        const p = pax.find((x) => x.key === Number(k));
        if (p?.type === "child") gone.push(p.key);
      } else assign[Number(k)] = shift(v);
    }
    if (gone.length && onPax) onPax((all) => all.filter((p) => !gone.includes(p.key)));
    set({
      rooms: line.rooms.map((r) => (r.id === typeId ? { ...r, qty: Math.max(0, r.qty - 1) } : r)),
      roomInfo,
      assign,
    });
  };

  // a room changes type in the sheet: it leaves its type (later rooms move up) and joins the new one as its last room,
  // taking its names, notes and guests with it
  const retypeRoom = (slot: string, toType: string) => {
    const res = retypeRoomIn(line.rooms, line.roomInfo ?? {}, line.assign, slot, toType, line.roomNotes);
    if (res) set(res);
  };
  // «+ غرفة» in the sheet: one more room of the last room's type (change its type from its own list)
  const addSheetRoom = () => {
    const typeId = slots[slots.length - 1]?.typeId ?? line.rooms[0]?.id;
    if (typeId) setQty(typeId, (line.rooms.find((r) => r.id === typeId)?.qty ?? 0) + 1);
  };

  const sheet = slots.length > 0 && pax.length > 0 && (
    <div
      className={cn(
        "rounded-lg border border-dashed p-3",
        sheetHost && [
          "border-solid border-s-4 bg-card",
          PERIOD_EDGE[sheetOrder % PERIOD_EDGE.length],
        ],
      )}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {sheetHost
            ? `${periodNo !== undefined ? `الفترة ${periodNo} · ` : ""}${stayText(line.checkIn, line.checkOut)}`
            : line.roomNotes
              ? "التسكين"
              : "شيت التسكين"}
          {!line.roomNotes && !sheetHost && (
            <span className="ms-2 text-xs font-normal text-muted-foreground">
              اختياري — كل غرفة: الاسم، التليفون، الأطفال وسنهم، وملاحظة للفندق
            </span>
          )}
        </p>
        {sheetHost && !line.roomNotes && (
          <Toggle
            label="أسماء الغرف"
            value={line.roomMode === "one" ? "one" : "each"}
            options={[
              ["each", "كل غرفة باسم"],
              ["one", "كل الغرف باسم واحد"],
            ]}
            onChange={(v) => set({ roomMode: v })}
          />
        )}
        {manual && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setManual(false)}>
            <Wand2 className="size-4" /> توزيع تلقائي
          </Button>
        )}
      </div>
      {!line.roomNotes && (
        <RoomingFields
          line={line}
          periodKey={line.key}
          periodNo={periodNo ?? 1}
          pax={pax}
          slots={slots}
          prices={Object.fromEntries(
            priced.map((r) => [r.id, { perNight: r.avg, total: r.total, min: r.min }]),
          )}
          typeOptions={priced.map((r) => ({ id: r.id, name: r.name, ok: r.total !== null }))}
          onRetype={retypeRoom}
          onAddRoom={addSheetRoom}
          when={stayText(line.checkIn, line.checkOut)}
          onMove={onMoveRoom ? (slot, ci, co) => onMoveRoom(line.key, slot, ci, co) : undefined}
          onRemoveRoom={slots.length > 1 ? removeRoom : undefined}
          hotelName={hotel?.name ?? ""}
          customerName={customerName ?? ""}
          hosted={Boolean(sheetHost)}
          onLine={set}
          onChange={(roomInfo) => set({ roomInfo })}
          onKids={
            onPax
              ? (slot, change) => {
                  if (change.add) {
                    const kid = newPax({ type: "child", age: "" });
                    setManual(true);
                    onPax((list) => [...list, kid]);
                    set({ assign: { ...line.assign, [kid.key]: slot } });
                  } else if (change.remove !== undefined) {
                    const k = change.remove;
                    onPax((list) => list.filter((p) => p.key !== k));
                    const assign = { ...line.assign };
                    delete assign[k];
                    set({ assign });
                  } else if (change.age) {
                    const [k, age] = change.age;
                    onPax((list) => list.map((p) => (p.key === k ? { ...p, age } : p)));
                  }
                }
              : undefined
          }
        />
      )}
      {!line.roomNotes && (
        <button
          type="button"
          className="mt-3 flex items-center gap-1 text-sm font-medium text-primary"
          aria-expanded={byPerson}
          onClick={() => setByPerson((v) => !v)}
        >
          <ChevronDown className={cn("size-4 transition-transform", byPerson && "rotate-180")} />
          مين في أنهي غرفة (بالفرد)
        </button>
      )}
      <div
        className={cn(
          "grid gap-2 sm:grid-cols-2",
          !line.roomNotes && "mt-2",
          !line.roomNotes && !byPerson && "hidden",
        )}
      >
        {pax.map((p, i) => (
          <label key={p.key} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              {p.name.trim() || `مسافر ${i + 1}`}
              {p.type === "child" && (
                <span className="ms-1 text-xs text-muted-foreground">(طفل {p.age || "؟"})</span>
              )}
            </span>
            <NativeSelect
              aria-label={`غرفة ${p.name || i + 1}`}
              className="h-8 w-40"
              value={line.assign[p.key] ?? ""}
              onChange={(e) => {
                setManual(true);
                const assign = { ...line.assign };
                if (e.target.value) assign[p.key] = e.target.value;
                else delete assign[p.key];
                set({ assign });
              }}
            >
              <option value="">مش في الفندق</option>
              {slots.map((s) => (
                <option key={s.slot} value={s.slot}>
                  غرفة {slots.indexOf(s) + 1} — {s.name}
                </option>
              ))}
            </NativeSelect>
          </label>
        ))}
      </div>
      {line.roomNotes && (
        <div className="mt-3 border-t pt-3">
          <p className="mb-2 text-sm font-medium">ملاحظات للفندق على كل غرفة</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {slots.map((s, k) => (
              <label key={s.slot} className="flex items-center gap-2 text-sm">
                <span className="flex w-36 shrink-0 items-center gap-1 text-muted-foreground">
                  <span className="shrink-0">غرفة {k + 1}</span>
                  <select
                    className="h-7 min-w-0 flex-1 rounded border bg-background px-1 text-xs text-foreground"
                    aria-label={`نوع غرفة ${k + 1}`}
                    value={s.typeId}
                    onChange={(e) => retypeRoom(s.slot, e.target.value)}
                  >
                    {priced.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {r.total !== null ? "" : " (بدون سعر)"}
                      </option>
                    ))}
                  </select>
                </span>
                <Input
                  className="h-8"
                  aria-label={`ملاحظة غرفة ${k + 1}`}
                  placeholder="مثلًا: سرير إضافي، دور عالي"
                  value={line.roomNotes?.[s.slot] ?? ""}
                  onChange={(e) =>
                    set({ roomNotes: { ...line.roomNotes, [s.slot]: e.target.value } })
                  }
                />
              </label>
            ))}
          </div>
          <Button type="button" size="sm" variant="outline" className="mt-2" onClick={addSheetRoom}>
            <Plus className="size-4" /> غرفة
          </Button>
        </div>
      )}
      {kidRooms.length > 0 && kidQuote.data && (
        <ChildBreakdown
          q={kidQuote.data}
          currency={line.currency}
          nights={n}
          roomName={(id) => line.rooms.find((r) => r.id === id)?.name ?? ""}
        />
      )}
    </div>
  );
  return (
    <>
      {part === "card" && (
        <>
          <div className="flex items-center gap-3 rounded-lg bg-muted/40 p-2">
            <button
              type="button"
              onClick={() => setInfo(true)}
              title="صور وتفاصيل الفندق"
              className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-start hover:opacity-90"
            >
              <HotelCover
                path={hotel.cover_path}
                name={hotel.name}
                className="size-12 shrink-0 rounded-md"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{hotel.name}</span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="size-3" /> {hotel.destination ?? hotel.governorate ?? ""}
                  <Stars n={hotel.stars} className="ms-1 [&_svg]:size-2.5" />
                </span>
              </span>
            </button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setInfo(true)}>
              <Images className="size-4" /> صور وتفاصيل
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => set({ hotelId: "", rooms: [], assign: {} })}
            >
              <X className="size-4" /> غيّر
            </Button>
          </div>
          {info && <HotelDetailsDialog hotelId={hotel.id} onClose={() => setInfo(false)} />}
          <ChannelBadge ch={channels.get(hotel.id)} full />
        </>
      )}

      {periodNo !== undefined && (
        <PeriodHead
          n={periodNo}
          checkIn={line.checkIn}
          checkOut={line.checkOut}
          onRemove={onRemovePeriod}
        />
      )}
      <div
        className={cn(
          "grid gap-3",
          part === "card" ? "sm:grid-cols-[1fr_6rem_1fr_1fr_1fr]" : "sm:grid-cols-[1fr_6rem_1fr]",
        )}
      >
        <Dates checkIn={line.checkIn} checkOut={line.checkOut} onChange={(d) => set(d)} />
        {part === "card" && (
          <>
            <SelectField
              label="الوجبات"
              value={line.meal}
              onChange={(e) => set({ meal: e.target.value })}
            >
              {meals.length === 0 && <option value="">لا يوجد سعر</option>}
              {meals.map((m) => (
                <option key={m || "none"} value={m}>
                  {mealLabel(m)}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="العملة"
              value={line.currency}
              disabled={currencies.length <= 1 || Boolean(amend)}
              onChange={(e) => {
                const m = offers
                  .filter((o) => o.currency === e.target.value)
                  .map((o) => o.meal_plan);
                set({
                  currency: e.target.value,
                  meal: m.includes(line.meal) ? line.meal : (m[0] ?? ""),
                });
              }}
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </SelectField>
          </>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border">
        {!valid ? (
          <p className="p-3 text-sm text-muted-foreground">اختر تاريخين صحيحين.</p>
        ) : !quote.data ? (
          <Loading label="جارٍ حساب الأسعار" />
        ) : (
          <ul className="divide-y">
            {priced.map((r) => (
              <li
                key={r.id}
                className={cn(
                  "flex flex-wrap items-center gap-3 px-3 py-2",
                  r.total === null && "opacity-55",
                )}
              >
                <div className="min-w-32 flex-1">
                  <p className="text-sm font-medium">{r.name}</p>
                  <p className="text-xs text-muted-foreground">
                    حتى {r.occupancy} أفراد · لحد {maxKids(r.id)} أطفال
                    {r.stopSale ? (
                      <span className="ms-2 text-bad">موقوف البيع</span>
                    ) : r.available !== null ? (
                      <span className={cn("ms-2", r.available > 0 ? "text-good" : "text-bad")}>
                        {r.available > 0 ? `متاح ${r.available}` : "ممتلئ"}
                      </span>
                    ) : null}
                  </p>
                </div>
                <p className="text-end text-sm tabular-nums">
                  {r.total !== null ? (
                    <>
                      <span className="font-semibold">
                        {formatMoney(perNightOf(r.total, n), line.currency)} / ليلة
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        إجمالي {formatMoney(r.total, line.currency)} · {n} ليالٍ
                        {r.kept > 0 && ` · ${r.kept} بسعرها القديم`}
                      </span>
                      {r.min !== null && (
                        <span className="block text-xs text-warn">
                          الحد الأدنى {formatMoney(perNightOf(r.min, n), line.currency)} / ليلة
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-bad">بدون سعر</span>
                  )}
                </p>
                {r.qty > 0 && r.total !== null && (
                  <UnitPrice
                    value={line.units?.[r.id] ?? ""}
                    onChange={(v) => set({ units: { ...line.units, [r.id]: v } })}
                    name={r.name}
                    n={n}
                    avg={r.avg}
                    min={r.min}
                    currency={line.currency}
                    current={Boolean(amend)}
                  />
                )}
                <div className="flex items-center gap-1" aria-label={`عدد غرف ${r.name}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-7"
                    aria-label="أقل"
                    disabled={r.qty === 0}
                    onClick={() => setQty(r.id, r.qty - 1)}
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <CountInput
                    value={r.qty}
                    onChange={(n) => setQty(r.id, n)}
                    label={`عدد غرف ${r.name}`}
                    disabled={r.total === null || r.stopSale}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-7"
                    aria-label="أكثر"
                    disabled={r.total === null || r.stopSale}
                    onClick={() => setQty(r.id, r.qty + 1)}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {sheetHost && sheet
        ? createPortal(
            <div data-sheet="" style={{ order: sheetOrder }} className="space-y-1.5">
              {sheet}
            </div>,
            sheetHost,
          )
        : sheet}
      {picked.length > 0 && (
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <div className="rounded-md bg-muted/60 px-3 py-2">
            <p className="text-xs text-muted-foreground">سعر القائمة</p>
            <p className="font-semibold tabular-nums">
              {q.total !== null ? formatMoney(q.total, line.currency) : "—"}
            </p>
          </div>
          <div className="rounded-md bg-primary/10 px-3 py-2">
            <p className="text-xs text-muted-foreground">إجمالي البيع</p>
            <p className="font-semibold tabular-nums">
              {num2(line.sold) !== null
                ? formatMoney(num2(line.sold) as number, line.currency)
                : q.total !== null
                  ? formatMoney(q.total, line.currency)
                  : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              {hasUnits(line) ? "محسوب من سعر كل غرفة في الليلة" : "اكتب سعر البيع لكل غرفة فوق"}
            </p>
          </div>
        </div>
      )}
      {extra}
      {part === "card" && picked.length > 0 && (
        <AddonsBox
          value={line.addons}
          onChange={(a) => set({ addons: a })}
          currency={line.currency}
        />
      )}
    </>
  );
}

const num2 = (s: string) => {
  const v = s.trim().replace(/,/g, "");
  if (!v) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

/** «3 ديسمبر ← 6 ديسمبر · 3 ليالي» */
const stayText = (a: string, b: string) => {
  const n = nights(a, b);
  return `${dateAr(a)} ← ${dateAr(b)}${n > 0 ? ` · ${n} ${n === 1 ? "ليلة" : "ليالي"}` : ""}`;
};

function PeriodHead({
  n,
  checkIn,
  checkOut,
  onRemove,
}: {
  n: number;
  checkIn: string;
  checkOut: string;
  onRemove?: (() => void) | undefined;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
        الفترة {n}
      </span>
      <span className="text-sm tabular-nums text-muted-foreground">
        {stayText(checkIn, checkOut)}
      </span>
      {onRemove && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ms-auto h-7 text-muted-foreground"
          onClick={onRemove}
        >
          <X className="size-3.5" /> شيل الفترة
        </Button>
      )}
    </div>
  );
}

/** A period's colour in the combined sheet (its start edge). */
export const PERIOD_EDGE = [
  "border-s-primary",
  "border-s-sky-500",
  "border-s-amber-500",
  "border-s-violet-500",
];

// ------------------------------------------------------------------ rooming while booking
type KidChange = { add?: true; remove?: number; age?: [number, string] };

/** The children of one room: − / + and an age box each. */
/**
 * One room's own dates in the sheet. A change is applied after a short pause (a date typed digit by digit
 * must not move the room at every digit); a stay shorter than a night is ignored.
 */
function RoomDates({
  checkIn,
  checkOut,
  onCommit,
}: {
  checkIn: string;
  checkOut: string;
  onCommit: (checkIn: string, checkOut: string) => void;
}) {
  const [v, setV] = useState({ a: checkIn, b: checkOut });
  useEffect(() => setV({ a: checkIn, b: checkOut }), [checkIn, checkOut]);
  useEffect(() => {
    if (v.a === checkIn && v.b === checkOut) return;
    if (!/^20\d\d-\d\d-\d\d$/.test(v.a) || !/^20\d\d-\d\d-\d\d$/.test(v.b) || nights(v.a, v.b) < 1)
      return;
    const t = setTimeout(() => onCommit(v.a, v.b), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  const bad = v.a !== checkIn || v.b !== checkOut ? nights(v.a, v.b) < 1 : false;
  return (
    <span className="flex items-center gap-1" aria-label="تواريخ الغرفة">
      <input
        type="date"
        aria-label="دخول الغرفة"
        value={v.a}
        onChange={(e) => {
          const a = e.target.value;
          setV((c) => ({ a, b: c.b <= a && /^20\d\d-/.test(a) ? addDays(a, 1) : c.b }));
        }}
        className={cn(
          "h-8 w-[7rem] min-w-0 rounded-md border bg-transparent px-1.5 text-xs font-normal tabular-nums",
          bad && "border-bad",
        )}
      />
      <span className="text-xs text-muted-foreground">←</span>
      <label className="flex items-center gap-1 text-xs text-muted-foreground">
        <input
          type="number"
          min={1}
          max={90}
          inputMode="numeric"
          aria-label="عدد الليالي"
          value={/^20\d\d-\d\d-\d\d$/.test(v.a) && /^20\d\d-\d\d-\d\d$/.test(v.b) && nights(v.a, v.b) >= 1 ? nights(v.a, v.b) : ""}
          onChange={(e) => {
            const n = Math.floor(Number(e.target.value));
            if (!Number.isFinite(n) || n < 1 || n > 90) return;
            setV((c) => (/^20\d\d-\d\d-\d\d$/.test(c.a) ? { ...c, b: addDays(c.a, n) } : c));
          }}
          className="h-8 w-12 rounded-md border bg-transparent px-1 text-center text-xs font-normal tabular-nums"
        />
        ليالي
      </label>
      <span className="text-xs text-muted-foreground">←</span>
      <input
        type="date"
        aria-label="خروج الغرفة"
        value={v.b}
        onChange={(e) => setV((c) => ({ ...c, b: e.target.value }))}
        className={cn(
          "h-8 w-[7rem] min-w-0 rounded-md border bg-transparent px-1.5 text-xs font-normal tabular-nums",
          bad && "border-bad",
        )}
      />
    </span>
  );
}

/** One room of the sheet: a single line (room, its dates, name, phone, children, note); ages / note open under it. */
/** «شيت التسكين» of the card: ONE table for every period (owner 2026-11-22), the periods' own switches under it. */
function SheetSection({
  setHost,
  onAdd,
}: {
  setHost: (el: HTMLElement | null) => void;
  /** «+ غرفة»: one more room in the last period (its dates can be changed on the row) */
  onAdd?: (() => void) | undefined;
}) {
  const ctx = useRoomSheet();
  const show = (ctx?.grid.total ?? 0) > 0;
  return (
    <section
      className={cn("space-y-2", !show && "hidden has-[[data-sheet]]:block")}
      aria-label="شيت التسكين"
    >
      <p className="text-sm font-medium">
        شيت التسكين
        <span className="ms-2 text-xs font-normal text-muted-foreground">
          اختياري — كل الفترات في شيت واحد: الاسم، التليفون، تاريخ كل غرفة، الأطفال وملاحظة للفندق
        </span>
      </p>
      <SheetSummary />
      <RoomSheetTable
        cols={ctx?.hasPrice ? ROOM_COLS_PRICE : ROOM_COLS}
        labels={ctx?.hasPrice ? [...ROOM_HEAD, "السعر"] : ROOM_HEAD}
      />
      {show && onAdd && (
        <Button type="button" size="sm" variant="outline" className="self-start" onClick={onAdd}>
          <Plus className="size-4" /> غرفة
        </Button>
      )}
      <div ref={setHost} className="flex flex-col gap-2" data-host />
    </section>
  );
}

/** The room lines: in the card's one sheet they draw themselves there; alone they sit in a plain list. */
function RowsList({ hosted, children }: { hosted: boolean; children: ReactNode }) {
  return hosted ? <>{children}</> : <ol className="space-y-1.5">{children}</ol>;
}

/**
 * Columns of a room line (the heading row uses the same ones): room · who stays · phone, and the price on wide
 * screens. The dates, children, note and cancel sit on a second line under the name, so the name has room.
 */
const ROOM_COLS = "md:grid-cols-[6.5rem_minmax(0,1fr)_10rem]";
const ROOM_COLS_PRICE =
  "md:grid-cols-[6.5rem_minmax(0,1fr)_10rem] xl:grid-cols-[6.5rem_minmax(0,1fr)_10rem_8rem]";
type RowPrice = {
  perNight: number | null;
  total: number | null;
  /** the minimum of ONE room for the whole stay, and the stay's nights (to show it per night and check the typed price) */
  min?: number | null | undefined;
  nights?: number | undefined;
  currency: string;
  /** the price per night typed on the sheet (applies to every room of the same type) */
  edit?: { value: string; onChange: (v: string) => void } | undefined;
  /** an outside hotel: the cost of a night is typed on the sheet too (owner 2026-11-25) */
  costEdit?: { value: string; onChange: (v: string) => void } | undefined;
};

/** «سعر الليلة + الإجمالي» of a room; typed right on the sheet when the line can take a price. */
function PriceCell({ price, className }: { price: RowPrice; className?: string }) {
  if (!price.edit)
    return (
      <RoomPrice
        {...(className ? { className } : {})}
        perNight={price.perNight}
        total={price.total}
        currency={price.currency}
      />
    );
  const typed = (() => {
    const t = price.edit.value.trim().replace(/,/g, "");
    const x = t === "" ? null : Number(t);
    return x !== null && Number.isFinite(x) && x >= 0 ? x : null;
  })();
  const n = price.nights ?? 0;
  // what was typed drives the total (per night × nights), like the room-type list above
  const total = typed !== null && n > 0 ? roomStay(typed, n) : price.total;
  const under =
    typed !== null && n > 0 && price.min != null && roomStay(typed, n) < price.min - 0.005;
  if (price.costEdit) {
    const ce = price.costEdit;
    const empty = (v: string) => v.trim() === "";
    return (
      <span className={cn("block space-y-0.5", className)}>
        <span className="grid grid-cols-2 gap-1">
          <Input
            className={cn("h-8 px-1.5 tabular-nums", empty(ce.value) && "border-warn")}
            dir="ltr"
            inputMode="decimal"
            aria-label="تكلفة الليلة"
            title="تكلفة الليلة — بتتطبق على كل الغرف من نفس النوع في الفترة"
            placeholder="تكلفة"
            value={ce.value}
            onChange={(e) => ce.onChange(e.target.value)}
          />
          <Input
            className={cn("h-8 px-1.5 tabular-nums", empty(price.edit.value) && "border-warn")}
            dir="ltr"
            inputMode="decimal"
            aria-label="بيع الليلة"
            title="سعر بيع الليلة — بيتطبق على كل الغرف من نفس النوع في الفترة"
            placeholder="بيع"
            value={price.edit.value}
            onChange={(e) => price.edit!.onChange(e.target.value)}
          />
        </span>
        <span className="block text-[11px] text-muted-foreground tabular-nums">
          {empty(ce.value) || empty(price.edit.value)
            ? "اكتب تكلفة وبيع الليلة"
            : `إجمالي ${formatMoney(total, price.currency)}`}
        </span>
      </span>
    );
  }
  return (
    <span className={cn("block space-y-0.5", className)}>
      <Input
        className={cn("h-8 tabular-nums", under && "border-bad")}
        dir="ltr"
        inputMode="decimal"
        aria-label="سعر الليلة"
        title="سعر الليلة — بيتطبق على كل الغرف من نفس النوع في الفترة"
        placeholder={price.perNight !== null ? String(price.perNight) : "سعر الليلة"}
        value={price.edit.value}
        onChange={(e) => price.edit!.onChange(e.target.value)}
      />
      <span className="block text-[11px] text-muted-foreground tabular-nums">
        إجمالي {formatMoney(total, price.currency)}
      </span>
      {price.min != null && n > 0 && (
        <span
          className={cn("block text-[11px] tabular-nums", under ? "text-bad" : "text-warn")}
          data-testid="room-min"
        >
          {under ? "أقل من الحد الأدنى · " : "الأدنى "}
          {formatMoney(Math.round((price.min / n) * 100) / 100, price.currency)} / ليلة
        </span>
      )}
    </span>
  );
}
const ROOM_HEAD = ["الغرفة", "اسم النزيل (اللي هيسكن في الغرفة)", "التليفون"];

function RoomRow({
  k,
  slot,
  rowId,
  periodNo,
  typeName,
  line,
  auto,
  info,
  when,
  onMove,
  onRemove,
  onKids,
  onPut,
  noKids = false,
  price,
  types,
  typeId,
  onRetype,
  newType = false,
}: {
  k: number;
  slot: string;
  /** the room types it can become (contracted hotels): the sheet changes a room's type in place */
  types?: readonly { id: string; name: string; ok: boolean }[] | undefined;
  typeId?: string | undefined;
  onRetype?: ((slot: string, typeId: string) => void) | undefined;
  /** an outside hotel: «+ نوع غرفة جديد» in the room's type list (its types are free text) */
  newType?: boolean | undefined;
  /** the room's id in the one sheet (period + slot) */
  rowId: string;
  /** which period it is in (1-based) — shown when the sheet holds more than one */
  periodNo: number;
  typeName: string;
  line: { checkIn: string; checkOut: string };
  auto: { name: string; phone: string; adults: number; kids: readonly Pax[] };
  info: RoomInfo | undefined;
  when?: string | undefined;
  onMove?: ((slot: string, checkIn: string, checkOut: string) => void) | undefined;
  onRemove?: ((slot: string) => void) | undefined;
  onKids?: ((slot: string, change: KidChange) => void) | undefined;
  onPut: (patch: Partial<RoomInfo>) => void;
  /** an outside hotel: the children stay on the room line (they are priced there) */
  noKids?: boolean;
  /** the room's price (per night + the stay): a column on wide screens, a line under the room name otherwise */
  price?: RowPrice | undefined;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [typing, setTyping] = useState<string | null>(null);
  const sheet = useRoomSheet();
  const withPrice = sheet ? sheet.hasPrice : Boolean(price);
  const hasNote = Boolean(info?.notes);
  const showNote = noteOpen || hasNote;
  return (
    <SheetLi
      id={rowId}
      className={cn(
        "rounded-lg border bg-card px-2 py-1.5",
        sheet?.multi && ["border-s-4", PERIOD_EDGE[(periodNo - 1) % PERIOD_EDGE.length]],
      )}
    >
      <div
        className={cn(
          "grid items-center gap-x-2 gap-y-1.5",
          withPrice ? ROOM_COLS_PRICE : ROOM_COLS,
        )}
      >
        <span className="text-sm font-medium leading-tight">
          غرفة {k + 1}
          {sheet?.multi && (
            <span className="ms-1 rounded bg-primary/10 px-1 text-[10px] font-normal text-primary">
              فترة {periodNo}
            </span>
          )}
          <span className="block text-[11px] font-normal text-muted-foreground">
            {types && onRetype && typing !== null ? (
              <span className="flex items-center gap-1">
                <input
                  autoFocus
                  className="h-6 w-24 rounded border bg-background px-1 text-[11px] text-foreground"
                  aria-label={`نوع غرفة جديد لغرفة ${k + 1}`}
                  placeholder="سويت، فاميلي…"
                  maxLength={60}
                  value={typing}
                  onChange={(e) => setTyping(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (typing.trim()) onRetype(slot, typing.trim());
                      setTyping(null);
                    }
                    if (e.key === "Escape") setTyping(null);
                  }}
                />
                <button
                  type="button"
                  className="rounded bg-primary px-1.5 text-[11px] text-primary-foreground"
                  onClick={() => {
                    if (typing.trim()) onRetype(slot, typing.trim());
                    setTyping(null);
                  }}
                >
                  ضيف
                </button>
              </span>
            ) : types && onRetype && typeId ? (
              <select
                className="h-6 max-w-full rounded border bg-background px-1 text-[11px] text-foreground"
                aria-label={`نوع غرفة ${k + 1}`}
                value={typeId}
                onChange={(e) =>
                  e.target.value === "__new__" ? setTyping("") : onRetype(slot, e.target.value)
                }
              >
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.ok ? "" : " (بدون سعر)"}
                  </option>
                ))}
                {newType && <option value="__new__">+ نوع غرفة جديد…</option>}
              </select>
            ) : (
              typeName
            )}
            {auto.adults ? ` · ${auto.adults} بالغ` : ""}
          </span>
          {price && price.total !== null && (
            <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground xl:hidden">
              {formatMoney(price.perNight, price.currency)} / ليلة ·{" "}
              {formatMoney(price.total, price.currency)}
            </span>
          )}
        </span>
        <Input
          className="h-9"
          aria-label={`اسم النزيل في غرفة ${k + 1}`}
          placeholder={auto.name || "اسم النزيل اللي هيسكن في الغرفة"}
          maxLength={120}
          value={info?.name ?? ""}
          onChange={(e) => onPut({ name: e.target.value })}
        />
        <Input
          className={cn("h-9 tabular-nums", info?.phone && !phoneOk(info.phone) && "border-bad")}
          aria-label={`تليفون الغرفة ${k + 1}`}
          placeholder={auto.phone || "التليفون"}
          dir="ltr"
          inputMode="tel"
          maxLength={40}
          value={info?.phone ?? ""}
          onChange={(e) => onPut({ phone: e.target.value })}
        />
        {withPrice && price && <PriceCell price={price} className="hidden xl:block" />}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-dashed pt-1.5">
        {onMove ? (
          <RoomDates
            checkIn={line.checkIn}
            checkOut={line.checkOut}
            onCommit={(ci, co) => onMove(slot, ci, co)}
          />
        ) : (
          <span className="text-xs tabular-nums text-muted-foreground">{when}</span>
        )}
        {!noKids && <RoomKids slot={slot} k={k} kids={auto.kids} onKids={onKids} part="stepper" />}
        {withPrice && price && <PriceCell price={price} className="w-36 xl:hidden" />}
        <span className="ms-auto flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant={hasNote ? "secondary" : "ghost"}
            className="h-7 gap-1 px-2 text-xs"
            aria-label={`ملاحظة للفندق على غرفة ${k + 1}`}
            aria-expanded={showNote}
            onClick={() => setNoteOpen((v) => !v)}
          >
            <StickyNote className="size-3.5" /> ملاحظة
          </Button>
          {onRemove && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-bad"
              aria-label={`إلغاء غرفة ${k + 1}`}
              title="إلغاء الغرفة دي"
              onClick={() => onRemove(slot)}
            >
              <X className="size-3.5" /> شيل
            </Button>
          )}
        </span>
      </div>
      {!noKids && auto.kids.length > 0 && (
        <div className="mt-1.5">
          <RoomKids slot={slot} k={k} kids={auto.kids} onKids={onKids} part="ages" />
        </div>
      )}
      {showNote && (
        <Input
          className="mt-1.5 h-8"
          aria-label={`ملاحظة الغرفة ${k + 1}`}
          placeholder="ملاحظة للفندق (سرير إضافي، دور عالي…)"
          maxLength={300}
          value={info?.notes ?? ""}
          onChange={(e) => onPut({ notes: e.target.value })}
        />
      )}
    </SheetLi>
  );
}

function RoomKids({
  slot,
  k,
  kids,
  onKids,
  part = "all",
}: {
  slot: string;
  k: number;
  kids: readonly Pax[];
  onKids?: ((slot: string, change: KidChange) => void) | undefined;
  /** "stepper": just − n +; "ages": just the age boxes */
  part?: "all" | "stepper" | "ages";
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {part !== "ages" && (
        <span className="flex items-center gap-1">
          <Baby className="size-4 text-muted-foreground" />
          {part === "all" && <span className="text-sm">أطفال</span>}
          {onKids ? (
            <>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label={`شيل طفل من غرفة ${k + 1}`}
                disabled={kids.length === 0}
                onClick={() => onKids(slot, { remove: kids[kids.length - 1]!.key })}
              >
                <Minus className="size-3.5" />
              </Button>
              <span className="w-5 text-center font-semibold tabular-nums">{kids.length}</span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label={`ضيف طفل في غرفة ${k + 1}`}
                disabled={kids.length >= 6}
                onClick={() => onKids(slot, { add: true })}
              >
                <Plus className="size-3.5" />
              </Button>
            </>
          ) : (
            <span className="ms-1 font-semibold tabular-nums">{kids.length}</span>
          )}
        </span>
      )}
      {part !== "stepper" &&
        kids.map((c, j) => (
          <label key={c.key} className="flex items-center gap-1 text-xs text-muted-foreground">
            سن طفل {j + 1}
            <Input
              className={cn("h-8 w-16 tabular-nums", c.age.trim() === "" && "border-warn")}
              aria-label={`سن طفل ${j + 1} في غرفة ${k + 1}`}
              type="number"
              min={0}
              max={17}
              dir="ltr"
              value={c.age}
              disabled={!onKids}
              onChange={(e) => onKids?.(slot, { age: [c.key, e.target.value] })}
            />
          </label>
        ))}
    </div>
  );
}

/**
 * «شيت التسكين» while booking (optional): every room under its own name («كل غرفة باسم») or all of
 * them under one name («كل الغرف باسم واحد» → «في غرف فيها أطفال؟»), the children of each room with
 * their ages (priced by age: extra money shows in the price) and a note for the hotel. The same rooms
 * download as the customer's Excel sheet, to be uploaded on the booking page once it is booked.
 */
function RoomingFields({
  line,
  pax,
  slots,
  hotelName,
  customerName,
  onLine,
  onChange,
  onKids,
  when,
  onMove,
  onRemoveRoom,
  hosted = false,
  sheet = false,
  prices,
  typeOptions,
  onRetype,
  onAddRoom,
  periodKey,
  periodNo,
}: {
  line: HotelLine;
  /** the period's key and number: its rooms go into the card's one sheet */
  periodKey: number;
  periodNo: number;
  pax: readonly Pax[];
  slots: ReturnType<typeof roomSlots>;
  /** selling price of one room of each type (per night + the stay), by room type id */
  prices?:
    | Record<string, { perNight: number | null; total: number | null; min?: number | null }>
    | undefined;
  /** change a room's type in the sheet / add an empty room (contracted hotels) */
  typeOptions?: readonly { id: string; name: string; ok: boolean }[] | undefined;
  onRetype?: ((slot: string, typeId: string) => void) | undefined;
  onAddRoom?: (() => void) | undefined;
  /** the period's dates, shown beside every room (a card with more than one period) */
  when?: string | undefined;
  /** a room's own dates, editable: it moves to the period with those dates */
  onMove?: ((slot: string, checkIn: string, checkOut: string) => void) | undefined;
  /** «إلغاء غرفة» (the line keeps at least one room) */
  onRemoveRoom?: ((slot: string) => void) | undefined;
  /** inside the card's combined sheet: the heading carries the mode switch, no footnote here */
  hosted?: boolean;
  /** its own sheet button (the card's «شيت التسكين» covers every period now) */
  sheet?: boolean;
  hotelName: string;
  customerName: string;
  onLine: (p: Partial<HotelLine>) => void;
  onChange: (v: Record<string, RoomInfo>) => void;
  onKids?: ((slot: string, change: KidChange) => void) | undefined;
}) {
  const info = line.roomInfo ?? {};
  const one = line.roomMode === "one";
  const [busy, setBusy] = useState(false);
  const auto = (slot: string) => {
    const inRoom = pax.filter((p) => line.assign[p.key] === slot);
    const names = inRoom
      .filter((p) => p.type === "adult" && p.name.trim())
      .map((p) => p.name.trim());
    const phone = inRoom.find((p) => p.type === "adult" && p.phone.trim())?.phone.trim() ?? "";
    return {
      name: names.join(" + "),
      phone,
      adults: inRoom.filter((p) => p.type === "adult").length,
      kids: inRoom.filter((p) => p.type === "child"),
    };
  };
  const put = (slot: string, patch: Partial<RoomInfo>) => {
    const cur = info[slot] ?? { name: "", phone: "", notes: "" };
    onChange({ ...info, [slot]: { ...cur, ...patch } });
  };
  const anyKids = slots.some((s) => auto(s.slot).kids.length > 0);
  const askKids = one && (line.kidsRooms || anyKids);
  const oneRoom = line.oneRoom ?? { name: "", phone: "" };
  const sheetCtx = useRoomSheet();
  const nightsN = Math.max(0, nightsBetween(line.checkIn, line.checkOut));
  // one room's stay total: what the seller typed per night × nights, else the list total
  const stayTotal = (typeId: string) => {
    const t = (line.units?.[typeId] ?? "").trim().replace(/,/g, "");
    const u = t === "" ? null : Number(t);
    return u !== null && Number.isFinite(u) && u >= 0 && nightsN > 0
      ? roomStay(u, nightsN)
      : (prices?.[typeId]?.total ?? null);
  };
  const gridItems: (SheetItem & { slot: string; k: number; typeName: string; typeId: string })[] =
    slots.map((s, k) => {
      const a = auto(s.slot);
      return {
        id: `${periodKey}:${s.slot}`,
        no: 0,
        periodKey,
        period: periodNo,
        room: k + 1,
        checkIn: line.checkIn,
        checkOut: line.checkOut,
        type: s.name,
        name: (info[s.slot]?.name ?? "").trim() || a.name,
        phone: (info[s.slot]?.phone ?? "").trim() || a.phone,
        kids: a.kids.length,
        total: stayTotal(s.typeId),
        slot: s.slot,
        k,
        typeName: s.name,
        typeId: s.typeId,
      };
    });
  usePublishRooms(
    periodKey,
    one
      ? []
      : gridItems.map((g) => ({
          id: g.id,
          no: 0,
          periodKey: g.periodKey,
          period: g.period,
          room: g.room,
          checkIn: g.checkIn,
          checkOut: g.checkOut,
          type: g.type,
          name: g.name,
          phone: g.phone,
          kids: g.kids,
          total: g.total,
        })),
  );

  const download = async () => {
    setBusy(true);
    try {
      const x = await import("@/features/hotel-bookings/rooming-excel");
      const draft = roomingDraft(line, pax, hotelName, customerName);
      await x.downloadCustomerSheet(
        draft as unknown as Parameters<typeof x.downloadCustomerSheet>[0],
        `Rooming-List-${(hotelName || "hotel").replace(/[^\w.-]+/g, "-")}-${line.checkIn}.xlsx`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الشيت");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className={cn("flex flex-wrap items-center gap-2", hosted && !sheet && "hidden")}>
        {!hosted && (
          <Toggle
            label="أسماء الغرف"
            value={one ? "one" : "each"}
            options={[
              ["each", "كل غرفة باسم"],
              ["one", "كل الغرف باسم واحد"],
            ]}
            onChange={(v) => onLine({ roomMode: v })}
          />
        )}
        {sheet && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ms-auto"
            disabled={busy || slots.length === 0 || !hotelName}
            onClick={() => void download()}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            نزّل شيت التسكين للعميل
          </Button>
        )}
      </div>

      {one ? (
        <div className="space-y-2 rounded-lg border bg-card p-2">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <Input
              className="h-9"
              aria-label="الاسم اللي كل الغرف باسمه"
              placeholder={pax[0]?.name.trim() || "الاسم اللي كل الغرف باسمه"}
              maxLength={120}
              value={oneRoom.name}
              onChange={(e) => onLine({ oneRoom: { ...oneRoom, name: e.target.value } })}
            />
            <Input
              className={cn(
                "h-9 tabular-nums",
                oneRoom.phone && !phoneOk(oneRoom.phone) && "border-bad",
              )}
              aria-label="تليفون اسم الغرف"
              placeholder={pax[0]?.phone.trim() || "التليفون"}
              dir="ltr"
              inputMode="tel"
              maxLength={40}
              value={oneRoom.phone}
              onChange={(e) => onLine({ oneRoom: { ...oneRoom, phone: e.target.value } })}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>في غرف فيها أطفال؟</span>
            <Toggle
              label="في غرف فيها أطفال؟"
              value={askKids ? "yes" : "no"}
              options={[
                ["no", "لأ"],
                ["yes", "أيوه"],
              ]}
              onChange={(v) => {
                if (v === "no" && anyKids) {
                  toast.error("شيل الأطفال من الغرف الأول (−)");
                  return;
                }
                onLine({ kidsRooms: v === "yes" });
              }}
            />
          </div>
          {askKids && (
            <ol className="space-y-1.5" aria-label="الغرف اللي فيها أطفال">
              {slots.map((s, k) => (
                <li
                  key={s.slot}
                  className="grid gap-2 border-t pt-1.5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center"
                >
                  <span className="text-sm">
                    غرفة {k + 1}
                    <span className="ms-1 text-xs text-muted-foreground">{s.name}</span>
                    {when && (
                      <span className="block text-[11px] tabular-nums text-primary">{when}</span>
                    )}
                  </span>
                  <RoomKids slot={s.slot} k={k} kids={auto(s.slot).kids} onKids={onKids} />
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : (
        <RowsList hosted={Boolean(sheetCtx)}>
          {gridItems.map((s) => (
            <RoomRow
              key={s.id}
              rowId={s.id}
              periodNo={periodNo}
              k={s.k}
              slot={s.slot}
              typeName={s.typeName}
              line={line}
              auto={auto(s.slot)}
              info={info[s.slot]}
              when={when}
              onMove={onMove}
              onRemove={onRemoveRoom}
              onKids={onKids}
              onPut={(patch) => put(s.slot, patch)}
              types={typeOptions}
              typeId={s.typeId}
              onRetype={onRetype}
              price={{
                perNight: prices?.[s.typeId]?.perNight ?? null,
                total: prices?.[s.typeId]?.total ?? null,
                min: prices?.[s.typeId]?.min ?? null,
                nights: nightsN,
                currency: line.currency,
                edit: {
                  value: line.units?.[s.typeId] ?? "",
                  onChange: (v) => onLine({ units: { ...line.units, [s.typeId]: v } }),
                },
              }}
            />
          ))}
          {onAddRoom && !sheetCtx && (
            <li className="list-none">
              <Button type="button" size="sm" variant="outline" onClick={onAddRoom}>
                <Plus className="size-4" /> غرفة
              </Button>
            </li>
          )}
        </RowsList>
      )}
      <p className={cn("text-xs text-muted-foreground", hosted && "hidden")}>
        الشيت اللي بيتنزل بتبعته للعميل يملاه، وبعد الحجز ترفعه من صفحة الحجز («رفع الشيت بعد ما
        يتملي»).
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ external hotel
/** Week days for the weekend picker (ISO number, Saturday first as in Egypt). */
const WEEK_DAYS: [number, string][] = [
  [6, "السبت"],
  [7, "الحد"],
  [1, "الاتنين"],
  [2, "التلات"],
  [3, "الأربع"],
  [4, "الخميس"],
  [5, "الجمعة"],
];
/** A new outside hotel line (kept dates / meal / currency when switching from a contracted one). */
export const emptyExternal = (
  key: number,
  from?: { checkIn?: string; checkOut?: string; meal?: string; currency?: string },
): ExternalHotelLine => ({
  key,
  type: "external_hotel",
  channel: "direct",
  hotelId: "",
  hotelName: "",
  city: "",
  address: "",
  checkIn: from?.checkIn || addDays(todayIso(), 1),
  checkOut: from?.checkOut || addDays(todayIso(), 3),
  meal: from?.meal || "BB",
  rooms: [{ key: nextKey(), room: "", qty: 1, cost: "", sell: "" }],
  weekendDays: [...EXT_WEEKEND],
  supplierId: "",
  currency: from?.currency || "EGP",
  pax: null,
});

function ExternalHotel({
  line,
  pax,
  onChange,
  part = "card",
  periodNo,
  extra,
  onRemovePeriod,
  sheetHost,
  sheetOrder = 0,
  onMoveRoom,
}: {
  line: ExternalHotelLine;
  pax: readonly Pax[];
  onChange: (l: ExternalHotelLine) => void;
  /** "period": another period of the card above — its dates and rooms only */
  part?: "card" | "period";
  periodNo?: number | undefined;
  extra?: ReactNode;
  onRemovePeriod?: (() => void) | undefined;
  /** the card's combined sheet: this period's rooms are drawn into it */
  sheetHost?: HTMLElement | null | undefined;
  sheetOrder?: number;
  onMoveRoom?: ((key: number, slot: string, checkIn: string, checkOut: string) => void) | undefined;
}) {
  const { allows } = useAuth();
  const sources = useQuery(bookingSourcesQuery);
  const roomTypes = useQuery(roomTypesQuery);
  const currencies = useQuery(currenciesListQuery);
  const set = (p: Partial<ExternalHotelLine>) => onChange({ ...line, ...p });
  const setRoom = (k: number, p: Partial<ExtRoom>) =>
    set({ rooms: line.rooms.map((r) => (r.key === k ? { ...r, ...p } : r)) });
  const t = extTotals(line);
  const at = addonsTotals(line.addons);
  const cost = Math.round((t.cost + at.costDelta) * 100) / 100;
  const sell = Math.round((t.sell + at.sellDelta) * 100) / 100;
  const hotels = sources.data?.hotels ?? [];
  const companies = sources.data?.companies ?? [];
  const roomNames = (roomTypes.data ?? []).filter((r) => r.is_active).map((r) => r.name_ar);
  const canRegister = allows("suppliers.create") || allows("hotels.manage");
  const [newHotel, setNewHotel] = useState(false);
  const [added, setAdded] = useState<QuickHotel | null>(null);
  const money = (n: number) => formatMoney(n, line.currency);
  const isCard = part === "card";
  // «شيت التسكين»: a line per room (receiver, phone, note, its own dates, cancel) — the card's one sheet when it has a host
  const slots = extSlots(line);
  const putInfo = (slot: string, patch: Partial<RoomInfo>) =>
    set({
      roomInfo: {
        ...line.roomInfo,
        [slot]: { name: "", phone: "", notes: "", ...line.roomInfo?.[slot], ...patch },
      },
    });
  // each outside room's price: its line's selling total / rooms (the stay), and per night
  const extLine = new Map(t.lines.map((l) => [l.key, l.sell]));
  const extItems = slots.map((x) => {
    const qty = line.rooms.find((r) => r.key === x.key)?.qty ?? 1;
    const lineSell = extLine.get(x.key);
    const total =
      lineSell === undefined || !(qty > 0) ? null : Math.round((lineSell / qty) * 100) / 100;
    return {
      id: x.slot,
      no: x.k + 1,
      type: x.room,
      name: (line.roomInfo?.[x.slot]?.name ?? "").trim(),
      phone: (line.roomInfo?.[x.slot]?.phone ?? "").trim(),
      kids: 0,
      total,
      slot: x.slot,
      k: x.k,
      room: x.room,
      perNight: perNightOf(total, t.nights),
    };
  });
  // the types a room can become on the sheet: the known room types plus the ones already typed on this line
  const extTypeOptions = [
    ...new Set([...roomNames, ...line.rooms.map((r) => r.room.trim()).filter(Boolean)]),
  ].map((nm) => ({ id: nm, name: nm, ok: true }));
  const extCtx = useRoomSheet();
  const extPeriod = periodNo ?? 1;
  usePublishRooms(
    line.key,
    extItems.map((x) => ({
      id: `${line.key}:${x.slot}`,
      no: 0,
      periodKey: line.key,
      period: extPeriod,
      room: x.k + 1,
      checkIn: line.checkIn,
      checkOut: line.checkOut,
      type: x.room,
      name: x.name,
      phone: x.phone,
      kids: 0,
      total: x.total,
    })),
  );
  const extRows = (
    <RowsList hosted={Boolean(extCtx)}>
      {extItems.map((x) => (
        <RoomRow
          key={x.slot}
          rowId={`${line.key}:${x.slot}`}
          periodNo={extPeriod}
          k={x.k}
          slot={x.slot}
          typeName={x.room}
          line={line}
          auto={{ name: "", phone: "", adults: 0, kids: extKidsOf(line, x.slot) }}
          onKids={(slot, change) => onChange(extKidsChange(line, slot, change))}
          newType
          info={line.roomInfo?.[x.slot]}
          when={stayText(line.checkIn, line.checkOut)}
          onMove={onMoveRoom ? (slot, ci, co) => onMoveRoom(line.key, slot, ci, co) : undefined}
          onRemove={slots.length > 1 ? (slot) => onChange(removeExtRoom(line, slot)) : undefined}
          onPut={(p) => putInfo(x.slot, p)}
          types={extTypeOptions}
          typeId={x.room}
          onRetype={(slot, name) => onChange(retypeExtRoom(line, slot, name))}
          price={{
            perNight: x.perNight,
            total: x.total,
            currency: line.currency,
            nights: t.nights,
            costEdit: {
              value: line.rooms.find((r) => r.key === Number(x.slot.split("#")[0]))?.cost ?? "",
              onChange: (v) =>
                onChange({
                  ...line,
                  rooms: line.rooms.map((r) =>
                    r.key === Number(x.slot.split("#")[0]) ? { ...r, cost: v } : r,
                  ),
                }),
            },
            edit: {
              value: line.rooms.find((r) => r.key === Number(x.slot.split("#")[0]))?.sell ?? "",
              onChange: (v) =>
                onChange({
                  ...line,
                  rooms: line.rooms.map((r) =>
                    r.key === Number(x.slot.split("#")[0]) ? { ...r, sell: v } : r,
                  ),
                }),
            },
          }}
        />
      ))}
      <li className={cn("list-none", extCtx && "hidden")}>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            set({
              rooms: line.rooms.map((r, i) =>
                i === line.rooms.length - 1 ? { ...r, qty: r.qty + 1 } : r,
              ),
            })
          }
        >
          <Plus className="size-4" /> غرفة
        </Button>
      </li>
    </RowsList>
  );
  const sheet =
    slots.length > 0 &&
    line.rooms.every((r) => r.room.trim()) &&
    (extCtx ? (
      extRows
    ) : (
      <div className="rounded-lg border border-dashed p-3">
        <p className="mb-2 text-sm font-medium">
          شيت التسكين
          <span className="ms-2 text-xs font-normal text-muted-foreground">
            اختياري — كل غرفة: الاسم، التليفون وملاحظة للفندق. الأطفال من خانة الغرفة فوق.
          </span>
        </p>
        {extRows}
      </div>
    ));
  return (
    <>
      {isCard && (
        <>
          <p className="rounded-md bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-200">
            فندق مش متعاقدين معاه (قطاعي): اختار بنحجز منه مباشر ولا عن طريق شركة، واكتب سعر الليلة
            لكل غرفة. السيستم بيحسب الإجمالي، والحساب بيروح للفندق أو للشركة.
          </p>
          <ChannelPick
            label="بنحجز إزاي؟"
            value={line.channel}
            onChange={(v) =>
              set(
                v === "direct"
                  ? { channel: "direct", supplierId: "" }
                  : { channel: "intermediary", hotelId: "" },
              )
            }
          />
          <div className="grid gap-3 sm:grid-cols-4">
            {line.channel === "direct" ? (
              <div className="space-y-2 sm:col-span-2">
                {/* «فندق عندنا ولا فندق جديد» (owner 2026-11-25) */}
                <div className="inline-flex rounded-lg border p-0.5 text-sm" role="radiogroup">
                  {(
                    [
                      ["known", "فندق عندنا"],
                      ["new", "فندق جديد"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={k === "known" ? !newHotel : newHotel}
                      className={cn(
                        "rounded-md px-3 py-1",
                        (k === "known" ? !newHotel : newHotel)
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground",
                      )}
                      onClick={() => setNewHotel(k === "new")}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <SelectField
                  label="الفندق"
                  value={line.hotelId}
                  hint={
                    sources.isLoading
                      ? "جارٍ التحميل…"
                      : "الحساب بيروح لحساب الفندق ده كمورد — مش لاقيه؟ اختار «فندق جديد»"
                  }
                  onChange={(e) => {
                    const h = hotels.find((x) => x.id === e.target.value);
                    set({
                      hotelId: e.target.value,
                      hotelName: h?.name ?? "",
                      city: h?.city || line.city,
                      address: h?.address || line.address,
                    });
                  }}
                >
                  <option value="">اختار الفندق…</option>
                  {hotels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                      {h.city ? ` — ${h.city}` : ""}
                    </option>
                  ))}
                </SelectField>
                {added && added.id === line.hotelId && (
                  <p className="rounded-md bg-good/10 px-3 py-2 text-xs text-good">
                    «{added.name}» اتسجل فندق وحساب مورد ({added.code}) — الحجز والحسابات وكشف الوصول هيمشوا عليه.{" "}
                    {allows("hotels.manage") && (
                      <a
                        href={`/hotel?id=${added.id}&tab=info`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium underline-offset-2 hover:underline"
                      >
                        كمّل بياناته
                      </a>
                    )}
                  </p>
                )}
                {newHotel && (
                  <NewHotelDialog
                    initialCity={line.city}
                    onClose={() => setNewHotel(false)}
                    onAdded={(h) => {
                      setAdded(h);
                      set({
                        hotelId: h.id,
                        hotelName: h.name,
                        city: h.city || line.city,
                        address: h.address || line.address,
                      });
                    }}
                  />
                )}
              </div>
            ) : (
              <>
                <SelectField
                  label="الشركة الوسيط"
                  value={line.supplierId}
                  hint={
                    sources.isLoading
                      ? "جارٍ التحميل…"
                      : companies.length
                        ? "الحساب بيروح لحساب الشركة دي"
                        : "مفيش شركات وسيط مسجلة لسه"
                  }
                  onChange={(e) => set({ supplierId: e.target.value })}
                >
                  <option value="">اختار الشركة…</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectField>
                <QuickAddCompany
                  offer="agent"
                  onAdded={(id) => set({ supplierId: id })}
                  className="self-start"
                />
                <TextField
                  label="اسم الفندق"
                  value={line.hotelName}
                  maxLength={150}
                  onChange={(e) => set({ hotelName: e.target.value })}
                />
              </>
            )}
            <TextField
              label="المدينة"
              value={line.city}
              maxLength={80}
              onChange={(e) => set({ city: e.target.value })}
            />
            <TextField
              label="المكان / العنوان"
              placeholder="مثلًا: طريق الجونة، جنب المارينا"
              value={line.address}
              maxLength={300}
              onChange={(e) => set({ address: e.target.value })}
            />
            {periodNo === undefined && (
              <Dates checkIn={line.checkIn} checkOut={line.checkOut} onChange={(d) => set(d)} />
            )}
            <SelectField
              label="الوجبات"
              value={line.meal}
              onChange={(e) => set({ meal: e.target.value })}
            >
              {(Object.keys(MEAL_PLANS) as (keyof typeof MEAL_PLANS)[]).map((m) => (
                <option key={m || "none"} value={m}>
                  {mealLabel(m)}
                </option>
              ))}
            </SelectField>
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
          </div>
          {canRegister && line.channel === "intermediary" && (
            <p className="text-xs text-muted-foreground">
              مش لاقي {line.channel === "direct" ? "الفندق" : "الشركة"}؟{" "}
              <a
                href={`/add-supplier?type=${line.channel === "direct" ? "hotel" : "agent"}`}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                سجّل{line.channel === "direct" ? " الفندق" : " الشركة"} في تبويب جديد
              </a>{" "}
              وارجع اختاره.
            </p>
          )}

          <div className="space-y-1.5 rounded-xl border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">أيام الويك إند في الفندق ده</p>
              <p className="text-xs text-muted-foreground">
                {t.nights
                  ? `${t.nights} ليالي: ${t.nights - t.weekendNights} عادي + ${t.weekendNights} ويك إند`
                  : "حدد الوصول والمغادرة"}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="أيام الويك إند">
              {WEEK_DAYS.map(([d, name]) => {
                const on = (line.weekendDays ?? EXT_WEEKEND).includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      const cur = line.weekendDays ?? [...EXT_WEEKEND];
                      set({ weekendDays: on ? cur.filter((x) => x !== d) : [...cur, d].sort() });
                    }}
                    className={cn(
                      "rounded-full border px-3 py-1 text-sm",
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              ليلة اليوم المختار تتحسب بسعر الويك إند. لو الويك إند بنفس السعر سيب خاناته فاضية.
            </p>
          </div>
        </>
      )}
      {periodNo !== undefined && (
        <>
          <PeriodHead
            n={periodNo}
            checkIn={line.checkIn}
            checkOut={line.checkOut}
            onRemove={onRemovePeriod}
          />
          <div className="grid gap-3 sm:grid-cols-[1fr_6rem_1fr]">
            <Dates checkIn={line.checkIn} checkOut={line.checkOut} onChange={(d) => set(d)} />
          </div>
        </>
      )}

      <Field label={`الغرف — السعر لليلة الواحدة${t.nights ? ` × ${t.nights} ليالي` : ""}`}>
        <div className="space-y-2">
          {line.rooms.map((r, i) => {
            const lt = t.lines[i];
            return (
              <div
                key={r.key}
                className="grid grid-cols-2 items-end gap-2 rounded-xl border border-primary/15 bg-muted/30 p-3 transition-colors hover:border-primary/35 sm:grid-cols-4 xl:grid-cols-[1.4fr_auto_1fr_1fr_1fr_1fr_auto_auto]"
              >
                <TextField
                  label="نوع الغرفة"
                  placeholder="دبل، تربل، سويت…"
                  list={`ext-rooms-${line.key}`}
                  maxLength={60}
                  value={r.room}
                  onChange={(e) => setRoom(r.key, { room: e.target.value })}
                />
                <Field label="العدد">
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="size-9"
                      aria-label="أقل"
                      onClick={() => setRoom(r.key, { qty: Math.max(1, r.qty - 1) })}
                    >
                      <Minus className="size-4" />
                    </Button>
                    <CountInput
                      value={r.qty}
                      onChange={(n) => setRoom(r.key, { qty: n })}
                      min={1}
                      label="عدد الغرف"
                      className="h-9"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="size-9"
                      aria-label="أكتر"
                      onClick={() => setRoom(r.key, { qty: r.qty + 1 })}
                    >
                      <Plus className="size-4" />
                    </Button>
                  </div>
                </Field>
                <TextField
                  label="تكلفة ليلة عادي"
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  value={r.cost}
                  onChange={(e) => setRoom(r.key, { cost: e.target.value })}
                />
                <TextField
                  label="بيع ليلة عادي"
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  value={r.sell}
                  onChange={(e) => setRoom(r.key, { sell: e.target.value })}
                />
                <TextField
                  label="تكلفة ويك إند"
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  placeholder={r.cost || "نفس العادي"}
                  value={r.costWeekend ?? ""}
                  onChange={(e) => setRoom(r.key, { costWeekend: e.target.value })}
                />
                <TextField
                  label="بيع ويك إند"
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  placeholder={r.sell || "نفس العادي"}
                  value={r.sellWeekend ?? ""}
                  onChange={(e) => setRoom(r.key, { sellWeekend: e.target.value })}
                />
                <div className="pb-2 text-end text-xs leading-tight">
                  <span className="block text-muted-foreground">إجمالي البيع</span>
                  <span className="font-semibold tabular-nums">{lt ? money(lt.sell) : "—"}</span>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="mb-0.5 size-9 text-muted-foreground"
                  aria-label="شيل الغرفة"
                  disabled={line.rooms.length === 1}
                  onClick={() => set({ rooms: line.rooms.filter((x) => x.key !== r.key) })}
                >
                  <X className="size-4" />
                </Button>
                <ExtKids room={r} onChange={(children) => setRoom(r.key, { children })} />
              </div>
            );
          })}
          <datalist id={`ext-rooms-${line.key}`}>
            {roomNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              set({
                rooms: [...line.rooms, { key: nextKey(), room: "", qty: 1, cost: "", sell: "" }],
              })
            }
          >
            <Plus className="size-4" /> ضيف نوع غرفة
          </Button>
        </div>
      </Field>

      {isCard && (
        <ExtChildPolicy
          line={line}
          onChange={(childPolicy) => set({ childPolicy })}
          kids={t.kids}
        />
      )}

      {sheetHost && sheet && !extCtx
        ? createPortal(
            <div data-sheet="" style={{ order: sheetOrder }} className="space-y-1.5">
              {sheet}
            </div>,
            sheetHost,
          )
        : sheet}
      {extra}
      {isCard && (
        <AddonsBox
          value={line.addons}
          onChange={(a) => set({ addons: a })}
          currency={line.currency}
        />
      )}

      <div className="grid grid-cols-3 gap-2 rounded-xl border bg-card p-3 text-center text-sm">
        <div>
          <p className="text-xs text-muted-foreground">التكلفة</p>
          <p className="font-semibold tabular-nums">{money(cost)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">البيع</p>
          <p className="font-semibold tabular-nums">{money(sell)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">المكسب</p>
          <p
            className={cn("font-semibold tabular-nums", sell - cost < 0 ? "text-bad" : "text-good")}
          >
            {money(Math.round((sell - cost) * 100) / 100)}
          </p>
        </div>
      </div>

      {isCard && (
        <Field label="مين نازل في الفندق">
          <PaxChips pax={pax} value={line.pax} onChange={(v) => set({ pax: v })} />
        </Field>
      )}
    </>
  );
}

/** Each child of the rooms: the hotel's rule, price a night and for the stay (or why it can't be priced). */
function ChildBreakdown({
  q,
  currency,
  nights,
  roomName,
}: {
  q: ChildQuote;
  currency: string;
  nights: number;
  roomName: (id: string) => string;
}) {
  const perNight = q.lines.reduce((s, l) => s + (l.nightly ?? 0), 0);
  return (
    <div className="mt-2 space-y-1 rounded-lg border bg-muted/30 p-2.5 text-xs">
      <p className="font-semibold">الأطفال</p>
      <ul className="space-y-0.5">
        {q.lines.map((l, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-muted-foreground">
              {roomName(l.room_type_id)} {l.room_no} — طفل {l.child_no} ({l.age} سنين):
            </span>
            {l.status && l.status !== "ok" ? (
              <span className="font-medium text-bad">{l.why}</span>
            ) : !l.complete ? (
              <span className="font-medium text-bad">مالوش سعر في الفندق ده</span>
            ) : (
              <>
                <b className="tabular-nums">
                  {l.nightly === 0 || l.sell === 0
                    ? "مجانًا"
                    : l.nightly != null
                      ? `${formatMoney(l.nightly, currency)} / ليلة`
                      : formatMoney(l.sell ?? 0, currency)}
                </b>
                {l.rule && <span className="text-muted-foreground">({l.rule})</span>}
              </>
            )}
          </li>
        ))}
      </ul>
      {q.complete && (
        <p className="border-t pt-1 font-medium tabular-nums">
          {q.total === 0
            ? "الأطفال مجانًا"
            : `الأطفال: ${perNight > 0 ? `${formatMoney(perNight, currency)} / ليلة — ` : ""}${formatMoney(q.total, currency)} لـ ${nights} ليالي`}{" "}
          — داخلين في الإجمالي
        </p>
      )}
    </div>
  );
}

/** Children in the rooms of one outside room line: a room number + age per child. */
function ExtKids({ room, onChange }: { room: ExtRoom; onChange: (c: number[][]) => void }) {
  const units = room.children ?? [];
  const flat = units.flatMap((u, ui) => u.map((age, ai) => ({ ui, ai, age })));
  const rebuild = (items: { ui: number; age: number }[]) => {
    const out: number[][] = [];
    for (const it of items) {
      while (out.length <= it.ui) out.push([]);
      out[it.ui]!.push(it.age);
    }
    onChange(out);
  };
  const items = flat.map((x) => ({ ui: x.ui, age: x.age }));
  return (
    <div className="col-span-full flex flex-wrap items-center gap-1.5 border-t pt-2 text-xs">
      <span className="text-muted-foreground">أطفال:</span>
      {flat.map((x, i) => (
        <span
          key={`${x.ui}-${x.ai}`}
          className="inline-flex items-center gap-1 rounded-full border bg-background py-0.5 ps-2 pe-1"
        >
          {room.qty > 1 && (
            <select
              aria-label={`غرفة الطفل ${i + 1}`}
              className="bg-transparent text-xs"
              value={x.ui}
              onChange={(e) =>
                rebuild(
                  items.map((it, j) => (j === i ? { ...it, ui: Number(e.target.value) } : it)),
                )
              }
            >
              {Array.from({ length: Math.min(room.qty, 50) }, (_, k) => (
                <option key={k} value={k}>
                  غرفة {k + 1}
                </option>
              ))}
            </select>
          )}
          <input
            aria-label={`سن الطفل ${i + 1}`}
            type="number"
            dir="ltr"
            min={0}
            max={17}
            step="0.5"
            className="w-12 bg-transparent text-center tabular-nums outline-none"
            value={Number.isFinite(x.age) ? x.age : ""}
            onChange={(e) =>
              rebuild(items.map((it, j) => (j === i ? { ...it, age: Number(e.target.value) } : it)))
            }
          />
          <span className="text-muted-foreground">سنة</span>
          <button
            type="button"
            aria-label={`شيل الطفل ${i + 1}`}
            className="grid size-4 place-items-center rounded-full text-muted-foreground hover:text-bad"
            onClick={() => rebuild(items.filter((_, j) => j !== i))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        onClick={() => {
          // next child goes to the first room with the fewest children
          const counts = Array.from({ length: room.qty }, (_, k) => units[k]?.length ?? 0);
          const ui = counts.indexOf(Math.min(...counts));
          rebuild([...items, { ui: Math.max(0, ui), age: 5 }]);
        }}
      >
        <Plus className="size-3" /> طفل
      </Button>
    </div>
  );
}

/** The company's child policy for an outside hotel + what it gives for the children typed. */
function ExtChildPolicy({
  line,
  onChange,
  kids,
}: {
  line: ExternalHotelLine;
  onChange: (f: PolicyForm) => void;
  kids: ReturnType<typeof extTotals>["kids"];
}) {
  const anyKids = line.rooms.some((r) => (r.children ?? []).some((u) => u.length > 0));
  const [open, setOpen] = useState(Boolean(line.childPolicy?.rules.length) || anyKids);
  const own = useQuery({
    ...childPolicyQuery(line.hotelId),
    enabled: line.channel === "direct" && Boolean(line.hotelId),
  });
  if (!open && !anyKids)
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="w-fit"
        onClick={() => setOpen(true)}
      >
        <Baby className="size-4" /> سياسة الأطفال
      </Button>
    );
  const f = line.childPolicy ?? emptyPolicyForm();
  return (
    <div className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <Baby className="size-4 text-primary" /> سياسة الأطفال
          <span className="text-xs font-normal text-muted-foreground">
            (زي ما الشركة / الفندق قال)
          </span>
        </p>
        {own.data?.policy && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onChange(policyForm(own.data!.policy, own.data!.order))}
          >
            هات سياسة الفندق المتسجلة
          </Button>
        )}
      </div>
      <ChildPolicyEditor
        f={f}
        onChange={onChange}
        showOrder
        showCost
        compact
        currency={line.currency}
      />
      {kids.count > 0 && (
        <ul className="space-y-0.5 rounded-lg bg-muted/40 p-2 text-xs">
          {kids.lines.map((k, i) => (
            <li key={i}>
              {k.room} {k.room_no} — {k.age} سنين:{" "}
              <b>{k.sell === 0 ? "مجانًا" : formatMoney(k.sell, line.currency)}</b>{" "}
              <span className="text-muted-foreground">({k.label})</span>
            </li>
          ))}
          <li className="border-t pt-1 font-medium">
            الأطفال: {formatMoney(kids.sell, line.currency)} بيع — داخلين في الإجمالي
          </li>
        </ul>
      )}
      {kids.problem && <p className="text-xs font-medium text-bad">{kids.problem}</p>}
    </div>
  );
}
