// «عميل جديد» (owner 2026-11-19): pick «شركة / هيئة / فرد» first, then the name, the phone and the data we need.
// Saved with `customer_create`; a customer that already exists (same company name, or same person + phone)
// is reused and only its empty fields are filled.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Landmark, UserRound } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError, useDebounced } from "@/features/master-data/components";
import {
  createCustomer,
  findCustomers,
  type CompanyType,
  type CustomerKind,
  type FoundCustomer,
} from "@/features/new-booking/api";
import { COMPANY_TYPE_MISSING, CompanyTypePick } from "./CompanyTypePick";
import { KIND_LABEL } from "@/features/new-booking/CustomerSection";
import { CustomerExtraFields } from "./CustomerExtraFields";
import { CompanyDialog } from "@/features/suppliers/CompanyForm";
import { emptyCompany } from "@/features/suppliers/company";
import { EMPTY_EXTRA, extraPayload, extraProblem, type CustomerExtra } from "./create";

const KINDS: { k: CustomerKind; hint: string; Icon: typeof Building2 }[] = [
  { k: "company", hint: "شركة سياحة، أو شركة بتسفّر موظفيها", Icon: Building2 },
  { k: "authority", hint: "جهة حكومية، نقابة، جمعية، جامعة", Icon: Landmark },
  { k: "individual", hint: "شخص بيحجز لنفسه أو لعيلته", Icon: UserRound },
];

/** «شركة / هيئة / فرد» — shared by «عميل جديد» and «تعديل بيانات العميل». `locked` kinds can't be picked. */
export function KindPick({
  value,
  onChange,
  locked,
}: {
  value: CustomerKind | null;
  onChange: (k: CustomerKind) => void;
  locked?: (k: CustomerKind) => boolean;
}) {
  return (
    <div role="radiogroup" aria-label="نوع العميل" className="grid gap-2 sm:grid-cols-3">
      {KINDS.map(({ k, hint, Icon }) => {
        const off = Boolean(locked?.(k)) && value !== k;
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={value === k}
            disabled={off}
            onClick={() => onChange(k)}
            className={cn(
              "flex items-center gap-3 rounded-xl border p-3 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-45",
              value === k
                ? "border-primary bg-primary/8 ring-1 ring-primary"
                : "hover:border-primary/50",
            )}
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{KIND_LABEL[k]}</span>
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function CustomerCreateDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (c: FoundCustomer) => void;
}) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<CustomerKind | null>(null);
  const [ctype, setCtype] = useState<CompanyType | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [extra, setExtra] = useState<CustomerExtra>(EMPTY_EXTRA);
  const [error, setError] = useState("");
  // «هو كمان مورد» (owner 2026-12-01: optional at creation): after saving, the «إضافة مورد» form on the same party
  const canSupplier = useAuth().allows("suppliers.edit");
  const [alsoSupplier, setAlsoSupplier] = useState(false);
  const [supplierFor, setSupplierFor] = useState<FoundCustomer | null>(null);
  const q = useDebounced(
    kind === "individual" ? phone.replace(/\D/g, "") || name : name,
    300,
  ).trim();
  const similar = useQuery({
    queryKey: ["nb", "find", kind, q],
    queryFn: () => findCustomers(kind!, q),
    enabled: Boolean(kind) && q.length >= 3,
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!kind) throw new Error("اختار نوع العميل: شركة / هيئة / فرد");
      if (kind === "company" && !ctype) throw new Error(COMPANY_TYPE_MISSING);
      if (name.trim().length < 2) throw new Error("اكتب الاسم");
      if (phone.replace(/\D/g, "").length < 7) throw new Error("اكتب رقم تليفون صحيح");
      const bad = extraProblem(kind, extra);
      if (bad) throw new Error(bad);
      return createCustomer(kind, name.trim(), phone.trim(), extraPayload(kind, extra), ctype);
    },
    onSuccess: (c) => {
      toast.success(c.existed ? "العميل كان متسجل — اتكملت بياناته" : "اتسجل العميل");
      void qc.invalidateQueries({ queryKey: ["hb", "customers"] });
      if (alsoSupplier && kind !== "individual") setSupplierFor(c);
      else onSaved(c);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر تسجيل العميل"),
  });
  const who = kind === "individual" ? "العميل" : kind === "authority" ? "الهيئة" : "الشركة";
  const matches = (similar.data ?? []).slice(0, 4);
  if (supplierFor)
    return (
      <CompanyDialog
        party={supplierFor.id}
        initial={{
          ...emptyCompany(),
          name: supplierFor.name,
          phone: supplierFor.phone || phone.trim(),
          email: extra.email.trim(),
          contactName: extra.contact_name.trim(),
          contactPhone: extra.contact_phone.trim(),
          isCustomer: true,
          wasCustomer: true,
        }}
        title={`${supplierFor.name} مورد كمان — بيورّدلنا إيه؟`}
        onClose={() => {
          toast.message(
            "لو ما كمّلتش بيانات المورد، تقدر تكمّلها بعدين من «غيّر النوع» في صفحة العميل.",
          );
          onSaved(supplierFor);
        }}
        onSaved={() => toast.success("بقى عميل ومورد — نفس الحساب ونفس الكود")}
      />
    );
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="عميل جديد"
      description="اختار النوع الأول، وبعدين الاسم والتليفون. الباقي اختياري بس بيفيد في الكشوف والفواتير."
      submitLabel="سجّل العميل"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <KindPick value={kind} onChange={setKind} />
      {kind === "company" && <CompanyTypePick value={ctype} onChange={setCtype} />}
      {kind && (
        <>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
            <TextField
              label={`اسم ${who}`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={200}
              autoFocus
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
          {matches.length > 0 && (
            <div role="status" className="rounded-md border border-warn/40 bg-warn/10 p-3 text-sm">
              <p className="font-medium">فيه عملاء قريبين — اتأكد إنه مش واحد منهم:</p>
              <ul className="mt-1 list-inside list-disc">
                {matches.map((m) => (
                  <li key={m.id}>
                    {m.name}{" "}
                    <span dir="ltr">
                      ({m.code}
                      {m.phone ? ` · ${m.phone}` : ""})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <CustomerExtraFields kind={kind} value={extra} onChange={setExtra} />
          {kind !== "individual" && canSupplier && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={alsoSupplier}
                onChange={(e) => setAlsoSupplier(e.target.checked)}
              />
              {who === "الهيئة" ? "الهيئة" : "الشركة"} دي كمان مورد لينا (بعد الحفظ هتختار بتورّدلنا
              إيه) — اختياري
            </label>
          )}
        </>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}
