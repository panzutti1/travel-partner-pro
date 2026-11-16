// Hotel prices tab: seasons (room prices per night, weekday/weekend), special days.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  currenciesQuery,
  roomTypesQuery,
  type AccommodationListRow,
} from "@/features/master-data/api";
import { FormError, TextAreaField } from "@/features/master-data/components";
import {
  opsKeys,
  rateDatesQuery,
  removeRateDate,
  saveRateDates,
  saveStayRate,
  stayRatesQuery,
  suppliersQuery,
  HOTEL_ITSELF,
  resolveSupplier,
  type SeasonRow,
} from "@/features/operations/api";
import {
  MEAL_PLANS,
  RATE_STATUS,
  WEEKDAYS,
  addDays,
  dateAr,
  formatMoney,
  isoWeekday,
  weekendText,
  childToPrices,
  gridToRooms,
} from "@/features/operations/model";
import {
  RoomPriceGrid,
  WeekdayPicker,
  type ChildValue,
  type GridValue,
} from "@/features/operations/hotel-components";
import { Badge, NumberField } from "@/features/operations/components";
import { ChildBandsEditor } from "@/features/operations/ChildBandsEditor";
import { childPolicyQuery } from "./HotelChildPolicy";
import {
  bandsJson,
  bandsToRows,
  bandText,
  newBandRow,
  parseBands,
  rowsToBands,
  type BandRow,
} from "@/features/operations/child-bands";
import { scopeText, useCanWriteRate, useHotelRooms, type ScopeLike } from "./rate-helpers";

type RateRow = SeasonRow;

/** Cost price periods of one hotel (what we pay the hotel), with add / edit / copy and special days.
 *  Sell prices are set by finance on the sell-pricing screen. */
