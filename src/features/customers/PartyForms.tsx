// Party (customer / supplier) data and contact dialogs — shared by «العملاء والموردون» and the customer page.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Search, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  DataTable,
  Dl,
  ErrorBox,
  Loading,
  NativeSelect,
  PageHeader,
  SelectField,
  TextField,
} from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  categoriesQuery,
  contactsQuery,
  createParty,
  currenciesQuery,
  partyKeys,
  partyQuery,
  partySearchQuery,
  saveContact,
  updateParty,
  type Party,
  type PartyContact,
  type PartySearch,
} from "@/features/master-data/api";
import {
  CONTACT_DEPARTMENTS,
  PARTY_KIND_FILTERS,
  RECORD_STATUS,
  SUPPLIER_TYPES,
  SUPPLIER_TYPE_KEYS,
  isKey,
  label,
  nameKey,
  partyRoleLabel,
  supplierTypesLabel,
  type ContactDepartment,
  type PartyKindFilter,
  type RecordStatus,
  type SupplierType,
} from "@/features/master-data/model";
import {
  contactSchema,
  firstIssue,
  numberOrNull,
  partySchema,
} from "@/features/master-data/validation";
import {
  ActiveBadge,
  CheckField,
  FormError,
  NoAccess,
  Pager,
  RecordStatusBadge,
  Section,
  TextAreaField,
  useDebounced,
} from "@/features/master-data/components";

export type PartyForm = {
  name: string;
  legal_name: string;
  category_id: string;
  is_customer: boolean;
  is_supplier: boolean;
  supplier_types: SupplierType[];
  tax_id: string;
  commercial_registration: string;
  default_currency: string;
  payment_terms_days: string;
  credit_limit: string;
  address: string;
  notes: string;
  status: RecordStatus;
};

export function toForm(p: Party | undefined): PartyForm {
  return {
    name: p?.name ?? "",
    legal_name: p?.legal_name ?? "",
    category_id: p?.category_id ?? "",
    is_customer: p?.is_customer ?? false,
    is_supplier: p?.is_supplier ?? false,
    supplier_types: (p?.supplier_types ?? []).filter((t): t is SupplierType =>
      isKey(SUPPLIER_TYPES, t),
    ),
    tax_id: p?.tax_id ?? "",
    commercial_registration: p?.commercial_registration ?? "",
    default_currency: p?.default_currency ?? "EGP",
    payment_terms_days: String(p?.payment_terms_days ?? 0),
    credit_limit: p && p.credit_limit !== null ? String(p.credit_limit) : "",
    address: p?.address ?? "",
    notes: p?.notes ?? "",
    status: p && isKey(RECORD_STATUS, p.status) ? p.status : "active",
  };
}

