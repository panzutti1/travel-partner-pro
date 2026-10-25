import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  accommodationsQuery,
  categoriesQuery,
  currenciesQuery,
  roomTypesQuery,
  vehicleTypesQuery,
} from "@/features/master-data/api";
import { FormError, NoAccess, TextAreaField } from "@/features/master-data/components";
import {
  opsKeys,
  saveStayRate,
  saveTransferRate,
  stayRatesQuery,
  suppliersQuery,
  transferRatesQuery,
  type StayRate,
  type TransferRate,
} from "@/features/operations/api";
import {
  MEAL_PLANS,
  RATE_KIND,
  RATE_STATUS,
  childPrice,
  dateAr,
  formatMoney,
  parseOverrides,
  roomPrice,
  type RateRule,
} from "@/features/operations/model";
import {
  Badge,
  CustomerPicker,
  NumberField,
  type PickedCustomer,
} from "@/features/operations/components";

export const Route = createFileRoute("/_authenticated/rates")({
  head: () => ({
    meta: [
      { title: "الأسعار — Valley X" },
      { name: "description", content: "أسعار الفنادق والنقل: تكلفة وبيع حسب الفترة." },
      { property: "og:title", content: "الأسعار — Valley X" },
      { property: "og:description", content: "أسعار الفنادق والنقل: تكلفة وبيع حسب الفترة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Rates,
});

function Rates() {
  const { allows } = useAuth();
  if (!allows("rates.view") && !allows("supplier_costs.view")) return <NoAccess what="الأسعار" />;
  return (
    <>
      <PageHeader
        title="الأسعار"
        description="سعر الدبل لليلة هو الأساس، والتربل والسنجل والطفل تُحسب بالقواعد أو بسعر صريح. أي تعديل لا يغيّر الحجوزات السابقة؛ الأسعار مثبتة في كل حجز."
      />
      <Tabs defaultValue="hotels" dir="rtl">
        <TabsList className="mb-4">
          <TabsTrigger value="hotels">أسعار الفنادق</TabsTrigger>
          <TabsTrigger value="transfers">أسعار النقل</TabsTrigger>
        </TabsList>
        <TabsContent value="hotels">
          <HotelRates />
        </TabsContent>
        <TabsContent value="transfers">
          <TransferRates />
        </TabsContent>
      </Tabs>
    </>
  );
}

type RateRow = StayRate & {
  supplier: { code: string; name: string } | null;
  customer: { code: string; name: string } | null;
  category: { name: string } | null;
};

function ruleOf(r: {
  dbl_rate: number;
  tbl_person_discount: number;
  sgl_factor: number;
  child_factor: number;
  overrides: unknown;
}): RateRule {
  return {
    dbl: Number(r.dbl_rate),
    tblDiscount: Number(r.tbl_person_discount),
    sglFactor: Number(r.sgl_factor),
    childFactor: Number(r.child_factor),
    overrides: parseOverrides(r.overrides),
  };
}

function HotelRates() {
  const { allows } = useAuth();
  const hotels = useQuery(accommodationsQuery);
  const [hotel, setHotel] = useState("");
  const rates = useQuery({ ...stayRatesQuery(hotel), enabled: Boolean(hotel) });
  const [editing, setEditing] = useState<{ row?: RateRow } | null>(null);
  const activeHotels = (hotels.data ?? []).filter((h) => h.status === "active");
  const current = activeHotels.find((h) => h.id === hotel);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <SelectField
          className="min-w-64"
          label="الفندق"
          value={hotel}
          onChange={(e) => setHotel(e.target.value)}
        >
          <option value="">اختر الفندق</option>
          {activeHotels.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name} ({h.contract_mode === "contracted" ? "متعاقد" : "بالطلب"})
            </option>
          ))}
        </SelectField>
        {hotel && allows("rates.manage") && (
          <Button onClick={() => setEditing({})}>
            <Plus className="size-4" />
            إضافة سعر
          </Button>
        )}
      </div>
      {!hotel ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
          اختر فندقًا لعرض أسعاره.
        </p>
      ) : rates.error ? (
        <ErrorBox error={rates.error} />
      ) : !rates.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <DataTable
          rows={rates.data}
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
            {
              key: "scope",
              header: "المورد / النطاق",
              cell: (r) =>
                r.kind === "cost"
                  ? (r.supplier?.name ?? "—")
                  : r.customer
                    ? `خاص: ${r.customer.name}`
                    : r.category
                      ? `فئة: ${r.category.name}`
                      : "عام",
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
              key: "dbl",
              header: "دبل",
              cell: (r) => formatMoney(r.dbl_rate, r.currency),
              align: "right",
            },
            {
              key: "tbl",
              header: "تربل",
              cell: (r) => formatMoney(roomPrice(ruleOf(r), "TBL"), r.currency),
              align: "right",
            },
            {
              key: "sgl",
              header: "سنجل",
              cell: (r) => formatMoney(roomPrice(ruleOf(r), "SGL"), r.currency),
              align: "right",
            },
            {
              key: "child",
              header: "طفل",
              cell: (r) => formatMoney(childPrice(ruleOf(r)), r.currency),
              align: "right",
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
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="تعديل"
                    onClick={() => setEditing({ row: r })}
                  >
                    <Pencil className="size-4" />
                  </Button>
                ),
            },
          ]}
        />
      )}
      {editing && current && (
        <StayRateDialog
          hotelId={current.id}
          defaultSupplier={current.supplier_party_id}
          row={editing.row}
          onClose={() => setEditing(null)}
        />
      )}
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
  dbl: string;
  tbl: string;
  sgl: string;
  child: string;
  overrides: Record<string, string>;
  status: string;
  notes: string;
};

