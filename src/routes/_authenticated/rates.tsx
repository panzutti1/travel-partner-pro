import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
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
import { currenciesQuery, vehicleTypesQuery } from "@/features/master-data/api";
import { FormError, NoAccess, TextAreaField } from "@/features/master-data/components";
import {
  opsKeys,
  saveTransferRate,
  suppliersQuery,
  transferRatesQuery,
  type TransferRate,
} from "@/features/operations/api";
import { RATE_STATUS, dateAr, formatMoney } from "@/features/operations/model";
import {
  Badge,
  CustomerPicker,
  NumberField,
  type PickedCustomer,
} from "@/features/operations/components";

export const Route = createFileRoute("/_authenticated/rates")({
  head: () => ({
    meta: [
      { title: "أسعار النقل — Valley X" },
      { name: "description", content: "أسعار النقل: تكلفة وبيع الكرسي حسب المسار والفترة." },
      { property: "og:title", content: "أسعار النقل — Valley X" },
      { property: "og:description", content: "أسعار النقل: تكلفة وبيع الكرسي حسب المسار والفترة." },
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
        title="أسعار النقل"
        description="سعر الكرسي (بيع وتكلفة) لكل مسار وفترة. أسعار الفنادق تُدار من صفحة كل فندق."
        actions={
          <Button variant="outline" asChild>
            <Link to="/accommodations">أسعار الفنادق ← الفنادق</Link>
          </Button>
        }
      />
      <TransferRates />
    </>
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
                r.kind === "cost" ? (
                  r.supplier ? (
                    <SupplierLink id={r.supplier_party_id} name={r.supplier.name} />
                  ) : (
                    "—"
                  )
                ) : r.customer ? (
                  <>
                    خاص: <CustomerLink id={r.customer_party_id} name={r.customer.name} />
                  </>
                ) : (
                  "عام"
                ),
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