export function PartyDialog({
  party,
  onClose,
  onSaved,
}: {
  party: Party | undefined;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const categories = useQuery(categoriesQuery);
  const currencies = useQuery(currenciesQuery);
  const [f, setF] = useState<PartyForm>(() => toForm(party));
  const [error, setError] = useState("");
  const set = <K extends keyof PartyForm>(k: K, v: PartyForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const debouncedName = useDebounced(f.name, 400);
  const similar = useQuery({
    ...partySearchQuery({ q: debouncedName, kind: "all", category: null, status: "all", page: 1 }),
    enabled: !party && nameKey(debouncedName).length >= 3,
  });
  const matches = useMemo(() => (similar.data?.rows ?? []).slice(0, 5), [similar.data]);
  // A side can be switched on only by someone allowed to create/edit that side.
  const customerAllowed = party ? allows("customers.edit") : allows("customers.create");
  const supplierAllowed = party ? allows("suppliers.edit") : allows("suppliers.create");
  const save = useMutation({
    mutationFn: async () => {
      const parsed = partySchema.safeParse({
        ...f,
        payment_terms_days: Number(f.payment_terms_days || 0),
        credit_limit: numberOrNull(f.credit_limit),
      });
      if (!parsed.success) throw new Error(firstIssue(parsed.error));
      if (party) {
        await updateParty(party.id, parsed.data);
        return party.id;
      }
      return (await createParty(parsed.data)).id;
    },
    onSuccess: (id) => {
      toast.success(party ? "تم حفظ التعديلات" : "تمت إضافة الجهة");
      void qc.invalidateQueries({ queryKey: partyKeys.all });
      onSaved(id);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const activeCategories = (categories.data ?? []).filter(
    (c) => c.is_active || c.id === f.category_id,
  );
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={party ? `تعديل ${party.code}` : "إضافة جهة"}
      {...(party ? {} : { description: "الكود يُنشأ تلقائيًا من نطاق ترقيم الفئة." })}
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <TextField
        label="الاسم"
        value={f.name}
        onChange={(e) => set("name", e.target.value)}
        required
        maxLength={200}
        autoFocus
      />
      {matches.length > 0 && (
        <div role="status" className="rounded-md border border-warn/40 bg-warn/10 p-3 text-sm">
          <p className="font-medium">جهات بأسماء مشابهة — تأكد أنها ليست نفس الجهة:</p>
          <ul className="mt-1 list-inside list-disc">
            {matches.map((m) => (
              <li key={m.id}>
                <span dir="ltr">{m.code}</span> — {m.name} ({partyRoleLabel(m)})
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="الفئة"
          value={f.category_id}
          onChange={(e) => set("category_id", e.target.value)}
          required
          disabled={Boolean(party)}
          hint={party ? "الفئة تحدد الكود، ولا تتغير بعد الإنشاء." : undefined}
        >
          <option value="">اختر الفئة</option>
          {activeCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.code_prefix})
            </option>
          ))}
        </SelectField>
        <TextField
          label="الاسم القانوني"
          value={f.legal_name}
          onChange={(e) => set("legal_name", e.target.value)}
          maxLength={200}
        />
      </div>
      <fieldset className="space-y-2 rounded-md border p-3">
        <legend className="px-1 text-sm font-medium">صفة الجهة</legend>
        <CheckField
          label="عميل"
          hint="نبيع له غرفًا أو خدمات"
          checked={f.is_customer}
          disabled={!customerAllowed}
          onChange={(v) => set("is_customer", v)}
        />
        <CheckField
          label="مورد"
          hint="نشتري منه غرفًا أو نقلًا أو خدمات"
          checked={f.is_supplier}
          disabled={!supplierAllowed}
          onChange={(v) => set("is_supplier", v)}
        />
        {f.is_supplier && (
          <div className="ms-7 grid gap-2 sm:grid-cols-2">
            {SUPPLIER_TYPE_KEYS.map((t) => (
              <CheckField
                key={t}
                label={SUPPLIER_TYPES[t]}
                checked={f.supplier_types.includes(t)}
                disabled={!supplierAllowed}
                onChange={(v) =>
                  set(
                    "supplier_types",
                    v ? [...f.supplier_types, t] : f.supplier_types.filter((x) => x !== t),
                  )
                }
              />
            ))}
          </div>
        )}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="الرقم الضريبي"
          value={f.tax_id}
          onChange={(e) => set("tax_id", e.target.value)}
          maxLength={40}
          dir="ltr"
        />
        <TextField
          label="السجل التجاري"
          value={f.commercial_registration}
          onChange={(e) => set("commercial_registration", e.target.value)}
          maxLength={40}
          dir="ltr"
        />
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
        <TextField
          label="مدة السداد (أيام)"
          type="number"
          min={0}
          max={365}
          step={1}
          value={f.payment_terms_days}
          onChange={(e) => set("payment_terms_days", e.target.value)}
          dir="ltr"
        />
        <TextField
          label="حد الائتمان"
          type="number"
          min={0}
          step="0.01"
          value={f.credit_limit}
          onChange={(e) => set("credit_limit", e.target.value)}
          dir="ltr"
          hint="اتركه فارغًا إذا لم يُحدد"
        />
        {party && allows("customers.classify") && (
          <SelectField
            label="الحالة"
            value={f.status}
            onChange={(e) => {
              if (isKey(RECORD_STATUS, e.target.value)) set("status", e.target.value);
            }}
            hint="للمدير العام بس (2026-12-03). الإلغاء من زرار «إلغاء» في صفحة العميل / المورد."
          >
            {Object.entries(RECORD_STATUS)
              .filter(([k]) => k !== "archived" || party.status === "archived")
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </SelectField>
        )}
      </div>
      <TextAreaField
        label="العنوان"
        value={f.address}
        onChange={(e) => set("address", e.target.value)}
        maxLength={500}
        rows={2}
      />
      <TextAreaField
        label="ملاحظات داخلية"
        value={f.notes}
        onChange={(e) => set("notes", e.target.value)}
        maxLength={2000}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

export type ContactForm = {
  department: ContactDepartment;
  name: string;
  phone: string;
  email: string;
  is_primary: boolean;
  notes: string;
  is_active: boolean;
};

export function ContactDialog({
  partyId,
  row,
  onClose,
}: {
  partyId: string;
  row: PartyContact | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState<ContactForm>({
    department: row && isKey(CONTACT_DEPARTMENTS, row.department) ? row.department : "reservations",
    name: row?.name ?? "",
    phone: row?.phone ?? "",
    email: row?.email ?? "",
    is_primary: row?.is_primary ?? false,
    notes: row?.notes ?? "",
    is_active: row?.is_active ?? true,
  });
  const [error, setError] = useState("");
  const set = <K extends keyof ContactForm>(k: K, v: ContactForm[K]) =>
    setF((s) => ({ ...s, [k]: v }));
  const save = useMutation({
    mutationFn: async () => {
      const parsed = contactSchema.safeParse(f);
      if (!parsed.success) throw new Error(firstIssue(parsed.error));
      await saveContact(partyId, parsed.data, row?.id);
    },
    onSuccess: () => {
      toast.success("تم حفظ جهة الاتصال");
      void qc.invalidateQueries({ queryKey: partyKeys.contacts(partyId) });
      void qc.invalidateQueries({ queryKey: partyKeys.all });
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
      title={row ? "تعديل جهة اتصال" : "إضافة جهة اتصال"}
      submitLabel="حفظ"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <SelectField
        label="القسم"
        value={f.department}
        onChange={(e) => {
          if (isKey(CONTACT_DEPARTMENTS, e.target.value)) set("department", e.target.value);
        }}
      >
        {Object.entries(CONTACT_DEPARTMENTS).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </SelectField>
      <TextField
        label="الاسم"
        value={f.name}
        onChange={(e) => set("name", e.target.value)}
        maxLength={120}
      />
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
      <TextAreaField
        label="ملاحظات"
        value={f.notes}
        onChange={(e) => set("notes", e.target.value)}
        maxLength={500}
        rows={2}
      />
      <CheckField
        label="جهة الاتصال الرئيسية"
        checked={f.is_primary}
        onChange={(v) => set("is_primary", v)}
      />
      {row && (
        <CheckField label="نشطة" checked={f.is_active} onChange={(v) => set("is_active", v)} />
      )}
      <FormError message={error} />
    </FormDialog>
  );
}
