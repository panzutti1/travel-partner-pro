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

import {
  PartyForm,
  toForm,
  PartyDialog,
  ContactForm,
  ContactDialog,
} from "@/features/customers/PartyForms";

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
