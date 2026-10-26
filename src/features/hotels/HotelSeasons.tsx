// Hotel prices tab: seasons (room prices per night, weekday/weekend), special days.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  ErrorBox,
  Loading,
  NativeSelect,
  SelectField,
  TextField,
} from "@/components/app/ui";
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
  type SeasonRow,
  type StayRateRoom,
} from "@/features/operations/api";
import {
  MEAL_PLANS,
  RATE_KIND,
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

type RateRow = SeasonRow;

/** Active room types of a hotel, in display order (plus any extra codes a season already has). */
function useHotelRooms(hotel: AccommodationListRow | undefined, extra: StayRateRoom[] = []) {
  const all = useQuery(roomTypesQuery);
  return useMemo(() => {
    const ids = new Set<string>();
    for (const r of hotel?.room_types ?? []) if (r.is_active) ids.add(r.room_type_id);
    for (const r of extra) ids.add(r.room_type_id);
    return (all.data ?? [])
      .filter((t) => ids.has(t.id))
      .map((t) => ({ id: t.id, code: t.code, name: t.name_ar, sort: t.sort_order }))
      .sort((a, b) => a.sort - b.sort);
  }, [hotel, extra, all.data]);
}

function scopeText(r: RateRow) {
  return r.kind === "cost"
    ? (r.supplier?.name ?? "—")
    : r.customer
      ? `خاص: ${r.customer.name}`
      : r.category
        ? `فئة: ${r.category.name}`
        : "عام";
}

/** All price periods of one hotel, with add / edit / copy and special days. */
export function HotelSeasons({ hotel: current }: { hotel: AccommodationListRow }) {
  const { allows } = useAuth();
  const roomTypes = useQuery(roomTypesQuery);
  const rates = useQuery(stayRatesQuery(current.id));
  const [editing, setEditing] = useState<{ row?: RateRow; copy?: boolean } | null>(null);
  const [dates, setDates] = useState<RateRow | null>(null);
  const [kind, setKind] = useState("");
  const codeOf = (id: string) => roomTypes.data?.find((t) => t.id === id)?.code ?? "?";
  const rows = (rates.data ?? []).filter((r) => !kind || r.kind === kind);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          كل فترة لها سعر لكل نوع غرفة في الليلة (وسط الأسبوع والويك إند) وسعر الطفل. الويك إند في
          هذا الفندق: {weekendText(current.weekend_days)}. سعر اليوم الخاص يغلب الويك إند، والويك
          إند يغلب وسط الأسبوع.
        </p>
        <div className="flex gap-2">
          {allows("supplier_costs.view") && (
            <NativeSelect
              aria-label="النوع"
              className="w-auto"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="">بيع وتكلفة</option>
              <option value="sell">بيع</option>
              <option value="cost">تكلفة</option>
            </NativeSelect>
          )}
          {allows("rates.manage") && (
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              إضافة فترة أسعار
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
              لا توجد أسعار لهذا الفندق.
            </p>
          }
          columns={[
            {
              key: "kind",
              header: "النوع",
              cell: (r) => (
                <Badge
                  status={r.kind === "sell" ? "confirmed" : "priced"}
                  label={RATE_KIND[r.kind === "sell" ? "sell" : "cost"]}
                />
              ),
            },
            { key: "scope", header: "المورد / النطاق", cell: scopeText },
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
              header: "سعر الليلة (وسط / ويك إند)",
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
                allows("rates.manage") && (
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
    kind: row ? (row.kind === "cost" ? "cost" : "sell") : "sell",
    supplier: row?.supplier_party_id ?? hotel.supplier_party_id ?? "",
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
      if (f.kind === "cost" && !f.supplier) throw new Error("اختر المورد الذي نشتري منه");
      if (f.scope === "category" && !f.category) throw new Error("اختر الفئة");
      if (f.scope === "customer" && !f.customer) throw new Error("اختر العميل");
      const roomRows = gridToRooms(rooms, f.rooms);
      if (!roomRows.length) throw new Error("أدخل سعر نوع غرفة واحد على الأقل");
      const child = childToPrices(f.child);
      await saveStayRate(
        {
          kind: f.kind,
          accommodation_id: hotel.id,
          supplier_party_id: f.kind === "cost" ? f.supplier : null,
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
      title={editing ? "تعديل فترة أسعار" : copy ? "نسخ الأسعار لفترة جديدة" : "إضافة فترة أسعار"}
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
          label="نوع السعر"
          value={f.kind}
          disabled={editing}
          onChange={(e) => set("kind", e.target.value === "cost" ? "cost" : "sell")}
        >
          <option value="sell">سعر بيع للعميل</option>
          {canCost && <option value="cost">سعر تكلفة من المورد</option>}
        </SelectField>
        {f.kind === "cost" ? (
          <SelectField
            label="المورد"
            value={f.supplier}
            disabled={editing}
            onChange={(e) => set("supplier", e.target.value)}
            hint="الفندق نفسه أو وكالة نشتري منها (DR)"
          >
            <option value="">اختر</option>
            {(suppliers.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <SelectField
            label="ينطبق على"
            value={f.scope}
            disabled={editing}
            onChange={(e) =>
              set(
                "scope",
                e.target.value === "customer"
                  ? "customer"
                  : e.target.value === "category"
                    ? "category"
                    : "general",
              )
            }
            hint="الأولوية: سعر العميل الخاص ← سعر الفئة ← السعر العام"
          >
            <option value="general">كل العملاء (سعر عام)</option>
            <option value="category">فئة عملاء</option>
            <option value="customer">عميل محدد</option>
          </SelectField>
        )}
        {f.kind === "sell" && f.scope === "category" && (
          <SelectField
            label="الفئة"
            value={f.category}
            disabled={editing}
            onChange={(e) => set("category", e.target.value)}
          >
            <option value="">اختر</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        )}
        {f.kind === "sell" && f.scope === "customer" && (
          <CustomerPicker
            value={f.customer}
            onChange={(c) => set("customer", c)}
            disabled={editing}
          />
        )}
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

function DatePricesDialog({
  hotel,
  season,
  onClose,
}: {
  hotel: AccommodationListRow;
  season: RateRow;
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const canEdit = allows("rates.manage");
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
      let n = 0;
      for (const t of targets)
        n = await saveRateDates({
          rate: season.id,
          roomType: t.id,
          from: f.from,
          to: f.to,
          weekdays: f.weekdays.length ? f.weekdays : null,
          price: Number(f.price),
          note: f.note.trim(),
        });
      return n;
    },
    onSuccess: (n) => {
      toast.success(`تم حفظ سعر ${n} يوم`);
      setF((s) => ({ ...s, price: "", note: "" }));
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
            label={`السعر لليلة (${season.currency})`}
            value={f.price}
            onChange={(v) => setF({ ...f, price: v })}
          />
          <TextField
            className="sm:col-span-2"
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
