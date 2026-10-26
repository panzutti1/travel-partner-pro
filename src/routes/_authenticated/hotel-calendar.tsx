import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { accommodationsQuery, currenciesQuery } from "@/features/master-data/api";
import { FormError, NoAccess } from "@/features/master-data/components";
import {
  hotelCalendarQuery,
  opsKeys,
  setAllotment,
  stayRatesQuery,
  suppliersQuery,
  type CalendarCell,
} from "@/features/operations/api";
import {
  MEAL_PLANS,
  WEEKDAYS,
  addDays,
  isoWeekday,
  todayIso,
  weekendText,
} from "@/features/operations/model";
import { CustomerPicker, NumberField, type PickedCustomer } from "@/features/operations/components";
import { WeekdayPicker } from "@/features/operations/hotel-components";

type CalendarSearch = { hotel?: string; month?: string };

export const Route = createFileRoute("/_authenticated/hotel-calendar")({
  validateSearch: (s: Record<string, unknown>): CalendarSearch => ({
    ...(typeof s["hotel"] === "string" && s["hotel"] ? { hotel: s["hotel"] } : {}),
    ...(typeof s["month"] === "string" && /^\d{4}-\d{2}$/.test(s["month"])
      ? { month: s["month"] }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "تقويم الفندق — Valley X" },
      { name: "description", content: "سعر كل ليلة والغرف المتاحة لكل نوع غرفة." },
      { property: "og:title", content: "تقويم الفندق — Valley X" },
      { property: "og:description", content: "سعر كل ليلة والغرف المتاحة لكل نوع غرفة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HotelCalendarPage,
});

function monthRange(month: string) {
  const from = `${month}-01`;
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return { from, to: d.toISOString().slice(0, 10) };
}
function shiftMonth(month: string, by: number) {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}
const monthTitle = (month: string) =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString("ar-EG", { month: "long", year: "numeric" });
const num = (n: number) => new Intl.NumberFormat("en-EG", { maximumFractionDigits: 2 }).format(n);

function HotelCalendarPage() {
  const { allows } = useAuth();
  const raw = Route.useSearch();
  const search = { hotel: raw.hotel ?? "", month: raw.month ?? todayIso().slice(0, 7) };
  const navigate = useNavigate({ from: "/hotel-calendar" });
  const hotels = useQuery(accommodationsQuery);
  const currencies = useQuery(currenciesQuery);
  const canCost = allows("supplier_costs.view");
  const canEdit = allows("rates.manage") || allows("hotels.manage");
  const suppliers = useQuery({ ...suppliersQuery(["hotel", "agency"]), enabled: canCost });
  const seasons = useQuery({ ...stayRatesQuery(search.hotel), enabled: Boolean(search.hotel) });
  const [meal, setMeal] = useState<string | null>(null);
  const [currency, setCurrency] = useState<string | null>(null);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [supplier, setSupplier] = useState("");
  const [edit, setEdit] = useState<{ roomType: string; date: string } | null>(null);
  const hotel = (hotels.data ?? []).find((h) => h.id === search.hotel);

  // Default the meal plan and currency to what this hotel's sell prices use.
  const firstSell = seasons.data?.find((s) => s.kind === "sell" && s.status === "active");
  useEffect(() => {
    setMeal(null);
    setCurrency(null);
  }, [search.hotel]);
  const mealValue = meal ?? firstSell?.meal_plan ?? "";
  const currencyValue = currency ?? firstSell?.currency ?? hotel?.default_currency ?? "EGP";

  const range = monthRange(search.month);
  const cal = useQuery({
    ...hotelCalendarQuery({
      hotel: search.hotel,
      from: range.from,
      to: range.to,
      meal: mealValue,
      currency: currencyValue,
      customer: customer?.id ?? null,
      supplier: supplier || null,
    }),
    enabled: Boolean(search.hotel) && seasons.isFetched,
  });

  const days = useMemo(() => {
    const out: string[] = [];
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) out.push(d);
    return out;
  }, [range.from, range.to]);
  const grid = useMemo(() => {
    const m = new Map<string, { code: string; cells: Map<string, CalendarCell> }>();
    for (const c of cal.data ?? []) {
      const row = m.get(c.room_type_id) ?? { code: c.room_code, cells: new Map() };
      row.cells.set(c.night, c);
      m.set(c.room_type_id, row);
    }
    return [...m.entries()];
  }, [cal.data]);

  if (!allows("rates.view") && !allows("reservations.view"))
    return <NoAccess what="تقويم الفنادق" />;
  const today = todayIso();
  return (
    <>
      <PageHeader
        title="تقويم الفندق"
        description="سعر البيع لكل ليلة لكل نوع غرفة، وعدد الغرف المتاحة بعد الحجوزات. اضغط على أي يوم لتعديل الغرف المتاحة أو إيقاف البيع."
      />
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <SelectField
          className="min-w-64"
          label="الفندق"
          value={search.hotel}
          onChange={(e) => void navigate({ search: { ...search, hotel: e.target.value } })}
        >
          <option value="">اختر الفندق</option>
          {(hotels.data ?? [])
            .filter((h) => h.status === "active")
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
        </SelectField>
        <SelectField label="الوجبات" value={mealValue} onChange={(e) => setMeal(e.target.value)}>
          {Object.entries(MEAL_PLANS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={currencyValue}
          onChange={(e) => setCurrency(e.target.value)}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active || c.code === currencyValue)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
        <div className="min-w-56">
          <CustomerPicker label="سعر عميل محدد (اختياري)" value={customer} onChange={setCustomer} />
        </div>
        {canCost && (
          <SelectField
            label="مورد التكلفة"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
          >
            <option value="">حساب الفندق</option>
            {(suppliers.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
        )}
      </div>
      {!search.hotel ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
          اختر فندقًا لعرض التقويم.
        </p>
      ) : (
        <section className="rounded-lg border bg-card">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label="الشهر السابق"
                onClick={() =>
                  void navigate({ search: { ...search, month: shiftMonth(search.month, -1) } })
                }
              >
                <ChevronRight className="size-4" />
              </Button>
              <h2 className="min-w-32 text-center font-semibold">{monthTitle(search.month)}</h2>
              <Button
                variant="ghost"
                size="icon"
                aria-label="الشهر التالي"
                onClick={() =>
                  void navigate({ search: { ...search, month: shiftMonth(search.month, 1) } })
                }
              >
                <ChevronLeft className="size-4" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              {hotel && <span>الويك إند: {weekendText(hotel.weekend_days)}</span>}
              <Legend className="bg-primary/8" label="ويك إند" />
              <Legend className="bg-warn/20" label="آخر غرف" />
              <Legend className="bg-bad/15" label="ممتلئ / موقوف" />
              <span>• سعر يوم خاص</span>
              {canEdit && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => grid[0] && setEdit({ roomType: grid[0][0], date: range.from })}
                  disabled={!grid.length}
                >
                  <SlidersHorizontal className="size-4" />
                  تعديل الغرف المتاحة
                </Button>
              )}
              <Button size="sm" variant="ghost" asChild>
                <Link to="/rates">الأسعار</Link>
              </Button>
            </div>
          </header>
          {cal.error ? (
            <div className="p-3">
              <ErrorBox error={cal.error} />
            </div>
          ) : !cal.data ? (
            <Loading label="جارٍ تحميل التقويم" />
          ) : grid.length === 0 ? (
            <p className="p-8 text-center text-muted-foreground">
              لا توجد أنواع غرف مربوطة بهذا الفندق. أضفها من شاشة الفنادق.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
                <thead>
                  <tr>
                    <th className="sticky start-0 z-10 border-b bg-card px-3 py-2 text-start">
                      الغرفة
                    </th>
                    {days.map((d) => {
                      const dow = WEEKDAYS.find((w) => w.iso === isoWeekday(d));
                      const we = hotel?.weekend_days.includes(isoWeekday(d));
                      return (
                        <th
                          key={d}
                          className={cn(
                            "border-b border-s px-1 py-1 text-center font-normal",
                            we && "bg-primary/8",
                            d === today && "ring-2 ring-inset ring-primary",
                          )}
                        >
                          <span className="block text-[0.65rem] text-muted-foreground">
                            {dow?.short}
                          </span>
                          <span className="text-sm font-semibold tabular-nums">
                            {Number(d.slice(8))}
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {grid.map(([roomType, row]) => (
                    <tr key={roomType}>
                      <th
                        scope="row"
                        dir="ltr"
                        className="sticky start-0 z-10 border-b bg-card px-3 py-2 text-start font-semibold"
                      >
                        {row.code}
                      </th>
                      {days.map((d) => (
                        <DayCell
                          key={d}
                          cell={row.cells.get(d)}
                          past={d < today}
                          canEdit={canEdit}
                          onEdit={() => setEdit({ roomType, date: d })}
                        />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            في كل خانة: سعر البيع لليلة، ثم المتاح من المخصص (مثلًا 3/10). «—» بدون سعر في هذه
            الوجبات والعملة، و«بالطلب» يعني لم يُحدد عدد غرف لهذه الليلة فيُطلب التأكيد من الفندق.
          </p>
        </section>
      )}
      {edit && hotel && (
        <AllotmentDialog
          hotelId={hotel.id}
          rooms={grid.map(([id, r]) => ({ id, code: r.code }))}
          initial={edit}
          onClose={() => setEdit(null)}
        />
      )}
    </>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={cn("inline-block size-3 rounded-sm border", className)} />
      {label}
    </span>
  );
}

function DayCell({
  cell,
  past,
  canEdit,
  onEdit,
}: {
  cell: CalendarCell | undefined;
  past: boolean;
  canEdit: boolean;
  onEdit: () => void;
}) {
  if (!cell) return <td className="border-b border-s" />;
  const tracked = cell.allotment !== null;
  const full = cell.stop_sale || (tracked && cell.available <= 0);
  const low = !full && tracked && cell.available <= 2;
  const body = (
    <>
      <span
        className={cn(
          "block font-medium tabular-nums",
          cell.sell_price === null && "text-muted-foreground",
        )}
      >
        {cell.sell_price === null ? "—" : num(cell.sell_price)}
        {cell.sell_special && <span className="text-primary">•</span>}
      </span>
      {cell.cost_price !== null && (
        <span className="block text-[0.65rem] text-muted-foreground tabular-nums">
          ت {num(cell.cost_price)}
        </span>
      )}
      <span
        className={cn(
          "block text-[0.65rem]",
          full
            ? "font-semibold text-bad"
            : low
              ? "font-semibold text-[oklch(0.45_0.11_65)]"
              : "text-muted-foreground",
        )}
      >
        {cell.stop_sale
          ? "موقوف"
          : tracked
            ? `${Math.max(cell.available, 0)}/${cell.allotment}`
            : cell.booked
              ? `بالطلب · ${cell.booked}`
              : "بالطلب"}
      </span>
    </>
  );
  const tone = cn(
    "min-w-[4.25rem] border-b border-s px-1 py-1 text-center align-top",
    cell.weekend && "bg-primary/8",
    low && "bg-warn/20",
    full && "bg-bad/15",
    past && "opacity-50",
  );
  return (
    <td className={tone}>
      {canEdit ? (
        <button
          type="button"
          className="w-full rounded hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-primary"
          onClick={onEdit}
          title={`${cell.room_code} ${cell.night}: المحجوز ${cell.booked}${cell.sell_scope ? ` · سعر ${cell.sell_scope === "customer" ? "العميل" : cell.sell_scope === "category" ? "الفئة" : "عام"}` : ""}`}
        >
          {body}
        </button>
      ) : (
        body
      )}
    </td>
  );
}

function AllotmentDialog({
  hotelId,
  rooms,
  initial,
  onClose,
}: {
  hotelId: string;
  rooms: { id: string; code: string }[];
  initial: { roomType: string; date: string };
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    roomType: initial.roomType,
    from: initial.date,
    to: initial.date,
    weekdays: [] as number[],
    rooms: "",
    stop: "keep" as "keep" | "stop" | "open",
    note: "",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!f.from || !f.to || f.to < f.from) throw new Error("حدد الأيام");
      const n = f.rooms.trim() === "" ? null : Number(f.rooms);
      if (n !== null && !(Number.isInteger(n) && n >= 0)) throw new Error("عدد الغرف غير صالح");
      if (n === null && f.stop === "keep") throw new Error("أدخل عدد الغرف أو غيّر حالة البيع");
      const targets = f.roomType ? [f.roomType] : rooms.map((r) => r.id);
      let over = 0;
      let days = 0;
      for (const t of targets) {
        const r = await setAllotment({
          hotel: hotelId,
          roomType: t,
          from: f.from,
          to: f.to,
          rooms: n,
          stopSale: f.stop === "keep" ? null : f.stop === "stop",
          weekdays: f.weekdays.length ? f.weekdays : null,
          note: f.note.trim(),
        });
        over += r.overbooked_days;
        days += r.days;
      }
      return { days, over };
    },
    onSuccess: ({ days, over }) => {
      toast.success(`تم تحديث ${days} يوم`);
      if (over > 0)
        toast.warning(`تنبيه: ${over} يوم المحجوز فيه أكثر من عدد الغرف الجديد (Overbooking).`);
      void qc.invalidateQueries({ queryKey: opsKeys.calendar(hotelId) });
      void qc.invalidateQueries({ queryKey: opsKeys.hotelSearch });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="الغرف المتاحة (Allotment)"
      description="عدد الغرف المخصصة لنا من الفندق لكل ليلة. الحجوزات (حتى المسودات) تخصم منه تلقائيًا."
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <SelectField
        label="نوع الغرفة"
        value={f.roomType}
        onChange={(e) => setF({ ...f, roomType: e.target.value })}
      >
        {rooms.map((r) => (
          <option key={r.id} value={r.id}>
            {r.code}
          </option>
        ))}
        <option value="">كل الأنواع</option>
      </SelectField>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="من ليلة"
          type="date"
          dir="ltr"
          value={f.from}
          onChange={(e) =>
            setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })
          }
        />
        <TextField
          label="حتى ليلة"
          type="date"
          dir="ltr"
          value={f.to}
          onChange={(e) => setF({ ...f, to: e.target.value })}
          hint="حتى 400 يوم مرة واحدة"
        />
      </div>
      <WeekdayPicker
        label="أيام معينة فقط (اختياري)"
        value={f.weekdays}
        onChange={(v) => setF({ ...f, weekdays: v })}
      />
      <NumberField
        label="عدد الغرف لكل ليلة"
        value={f.rooms}
        step="1"
        onChange={(v) => setF({ ...f, rooms: v })}
        hint="فارغ = بدون تغيير العدد"
      />
      <SelectField
        label="حالة البيع"
        value={f.stop}
        onChange={(e) =>
          setF({
            ...f,
            stop: e.target.value === "stop" ? "stop" : e.target.value === "open" ? "open" : "keep",
          })
        }
        hint="إيقاف البيع يمنع أي حجز جديد في هذه الليالي حتى لو فيه غرف."
      >
        <option value="keep">بدون تغيير</option>
        <option value="open">مفتوح للبيع</option>
        <option value="stop">إيقاف البيع (Stop sale)</option>
      </SelectField>
      <TextField
        label="ملاحظة"
        value={f.note}
        maxLength={300}
        onChange={(e) => setF({ ...f, note: e.target.value })}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
