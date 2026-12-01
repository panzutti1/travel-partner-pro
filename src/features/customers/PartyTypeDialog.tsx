// «غيّر النوع» beside «عدّل بياناته» on the customer and supplier pages (owner 2026-12-01): the kind as a customer
// (GM only), «اعمله عميل كمان» (with his kind), «اعمله مورد كمان» (the «إضافة مورد» form on the same party,
// contracting / GM) and taking one side away (GM only, only when nothing is open on it, reason required).
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, CircleAlert, Store, Users } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loading, TextField } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { contactsQuery, partyKeys, partyQuery } from "@/features/master-data/api";
import { supplierTypesLabel } from "@/features/master-data/model";
import { CompanyDialog } from "@/features/suppliers/CompanyForm";
import { emptyCompany } from "@/features/suppliers/company";
import { supplierKeys } from "@/features/suppliers/api";
import {
  customerKeys,
  makeCustomer,
  removeSide,
  setCustomerKind,
  sideBlockers,
  type ClassifyKind,
  type PartySide,
} from "./api";
import { customerFormFrom, type SavedContact } from "./create";
import { KIND_CHOICES, kindOf, sidesLabel, typeActions, type TypeParty } from "./party-type";

export function usePartyTypePerms() {
  const { allows } = useAuth();
  return {
    classify: allows("customers.classify"),
    supplierEdit: allows("suppliers.edit"),
    customerAdd:
      allows("customers.create") ||
      allows("customers.edit") ||
      allows("suppliers.edit") ||
      allows("customers.classify"),
  };
}

