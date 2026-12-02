// «تعديل بيانات العميل» (owner 2026-12-01: «مش بيجيب نفس البيانات اللي بتتفتح ساعة ما بيعمل إضافة»): the same
// form as «عميل جديد», filled with what is saved (`customerFormFrom`), plus «إعدادات متقدمة» (category, currency,
// payment terms, status; credit limit for finance only). One call saves it all: `customer_update`.
// The kind: changed by the GM only (`customers.classify`, the server checks it too); a person stays a person.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Loading, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError } from "@/features/master-data/components";
import {
  categoriesQuery,
  contactsQuery,
  currenciesQuery,
  partyKeys,
  partyQuery,
  type Party,
} from "@/features/master-data/api";
import { RECORD_STATUS } from "@/features/master-data/model";
import {
  COMPANY_TYPE_LABEL,
  updateCustomer,
  type CompanyType,
  type CustomerKind,
} from "@/features/new-booking/api";
import { COMPANY_TYPE_MISSING, CompanyTypePick } from "./CompanyTypePick";
import { CustomerExtraFields } from "./CustomerExtraFields";
import { KindPick } from "./CustomerCreateDialog";
import { keyContactsKey } from "./KeyContacts";
import {
  customerFormFrom,
  extraForUpdate,
  extraProblem,
  type CustomerExtra,
  type SavedContact,
} from "./create";

/** loads the customer and his contacts, then opens the form */
export function CustomerEditDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const party = useQuery(partyQuery(id));
  const contacts = useQuery(contactsQuery(id));
  if (!party.data || !contacts.data) {
    const err = party.error ?? contacts.error;
    return (
      <FormDialog
        open
        onOpenChange={(o) => !o && onClose()}
        title="تعديل بيانات العميل"
        submitLabel="احفظ التعديلات"
        busy
        onSubmit={() => undefined}
      >
        {err ? (
          <FormError message={err.message || "تعذر تحميل بيانات العميل"} />
        ) : (
          <Loading label="جارٍ تحميل بيانات العميل" />
        )}
      </FormDialog>
    );
  }
  return (
    <EditForm
      party={party.data}
      contacts={contacts.data as unknown as SavedContact[]}
      onClose={onClose}
    />
  );
}

