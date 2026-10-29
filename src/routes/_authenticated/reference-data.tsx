import { useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DataTable,
  ErrorBox,
  Loading,
  PageHeader,
  SelectField,
  TextField,
  type Column,
} from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  categoriesQuery,
  currenciesQuery,
  destinationsQuery,
  governoratesQuery,
  paymentMethodsQuery,
  referenceKeys,
  roomTypesQuery,
  saveReference,
  vehicleTypesQuery,
  type ReferenceTable,
} from "@/features/master-data/api";
import { PAYMENT_METHOD_KINDS, label } from "@/features/master-data/model";
import {
  categorySchema,
  currencySchema,
  destinationSchema,
  firstIssue,
  governorateSchema,
  paymentMethodSchema,
  roomTypeSchema,
  vehicleTypeSchema,
} from "@/features/master-data/validation";
import { ActiveBadge, CheckField, FormError } from "@/features/master-data/components";

export const Route = createFileRoute("/_authenticated/reference-data")({
  head: () => ({
    meta: [
      { title: "البيانات المرجعية — Valley X" },
      {
        name: "description",
        content: "فئات الجهات والعملات والمحافظات والمدن وأنواع الغرف والمركبات وطرق الدفع.",
      },
      { property: "og:title", content: "البيانات المرجعية — Valley X" },
      {
        property: "og:description",
        content: "فئات الجهات والعملات والمحافظات والمدن وأنواع الغرف والمركبات وطرق الدفع.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReferenceData,
});

type FieldDef = {
  key: string;
  label: string;
  type: "text" | "number" | "bool" | "select" | "governorate";
  options?: Record<string, string>;
  ltr?: boolean;
  hint?: string;
  lockedOnEdit?: boolean;
};
type Row = Record<string, unknown>;
type RefQuery = { queryKey: readonly unknown[]; queryFn: () => Promise<Row[]> };
const ref = (q: unknown) => q as RefQuery;
type Config = {
  table: ReferenceTable;
  title: string;
  description: string;
  keyColumn: "id" | "code";
  options: RefQuery;
  schema: z.ZodTypeAny;
  fields: FieldDef[];
  columns: Column<Row>[];
  blank: Row;
};

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const active = (r: Row) => <ActiveBadge active={r["is_active"] === true} />;

function GovernorateName({ id }: { id: unknown }) {
  const list = useQuery(governoratesQuery);
  if (!id) return <span className="text-muted-foreground">—</span>;
  return <>{list.data?.find((g) => g.id === id)?.name ?? "…"}</>;
}

const CONFIGS: Config[] = [
  {
    table: "party_categories",
    title: "فئات الجهات",
    keyColumn: "id",
    description:
      "كل فئة لها بادئة ونطاق ترقيم مستقل للأكواد (مثل TA-0001). تغيير البادئة يؤثر على الأكواد الجديدة فقط.",
    options: ref(categoriesQuery),
    schema: categorySchema,
    fields: [
      { key: "name", label: "اسم الفئة", type: "text" },
      {
        key: "code_prefix",
        label: "بادئة الكود",
        type: "text",
        ltr: true,
        hint: "حروف إنجليزية، مثل TA",
      },
      {
        key: "next_number",
        label: "الرقم التالي",
        type: "number",
        ltr: true,
        hint: "رقم أول جهة جديدة في هذه الفئة",
      },
      { key: "description", label: "الوصف وشروط التعامل", type: "text" },
      { key: "sort_order", label: "الترتيب", type: "number", ltr: true },
      { key: "is_active", label: "نشطة", type: "bool" },
    ],
    columns: [
      { key: "name", header: "الفئة", cell: (r) => str(r["name"]) },
      {
        key: "prefix",
        header: "البادئة",
        cell: (r) => <span dir="ltr">{str(r["code_prefix"])}</span>,
      },
      {
        key: "next",
        header: "الكود التالي",
        cell: (r) => (
          <span dir="ltr">{`${str(r["code_prefix"])}-${str(r["next_number"]).padStart(4, "0")}`}</span>
        ),
      },
      { key: "active", header: "الحالة", cell: active },
    ],
    blank: {
      name: "",
      code_prefix: "",
      next_number: 1,
      description: "",
      sort_order: 100,
      is_active: true,
    },
  },
  {
    table: "currencies",
    title: "العملات",
    keyColumn: "code",
    description:
      "أسعار الصرف تُدار في المرحلة المالية، وتُحفظ مع كل حركة دون تغيير القيم التاريخية.",
    options: ref(currenciesQuery),
    schema: currencySchema,
    fields: [
      {
        key: "code",
        label: "الكود",
        type: "text",
        ltr: true,
        hint: "مثل USD أو SAR",
        lockedOnEdit: true,
      },
      { key: "name_ar", label: "الاسم", type: "text" },
      { key: "symbol", label: "الرمز", type: "text", ltr: true },
      { key: "decimals", label: "المنازل العشرية", type: "number", ltr: true },
      { key: "sort_order", label: "الترتيب", type: "number", ltr: true },
      { key: "is_active", label: "نشطة", type: "bool" },
    ],
    columns: [
      { key: "code", header: "الكود", cell: (r) => <span dir="ltr">{str(r["code"])}</span> },
      { key: "name", header: "الاسم", cell: (r) => str(r["name_ar"]) },
      { key: "symbol", header: "الرمز", cell: (r) => str(r["symbol"]) || "—" },
      { key: "decimals", header: "المنازل العشرية", cell: (r) => str(r["decimals"]) },
      { key: "active", header: "الحالة", cell: active },
    ],
    blank: { code: "", name_ar: "", symbol: "", decimals: 2, sort_order: 100, is_active: true },
  },
  {
    table: "governorates",
    title: "المحافظات",
    keyColumn: "id",
    description:
      "محافظات مصر. كل مدينة / وجهة سياحية تتبع محافظة، ويبحث بها فريق الحجوزات عن الفنادق.",
    options: ref(governoratesQuery),
    schema: governorateSchema,
    fields: [
      { key: "name", label: "اسم المحافظة", type: "text" },
      { key: "sort_order", label: "الترتيب", type: "number", ltr: true },
      { key: "is_active", label: "نشطة", type: "bool" },
    ],
    columns: [
      { key: "name", header: "المحافظة", cell: (r) => str(r["name"]) },
      { key: "active", header: "الحالة", cell: active },
    ],
    blank: { name: "", sort_order: 100, is_active: true },
  },
  {
    table: "destinations",
    title: "المدن والوجهات",
    keyColumn: "id",
    description:
      "المدن والمناطق التي تقع فيها الفنادق (الغردقة، شرم الشيخ، الساحل الشمالي…)، وكل واحدة مربوطة بمحافظتها.",
    options: ref(destinationsQuery),
    schema: destinationSchema,
    fields: [
      { key: "name", label: "اسم المدينة / الوجهة", type: "text" },
      { key: "governorate_id", label: "المحافظة", type: "governorate" },
      { key: "sort_order", label: "الترتيب", type: "number", ltr: true },
      { key: "is_active", label: "نشطة", type: "bool" },
    ],
    columns: [
      { key: "name", header: "المدينة / الوجهة", cell: (r) => str(r["name"]) },
      {
        key: "gov",
        header: "المحافظة",
        cell: (r) => <GovernorateName id={r["governorate_id"]} />,
      },
      { key: "active", header: "الحالة", cell: active },
    ],
    blank: { name: "", governorate_id: null, sort_order: 100, is_active: true },
  },
  {
    table: "room_types",
    title: "أنواع الغرف",
    keyColumn: "id",
    description: "الأنواع العامة. كل فندق يحدد الأنواع المتاحة لديه من شاشة الفنادق.",
    options: ref(roomTypesQuery),
    schema: roomTypeSchema,
    fields: [
      { key: "code", label: "الكود", type: "text", ltr: true, hint: "مثل DBL", lockedOnEdit: true },
      { key: "name_ar", label: "الاسم", type: "text" },
      { key: "base_occupancy", label: "السعة الأساسية (أفراد)", type: "number", ltr: true },
      {
        key: "max_children",
        label: "أقصى عدد أطفال في الغرفة",
        type: "number",
        ltr: true,
        hint: "الرضيع بيتحسب طفل",
      },
      { key: "sort_order", label: "الترتيب", type: "number", ltr: true },
      { key: "is_active", label: "نشط", type: "bool" },
    ],
    columns: [
      { key: "code", header: "الكود", cell: (r) => <span dir="ltr">{str(r["code"])}</span> },
      { key: "name", header: "الاسم", cell: (r) => str(r["name_ar"]) },
      { key: "occ", header: "السعة", cell: (r) => str(r["base_occupancy"]) },
      { key: "kids", header: "أطفال", cell: (r) => str(r["max_children"]) },
      { key: "active", header: "الحالة", cell: active },
    ],
    blank: {
      code: "",
      name_ar: "",
      base_occupancy: 2,
      max_children: 2,
      sort_order: 100,
      is_active: true,
    },
  },
  {
    table: "vehicle_types",
    title: "أنواع المركبات",
    keyColumn: "id",
    description: "تُستخدم في خدمات النقل وحجز الكراسي، مثل أتوبيس 50 راكبًا أو ميني باص.",
    options: ref(vehicleTypesQuery),
    schema: vehicleTypeSchema,
    fields: [
      { key: "name_ar", label: "النوع", type: "text" },
      { key: "seats", label: "عدد الكراسي", type: "number", ltr: true },
      { key: "sort_order", label: "الترتيب", type: "number", ltr: true },
      { key: "is_active", label: "نشط", type: "bool" },
    ],
    columns: [
      { key: "name", header: "النوع", cell: (r) => str(r["name_ar"]) },
      { key: "seats", header: "الكراسي", cell: (r) => str(r["seats"]) },
      { key: "active", header: "الحالة", cell: active },
    ],
    blank: { name_ar: "", seats: 14, sort_order: 100, is_active: true },
  },
  {
    table: "payment_methods",
    title: "طرق التحصيل والدفع",
    keyColumn: "id",
    description: "«تحصيل مباشر لدى الفندق» نوع مستقل لا يدخل خزينة الشركة.",
    options: ref(paymentMethodsQuery),
    schema: paymentMethodSchema,
    fields: [
      {
        key: "code",
        label: "الكود",
        type: "text",
        ltr: true,
        hint: "حروف إنجليزية صغيرة، مثل vodafone_cash",
        lockedOnEdit: true,
      },
      { key: "name_ar", label: "الاسم", type: "text" },
      { key: "kind", label: "النوع", type: "select", options: PAYMENT_METHOD_KINDS },
      { key: "sort_order", label: "الترتيب", type: "number", ltr: true },
      { key: "is_active", label: "نشطة", type: "bool" },
    ],
    columns: [
      { key: "name", header: "الطريقة", cell: (r) => str(r["name_ar"]) },
      { key: "kind", header: "النوع", cell: (r) => label(PAYMENT_METHOD_KINDS, str(r["kind"])) },
      { key: "active", header: "الحالة", cell: active },
    ],
    blank: { code: "", name_ar: "", kind: "cash", sort_order: 100, is_active: true },
  },
];

function ReferenceData() {
  return (
    <>
      <PageHeader
        title="البيانات المرجعية"
        description="القوائم التي تختار منها الشاشات الأخرى. تُضاف وتُعدل من هنا دون تعديل برمجي، ولا تُحذف؛ يمكن إيقافها فقط."
      />
      <Tabs defaultValue={CONFIGS[0]?.table ?? "party_categories"} dir="rtl">
        <TabsList className="mb-4 flex h-auto flex-wrap justify-start">
          {CONFIGS.map((c) => (
            <TabsTrigger key={c.table} value={c.table}>
              {c.title}
            </TabsTrigger>
          ))}
        </TabsList>
        {CONFIGS.map((c) => (
          <TabsContent key={c.table} value={c.table}>
            <ReferenceTab config={c} />
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}

function ReferenceTab({ config }: { config: Config }) {
  const { allows } = useAuth();
  const canEdit = allows("settings.edit");
  const list = useQuery({ queryKey: config.options.queryKey, queryFn: config.options.queryFn });
  const [editing, setEditing] = useState<{ row?: Row } | null>(null);
  const columns: Column<Row>[] = canEdit
    ? [
        ...config.columns,
        {
          key: "actions",
          header: "",
          cell: (r) => (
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
      ]
    : config.columns;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-[70ch] text-sm text-muted-foreground">{config.description}</p>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing({})}>
            <Plus className="size-4" />
            إضافة
          </Button>
        )}
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <DataTable
          rows={list.data}
          columns={columns}
          empty={
            <p className="rounded-lg border border-dashed py-8 text-center text-muted-foreground">
              لا توجد بيانات بعد.
            </p>
          }
        />
      )}
      {editing && (
        <ReferenceDialog config={config} row={editing.row} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function ReferenceDialog({
  config,
  row,
  onClose,
}: {
  config: Config;
  row: Row | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const governorates = useQuery({
    ...governoratesQuery,
    enabled: config.fields.some((f) => f.type === "governorate"),
  });
  const [values, setValues] = useState<Row>(() => {
    const start: Row = { ...config.blank };
    if (row) for (const f of config.fields) start[f.key] = row[f.key];
    return start;
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      const parsed = config.schema.safeParse(values);
      if (!parsed.success) throw new Error(firstIssue(parsed.error));
      const key = row ? { column: config.keyColumn, value: str(row[config.keyColumn]) } : undefined;
      await saveReference(config.table, parsed.data as never, key);
    },
    onSuccess: () => {
      toast.success("تم الحفظ");
      void qc.invalidateQueries({ queryKey: referenceKeys.table(config.table) });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));
  const input = (f: FieldDef): ReactNode => {
    const locked = Boolean(row) && f.lockedOnEdit === true;
    const hint = locked ? "لا يتغير بعد الإنشاء." : f.hint;
    if (f.type === "bool")
      return (
        <CheckField
          key={f.key}
          label={f.label}
          checked={values[f.key] === true}
          onChange={(v) => set(f.key, v)}
        />
      );
    if (f.type === "governorate")
      return (
        <SelectField
          key={f.key}
          label={f.label}
          value={str(values[f.key])}
          onChange={(e) => set(f.key, e.target.value || null)}
        >
          <option value="">بدون محافظة</option>
          {(governorates.data ?? [])
            .filter((g) => g.is_active || g.id === values[f.key])
            .map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
        </SelectField>
      );
    if (f.type === "select")
      return (
        <SelectField
          key={f.key}
          label={f.label}
          value={str(values[f.key])}
          onChange={(e) => set(f.key, e.target.value)}
          hint={hint}
        >
          {Object.entries(f.options ?? {}).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
      );
    if (f.type === "number")
      return (
        <TextField
          key={f.key}
          label={f.label}
          type="number"
          dir="ltr"
          value={str(values[f.key])}
          disabled={locked}
          hint={hint}
          onChange={(e) => set(f.key, e.target.value === "" ? Number.NaN : Number(e.target.value))}
        />
      );
    return (
      <TextField
        key={f.key}
        label={f.label}
        value={str(values[f.key])}
        disabled={locked}
        hint={hint}
        {...(f.ltr ? { dir: "ltr" } : {})}
        onChange={(e) => set(f.key, e.target.value)}
      />
    );
  };
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={`${row ? "تعديل" : "إضافة"} — ${config.title}`}
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      {config.fields.map(input)}
      <FormError message={error} />
    </FormDialog>
  );
}
