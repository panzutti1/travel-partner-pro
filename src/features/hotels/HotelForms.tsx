// Hotel main data form and its room types — used by the hotels list and the hotel page.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Pencil, Plus } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  HOTEL_DOC_ACCEPT,
  HOTEL_DOC_KINDS,
  REQUIRED_HOTEL_DOCS,
  accommodationKeys,
  accommodationRoomTypesQuery,
  checkHotelFile,
  createRoomType,
  currenciesQuery,
  findHotelDuplicates,
  uploadHotelDocument,
  type HotelDocKind,
  type HotelDuplicate,
  hotelSuppliersQuery,
  roomTypesQuery,
  saveAccommodation,
  saveAccommodationRoomType,
  type AccommodationListRow,
} from "@/features/master-data/api";
import { HOTEL_STATUS } from "./HotelStatusActions";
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
  useDebounced,
} from "@/features/master-data/components";
import { DestinationOptions, WeekdayPicker } from "@/features/operations/hotel-components";
import { ChannelPick, type Channel } from "./ChannelPick";

type HotelForm = {
  name: string;
  destination_id: string;
  address: string;
  stars: string;
  phone: string;
  email: string;
  contract_mode: ContractMode;
  supplier_party_id: string;
  /** «مباشر» (empty) or «وسيط»: the company we buy this hotel through */
  intermediary_party_id: string;
  default_currency: string;
  rules: string;
  notes: string;
  status: RecordStatus;
  weekend_days: number[];
  child_order: "oldest_first" | "youngest_first";
  tax_id: string;
  commercial_registration: string;
};

