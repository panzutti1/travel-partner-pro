import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BedDouble, CalendarDays, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  ErrorBox,
  Loading,
  NativeSelect,
  PageHeader,
  SelectField,
  TextField,
} from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  accommodationKeys,
  accommodationRoomTypesQuery,
  accommodationsQuery,
  currenciesQuery,
  governoratesQuery,
  hotelSuppliersQuery,
  roomTypesQuery,
  saveAccommodation,
  saveAccommodationRoomType,
  type AccommodationListRow,
} from "@/features/master-data/api";
import {
  CONTRACT_MODES,
  RECORD_STATUS,
  isKey,
  label,
  nameKey,
  type ContractMode,
  type RecordStatus,
} from "@/features/master-data/model";
import {
  accommodationSchema,
  firstIssue,
  numberOrNull,
  roomTypeLinkSchema,
} from "@/features/master-data/validation";
import {
  ActiveBadge,
  CheckField,
  FormError,
  RecordStatusBadge,
  TextAreaField,
} from "@/features/master-data/components";
import { DestinationOptions, WeekdayPicker } from "@/features/operations/hotel-components";
import { weekendText } from "@/features/operations/model";

export const Route = createFileRoute("/_authenticated/accommodations")({
  head: () => ({
    meta: [
      { title: "الفنادق — Valley X" },
      { name: "description", content: "دليل الفنادق وأنواع الغرف وحالة التعاقد." },
      { property: "og:title", content: "الفنادق — Valley X" },
      { property: "og:description", content: "دليل الفنادق وأنواع الغرف وحالة التعاقد." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Accommodations,
});

function Accommodations() {
  const { allows } = useAuth();
  const canManage = allows("hotels.manage");
  const list = useQuery(accommodationsQuery);
  const governorates = useQuery(governoratesQuery);
  const [mode, setMode] = useState("");
  const [governorate, setGovernorate] = useState("");
  const [destination, setDestination] = useState("");
  const [status, setStatus] = useState("active");
  const [editing, setEditing] = useState<{ row?: AccommodationListRow } | null>(null);
  const [rooms, setRooms] = useState<AccommodationListRow | null>(null);
  const rows = useMemo(
    () =>
      (list.data ?? []).filter(
        (h) =>
          (!mode || h.contract_mode === mode) &&
          (!governorate || h.destination?.governorate_id === governorate) &&
          (!destination || h.destination_id === destination) &&
          (status === "all" || h.status === status),
      ),
    [list.data, mode, governorate, destination, status],
  );
  return (
    <>
      <PageHeader
        title="الفنادق"
        description="دليل الفنادق المتعاقد عليها والتي تُسعّر بالطلب. الأسعار تُضاف في مرحلة التسعير."
        actions={
          canManage && (
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              إضافة فندق
            </Button>
          )
        }
      />
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <DataTable
          rows={rows}
          search={(h) => `${h.code} ${h.name} ${nameKey(h.name)} ${h.destination?.name ?? ""}`}
          toolbar={
            <>
              <NativeSelect
                aria-label="التعاقد"
                className="w-auto"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="">كل الفنادق</option>
                {Object.entries(CONTRACT_MODES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="المحافظة"
                className="w-auto"
                value={governorate}
                onChange={(e) => {
                  setGovernorate(e.target.value);
                  setDestination("");
                }}
              >
                <option value="">كل المحافظات</option>
                {governorates.data?.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="المدينة"
                className="w-auto"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
              >
                <option value="">كل المدن</option>
                <DestinationOptions selected={destination} />
              </NativeSelect>
              <NativeSelect
                aria-label="الحالة"
                className="w-auto"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="all">كل الحالات</option>
                {Object.entries(RECORD_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
            </>
          }
          empty={
            <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
              {list.data.length ? "لا توجد فنادق مطابقة." : "لم تتم إضافة فنادق بعد."}
            </p>
          }
          columns={[
            {
              key: "code",
              header: "الكود",
              cell: (h) => <span dir="ltr">{h.code}</span>,
              sortValue: (h) => h.code,
            },
            {
              key: "name",
              header: "الفندق",
              cell: (h) => (
                <div>
                  {h.name}
                  {h.stars ? (
                    <span className="ms-1 text-xs text-muted-foreground">
                      {"★".repeat(h.stars)}
                    </span>
                  ) : null}
                </div>
              ),
              sortValue: (h) => h.name,
            },
            {
              key: "destination",
              header: "المدينة",
              cell: (h) => h.destination?.name ?? "—",
              sortValue: (h) => h.destination?.name ?? "",
            },
            { key: "mode", header: "التعاقد", cell: (h) => label(CONTRACT_MODES, h.contract_mode) },
            {
              key: "supplier",
              header: "حساب المورد",
              cell: (h) =>
                h.supplier ? (
                  <span>
                    <span dir="ltr">{h.supplier.code}</span> {h.supplier.name}
                  </span>
                ) : h.supplier_party_id ? (
                  "مقيد"
                ) : (
                  "—"
                ),
            },
            {
              key: "rooms",
              header: "الغرف",
              cell: (h) =>
                h.room_types
                  .filter((r) => r.is_active)
                  .map((r) => r.room_type?.code)
                  .filter(Boolean)
                  .join(" · ") || "—",
            },
            {
              key: "weekend",
              header: "الويك إند",
              cell: (h) => <span className="text-xs">{weekendText(h.weekend_days)}</span>,
            },
            {
              key: "status",
              header: "الحالة",
              cell: (h) => <RecordStatusBadge status={h.status} />,
            },
            {
              key: "actions",
              header: "",
              cell: (h) => (
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" asChild title="تقويم الأسعار والغرف">
                    <Link
                      to="/hotel-calendar"
                      search={{ hotel: h.id }}
                      aria-label={`تقويم الأسعار: ${h.name}`}
                    >
                      <CalendarDays className="size-4" />
                    </Link>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="أنواع الغرف"
                    aria-label={`أنواع الغرف: ${h.name}`}
                    onClick={() => setRooms(h)}
                  >
                    <BedDouble className="size-4" />
                  </Button>
                  {canManage && (
                    <Button
                      variant="ghost"
                      size="icon"
                      title="تعديل"
                      aria-label={`تعديل: ${h.name}`}
                      onClick={() => setEditing({ row: h })}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}
      {editing && <AccommodationDialog row={editing.row} onClose={() => setEditing(null)} />}
      {rooms && (
        <RoomTypesDialog hotel={rooms} canManage={canManage} onClose={() => setRooms(null)} />
      )}
    </>
  );
}

type HotelForm = {
  name: string;
  destination_id: string;
  address: string;
  stars: string;
  phone: string;
  email: string;
  contract_mode: ContractMode;
  supplier_party_id: string;
  default_currency: string;
  rules: string;
  notes: string;
  status: RecordStatus;
  weekend_days: number[];
};

function AccommodationDialog({
  row,
  onClose,
}: {
  row: AccommodationListRow | undefined;
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const currencies = useQuery(currenciesQuery);
  const suppliers = useQuery({ ...hotelSuppliersQuery, enabled: allows("suppliers.view") });
  const [f, setF] = useState<HotelForm>({
    name: row?.name ?? "",
    destination_id: row?.destination_id ?? "",
    address: row?.address ?? "",
    stars: row?.stars ? String(row.stars) : "",
    phone: row?.phone ?? "",
    email: row?.email ?? "",
    contract_mode:
      row && isKey(CONTRACT_MODES, row.contract_mode) ? row.contract_mode : "on_request",
    supplier_party_id: row?.supplier_party_id ?? "",
    default_currency: row?.default_currency ?? "EGP",
    rules: row?.rules ?? "",
    notes: row?.notes ?? "",
    status: row && isKey(RECORD_STATUS, row.status) ? row.status : "active",
    weekend_days: row?.weekend_days ?? [4, 5],
  });
  const [error, setError] = useState("");
  const set = <K extends keyof HotelForm>(k: K, v: HotelForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const save = useMutation({
    mutationFn: async () => {
      const parsed = accommodationSchema.safeParse({
        ...f,
        destination_id: f.destination_id || null,
        supplier_party_id: f.supplier_party_id || null,
        stars: numberOrNull(f.stars),
      });
      if (!parsed.success) throw new Error(firstIssue(parsed.error));
      await saveAccommodation(parsed.data, row?.id);
    },
    onSuccess: () => {
      toast.success(row ? "تم حفظ التعديلات" : "تمت إضافة الفندق");
      void qc.invalidateQueries({ queryKey: accommodationKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const supplierOptions = suppliers.data ?? [];
  const supplierHidden = !allows("suppliers.view");
  const currentSupplier = row?.supplier_party_id ?? null;
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={row ? `تعديل ${row.code}` : "إضافة فندق"}
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <TextField
        label="اسم الفندق"
        value={f.name}
        onChange={(e) => set("name", e.target.value)}
        required
        maxLength={200}
        autoFocus
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="المدينة / الوجهة"
          value={f.destination_id}
          onChange={(e) => set("destination_id", e.target.value)}
        >
          <option value="">غير محددة</option>
          <DestinationOptions selected={f.destination_id} />
        </SelectField>
        <SelectField
          label="التصنيف (نجوم)"
          value={f.stars}
          onChange={(e) => set("stars", e.target.value)}
        >
          <option value="">غير محدد</option>
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <option key={n} value={String(n)}>
              {n}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="التعاقد"
          value={f.contract_mode}
          onChange={(e) => {
            if (isKey(CONTRACT_MODES, e.target.value)) set("contract_mode", e.target.value);
          }}
          hint="بالطلب: المبيعات ترسل طلب تسعير لفريق التعاقدات."
        >
          {Object.entries(CONTRACT_MODES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="عملة التعامل"
          value={f.default_currency}
          onChange={(e) => set("default_currency", e.target.value)}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active || c.code === f.default_currency)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name_ar}
              </option>
            ))}
        </SelectField>
        {supplierHidden ? (
          <p className="text-sm text-muted-foreground sm:col-span-2">
            ربط الفندق بحساب مورد يتطلب صلاحية عرض الموردين.
          </p>
        ) : (
          <SelectField
            className="sm:col-span-2"
            label="حساب الفندق كمورد"
            value={f.supplier_party_id}
            onChange={(e) => set("supplier_party_id", e.target.value)}
            hint="اختياري. الشراء عبر وكالة يُحدد لاحقًا في بند الحجز. أضف المورد أولًا من شاشة العملاء والموردين."
          >
            <option value="">بدون ربط</option>
            {currentSupplier && !supplierOptions.some((s) => s.id === currentSupplier) && (
              <option value={currentSupplier}>
                {row?.supplier ? `${row.supplier.code} ${row.supplier.name}` : "المورد الحالي"}
              </option>
            )}
            {supplierOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          label="الهاتف"
          type="tel"
          dir="ltr"
          value={f.phone}
          onChange={(e) => set("phone", e.target.value)}
          maxLength={40}
        />
        <TextField
          label="البريد الإلكتروني"
          type="email"
          dir="ltr"
          value={f.email}
          onChange={(e) => set("email", e.target.value)}
          maxLength={200}
        />
        {row && (
          <SelectField
            label="الحالة"
            value={f.status}
            onChange={(e) => {
              if (isKey(RECORD_STATUS, e.target.value)) set("status", e.target.value);
            }}
          >
            {Object.entries(RECORD_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </SelectField>
        )}
      </div>
      <WeekdayPicker
        label="أيام الويك إند في هذا الفندق"
        value={f.weekend_days}
        onChange={(v) => set("weekend_days", v)}
        hint="ليالي هذه الأيام تأخذ سعر الويك إند. الافتراضي الخميس والجمعة."
      />
      <TextAreaField
        label="العنوان"
        value={f.address}
        onChange={(e) => set("address", e.target.value)}
        maxLength={500}
        rows={2}
      />
      <TextAreaField
        label="قواعد خاصة بالفندق"
        hint="مثال: لا توجد غرف سنجل، الأطفال حتى 6 سنوات مجانًا."
        value={f.rules}
        onChange={(e) => set("rules", e.target.value)}
        maxLength={2000}
      />
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => set("notes", e.target.value)}
        maxLength={2000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

function RoomTypesDialog({
  hotel,
  canManage,
  onClose,
}: {
  hotel: AccommodationListRow;
  canManage: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const links = useQuery(accommodationRoomTypesQuery(hotel.id));
  const types = useQuery(roomTypesQuery);
  const [form, setForm] = useState<{
    id?: string;
    room_type_id: string;
    max_adults: string;
    max_children: string;
    notes: string;
    is_active: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!form) return;
      const parsed = roomTypeLinkSchema.safeParse({
        room_type_id: form.room_type_id,
        max_adults: numberOrNull(form.max_adults),
        max_children: numberOrNull(form.max_children),
        notes: form.notes,
        is_active: form.is_active,
      });
      if (!parsed.success) throw new Error(firstIssue(parsed.error));
      await saveAccommodationRoomType(hotel.id, parsed.data, form.id);
    },
    onSuccess: () => {
      toast.success("تم الحفظ");
      setForm(null);
      void qc.invalidateQueries({ queryKey: accommodationKeys.roomTypes(hotel.id) });
      void qc.invalidateQueries({ queryKey: accommodationKeys.all });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const used = new Set((links.data ?? []).map((l) => l.room_type_id));
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={`أنواع الغرف — ${hotel.name}`}
      submitLabel={form ? "حفظ" : "إغلاق"}
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        if (form) save.mutate();
        else onClose();
      }}
    >
      {links.error ? (
        <ErrorBox error={links.error} />
      ) : !links.data ? (
        <Loading label="جارٍ التحميل" />
      ) : links.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">لم تُحدد أنواع غرف لهذا الفندق.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {links.data.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <div>
                <p className="font-medium">
                  <span dir="ltr">{l.room_type?.code}</span> — {l.room_type?.name_ar}
                </p>
                <p className="text-xs text-muted-foreground">
                  {l.max_adults ? `حتى ${l.max_adults} بالغ` : "السعة الافتراضية"}
                  {l.max_children !== null ? ` · حتى ${l.max_children} طفل` : ""}
                  {l.notes ? ` · ${l.notes}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <ActiveBadge active={l.is_active} />
                {canManage && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="تعديل"
                    onClick={() =>
                      setForm({
                        id: l.id,
                        room_type_id: l.room_type_id,
                        max_adults: l.max_adults ? String(l.max_adults) : "",
                        max_children: l.max_children === null ? "" : String(l.max_children),
                        notes: l.notes,
                        is_active: l.is_active,
                      })
                    }
                  >
                    <Pencil className="size-4" />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canManage && !form && (
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setForm({
              room_type_id: "",
              max_adults: "",
              max_children: "",
              notes: "",
              is_active: true,
            })
          }
        >
          <Plus className="size-4" />
          إضافة نوع غرفة
        </Button>
      )}
      {form && (
        <div className="space-y-4 rounded-md border p-3">
          <SelectField
            label="نوع الغرفة"
            value={form.room_type_id}
            disabled={Boolean(form.id)}
            onChange={(e) => setForm({ ...form, room_type_id: e.target.value })}
          >
            <option value="">اختر</option>
            {(types.data ?? [])
              .filter((t) => t.id === form.room_type_id || (t.is_active && !used.has(t.id)))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} — {t.name_ar}
                </option>
              ))}
          </SelectField>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="أقصى عدد بالغين"
              type="number"
              min={1}
              max={20}
              dir="ltr"
              value={form.max_adults}
              onChange={(e) => setForm({ ...form, max_adults: e.target.value })}
              hint="فارغ = السعة الافتراضية للنوع"
            />
            <TextField
              label="أقصى عدد أطفال"
              type="number"
              min={0}
              max={20}
              dir="ltr"
              value={form.max_children}
              onChange={(e) => setForm({ ...form, max_children: e.target.value })}
            />
          </div>
          <TextField
            label="ملاحظات"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            maxLength={500}
          />
          {form.id && (
            <CheckField
              label="متاح"
              checked={form.is_active}
              onChange={(v) => setForm({ ...form, is_active: v })}
            />
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setForm(null);
              setError("");
            }}
          >
            إلغاء الإضافة
          </Button>
        </div>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}
