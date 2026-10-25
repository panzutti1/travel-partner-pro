import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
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

export const Route = createFileRoute("/_authenticated/parties")({
  head: () => ({
    meta: [
      { title: "العملاء والموردون — Valley X" },
      { name: "description", content: "ملف موحد للعملاء والموردين والفنادق وشركات النقل." },
      { property: "og:title", content: "العملاء والموردون — Valley X" },
      { property: "og:description", content: "ملف موحد للعملاء والموردين والفنادق وشركات النقل." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Parties,
});

function Parties() {
  const { allows } = useAuth();
  const canView = allows("customers.view") || allows("suppliers.view");
  const canCreate = allows("customers.create") || allows("suppliers.create");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<PartyKindFilter>("all");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ party?: Party } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const debounced = useDebounced(q);
  const search: PartySearch = { q: debounced, kind, category: category || null, status, page };
  const list = useQuery({ ...partySearchQuery(search), enabled: canView });
  const categories = useQuery({ ...categoriesQuery, enabled: canView });

  if (!canView) return <NoAccess what="العملاء والموردين" />;
  const reset = () => setPage(1);
  return (
    <>
      <PageHeader
        title="العملاء والموردون"
        description="ملف واحد لكل جهة؛ يمكن أن تكون الجهة عميلًا أو موردًا أو الاثنين، مع فصل الحسابين في المراحل المالية."
        actions={
          canCreate && (
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              إضافة جهة
            </Button>
          )
        }
      />
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              reset();
            }}
            placeholder="بحث بالاسم أو الكود أو الهاتف أو الرقم الضريبي"
            aria-label="بحث"
            className="pe-8"
          />
        </div>
        <NativeSelect
          aria-label="النوع"
          value={kind}
          onChange={(e) => {
            if (isKey(PARTY_KIND_FILTERS, e.target.value)) setKind(e.target.value);
            reset();
          }}
        >
          {Object.entries(PARTY_KIND_FILTERS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="الفئة"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            reset();
          }}
        >
          <option value="">كل الفئات</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="الحالة"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            reset();
          }}
        >
          <option value="all">كل الحالات</option>
          {Object.entries(RECORD_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <DataTable
            rows={list.data.rows}
            empty={
              <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
                {debounced || kind !== "all" || category
                  ? "لا توجد نتائج مطابقة."
                  : "لم تتم إضافة جهات بعد."}
              </p>
            }
            columns={[
              {
                key: "code",
                header: "الكود",
                cell: (r) => (
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline"
                    onClick={() => setOpenId(r.id)}
                    dir="ltr"
                  >
                    {r.code}
                  </button>
                ),
              },
              {
                key: "name",
                header: "الاسم",
                cell: (r) => (
                  <button
                    type="button"
                    className="text-start hover:underline"
                    onClick={() => setOpenId(r.id)}
                  >
                    {r.name}
                  </button>
                ),
              },
              {
                key: "role",
                header: "الصفة",
                cell: (r) => (
                  <div>
                    {partyRoleLabel(r)}
                    {r.is_supplier && (
                      <div className="text-xs text-muted-foreground">
                        {supplierTypesLabel(r.supplier_types)}
                      </div>
                    )}
                  </div>
                ),
              },
              { key: "category", header: "الفئة", cell: (r) => r.category_name },
              {
                key: "phone",
                header: "الهاتف",
                cell: (r) => (r.phone ? <span dir="ltr">{r.phone}</span> : "—"),
              },
              {
                key: "status",
                header: "الحالة",
                cell: (r) => <RecordStatusBadge status={r.status} />,
              },
            ]}
          />
          <Pager page={page} total={list.data.total} onPage={setPage} />
        </>
      )}
      {editing && (
        <PartyDialog
          party={editing.party}
          onClose={() => setEditing(null)}
          onSaved={(id) => {
            setEditing(null);
            setOpenId(id);
          }}
        />
      )}
      <Sheet
        open={openId !== null}
        onOpenChange={(o) => {
          if (!o) setOpenId(null);
        }}
      >
        <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-xl">
          <SheetTitle className="sr-only">تفاصيل الجهة</SheetTitle>
          {openId && <PartyDetail id={openId} onEdit={(p) => setEditing({ party: p })} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function PartyDetail({ id, onEdit }: { id: string; onEdit: (p: Party) => void }) {
  const { allows } = useAuth();
  const party = useQuery(partyQuery(id));
  const contacts = useQuery(contactsQuery(id));
  const categories = useQuery(categoriesQuery);
  const [contact, setContact] = useState<{ row?: PartyContact } | null>(null);
  if (party.error)
    return (
      <div className="p-6">
        <ErrorBox error={party.error} />
      </div>
    );
  if (!party.data)
    return (
      <div className="p-6">
        <Loading label="جارٍ التحميل" />
      </div>
    );
  const p = party.data;
  const canEdit =
    (!p.is_customer || allows("customers.edit")) && (!p.is_supplier || allows("suppliers.edit"));
  const canAddContact =
    (p.is_customer && (allows("customers.edit") || allows("customers.create"))) ||
    (p.is_supplier && (allows("suppliers.edit") || allows("suppliers.create")));
  const canEditContact =
    (p.is_customer && allows("customers.edit")) || (p.is_supplier && allows("suppliers.edit"));
  return (
    <div className="space-y-5 p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p dir="ltr" className="text-start text-sm text-muted-foreground">
            {p.code}
          </p>
          <h2 className="text-xl font-semibold">{p.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {partyRoleLabel(p)}
            {p.is_supplier && ` — ${supplierTypesLabel(p.supplier_types)}`}
          </p>
        </div>
        {canEdit && (
          <Button variant="outline" size="sm" onClick={() => onEdit(p)}>
            <Pencil className="size-4" />
            تعديل
          </Button>
        )}
      </div>
      <Section title="البيانات">
        <Dl
          items={[
            ["الحالة", <RecordStatusBadge key="s" status={p.status} />],
            ["الفئة", categories.data?.find((c) => c.id === p.category_id)?.name ?? "—"],
            ["الاسم القانوني", p.legal_name || "—"],
            ["الرقم الضريبي", p.tax_id || "—"],
            ["السجل التجاري", p.commercial_registration || "—"],
            ["عملة التعامل", p.default_currency],
            ["مدة السداد", p.payment_terms_days ? `${p.payment_terms_days} يوم` : "فوري"],
            [
              "حد الائتمان",
              p.credit_limit === null
                ? "غير محدد"
                : `${Number(p.credit_limit).toLocaleString("ar-EG")} ${p.default_currency}`,
            ],
            ["العنوان", p.address || "—"],
            ["ملاحظات داخلية", p.notes || "—"],
          ]}
        />
      </Section>
      <Section
        title="جهات الاتصال"
        actions={
          canAddContact && (
            <Button variant="ghost" size="sm" onClick={() => setContact({})}>
              <UserPlus className="size-4" />
              إضافة
            </Button>
          )
        }
      >
        {contacts.error ? (
          <ErrorBox error={contacts.error} />
        ) : !contacts.data ? (
          <Loading label="جارٍ التحميل" />
        ) : contacts.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">لا توجد جهات اتصال.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {contacts.data.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">
                    {c.name || "—"}{" "}
                    <span className="text-xs text-muted-foreground">
                      ({label(CONTACT_DEPARTMENTS, c.department)}
                      {c.is_primary ? "، رئيسي" : ""})
                    </span>
                  </p>
                  {c.phone && (
                    <p dir="ltr" className="text-start">
                      {c.phone}
                    </p>
                  )}
                  {c.email && (
                    <p dir="ltr" className="break-all text-start text-muted-foreground">
                      {c.email}
                    </p>
                  )}
                  {c.notes && <p className="text-muted-foreground">{c.notes}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {!c.is_active && <ActiveBadge active={false} />}
                  {canEditContact && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`تعديل جهة الاتصال ${c.name}`}
                      onClick={() => setContact({ row: c })}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <p className="text-xs text-muted-foreground">
        الحجوزات والأرصدة وكشف الحساب تظهر هنا بعد تفعيل مراحل الحجوزات والمالية.
      </p>
      {contact && (
        <ContactDialog partyId={p.id} row={contact.row} onClose={() => setContact(null)} />
      )}
    </div>
  );
}

type PartyForm = {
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

function toForm(p: Party | undefined): PartyForm {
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

function PartyDialog({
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
        {party && (
          <SelectField
            label="الحالة"
            value={f.status}
            onChange={(e) => {
              if (isKey(RECORD_STATUS, e.target.value)) set("status", e.target.value);
            }}
            hint="الموقوف والمؤرشف يبقى محفوظًا بتاريخه ولا يُحذف."
          >
            {Object.entries(RECORD_STATUS).map(([k, v]) => (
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

type ContactForm = {
  department: ContactDepartment;
  name: string;
  phone: string;
  email: string;
  is_primary: boolean;
  notes: string;
  is_active: boolean;
};

function ContactDialog({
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
