// Add / edit one lead (owner 2026-11-21). The phone is the key: the same phone twice is refused by the server.
import { useState } from "react";
import { Building2, ContactRound, MapPin, NotebookPen, UserRound } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { FormDialog } from "@/components/app/FormDialog";
import { Field, NativeSelect, TextField } from "@/components/app/ui";
import { Textarea } from "@/components/ui/textarea";
import { FormError } from "@/features/master-data/components";
import { crmKeys, saveLead } from "./api";
import { KIND_LABEL, type Lead, type LeadDetail, type LeadKind } from "./model";

type Form = {
  company: string;
  kind: LeadKind;
  contact_name: string;
  contact_job: string;
  phone: string;
  phone2: string;
  email: string;
  city: string;
  address: string;
  source: string;
  interest: string;
  notes: string;
  owner_id: string;
};

const fromLead = (l: Lead | null, me: string): Form => ({
  company: l?.company ?? "",
  kind: l?.kind ?? "company",
  contact_name: l?.contact_name ?? "",
  contact_job: l?.contact_job ?? "",
  phone: l?.phone ?? "",
  phone2: l?.phone2 ?? "",
  email: l?.email ?? "",
  city: l?.city ?? "",
  address: l?.address ?? "",
  source: l?.source ?? "",
  interest: l?.interest ?? "",
  notes: l?.notes ?? "",
  owner_id: l ? (l.owner_id ?? "") : me,
});

export function LeadForm({
  lead,
  canManage,
  staff,
  me = "",
  onClose,
  onSaved,
}: {
  lead: LeadDetail | null;
  canManage: boolean;
  staff: { id: string; name: string }[];
  me?: string;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(() => fromLead(lead, me));
  const [error, setError] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = useMutation({
    mutationFn: () => {
      if (f.company.trim().length < 2) throw new Error("اكتب اسم الشركة / العميل");
      if (f.phone.replace(/\D/g, "").length < 7) throw new Error("اكتب رقم تليفون صحيح");
      const p: Record<string, unknown> = { ...f };
      if (!canManage || lead) delete p["owner_id"];
      else p["owner_id"] = f.owner_id || null;
      return saveLead(lead?.id ?? null, p);
    },
    onSuccess: (d) => {
      toast.success(lead ? "اتحفظ" : "اتضاف العميل المحتمل");
      qc.setQueryData(crmKeys.lead(d.id), d);
      void qc.invalidateQueries({ queryKey: crmKeys.list });
      onSaved?.(d.id);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && !save.isPending && onClose()}
      title={lead ? "تعديل بيانات العميل المحتمل" : "عميل محتمل جديد"}
      description="الاسم والتليفون بس هما المطلوبين. نفس الرقم مينفعش يتسجل مرتين."
      submitLabel={lead ? "احفظ" : "ضيفه"}
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <section className="space-y-3 rounded-2xl border border-primary/20 bg-muted/10 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold"><Building2 className="size-4 text-primary" /> بيانات العميل الأساسية</h3>
          <span className="text-xs text-muted-foreground">الاسم والتليفون مطلوبين</span>
        </div>
        <div role="radiogroup" aria-label="النوع" className="grid grid-cols-3 gap-2">
        {(Object.keys(KIND_LABEL) as LeadKind[]).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={f.kind === k}
            onClick={() => set("kind", k)}
            className={cn(
              "min-h-11 rounded-xl border px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary",
              f.kind === k
                ? "border-primary bg-primary/10 font-semibold ring-1 ring-primary"
                : "hover:bg-muted",
            )}
          >
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={f.kind === "individual" ? "الاسم" : "اسم الشركة / الجهة"}
          value={f.company}
          onChange={(e) => set("company", e.target.value)}
          maxLength={200}
          required
          autoFocus
        />
        <TextField
          label="التليفون"
          value={f.phone}
          onChange={(e) => set("phone", e.target.value)}
          maxLength={40}
          inputMode="tel"
          dir="ltr"
          required
          placeholder="01xxxxxxxxx"
        />
      </div>
      </section>
      <section className="space-y-3 rounded-2xl border border-primary/15 bg-muted/5 p-4">
        <h3 className="flex items-center gap-2 text-sm font-bold"><ContactRound className="size-4 text-primary" /> الشخص المسؤول ووسائل التواصل</h3>
        <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="اسم المسؤول"
          value={f.contact_name}
          onChange={(e) => set("contact_name", e.target.value)}
          maxLength={120}
        />
        <TextField
          label="وظيفته"
          value={f.contact_job}
          onChange={(e) => set("contact_job", e.target.value)}
          maxLength={120}
        />
        <TextField
          label="تليفون تاني"
          value={f.phone2}
          onChange={(e) => set("phone2", e.target.value)}
          maxLength={40}
          inputMode="tel"
          dir="ltr"
        />
        <TextField
          label="الإيميل"
          value={f.email}
          onChange={(e) => set("email", e.target.value)}
          maxLength={200}
          type="email"
          dir="ltr"
        />
        </div>
      </section>
      <section className="space-y-3 rounded-2xl border border-primary/15 bg-muted/5 p-4">
        <h3 className="flex items-center gap-2 text-sm font-bold"><MapPin className="size-4 text-primary" /> الموقع والمصدر والاهتمامات</h3>
        <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="المدينة"
          value={f.city}
          onChange={(e) => set("city", e.target.value)}
          maxLength={80}
        />
        <TextField
          label="المصدر"
          hint="جه منين: شيت معرض، فيسبوك، ترشيح…"
          value={f.source}
          onChange={(e) => set("source", e.target.value)}
          maxLength={80}
        />
        <TextField
          label="العنوان"
          value={f.address}
          onChange={(e) => set("address", e.target.value)}
          maxLength={300}
          className="sm:col-span-2"
        />
        <TextField
          label="مهتم بإيه"
          hint="فنادق، عمرة، رحلات موظفين، مؤتمرات…"
          value={f.interest}
          onChange={(e) => set("interest", e.target.value)}
          maxLength={300}
          className="sm:col-span-2"
        />
        </div>
      </section>
      <section className="space-y-3 rounded-2xl border border-primary/15 bg-muted/5 p-4">
        <h3 className="flex items-center gap-2 text-sm font-bold"><NotebookPen className="size-4 text-primary" /> ملاحظات إضافية</h3>
      <Field label="ملاحظات">
        <Textarea
          value={f.notes}
          onChange={(e) => set("notes", e.target.value)}
          rows={2}
          maxLength={2000}
        />
      </Field>
      </section>
      {canManage && !lead && (
        <section className="space-y-3 rounded-2xl border border-primary/15 bg-muted/5 p-4">
        <h3 className="flex items-center gap-2 text-sm font-bold"><UserRound className="size-4 text-primary" /> توزيع العميل</h3>
        <Field label="الموظف المسؤول عنه">
          <NativeSelect value={f.owner_id} onChange={(e) => set("owner_id", e.target.value)}>
            <option value="">— مش متوزع —</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        </section>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}