export function HotelSeasons({ hotel: current }: { hotel: AccommodationListRow }) {
  const canWrite = useCanWriteRate();
  const roomTypes = useQuery(roomTypesQuery);
  const rates = useQuery(stayRatesQuery(current.id));
  const [editing, setEditing] = useState<{ row?: RateRow; copy?: boolean } | null>(null);
  const [dates, setDates] = useState<RateRow | null>(null);
  const codeOf = (id: string) => roomTypes.data?.find((t) => t.id === id)?.code ?? "?";
  const rows = (rates.data ?? []).filter((r) => r.kind === "cost");
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          أسعار التكلفة اللي بناخدها من الفندق: لكل فترة سعر كل نوع غرفة في الليلة (وسط الأسبوع
          والويك إند) وسعر الطفل. الويك إند في هذا الفندق: {weekendText(current.weekend_days)}. بعد
          الحفظ تظهر الفترة للإدارة المالية في «تسعير البيع» لتحدد سعر البيع والحد الأدنى.
        </p>
        <div className="flex gap-2">
          {canWrite("cost") && (
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              إضافة أسعار تكلفة
            </Button>
          )}
        </div>
      </div>
      {rates.error ? (
        <ErrorBox error={rates.error} />
      ) : !rates.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <DataTable
          rows={rows}
          empty={
            <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
              لا توجد أسعار تكلفة لهذا الفندق بعد.
            </p>
          }
          columns={[
            {
              key: "scope",
              header: "نشتري من",
              cell: (r) =>
                r.supplier_party_id === current.supplier_party_id
                  ? "الفندق نفسه"
                  : `عن طريق: ${scopeText(r)}`,
            },
            {
              key: "period",
              header: "الفترة",
              cell: (r) => (
                <span className="whitespace-nowrap">
                  {dateAr(r.valid_from)} ← {dateAr(r.valid_to)}
                </span>
              ),
            },
            {
              key: "meal",
              header: "الوجبات",
              cell: (r) =>
                MEAL_PLANS[
                  (r.meal_plan in MEAL_PLANS ? r.meal_plan : "") as keyof typeof MEAL_PLANS
                ],
            },
            {
              key: "rooms",
              header: "تكلفة الليلة (وسط / ويك إند)",
              cell: (r) => (
                <ul className="space-y-0.5 text-xs tabular-nums">
                  {[...r.rooms]
                    .sort((a, b) => codeOf(a.room_type_id).localeCompare(codeOf(b.room_type_id)))
                    .map((x) => (
                      <li key={x.id} className="whitespace-nowrap">
                        <span dir="ltr" className="font-medium">
                          {codeOf(x.room_type_id)}
                        </span>{" "}
                        {formatMoney(x.weekday_price, r.currency)}
                        {x.weekend_price !== null && x.weekend_price !== x.weekday_price && (
                          <> / {formatMoney(x.weekend_price, r.currency)}</>
                        )}
                      </li>
                    ))}
                  {r.child_price !== null && (
                    <li className="whitespace-nowrap text-muted-foreground">
                      طفل {formatMoney(r.child_price, r.currency)}
                      {r.child_weekend_price !== null &&
                        r.child_weekend_price !== r.child_price && (
                          <> / {formatMoney(r.child_weekend_price, r.currency)}</>
                        )}
                    </li>
                  )}
                  {parseBands(r.child_bands).map((b, i) => (
                    <li key={`b${i}`} className="whitespace-nowrap text-muted-foreground">
                      {bandText(b, (n) => formatMoney(n, r.currency))}
                    </li>
                  ))}
                  {r.rooms.length === 0 && <li className="text-bad">بدون أسعار غرف</li>}
                </ul>
              ),
            },
            {
              key: "dates",
              header: "أيام خاصة",
              cell: (r) => {
                const n = r.dates[0]?.count ?? 0;
                return (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={() => setDates(r)}
                  >
                    {n ? `${n} يوم` : "إضافة"}
                  </Button>
                );
              },
            },
            {
              key: "status",
              header: "الحالة",
              cell: (r) => (
                <span className="flex flex-col gap-1">
                  <Badge
                    status={r.status}
                    label={
                      RATE_STATUS[
                        r.status === "draft"
                          ? "draft"
                          : r.status === "archived"
                            ? "archived"
                            : "active"
                      ]
                    }
                  />
                  {r.source === "pricing_request" && (
                    <span className="text-xs text-muted-foreground">من طلب تسعير</span>
                  )}
                </span>
              ),
            },
            {
              key: "actions",
              header: "",
              cell: (r) =>
                canWrite("cost") && (
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="تعديل"
                      title="تعديل"
                      onClick={() => setEditing({ row: r })}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="نسخ لفترة جديدة"
                      title="نسخ لفترة جديدة"
                      onClick={() => setEditing({ row: r, copy: true })}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                ),
            },
          ]}
        />
      )}
      {editing && (
        <StayRateDialog
          hotel={current}
          row={editing.row}
          copy={editing.copy === true}
          onClose={() => setEditing(null)}
        />
      )}
      {dates && <DatePricesDialog hotel={current} season={dates} onClose={() => setDates(null)} />}
    </div>
  );
}

type Period = {
  key: number;
  from: string;
  to: string;
  rooms: GridValue;
  child: ChildValue;
  bands: BandRow[];
};

const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const nextDay = (d: string) => (d ? addDays(d, 1) : "");

/** Cost prices from the hotel. Adding: several periods at once (each with its own prices).
 *  Editing: one period. */
