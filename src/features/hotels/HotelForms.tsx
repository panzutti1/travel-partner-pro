// Hotel main data form and its room types — used by the hotels list and the hotel page.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  accommodationKeys,
  accommodationRoomTypesQuery,
  currenciesQuery,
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
  TextAreaField,
} from "@/features/master-data/components";
import { DestinationOptions, WeekdayPicker } from "@/features/operations/hotel-components";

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

/** Add or edit a hotel's main data. `onSaved` receives the hotel id (new or existing). */
export function AccommodationDialog({
  row,
  onClose,
  onSaved,
}: {
  row: AccommodationListRow | undefined;
  onClose: () => void;
  onSaved?: (id: string) => void;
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
      return saveAccommodation(parsed.data, row?.id);
    },
    onSuccess: (id) => {
      toast.success(row ? "تم حفظ التعديلات" : "تمت إضافة الفندق");
      void qc.invalidateQueries({ queryKey: accommodationKeys.all });
      onClose();
      onSaved?.(id);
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

/** Room types the hotel offers (and their capacity), editable inline. */
export function RoomTypesPanel({
  hotel,
  canManage,
}: {
  hotel: AccommodationListRow;
  canManage: boolean;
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
    <div className="space-y-3">
      {links.error ? (
        <ErrorBox error={links.error} />
      ) : !links.data ? (
        <Loading label="جارٍ التحميل" />
      ) : links.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          لم تُحدد أنواع غرف لهذا الفندق بعد. أضف الأنواع المتاحة (دبل، تربل…) قبل إدخال الأسعار.
        </p>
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
          <div className="flex gap-2">
            <Button
              type="button"
              disabled={save.isPending}
              onClick={() => {
                setError("");
                save.mutate();
              }}
            >
              حفظ
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setForm(null);
                setError("");
              }}
            >
              إلغاء
            </Button>
          </div>
        </div>
      )}
      <FormError message={error} />
    </div>
  );
}