export function PartyTypeDialog({
  id,
  from,
  onClose,
}: {
  id: string;
  /** the page it was opened from: losing that side moves to the other page */
  from: PartySide;
  onClose: () => void;
}) {
  const party = useQuery(partyQuery(id));
  const contacts = useQuery(contactsQuery(id));
  const can = usePartyTypePerms();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [kind, setKind] = useState<ClassifyKind | null>(null);
  const [supplierForm, setSupplierForm] = useState(false);
  const [drop, setDrop] = useState<PartySide | null>(null);
  const [error, setError] = useState("");

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: partyKeys.all });
    void qc.invalidateQueries({ queryKey: customerKeys.one(id) });
    void qc.invalidateQueries({ queryKey: customerKeys.list });
    void qc.invalidateQueries({ queryKey: supplierKeys.all });
  };
  const p = party.data as (TypeParty & { name: string; supplier_types: string[] }) | undefined;
  const current = p ? kindOf(p) : null;
  const picked = kind ?? current;
  const act = p ? typeActions(p, can) : null;

  const save = useMutation({
    mutationFn: async () => {
      if (!p || !picked) throw new Error("اختار النوع");
      if (p.is_customer) await setCustomerKind(id, picked);
      else await makeCustomer(id, picked);
    },
    onSuccess: () => {
      toast.success(p?.is_customer ? "اتغيّر نوع العميل" : "بقى عميل كمان");
      setKind(null);
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  if (supplierForm && p) {
    const f = customerFormFrom(p as never, (contacts.data ?? []) as unknown as SavedContact[]);
    return (
      <CompanyDialog
        party={id}
        initial={{
          ...emptyCompany(),
          name: p.name,
          phone: f.phone,
          email: f.extra.email,
          contactName: f.extra.contact_name,
          contactPhone: f.extra.contact_phone,
          isCustomer: true,
          wasCustomer: true,
        }}
        title={`اعمل ${p.name} مورد كمان — بيورّدلنا إيه؟`}
        onClose={() => setSupplierForm(false)}
        onSaved={() => {
          toast.success("بقى مورد كمان — نفس الحساب ونفس الكود");
          refresh();
          setSupplierForm(false);
        }}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl" dir="rtl">
        <DialogHeader>
          <DialogTitle>غيّر النوع{p ? ` — ${p.name}` : ""}</DialogTitle>
          <DialogDescription>
            {p ? `دلوقتي: ${sidesLabel(p)}. ` : ""}نفس الحساب ونفس الكود، والتاريخ كله بيفضل محفوظ.
          </DialogDescription>
        </DialogHeader>
        {!p || !act ? (
          party.error ? (
            <FormError message={party.error.message} />
          ) : (
            <Loading label="جارٍ التحميل" />
          )
        ) : drop ? (
          <DropSide
            id={id}
            side={drop}
            onBack={() => setDrop(null)}
            onDone={() => {
              refresh();
              setDrop(null);
              if (drop === from) {
                onClose();
                void navigate(
                  from === "customer"
                    ? { to: "/suppliers", search: { id } as never }
                    : { to: "/customer", search: { id } as never },
                );
              }
            }}
          />
        ) : (
          <div className="grid gap-4">
            <section className="rounded-lg border p-3">
              <h3 className="mb-2 flex items-center gap-2 font-semibold">
                <Users className="size-4 text-primary" aria-hidden /> كعميل
              </h3>
              {p.is_individual ? (
                <p className="text-sm text-muted-foreground">
                  عميل فرد — الفرد بيفضل فرد، ومينفعش يبقى مورد من هنا.
                </p>
              ) : p.is_customer || act.makeCustomer ? (
                <>
                  {!p.is_customer && (
                    <p className="mb-2 text-sm text-muted-foreground">
                      مش عميل. اختار نوعه واعمله عميل كمان.
                    </p>
                  )}
                  <div
                    role="radiogroup"
                    aria-label="نوع العميل"
                    className="grid gap-2 sm:grid-cols-3"
                  >
                    {KIND_CHOICES.map((c) => {
                      const editable = p.is_customer ? act.changeKind : act.makeCustomer;
                      return (
                        <button
                          key={c.k}
                          type="button"
                          role="radio"
                          aria-checked={picked === c.k}
                          disabled={!editable && picked !== c.k}
                          onClick={() => editable && setKind(c.k)}
                          className={cn(
                            "rounded-lg border p-2.5 text-start text-sm transition-colors disabled:opacity-45",
                            picked === c.k
                              ? "border-primary bg-primary/8 ring-1 ring-primary"
                              : "hover:border-primary/50",
                          )}
                        >
                          <span className="flex items-center gap-1.5 font-semibold">
                            {picked === c.k && (
                              <Check className="size-3.5 text-primary" aria-hidden />
                            )}
                            {c.label}
                          </span>
                          <span className="block text-xs text-muted-foreground">{c.hint}</span>
                        </button>
                      );
                    })}
                  </div>
                  {p.is_customer && !act.changeKind && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      نوع العميل بيغيّره المدير العام بس.
                    </p>
                  )}
                  {(p.is_customer
                    ? act.changeKind && kind && kind !== current
                    : act.makeCustomer) && (
                    <Button
                      className="mt-3"
                      disabled={!picked || save.isPending}
                      onClick={() => {
                        setError("");
                        save.mutate();
                      }}
                    >
                      {p.is_customer ? "احفظ النوع" : "اعمله عميل كمان"}
                    </Button>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">مش عميل.</p>
              )}
              {act.dropCustomer && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 text-destructive"
                  onClick={() => setDrop("customer")}
                >
                  شيل صفة العميل
                </Button>
              )}
            </section>

            <section className="rounded-lg border p-3">
              <h3 className="mb-2 flex items-center gap-2 font-semibold">
                <Store className="size-4 text-primary" aria-hidden /> كمورد
              </h3>
              {p.is_supplier ? (
                <p className="text-sm">
                  مورد{p.supplier_types.length ? `: ${supplierTypesLabel(p.supplier_types)}` : ""}
                </p>
              ) : act.makeSupplier ? (
                <>
                  <p className="mb-2 text-sm text-muted-foreground">
                    مش مورد. هيتفتح فورم «إضافة مورد» على نفس الحساب، بالاسم والتليفون جاهزين،
                    وتختار بيورّدلنا إيه.
                  </p>
                  <Button variant="outline" onClick={() => setSupplierForm(true)}>
                    <Building2 aria-hidden /> اعمله مورد كمان
                  </Button>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {p.is_individual
                    ? "الفرد مينفعش يبقى مورد من هنا."
                    : "مش مورد. إضافة الموردين للتعاقدات والمدير العام."}
                </p>
              )}
              {act.dropSupplier && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 text-destructive"
                  onClick={() => setDrop("supplier")}
                >
                  شيل صفة المورد
                </Button>
              )}
            </section>
            <FormError message={error} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** taking a side away: what keeps it open first; then the reason and the confirmation */
function DropSide({
  id,
  side,
  onBack,
  onDone,
}: {
  id: string;
  side: PartySide;
  onBack: () => void;
  onDone: () => void;
}) {
  const check = useQuery({
    queryKey: ["md", "party-side-check", id, side],
    queryFn: () => sideBlockers(id, side),
    staleTime: 0,
  });
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const run = useMutation({
    mutationFn: () => removeSide(id, side, reason.trim()),
    onSuccess: () => {
      toast.success(side === "customer" ? "اتشالت صفة العميل" : "اتشالت صفة المورد");
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const word = side === "customer" ? "العميل" : "المورد";
  return (
    <div className="grid gap-3">
      <h3 className="font-semibold">شيل صفة {word}</h3>
      {check.isLoading ? (
        <Loading label="بنشوف لو فيه حاجة مفتوحة" />
      ) : check.error ? (
        <FormError message={check.error.message} />
      ) : check.data && check.data.length ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <p className="mb-1 flex items-center gap-1.5 font-semibold text-destructive">
            <CircleAlert className="size-4" aria-hidden /> مينفعش دلوقتي:
          </p>
          <ul className="list-disc ps-5">
            {check.data.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            مفيش حجوزات شغالة ولا فلوس مفتوحة على الجانب ده. الحجوزات والكشوف القديمة بتفضل محفوظة،
            وتقدر ترجّعه
            {side === "customer" ? " عميل" : " مورد"} تاني بعدين.
            {side === "supplier" ? " خدماته كمورد هتتوقف." : ""}
          </p>
          <TextField
            label="السبب"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            maxLength={500}
          />
        </>
      )}
      <FormError message={error} />
      <div className="flex gap-2">
        {check.data && check.data.length === 0 && (
          <Button
            variant="destructive"
            disabled={reason.trim().length < 3 || run.isPending}
            onClick={() => {
              setError("");
              run.mutate();
            }}
          >
            شيل صفة {word}
          </Button>
        )}
        <Button variant="outline" onClick={onBack} disabled={run.isPending}>
          رجوع
        </Button>
      </div>
    </div>
  );
}