function StayRateDialog({
  hotel,
  row,
  copy,
  onClose,
}: {
  hotel: AccommodationListRow;
  row: RateRow | undefined;
  copy: boolean;
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const suppliers = useQuery({
    ...suppliersQuery(["hotel", "agency"]),
    enabled: allows("supplier_costs.view"),
  });
  const currencies = useQuery(currenciesQuery);
  const rooms = useHotelRooms(hotel, row?.rooms);
  const policy = useQuery(childPolicyQuery(hotel.id));
  const hasPolicy = Boolean(policy.data?.policy);
  const editing = Boolean(row) && !copy;
  const [supplier, setSupplier] = useState(
    row
      ? row.supplier_party_id && row.supplier_party_id !== hotel.supplier_party_id
        ? row.supplier_party_id
        : HOTEL_ITSELF
      : // a new season starts from how the hotel is bought: its intermediary, else the hotel itself
        (hotel.intermediary_party_id ?? HOTEL_ITSELF),
  );
  const [meal, setMeal] = useState(row?.meal_plan ?? "");
  const [currency, setCurrency] = useState(row?.currency ?? hotel.default_currency ?? "EGP");
  const [status, setStatus] = useState(copy ? "active" : (row?.status ?? "active"));
  const [notes, setNotes] = useState(row?.notes ?? "");
  const [periods, setPeriods] = useState<Period[]>(() => [
    {
      key: 1,
      from: copy ? nextDay(row?.valid_to ?? "") : (row?.valid_from ?? ""),
      to: copy ? "" : (row?.valid_to ?? ""),
      rooms: {},
      child: { weekday: str(row?.child_price), weekend: str(row?.child_weekend_price) },
      bands: bandsToRows(parseBands(row?.child_bands)),
    },
  ]);
  // room codes are known only after room types load
  const [seeded, setSeeded] = useState(false);
  if (!seeded && rooms.length && row) {
    const grid: GridValue = {};
    for (const x of row.rooms) {
      const code = rooms.find((t) => t.id === x.room_type_id)?.code;
      if (code)
        grid[code] = {
          weekday: str(x.weekday_price),
          weekend: x.weekend_price === x.weekday_price ? "" : str(x.weekend_price),
        };
    }
    setPeriods((ps) => ps.map((p, i) => (i === 0 ? { ...p, rooms: grid } : p)));
    setSeeded(true);
  }
  const setPeriod = (key: number, patch: Partial<Period>) =>
    setPeriods((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const addPeriod = () =>
    setPeriods((ps) => {
      const last = ps[ps.length - 1];
      return [
        ...ps,
        {
          key: Math.max(...ps.map((p) => p.key)) + 1,
          from: nextDay(last?.to ?? ""),
          to: "",
          rooms: structuredClone(last?.rooms ?? {}),
          child: { ...(last?.child ?? { weekday: "", weekend: "" }) },
          bands: (last?.bands ?? []).map(({ key: _k, ...b }) => newBandRow(b)),
        },
      ];
    });
  const [error, setError] = useState("");
  const [savedCount, setSavedCount] = useState(0);
  const save = useMutation({
    mutationFn: async () => {
      if (!supplier) throw new Error("اختر من نشتري منه");
      // validate everything before writing anything
      const prepared = periods.map((p, i) => {
        const label = periods.length > 1 ? `الفترة ${i + 1}: ` : "";
        if (!p.from || !p.to || p.to < p.from)
          throw new Error(`${label}حدد فترة صحيحة (آخر ليلة بعد أول ليلة)`);
        let roomRows;
        let child;
        let bands;
        try {
          roomRows = gridToRooms(rooms, p.rooms);
          child = childToPrices(p.child);
          bands = rowsToBands(p.bands, false);
        } catch (e) {
          throw new Error(label + (e instanceof Error ? e.message : ""));
        }
        if (!roomRows.length) throw new Error(`${label}أدخل سعر نوع غرفة واحد على الأقل`);
        return { p, roomRows, child, bands };
      });
      const sorted = [...prepared].sort((a, b) => a.p.from.localeCompare(b.p.from));
      for (let i = 1; i < sorted.length; i++)
        if (sorted[i]!.p.from <= sorted[i - 1]!.p.to)
          throw new Error("الفترات متداخلة؛ كل فترة يجب أن تبدأ بعد نهاية السابقة");
      const supplierId = await resolveSupplier(supplier, hotel.id);
      let done = 0;
      for (const x of prepared.slice(savedCount)) {
        await saveStayRate(
          {
            kind: "cost",
            accommodation_id: hotel.id,
            supplier_party_id: supplierId,
            customer_party_id: null,
            category_id: null,
            currency,
            valid_from: x.p.from,
            valid_to: x.p.to,
            meal_plan: meal,
            child_price: x.child.weekday,
            child_weekend_price: x.child.weekend,
            child_bands: bandsJson(x.bands),
            status,
            notes: notes.trim(),
          },
          x.roomRows,
          editing ? row?.id : undefined,
        );
        done++;
        setSavedCount((c) => c + 1);
      }
      return done;
    },
    onSuccess: (n) => {
      toast.success(n > 1 ? `تم حفظ ${n} فترات` : "تم حفظ سعر التكلفة");
      void qc.invalidateQueries({ queryKey: opsKeys.rates(hotel.id) });
      void qc.invalidateQueries({ queryKey: opsKeys.calendar(hotel.id) });
      void qc.invalidateQueries({ queryKey: ["md", "accommodations"] });
      onClose();
    },
    onError: (e) => {
      const msg = e instanceof Error ? e.message : "تعذر الحفظ";
      setError(
        savedCount > 0
          ? `تم حفظ أول ${savedCount} فترة. ${msg} — صحّح وحفظ مرة أخرى لاستكمال الباقي.`
          : msg,
      );
      void qc.invalidateQueries({ queryKey: opsKeys.rates(hotel.id) });
    },
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={editing ? "تعديل سعر التكلفة" : copy ? "نسخ التكلفة لفترة جديدة" : "إضافة أسعار تكلفة"}
      description={hotel.name}
      submitLabel={periods.length > 1 ? `حفظ ${periods.length} فترات` : "حفظ"}
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="نشتري من"
          value={supplier}
          disabled={editing}
          onChange={(e) => setSupplier(e.target.value)}
          hint={
            hotel.intermediary_party_id
              ? "الفندق ده متسجل «عن طريق وسيط» — الافتراضي الشركة الوسيط."
              : "الفندق ده متسجل «مباشر» — الافتراضي الفندق نفسه."
          }
        >
          <option value={HOTEL_ITSELF}>مباشر: الفندق نفسه — {hotel.name}</option>
          {(suppliers.data ?? [])
            .filter((s) => s.id !== hotel.supplier_party_id)
            .map((s) => (
              <option key={s.id} value={s.id}>
                عن طريق: {s.name} ({s.code})
              </option>
            ))}
        </SelectField>
        <SelectField label="الوجبات" value={meal} onChange={(e) => setMeal(e.target.value)}>
          {Object.entries(MEAL_PLANS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={currency}
          disabled={editing}
          onChange={(e) => setCurrency(e.target.value)}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active || c.code === currency)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
      </div>
      {rooms.length === 0 ? (
        <p className="rounded-md border border-dashed p-3 text-sm text-bad">
          لم تُربط أنواع غرف بهذا الفندق. أضفها أولًا من «أنواع الغرف» في نفس الصفحة.
        </p>
      ) : (
        periods.map((p, i) => (
          <section
            key={p.key}
            className={`space-y-3 rounded-md border p-3 ${i < savedCount ? "opacity-60" : ""}`}
          >
            <div className="flex flex-wrap items-end gap-3">
              {periods.length > 1 && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                  الفترة {i + 1}
                  {i < savedCount ? " — محفوظة" : ""}
                </span>
              )}
              <TextField
                label="من ليلة"
                type="date"
                dir="ltr"
                value={p.from}
                onChange={(e) => setPeriod(p.key, { from: e.target.value })}
                required
              />
              <TextField
                label="حتى ليلة"
                type="date"
                dir="ltr"
                min={p.from || undefined}
                value={p.to}
                onChange={(e) => setPeriod(p.key, { to: e.target.value })}
                required
                hint="آخر ليلة مشمولة"
              />
              {periods.length > 1 && i >= savedCount && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-bad"
                  onClick={() => setPeriods((ps) => ps.filter((x) => x.key !== p.key))}
                >
                  <Trash2 className="size-4" />
                  حذف الفترة
                </Button>
              )}
            </div>
            <RoomPriceGrid
              rooms={rooms}
              value={p.rooms}
              onChange={(v) => setPeriod(p.key, { rooms: v })}
              child={p.child}
              onChildChange={(v) => setPeriod(p.key, { child: v })}
              currency={currency}
            />
            {hasPolicy ? (
              <p className="rounded-md bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-200">
                أسعار الأطفال بتتحسب من «سياسة الأطفال» بتاعة الفندق (تحت) — مش من الموسم.
              </p>
            ) : (
              <ChildBandsEditor
                rows={p.bands}
                onChange={(v) => setPeriod(p.key, { bands: v })}
                currency={currency}
              />
            )}
          </section>
        ))
      )}
      {!editing && rooms.length > 0 && (
        <Button type="button" variant="outline" onClick={addPeriod}>
          <Plus className="size-4" />
          إضافة فترة أخرى بسعر مختلف
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        الويك إند في هذا الفندق: {weekendText(hotel.weekend_days)}. الفترة الجديدة تبدأ تلقائيًا بعد
        نهاية السابقة وبنفس أسعارها لتعدّل عليها. لأيام بعينها (عيد، رأس سنة) استخدم «أيام خاصة» بعد
        الحفظ.
      </p>
      {editing && (
        <SelectField
          label="الحالة"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          hint="الأرشفة توقف استخدام السعر في الحجوزات الجديدة فقط."
        >
          {Object.entries(RATE_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
      )}
      <TextAreaField
        label="ملاحظات"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={1000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

export function DatePricesDialog({
  hotel,
  season,
  onClose,
}: {
  hotel: AccommodationListRow;
  season: ScopeLike &
    Pick<RateRow, "id" | "kind" | "currency" | "valid_from" | "valid_to" | "rooms">;
  onClose: () => void;
}) {
  const canEdit = useCanWriteRate()(season.kind);
  const sell = season.kind === "sell";
  const qc = useQueryClient();
  const rooms = useHotelRooms(hotel, season.rooms).filter((r) =>
    season.rooms.some((x) => x.room_type_id === r.id),
  );
  const list = useQuery(rateDatesQuery(season.id));
  const [f, setF] = useState({
    roomType: "",
    from: season.valid_from,
    to: season.valid_from,
    weekdays: [] as number[],
    price: "",
    min: "",
    note: "",
  });
  const [error, setError] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: opsKeys.rateDates(season.id) });
    void qc.invalidateQueries({ queryKey: opsKeys.rates(hotel.id) });
    void qc.invalidateQueries({ queryKey: opsKeys.calendar(hotel.id) });
  };
  const add = useMutation({
    mutationFn: async () => {
      const targets = f.roomType ? rooms.filter((r) => r.id === f.roomType) : rooms;
      if (!targets.length) throw new Error("لا توجد أنواع غرف في هذه الفترة");
      if (!f.from || !f.to || f.to < f.from) throw new Error("حدد الأيام");
      if (f.from < season.valid_from || f.to > season.valid_to)
        throw new Error("الأيام يجب أن تكون داخل فترة السعر");
      if (!(Number(f.price) > 0)) throw new Error("أدخل السعر");
      const min = sell && f.min.trim() !== "" ? Number(f.min) : null;
      if (min !== null && !(min > 0 && min <= Number(f.price)))
        throw new Error("الحد الأدنى يجب أن يكون أكبر من صفر وأقل من أو يساوي سعر البيع");
      let n = 0;
      for (const t of targets)
        n = await saveRateDates({
          rate: season.id,
          roomType: t.id,
          from: f.from,
          to: f.to,
          weekdays: f.weekdays.length ? f.weekdays : null,
          price: Number(f.price),
          ...(sell ? { minPrice: min } : {}),
          note: f.note.trim(),
        });
      return n;
    },
    onSuccess: (n) => {
      toast.success(`تم حفظ سعر ${n} يوم`);
      setF((s) => ({ ...s, price: "", min: "", note: "" }));
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const remove = useMutation({
    mutationFn: removeRateDate,
    onSuccess: refresh,
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الحذف"),
  });
  const codeOf = (id: string) => rooms.find((r) => r.id === id)?.code ?? "?";
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !add.isPending) onClose();
      }}
      title="أسعار أيام خاصة"
      description={`${hotel.name} — ${scopeText(season)} — ${dateAr(season.valid_from)} ← ${dateAr(season.valid_to)}`}
      submitLabel={canEdit ? "إضافة السعر" : "إغلاق"}
      busy={add.isPending}
      onSubmit={() => {
        if (!canEdit) return onClose();
        setError("");
        add.mutate();
      }}
    >
      <p className="text-sm text-muted-foreground">
        سعر اليوم الخاص يغلب سعر وسط الأسبوع والويك إند في هذا اليوم فقط (مثل ليلة رأس السنة أو
        العيد).
      </p>
      {canEdit && (
        <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-3">
          <SelectField
            label="نوع الغرفة"
            value={f.roomType}
            onChange={(e) => setF({ ...f, roomType: e.target.value })}
          >
            <option value="">كل الأنواع بنفس السعر</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} — {r.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label="من ليلة"
            type="date"
            dir="ltr"
            min={season.valid_from}
            max={season.valid_to}
            value={f.from}
            onChange={(e) =>
              setF({
                ...f,
                from: e.target.value,
                to: f.to < e.target.value ? e.target.value : f.to,
              })
            }
          />
          <TextField
            label="حتى ليلة"
            type="date"
            dir="ltr"
            min={season.valid_from}
            max={season.valid_to}
            value={f.to}
            onChange={(e) => setF({ ...f, to: e.target.value })}
          />
          <div className="sm:col-span-3">
            <WeekdayPicker
              label="أيام معينة فقط (اختياري)"
              value={f.weekdays}
              onChange={(v) => setF({ ...f, weekdays: v })}
              hint="مثلًا كل جمعة في الفترة. بدون اختيار = كل الأيام."
            />
          </div>
          <NumberField
            label={`${sell ? "سعر البيع" : "التكلفة"} لليلة (${season.currency})`}
            value={f.price}
            onChange={(v) => setF({ ...f, price: v })}
          />
          {sell && (
            <NumberField
              label="الحد الأدنى للبيع (اختياري)"
              value={f.min}
              onChange={(v) => setF({ ...f, min: v })}
              hint="فارغ = لا يُباع أقل من سعر البيع"
            />
          )}
          <TextField
            className={sell ? "" : "sm:col-span-2"}
            label="ملاحظة"
            value={f.note}
            maxLength={200}
            onChange={(e) => setF({ ...f, note: e.target.value })}
            placeholder="مثال: ليلة رأس السنة"
          />
        </div>
      )}
      <FormError message={error} />
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : list.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">لا توجد أيام خاصة في هذه الفترة.</p>
      ) : (
        <div className="max-h-72 overflow-y-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">اليوم</th>
                <th className="px-3 py-2 text-start font-medium">الغرفة</th>
                <th className="px-3 py-2 text-start font-medium">السعر</th>
                {sell && <th className="px-3 py-2 text-start font-medium">الحد الأدنى</th>}
                <th className="px-3 py-2 text-start font-medium">ملاحظة</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.map((d) => (
                <tr key={d.id} className="border-t">
                  <td className="whitespace-nowrap px-3 py-1.5">
                    {dateAr(d.rate_date)}{" "}
                    <span className="text-xs text-muted-foreground">
                      {WEEKDAYS.find((w) => w.iso === isoWeekday(d.rate_date))?.label}
                    </span>
                  </td>
                  <td className="px-3 py-1.5" dir="ltr">
                    {codeOf(d.room_type_id)}
                  </td>
                  <td className="px-3 py-1.5 tabular-nums">
                    {formatMoney(d.price, season.currency)}
                  </td>
                  {sell && (
                    <td className="px-3 py-1.5 tabular-nums text-muted-foreground">
                      {d.min_price === null ? "= البيع" : formatMoney(d.min_price, season.currency)}
                    </td>
                  )}
                  <td className="px-3 py-1.5 text-muted-foreground">{d.note || "—"}</td>
                  <td className="px-1">
                    {canEdit && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="حذف"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(d.id)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </FormDialog>
  );
}