function EditForm({
  party,
  contacts,
  onClose,
}: {
  party: Party;
  contacts: SavedContact[];
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const start = customerFormFrom(party, contacts);
  const [kind, setKind] = useState<CustomerKind>(start.kind);
  const [ctype, setCtype] = useState<CompanyType | null>(start.ctype);
  const [name, setName] = useState(start.name);
  const [phone, setPhone] = useState(start.phone);
  const [extra, setExtra] = useState<CustomerExtra>(start.extra);
  const [adv, setAdv] = useState({
    category_id: party.category_id,
    default_currency: party.default_currency,
    payment_terms_days: String(party.payment_terms_days ?? 0),
    status: party.status,
    credit_limit: party.credit_limit == null ? "" : String(party.credit_limit),
  });
  const [showAdv, setShowAdv] = useState(false);
  const [error, setError] = useState("");
  const canKind = allows("customers.classify");
  const canCredit = allows("receipts.create");
  const categories = useQuery(categoriesQuery);
  const currencies = useQuery(currenciesQuery);
  const individualCat = (c: { code_prefix: string }) => c.code_prefix === "IND";
  const cats = (categories.data ?? []).filter(
    (c) => (c.is_active || c.id === party.category_id) && individualCat(c) === party.is_individual,
  );
  const save = useMutation({
    mutationFn: async () => {
      if (kind === "company" && !ctype) throw new Error(COMPANY_TYPE_MISSING);
      if (name.trim().length < 2) throw new Error("اكتب الاسم");
      if (phone.replace(/\D/g, "").length < 7) throw new Error("اكتب رقم تليفون صحيح");
      const bad = extraProblem(kind, extra);
      if (bad) throw new Error(bad);
      const a: Record<string, string> = {
        category_id: adv.category_id,
        default_currency: adv.default_currency,
        payment_terms_days: adv.payment_terms_days.trim() || "0",
      };
      // the status is the general manager's only (owner 2026-12-03); cancelling is its own button
      if (canKind && adv.status !== party.status) a["status"] = adv.status;
      // the limit is sent only by finance, and only when it changed (the server guards it too)
      const oldLimit = party.credit_limit == null ? "" : String(party.credit_limit);
      if (canCredit && adv.credit_limit.trim() !== oldLimit)
        a["credit_limit"] = adv.credit_limit.trim();
      await updateCustomer(
        party.id,
        kind,
        ctype,
        name.trim(),
        phone.trim(),
        extraForUpdate(kind, extra),
        a,
      );
    },
    onSuccess: () => {
      toast.success("اتحفظت بيانات العميل");
      void qc.invalidateQueries({ queryKey: partyKeys.all });
      void qc.invalidateQueries({ queryKey: keyContactsKey(party.id, null) });
      void qc.invalidateQueries({ queryKey: ["md", "key-contacts"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const who = kind === "individual" ? "العميل" : kind === "authority" ? "الهيئة" : "الشركة";
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={`تعديل ${party.name}`}
      description="نفس بيانات «عميل جديد»، والمكتوب فيها هو المحفوظ. خانة تفضّيها = تتمسح."
      submitLabel="احفظ التعديلات"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <KindPick
        value={kind}
        onChange={setKind}
        locked={(k) => !canKind || (k === "individual") !== party.is_individual}
      />
      {!canKind && kind !== "individual" && (
        <p className="text-xs text-muted-foreground">
          نوع العميل بيغيّره المدير العام بس.
          {kind === "company" && ctype ? ` (${COMPANY_TYPE_LABEL[ctype]})` : ""}
        </p>
      )}
      {kind === "company" && canKind && <CompanyTypePick value={ctype} onChange={setCtype} />}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
        <TextField
          label={`اسم ${who}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={200}
        />
        <TextField
          label="التليفون"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
          maxLength={40}
          inputMode="tel"
          dir="ltr"
          placeholder="01xxxxxxxxx"
        />
      </div>
      <CustomerExtraFields kind={kind} value={extra} onChange={setExtra} />

      <section className="rounded-lg border">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-sm font-medium"
          aria-expanded={showAdv}
          onClick={() => setShowAdv((v) => !v)}
        >
          إعدادات متقدمة
          <ChevronDown className={showAdv ? "size-4 rotate-180" : "size-4"} aria-hidden />
        </button>
        {showAdv && (
          <div className="grid gap-3 border-t p-3 sm:grid-cols-2">
            <SelectField
              label="الفئة"
              value={adv.category_id}
              onChange={(e) => setAdv({ ...adv, category_id: e.target.value })}
              hint="الكود مش بيتغيّر لو غيّرت الفئة."
            >
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code_prefix})
                </option>
              ))}
            </SelectField>
            <SelectField
              label="عملة التعامل"
              value={adv.default_currency}
              onChange={(e) => setAdv({ ...adv, default_currency: e.target.value })}
            >
              {(currencies.data ?? [])
                .filter((c) => c.is_active || c.code === adv.default_currency)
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
              value={adv.payment_terms_days}
              onChange={(e) => setAdv({ ...adv, payment_terms_days: e.target.value })}
              dir="ltr"
            />
            <TextField
              label="حد الائتمان"
              type="number"
              min={0}
              step="0.01"
              value={adv.credit_limit}
              onChange={(e) => setAdv({ ...adv, credit_limit: e.target.value })}
              dir="ltr"
              disabled={!canCredit}
              hint={canCredit ? "فاضي = من غير حد" : "بتحدده الحسابات بس"}
            />
            {canKind && (
              <SelectField
                label="الحالة"
                value={adv.status}
                onChange={(e) => setAdv({ ...adv, status: e.target.value })}
                hint="للمدير العام بس. الإلغاء من زرار «إلغاء العميل» في صفحته."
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
        )}
      </section>
      <FormError message={error} />
    </FormDialog>
  );
}