function StayRateDialog({
  hotelId,
  defaultSupplier,
  row,
  onClose,
}: {
  hotelId: string;
  defaultSupplier: string | null;
  row: RateRow | undefined;
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const canCost = allows("supplier_costs.view");
  const suppliers = useQuery({ ...suppliersQuery(["hotel", "agency"]), enabled: canCost });
  const categories = useQuery(categoriesQuery);
  const currencies = useQuery(currenciesQuery);
  const roomTypes = useQuery(roomTypesQuery);
  const [f, setF] = useState<StayForm>(() => ({
    kind: row ? (row.kind === "cost" ? "cost" : "sell") : "sell",
    supplier: row?.supplier_party_id ?? defaultSupplier ?? "",
    scope: row?.customer_party_id ? "customer" : row?.category_id ? "category" : "general",
    category: row?.category_id ?? "",
    customer:
      row?.customer && row.customer_party_id
        ? { id: row.customer_party_id, code: row.customer.code, name: row.customer.name }
        : null,
    currency: row?.currency ?? "EGP",
    from: row?.valid_from ?? "",
    to: row?.valid_to ?? "",
    meal: row?.meal_plan ?? "",
    dbl: row ? String(row.dbl_rate) : "",
    tbl: row ? String(row.tbl_person_discount) : "0",
    sgl: row ? String(row.sgl_factor) : "1.5",
    child: row ? String(row.child_factor) : "0.25",
    overrides: Object.fromEntries(
      Object.entries(parseOverrides(row?.overrides)).map(([k, v]) => [k, String(v)]),
    ),
    status: row?.status ?? "active",
    notes: row?.notes ?? "",
  }));
  const [error, setError] = useState("");
  const set = <K extends keyof StayForm>(k: K, v: StayForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const rule: RateRule = useMemo(
    () => ({
      dbl: Number(f.dbl) || 0,
      tblDiscount: Number(f.tbl) || 0,
      sglFactor: Number(f.sgl) || 0,
      childFactor: Number(f.child) || 0,
      overrides: Object.fromEntries(
        Object.entries(f.overrides)
          .filter(([, v]) => v.trim() !== "")
          .map(([k, v]) => [k, Number(v)]),
      ),
    }),
    [f],
  );
  const save = useMutation({
    mutationFn: async () => {
      if (!f.from || !f.to || f.to < f.from)
        throw new Error("حدد فترة صحيحة (آخر ليلة بعد أول ليلة)");
      if (!(rule.dbl > 0)) throw new Error("أدخل سعر الدبل لليلة");
      if (f.kind === "cost" && !f.supplier) throw new Error("اختر المورد الذي نشتري منه");
      if (f.scope === "category" && !f.category) throw new Error("اختر الفئة");
      if (f.scope === "customer" && !f.customer) throw new Error("اختر العميل");
      if (Object.values(rule.overrides).some((v) => !(v > 0)))
        throw new Error("الأسعار الخاصة يجب أن تكون أكبر من صفر");
      await saveStayRate(
        {
          kind: f.kind,
          accommodation_id: hotelId,
          supplier_party_id: f.kind === "cost" ? f.supplier : null,
          customer_party_id:
            f.kind === "sell" && f.scope === "customer" ? (f.customer?.id ?? null) : null,
          category_id: f.kind === "sell" && f.scope === "category" ? f.category : null,
          currency: f.currency,
          valid_from: f.from,
          valid_to: f.to,
          meal_plan: f.meal,
          dbl_rate: rule.dbl,
          tbl_person_discount: rule.tblDiscount,
          sgl_factor: rule.sglFactor,
          child_factor: rule.childFactor,
          overrides: rule.overrides,
          status: f.status,
          notes: f.notes.trim(),
        },
        row?.id,
      );
    },
    onSuccess: () => {
      toast.success("تم حفظ السعر");
      void qc.invalidateQueries({ queryKey: opsKeys.rates(hotelId) });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const types = (roomTypes.data ?? []).filter((t) => t.is_active);
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={row ? "تعديل سعر" : "إضافة سعر"}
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
          disabled={Boolean(row)}
          onChange={(e) => set("kind", e.target.value === "cost" ? "cost" : "sell")}
        >
          <option value="sell">سعر بيع للعميل</option>
          {canCost && <option value="cost">سعر تكلفة من المورد</option>}
        </SelectField>
        {f.kind === "cost" ? (
          <SelectField
            label="المورد"
            value={f.supplier}
            disabled={Boolean(row)}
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
            disabled={Boolean(row)}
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
            disabled={Boolean(row)}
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
            disabled={Boolean(row)}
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
          disabled={Boolean(row)}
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
        <NumberField label="سعر الدبل لليلة" value={f.dbl} onChange={(v) => set("dbl", v)} />
        <NumberField
          label="خصم الفرد في التربل"
          value={f.tbl}
          onChange={(v) => set("tbl", v)}
          hint="تربل = 3 × (دبل ÷ 2 − الخصم)"
        />
        <NumberField
          label="معامل السنجل"
          value={f.sgl}
          onChange={(v) => set("sgl", v)}
          step="0.001"
          hint="سنجل = دبل ÷ 2 × المعامل (1.5 أو 1.6)"
        />
        <NumberField
          label="معامل الطفل"
          value={f.child}
          onChange={(v) => set("child", v)}
          step="0.001"
          hint="الطفل لليلة = دبل × المعامل (0.25 = الربع)"
        />
      </div>
      <div className="rounded-md border p-3">
        <p className="mb-2 text-sm font-medium">
          أسعار الغرف لليلة (اترك الخانة فارغة لاستخدام القاعدة)
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {types.map((t) => {
            const derived = roomPrice({ ...rule, overrides: {} }, t.code);
            return (
              <NumberField
                key={t.id}
                label={`${t.code} — ${t.name_ar}`}
                value={f.overrides[t.code] ?? ""}
                onChange={(v) => set("overrides", { ...f.overrides, [t.code]: v })}
                hint={
                  derived === null
                    ? "يحتاج سعرًا صريحًا"
                    : `بالقاعدة: ${formatMoney(derived, f.currency)}`
                }
              />
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          الطفل لليلة: {formatMoney(childPrice(rule), f.currency)}
        </p>
      </div>
      {row && (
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

type TRow = TransferRate & {
  supplier: { code: string; name: string } | null;
  customer: { code: string; name: string } | null;
  vehicle: { name_ar: string } | null;
};

function TransferRates() {
  const { allows } = useAuth();
  const rates = useQuery(transferRatesQuery);
  const [editing, setEditing] = useState<{ row?: TRow } | null>(null);
  const [kind, setKind] = useState("");
  const rows = (rates.data ?? []).filter((r) => !kind || r.kind === kind);
  return (
    <div>
      {rates.error ? (
        <ErrorBox error={rates.error} />
      ) : !rates.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <DataTable
          rows={rows}
          search={(r) => `${r.route_from} ${r.route_to} ${r.supplier?.name ?? ""}`}
          toolbar={
            <>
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
              {allows("rates.manage") && (
                <Button onClick={() => setEditing({})}>
                  <Plus className="size-4" />
                  إضافة سعر نقل
                </Button>
              )}
            </>
          }
          empty={
            <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
              لا توجد أسعار نقل.
            </p>
          }
          columns={[
            {
              key: "kind",
              header: "النوع",
              cell: (r) => (
                <Badge
                  status={r.kind === "sell" ? "confirmed" : "priced"}
                  label={r.kind === "sell" ? "بيع" : "تكلفة"}
                />
              ),
            },
            { key: "route", header: "المسار", cell: (r) => `${r.route_from} ← ${r.route_to}` },
            {
              key: "who",
              header: "المورد / العميل",
              cell: (r) =>
                r.kind === "cost"
                  ? (r.supplier?.name ?? "—")
                  : r.customer
                    ? `خاص: ${r.customer.name}`
                    : "عام",
            },
            { key: "vehicle", header: "المركبة", cell: (r) => r.vehicle?.name_ar ?? "أي مركبة" },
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
              key: "price",
              header: "سعر الكرسي",
              cell: (r) => formatMoney(r.price_per_seat, r.currency),
              align: "right",
            },
            {
              key: "status",
              header: "الحالة",
              cell: (r) => (
                <Badge
                  status={r.status}
                  label={r.status === "archived" ? "مؤرشف" : r.status === "draft" ? "مسودة" : "نشط"}
                />
              ),
            },
            {
              key: "actions",
              header: "",
              cell: (r) =>
                allows("rates.manage") && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="تعديل"
                    onClick={() => setEditing({ row: r })}
                  >
                    <Pencil className="size-4" />
                  </Button>
                ),
            },
          ]}
        />
      )}
      {editing && <TransferRateDialog row={editing.row} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TransferRateDialog({ row, onClose }: { row: TRow | undefined; onClose: () => void }) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const canCost = allows("supplier_costs.view");
  const suppliers = useQuery({ ...suppliersQuery(["transport", "agency"]), enabled: canCost });
  const vehicles = useQuery(vehicleTypesQuery);
  const currencies = useQuery(currenciesQuery);
  const [f, setF] = useState({
    kind: (row?.kind === "cost" ? "cost" : "sell") as "cost" | "sell",
    supplier: row?.supplier_party_id ?? "",
    customer: (row?.customer && row.customer_party_id
      ? { id: row.customer_party_id, code: row.customer.code, name: row.customer.name }
      : null) as PickedCustomer | null,
    from: row?.route_from ?? "",
    to: row?.route_to ?? "",
    vehicle: row?.vehicle_type_id ?? "",
    currency: row?.currency ?? "EGP",
    validFrom: row?.valid_from ?? "",
    validTo: row?.valid_to ?? "",
    price: row ? String(row.price_per_seat) : "",
    status: row?.status ?? "active",
    notes: row?.notes ?? "",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!f.from.trim() || !f.to.trim()) throw new Error("أدخل مكان التحرك والوصول");
      if (!f.validFrom || !f.validTo || f.validTo < f.validFrom) throw new Error("حدد فترة صحيحة");
      if (!(Number(f.price) > 0)) throw new Error("أدخل سعر الكرسي");
      if (f.kind === "cost" && !f.supplier) throw new Error("اختر شركة النقل");
      await saveTransferRate(
        {
          kind: f.kind,
          supplier_party_id: f.kind === "cost" ? f.supplier : null,
          customer_party_id: f.kind === "sell" ? (f.customer?.id ?? null) : null,
          route_from: f.from.trim(),
          route_to: f.to.trim(),
          vehicle_type_id: f.vehicle || null,
          currency: f.currency,
          valid_from: f.validFrom,
          valid_to: f.validTo,
          price_per_seat: Number(f.price),
          status: f.status,
          notes: f.notes.trim(),
        },
        row?.id,
      );
    },
    onSuccess: () => {
      toast.success("تم حفظ السعر");
      void qc.invalidateQueries({ queryKey: opsKeys.transferRates });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={row ? "تعديل سعر نقل" : "إضافة سعر نقل"}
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
          disabled={Boolean(row)}
          onChange={(e) => setF({ ...f, kind: e.target.value === "cost" ? "cost" : "sell" })}
        >
          <option value="sell">سعر بيع الكرسي</option>
          {canCost && <option value="cost">تكلفة الكرسي من شركة النقل</option>}
        </SelectField>
        {f.kind === "cost" ? (
          <SelectField
            label="شركة النقل"
            value={f.supplier}
            disabled={Boolean(row)}
            onChange={(e) => setF({ ...f, supplier: e.target.value })}
          >
            <option value="">اختر</option>
            {(suppliers.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <CustomerPicker
            label="عميل محدد (اختياري)"
            value={f.customer}
            onChange={(c) => setF({ ...f, customer: c })}
            disabled={Boolean(row)}
          />
        )}
        <TextField
          label="من"
          value={f.from}
          onChange={(e) => setF({ ...f, from: e.target.value })}
          disabled={Boolean(row)}
          maxLength={120}
          required
        />
        <TextField
          label="إلى"
          value={f.to}
          onChange={(e) => setF({ ...f, to: e.target.value })}
          disabled={Boolean(row)}
          maxLength={120}
          required
        />
        <SelectField
          label="نوع المركبة"
          value={f.vehicle}
          disabled={Boolean(row)}
          onChange={(e) => setF({ ...f, vehicle: e.target.value })}
        >
          <option value="">أي مركبة</option>
          {(vehicles.data ?? [])
            .filter((v) => v.is_active)
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.name_ar} ({v.seats})
              </option>
            ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={f.currency}
          disabled={Boolean(row)}
          onChange={(e) => setF({ ...f, currency: e.target.value })}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active || c.code === f.currency)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
        <TextField
          label="من تاريخ"
          type="date"
          dir="ltr"
          value={f.validFrom}
          onChange={(e) => setF({ ...f, validFrom: e.target.value })}
          required
        />
        <TextField
          label="إلى تاريخ"
          type="date"
          dir="ltr"
          value={f.validTo}
          onChange={(e) => setF({ ...f, validTo: e.target.value })}
          required
        />
        <NumberField
          label="سعر الكرسي"
          value={f.price}
          onChange={(v) => setF({ ...f, price: v })}
        />
        {row && (
          <SelectField
            label="الحالة"
            value={f.status}
            onChange={(e) => setF({ ...f, status: e.target.value })}
          >
            {Object.entries(RATE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </SelectField>
        )}
      </div>
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => setF({ ...f, notes: e.target.value })}
        maxLength={1000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
