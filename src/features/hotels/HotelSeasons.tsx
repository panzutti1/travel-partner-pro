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
  categoriesQuery,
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
import {
  Badge,
  CustomerPicker,
  NumberField,
  type PickedCustomer,
} from "@/features/operations/components";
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
              إضافة سعر تكلفة لفترة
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

type StayForm = {
  kind: "cost" | "sell";
  supplier: string;
  scope: "general" | "category" | "customer";
  category: string;
  customer: PickedCustomer | null;
  currency: string;
  from: string;
  to: string;
  meal: string;
  rooms: GridValue;
  child: ChildValue;
  status: string;
  notes: string;
};

const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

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
  const canCost = allows("supplier_costs.view");
  const suppliers = useQuery({ ...suppliersQuery(["hotel", "agency"]), enabled: canCost });
  const categories = useQuery(categoriesQuery);
  const currencies = useQuery(currenciesQuery);
  const rooms = useHotelRooms(hotel, row?.rooms);
  const editing = Boolean(row) && !copy;
  const [f, setF] = useState<StayForm>(() => ({
    kind: "cost",
    supplier:
      row?.supplier_party_id && row.supplier_party_id !== hotel.supplier_party_id
        ? row.supplier_party_id
        : HOTEL_ITSELF,
    scope: row?.customer_party_id ? "customer" : row?.category_id ? "category" : "general",
    category: row?.category_id ?? "",
    customer:
      row?.customer && row.customer_party_id
        ? { id: row.customer_party_id, code: row.customer.code, name: row.customer.name }
        : null,
    currency: row?.currency ?? hotel.default_currency ?? "EGP",
    from: copy ? "" : (row?.valid_from ?? ""),
    to: copy ? "" : (row?.valid_to ?? ""),
    meal: row?.meal_plan ?? "",
    rooms: {},
    child: { weekday: str(row?.child_price), weekend: str(row?.child_weekend_price) },
    status: copy ? "active" : (row?.status ?? "active"),
    notes: row?.notes ?? "",
  }));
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
    setF((s) => ({ ...s, rooms: grid }));
    setSeeded(true);
  }
  const [error, setError] = useState("");
  const set = <K extends keyof StayForm>(k: K, v: StayForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const save = useMutation({
    mutationFn: async () => {
      if (!f.from || !f.to || f.to < f.from)
        throw new Error("حدد فترة صحيحة (آخر ليلة بعد أول ليلة)");
      if (f.kind === "cost" && !f.supplier) throw new Error("اختر من نشتري منه");
      if (f.scope === "category" && !f.category) throw new Error("اختر الفئة");
      if (f.scope === "customer" && !f.customer) throw new Error("اختر العميل");
      const roomRows = gridToRooms(rooms, f.rooms);
      if (!roomRows.length) throw new Error("أدخل سعر نوع غرفة واحد على الأقل");
      const child = childToPrices(f.child);
      const supplier = f.kind === "cost" ? await resolveSupplier(f.supplier, hotel.id) : null;
      await saveStayRate(
        {
          kind: f.kind,
          accommodation_id: hotel.id,
          supplier_party_id: supplier,
          customer_party_id:
            f.kind === "sell" && f.scope === "customer" ? (f.customer?.id ?? null) : null,
          category_id: f.kind === "sell" && f.scope === "category" ? f.category : null,
          currency: f.currency,
          valid_from: f.from,
          valid_to: f.to,
          meal_plan: f.meal,
          child_price: child.weekday,
          child_weekend_price: child.weekend,
          status: f.status,
          notes: f.notes.trim(),
        },
        roomRows,
        editing ? row?.id : undefined,
      );
    },
    onSuccess: () => {
      toast.success("تم حفظ الأسعار");
      void qc.invalidateQueries({ queryKey: opsKeys.rates(hotel.id) });
      void qc.invalidateQueries({ queryKey: opsKeys.calendar(hotel.id) });
      void qc.invalidateQueries({ queryKey: ["md", "accommodations"] });
      onClose();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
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
      title={
        editing ? "تعديل سعر التكلفة" : copy ? "نسخ التكلفة لفترة جديدة" : "إضافة سعر تكلفة لفترة"
      }
      description={hotel.name}
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="نشتري من"
          value={f.supplier}
          disabled={editing}
          onChange={(e) => set("supplier", e.target.value)}
          hint="الافتراضي: الفندق نفسه. اختر وكالة فقط لو بنشتري عن طريق وسيط (DR)."
        >
          <option value={HOTEL_ITSELF}>الفندق نفسه — {hotel.name}</option>
          {(suppliers.data ?? [])
            .filter((s) => s.id !== hotel.supplier_party_id)
            .map((s) => (
              <option key={s.id} value={s.id}>
                عن طريق: {s.name} ({s.code})
              </option>
            ))}
        </SelectField>
        <TextField
          label="أول ليلة"
          type="date"
          dir="ltr"
          value={f.from}
          onChange={(e) => set("from", e.target.value)}
          required
        />
        <TextField
          label="آخر ليلة"
          type="date"
          dir="ltr"
          value={f.to}
          onChange={(e) => set("to", e.target.value)}
          required
          hint="آخر ليلة مشمولة (ليس يوم المغادرة)"
        />
        <SelectField label="الوجبات" value={f.meal} onChange={(e) => set("meal", e.target.value)}>
          {Object.entries(MEAL_PLANS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={f.currency}
          disabled={editing}
          onChange={(e) => set("currency", e.target.value)}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active || c.code === f.currency)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
      </div>
      {rooms.length === 0 ? (
        <p className="rounded-md border border-dashed p-3 text-sm text-bad">
          لم تُربط أنواع غرف بهذا الفندق. أضفها أولًا من شاشة الفنادق (زر أنواع الغرف).
        </p>
      ) : (
        <RoomPriceGrid
          rooms={rooms}
          value={f.rooms}
          onChange={(v) => set("rooms", v)}
          child={f.child}
          onChildChange={(v) => set("child", v)}
          currency={f.currency}
        />
      )}
      <p className="text-xs text-muted-foreground">
        الويك إند في هذا الفندق: {weekendText(hotel.weekend_days)}. لأسعار أيام بعينها (عيد، رأس
        سنة) استخدم «أيام خاصة» بعد الحفظ.
      </p>
      {editing && (
        <SelectField
          label="الحالة"
          value={f.status}
          onChange={(e) => set("status", e.target.value)}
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
        value={f.notes}
        onChange={(e) => set("notes", e.target.value)}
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