const MATCH_LABEL = { tax: "نفس الرقم الضريبي", cr: "نفس السجل التجاري", name: "نفس الاسم" };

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
    intermediary_party_id: row?.intermediary_party_id ?? "",
    default_currency: row?.default_currency ?? "EGP",
    rules: row?.rules ?? "",
    notes: row?.notes ?? "",
    status: row && isKey(RECORD_STATUS, row.status) ? row.status : "active",
    weekend_days: row?.weekend_days ?? [4, 5],
    child_order: row?.child_order === "youngest_first" ? "youngest_first" : "oldest_first",
    tax_id: row?.tax_id ?? "",
    commercial_registration: row?.commercial_registration ?? "",
  });
  const [channel, setChannel] = useState<Channel>(
    row?.intermediary_party_id ? "intermediary" : "direct",
  );
  const [files, setFiles] = useState<Partial<Record<HotelDocKind, File>>>({});
  const [error, setError] = useState("");
  // Live duplicate check on name / tax number / commercial registration.
  // Debounce a primitive key (a fresh object each render would never settle).
  const probeKey = useDebounced(
    JSON.stringify([f.name.trim(), f.tax_id.trim(), f.commercial_registration.trim()]),
    400,
  );
  const [dups, setDups] = useState<HotelDuplicate[]>([]);
  useEffect(() => {
    let live = true;
    const [name, tax, cr] = JSON.parse(probeKey) as [string, string, string];
    if (!name && !tax && !cr) {
      setDups([]);
      return;
    }
    findHotelDuplicates({ name, tax, cr, exclude: row?.id ?? null })
      .then((d) => live && setDups(d))
      .catch(() => live && setDups([]));
    return () => {
      live = false;
    };
  }, [probeKey, row?.id]);
  const hardDup = dups.find((d) => d.match !== "name");
  const set = <K extends keyof HotelForm>(k: K, v: HotelForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const save = useMutation({
    mutationFn: async () => {
      const parsed = accommodationSchema.safeParse({
        ...f,
        destination_id: f.destination_id || null,
        supplier_party_id: f.supplier_party_id || null,
        intermediary_party_id: channel === "intermediary" ? f.intermediary_party_id || null : null,
        stars: numberOrNull(f.stars),
      });
      if (!parsed.success) throw new Error(firstIssue(parsed.error));
      if (channel === "intermediary" && !f.intermediary_party_id)
        throw new Error("اختار الشركة الوسيط");
      if (hardDup)
        throw new Error(
          `الفندق مسجل بالفعل: ${hardDup.name} (${hardDup.code}) — ${MATCH_LABEL[hardDup.match]}`,
        );
      if (!row) {
        // papers are optional; the ones picked must still be a valid file
        for (const k of REQUIRED_HOTEL_DOCS) {
          const file = files[k];
          const bad = file ? checkHotelFile(file) : null;
          if (bad) throw new Error(bad);
        }
      }
      const id = await saveAccommodation(parsed.data, row?.id);
      if (!row) {
        const failed: string[] = [];
        for (const k of REQUIRED_HOTEL_DOCS) {
          const file = files[k];
          if (!file) continue;
          try {
            await uploadHotelDocument(id, k, file);
          } catch {
            failed.push(HOTEL_DOC_KINDS[k]);
          }
        }
        if (failed.length)
          toast.error(`تم حفظ الفندق لكن تعذر رفع: ${failed.join("، ")}. ارفعها من صفحة الفندق.`);
      }
      return id;
    },
    onSuccess: (id) => {
      toast.success(row ? "تم حفظ التعديلات" : "تمت إضافة الفندق");
      void qc.invalidateQueries({ queryKey: ["md"] });
      void qc.invalidateQueries({ queryKey: accommodationKeys.all });
      onClose();
      onSaved?.(id);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const supplierOptions = suppliers.data ?? [];
  // intermediary companies: suppliers registered as «وسيط» (agency), not the hotel's own account
  const companies = supplierOptions.filter(
    (x) => x.supplier_types?.includes("agency") && x.id !== f.supplier_party_id,
  );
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
        <TextField
          label="الرقم الضريبي"
          dir="ltr"
          value={f.tax_id}
          onChange={(e) => set("tax_id", e.target.value)}
          maxLength={40}
          hint="اختياري — لو اتكتب بيمنع تسجيل نفس الفندق مرتين"
        />
        <TextField
          label="رقم السجل التجاري"
          dir="ltr"
          value={f.commercial_registration}
          onChange={(e) => set("commercial_registration", e.target.value)}
          maxLength={40}
          hint="اختياري"
        />
      </div>
      {dups.length > 0 && (
        <div
          className={`rounded-md border p-3 text-sm ${hardDup ? "border-bad/40 bg-bad/5 text-bad" : "border-warn/40 bg-warn/10"}`}
        >
          <p className="flex items-center gap-1 font-medium">
            <AlertTriangle className="size-4" />
            {hardDup
              ? "هذا الفندق مسجل بالفعل — لا يمكن تسجيله مرة أخرى:"
              : "يوجد فندق باسم مشابه:"}
          </p>
          <ul className="mt-1 space-y-0.5">
            {dups.map((d) => (
              <li key={d.id}>
                <Link to="/hotel" search={{ id: d.id }} className="underline" onClick={onClose}>
                  {d.name} ({d.code})
                </Link>{" "}
                — {MATCH_LABEL[d.match]}
              </li>
            ))}
          </ul>
        </div>
      )}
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
            اختيار التعاقد المباشر أو عن طريق وسيط يتطلب صلاحية عرض الموردين.
          </p>
        ) : (
          <div className="space-y-3 sm:col-span-2">
            <ChannelPick value={channel} onChange={setChannel} label="بنتعاقد مع الفندق إزاي؟" />
            {channel === "intermediary" && (
              <SelectField
                label="الشركة الوسيط"
                value={f.intermediary_party_id}
                onChange={(e) => set("intermediary_party_id", e.target.value)}
                hint={
                  companies.length
                    ? "أسعار التكلفة والحساب هيبقوا على الشركة دي"
                    : "مفيش شركات وسيط مسجلة — سجّلها من «إضافة مورد» ← وسيط فنادق"
                }
              >
                <option value="">اختار الشركة…</option>
                {f.intermediary_party_id &&
                  !companies.some((c) => c.id === f.intermediary_party_id) && (
                    <option value={f.intermediary_party_id}>الشركة الحالية</option>
                  )}
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </SelectField>
            )}
          </div>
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
            {(row.status === "archived"
              ? (["active", "inactive", "archived"] as const)
              : (["active", "inactive"] as const)
            ).map((k) => (
              <option key={k} value={k}>
                {HOTEL_STATUS[k]}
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
      <SelectField
        label="سياسة الأطفال: مين «الطفل الأول» في الغرفة"
        value={f.child_order}
        onChange={(e) =>
          set(
            "child_order",
            e.target.value === "youngest_first" ? "youngest_first" : "oldest_first",
          )
        }
        hint="حسب عقد الفندق — أسعار «الطفل الأول / الثاني» في المواسم بتتطبق بالترتيب ده."
      >
        <option value="oldest_first">الطفل الأكبر سنًا هو الأول</option>
        <option value="youngest_first">الطفل الأصغر سنًا هو الأول</option>
      </SelectField>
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
      {!row && (
        <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">مستندات الفندق (اختياري)</legend>
          {REQUIRED_HOTEL_DOCS.map((k) => (
            <label key={k} className="grid items-center gap-2 text-sm sm:grid-cols-[10rem_1fr]">
              <span>{HOTEL_DOC_KINDS[k]}</span>
              <Input
                type="file"
                accept={HOTEL_DOC_ACCEPT}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  setFiles((s) => {
                    const next = { ...s };
                    if (file) next[k] = file;
                    else delete next[k];
                    return next;
                  });
                }}
              />
            </label>
          ))}
          <p className="text-xs text-muted-foreground">
            PDF أو صورة، حتى 10 ميجا للملف. ممكن ترفعها دلوقتي أو بعدين من صفحة الفندق.
          </p>
        </fieldset>
      )}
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
  const [fresh, setFresh] = useState({ code: "", name: "", occupancy: "2" });
  const NEW = "__new";
  const save = useMutation({
    mutationFn: async () => {
      if (!form) return;
      let roomTypeId = form.room_type_id;
      if (roomTypeId === NEW) {
        const code = fresh.code.trim().toUpperCase();
        if (!/^[A-Z0-9_-]{2,12}$/.test(code))
          throw new Error("كود النوع: حروف إنجليزية وأرقام (2 إلى 12)، مثل QUAD أو FAM");
        if (!fresh.name.trim()) throw new Error("اكتب اسم نوع الغرفة");
        const occ = Number(fresh.occupancy);
        if (!(Number.isInteger(occ) && occ >= 1 && occ <= 20)) throw new Error("السعة من 1 إلى 20");
        if ((types.data ?? []).some((t) => t.code === code))
          throw new Error(`النوع ${code} موجود بالفعل؛ اختره من القائمة`);
        roomTypeId = await createRoomType({
          code,
          name_ar: fresh.name.trim(),
          base_occupancy: occ,
        });
      }
      const parsed = roomTypeLinkSchema.safeParse({
        room_type_id: roomTypeId,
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
      setFresh({ code: "", name: "", occupancy: "2" });
      void qc.invalidateQueries({ queryKey: ["md", "reference", "room_types"] });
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
            {!form.id && <option value={NEW}>+ نوع جديد غير موجود في القائمة…</option>}
          </SelectField>
          {form.room_type_id === NEW && (
            <div className="grid gap-3 rounded-md bg-muted/30 p-3 sm:grid-cols-3">
              <TextField
                label="الكود"
                dir="ltr"
                value={fresh.code}
                onChange={(e) => setFresh({ ...fresh, code: e.target.value })}
                placeholder="QUAD"
                maxLength={12}
                hint="إنجليزي، يظهر في الأسعار والحجوزات"
              />
              <TextField
                label="الاسم"
                value={fresh.name}
                onChange={(e) => setFresh({ ...fresh, name: e.target.value })}
                placeholder="رباعية / فاميلي / سويت"
                maxLength={80}
              />
              <TextField
                label="السعة (أفراد)"
                type="number"
                dir="ltr"
                min={1}
                max={20}
                value={fresh.occupancy}
                onChange={(e) => setFresh({ ...fresh, occupancy: e.target.value })}
              />
            </div>
          )}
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
