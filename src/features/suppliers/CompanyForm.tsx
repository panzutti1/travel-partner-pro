// «شركة» form (owner 2026-11-16): one company, many services. Used by «إضافة مورد», the supplier page
// («عدّل البيانات والخدمات») and «+ شركة مش موجودة» inside every «خارجي» step of a new booking.
import type React from "react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { currenciesQuery } from "@/features/master-data/api";
import { KIND_CHOICES } from "@/features/customers/party-type";
import { companyQueryKeys, saveCompanyFull } from "./api";
import {
  CONFIRM_VIA,
  OFFERS,
  companyProblem,
  emptyCompany,
  newRow,
  offers,
  toggleOffer,
  type CompanyDraft,
  type Offer,
  type ServiceKind,
  type SvcRow,
} from "./company";

const ROW_HINT: Partial<Record<ServiceKind, string>> = {
  transport: "خطوط النقل",
  flight: "خطوط الطيران (اختياري)",
  visa: "الدول",
  daytrip: "أنواع الرحلات",
  umrah: "البرامج (اختياري)",
  hajj: "البرامج (اختياري)",
  other: "بيقدم إيه بالظبط",
};

export function CompanyFields({
  d,
  set,
}: {
  d: CompanyDraft;
  set: (f: (x: CompanyDraft) => CompanyDraft) => void;
}) {
  const currencies = useQuery(currenciesQuery);
  const on = offers(d);
  const p = (patch: Partial<CompanyDraft>) => set((x) => ({ ...x, ...patch }));
  const row = (key: number, patch: Partial<SvcRow>) =>
    set((x) => ({
      ...x,
      services: x.services.map((s) => (s.key === key ? { ...s, ...patch } : s)),
    }));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="اسم الشركة"
          value={d.name}
          onChange={(e) => p({ name: e.target.value })}
          maxLength={200}
          required
          className="sm:col-span-2"
        />
        <TextField
          label="تليفون الشركة"
          dir="ltr"
          inputMode="tel"
          value={d.phone}
          onChange={(e) => p({ phone: e.target.value })}
          maxLength={40}
          required
        />
        <TextField
          label="البريد الإلكتروني (اختياري)"
          dir="ltr"
          type="email"
          value={d.email}
          onChange={(e) => p({ email: e.target.value })}
          maxLength={200}
        />
        <TextField
          label="الشخص المسؤول (اختياري)"
          value={d.contactName}
          onChange={(e) => p({ contactName: e.target.value })}
          maxLength={120}
          placeholder="أ. سامي — الحجوزات"
        />
        <TextField
          label="رقمه (اختياري)"
          dir="ltr"
          inputMode="tel"
          value={d.contactPhone}
          onChange={(e) => p({ contactPhone: e.target.value })}
          maxLength={40}
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">بنتعامل معاها إزاي؟</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["external", "خارجي", "مفيش أسعار عندنا — بنكلمهم وناخد السعر كل مرة"],
              ["contracted", "متعاقدين معاها", "أسعار أو عروض ثابتة متسجلة عندنا"],
            ] as const
          ).map(([v, label, hint]) => (
            <label
              key={v}
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm",
                d.deal === v && "border-primary bg-primary/5",
              )}
            >
              <input
                type="radio"
                name="deal"
                className="mt-1 accent-[var(--primary)]"
                checked={d.deal === v}
                onChange={() => p({ deal: v })}
              />
              <span>
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">
          الشركة بتقدم إيه؟ (اختار كل اللي ينطبق)
        </legend>
        <div className="flex flex-wrap gap-2">
          {OFFERS.map(([o, label, hint]) => (
            <label
              key={o}
              title={hint}
              className={cn(
                "flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm",
                on.has(o) && "border-primary bg-primary/10 text-primary",
              )}
            >
              <input
                type="checkbox"
                className="size-3.5 accent-[var(--primary)]"
                checked={on.has(o)}
                onChange={(e) => set((x) => toggleOffer(x, o, e.target.checked))}
              />
              {label}
            </label>
          ))}
        </div>
        {d.agent && (
          <p className="text-xs text-muted-foreground">
            وسيط فنادق: هتظهر في «الشركة الوسيط» لما تحجز فندق خارجي أو تسجل فندق عن طريقها.
          </p>
        )}
        {OFFERS.filter(([o]) => o !== "agent" && on.has(o)).map(([o, label]) => {
          const kind = o as ServiceKind;
          const rows = d.services.filter((s) => s.kind === kind);
          return (
            <div key={o} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  {label} — <span className="text-muted-foreground">{ROW_HINT[kind]}</span>
                </span>
                {kind !== "visa" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => set((x) => ({ ...x, services: [...x.services, newRow(kind)] }))}
                  >
                    <Plus className="size-4" /> سطر
                  </Button>
                )}
              </div>
              {rows.map((s) => (
                <div key={s.key} className="flex flex-wrap items-end gap-2">
                  {kind === "transport" || kind === "flight" ? (
                    <>
                      <TextField
                        label="من"
                        value={s.from}
                        onChange={(e) => row(s.key, { from: e.target.value })}
                        placeholder={kind === "flight" ? "القاهرة" : "جدة"}
                        className="min-w-0 flex-1"
                      />
                      <TextField
                        label="إلى"
                        value={s.to}
                        onChange={(e) => row(s.key, { to: e.target.value })}
                        placeholder={kind === "flight" ? "جدة" : "مكة"}
                        className="min-w-0 flex-1"
                      />
                    </>
                  ) : kind === "visa" ? (
                    <TextField
                      label="الدول (افصل بفاصلة)"
                      value={s.countries}
                      onChange={(e) => row(s.key, { countries: e.target.value })}
                      placeholder="السعودية، الإمارات، تركيا"
                      className="min-w-0 flex-1"
                    />
                  ) : (
                    <TextField
                      label={kind === "daytrip" ? "نوع الرحلة" : "الوصف"}
                      value={s.title}
                      onChange={(e) => row(s.key, { title: e.target.value })}
                      placeholder={kind === "daytrip" ? "يخت، سفاري، غطس…" : ""}
                      maxLength={200}
                      className="min-w-0 flex-1"
                    />
                  )}
                  {rows.length > 1 && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="شيل السطر"
                      onClick={() =>
                        set((x) => ({ ...x, services: x.services.filter((y) => y.key !== s.key) }))
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          );
        })}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="عملة التعامل"
          value={d.currency}
          onChange={(e) => p({ currency: e.target.value })}
        >
          {(currencies.data ?? [{ code: "EGP", name_ar: "جنيه مصري", is_active: true }])
            .filter((c) => c.is_active || c.code === d.currency)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name_ar}
              </option>
            ))}
        </SelectField>
        <SelectField
          label="بيأكدوا الحجز إزاي"
          value={d.confirmVia}
          onChange={(e) => p({ confirmVia: e.target.value })}
        >
          {CONFIRM_VIA.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="التأكيد بياخد كام ساعة"
          type="number"
          min={0}
          max={720}
          inputMode="numeric"
          value={d.confirmHours}
          onChange={(e) => p({ confirmHours: e.target.value })}
          placeholder="مثلاً 24"
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-[var(--primary)]"
          checked={d.isCustomer}
          onChange={(e) => p({ isCustomer: e.target.checked })}
        />
        الشركة دي كمان بتحجز عندنا (عميل)
      </label>
      {d.isCustomer && !d.wasCustomer && (
        <div role="radiogroup" aria-label="نوعه كعميل" className="grid gap-2 ps-6 sm:grid-cols-3">
          {KIND_CHOICES.map((c) => (
            <button
              key={c.k}
              type="button"
              role="radio"
              aria-checked={d.customerKind === c.k}
              onClick={() => p({ customerKind: c.k })}
              className={cn(
                "rounded-lg border p-2 text-start text-sm transition-colors",
                d.customerKind === c.k
                  ? "border-primary bg-primary/8 ring-1 ring-primary"
                  : "hover:border-primary/50",
              )}
            >
              <span className="block font-semibold">{c.label}</span>
              <span className="block text-xs text-muted-foreground">{c.hint}</span>
            </button>
          ))}
        </div>
      )}
      <TextField
        label="ملاحظات (اختياري)"
        value={d.notes}
        onChange={(e) => p({ notes: e.target.value })}
        maxLength={2000}
      />
    </div>
  );
}

/** Add (party = null) or edit a company in a dialog. */
export function CompanyDialog({
  party,
  initial,
  title,
  onClose,
  onSaved,
}: {
  party: string | null;
  initial: CompanyDraft;
  title: string;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState("");
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => saveCompanyFull(party, d),
    onSuccess: (id) => {
      toast.success(party ? "اتحفظت بيانات الشركة" : "اتضافت الشركة");
      for (const k of companyQueryKeys) void qc.invalidateQueries({ queryKey: [...k] });
      onSaved?.(id);
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          شركة واحدة ممكن تقدم أكتر من خدمة. الورق وحسابات التحويل من صفحة المورد.
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const bad = companyProblem(d);
            if (bad) return setError(bad);
            setError("");
            save.mutate();
          }}
        >
          <CompanyFields d={d} set={setD} />
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "جارٍ الحفظ…" : party ? "حفظ التعديل" : "إضافة الشركة"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * «+ شركة مش موجودة» for a «خارجي» step: contracting only (suppliers.create). The new company comes
 * with the service already ticked (and the route / country of the booking), and gets picked.
 */
export function QuickAddCompany({
  offer,
  preset,
  onAdded,
  className,
  label,
}: {
  offer: Offer;
  preset?: Partial<SvcRow>;
  onAdded: (id: string) => void;
  className?: string;
  /** the button's content (the flight card has its own words) */
  label?: React.ReactNode;
}) {
  const { allows } = useAuth();
  const [open, setOpen] = useState(false);
  if (!allows("suppliers.create")) return null;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={className}
        onClick={() => setOpen(true)}
      >
        {label ?? (
          <>
            <UserPlus className="size-4" /> شركة مش موجودة
          </>
        )}
      </Button>
      {open && (
        <CompanyDialog
          party={null}
          initial={emptyCompany(offer, preset)}
          title="إضافة شركة جديدة"
          onClose={() => setOpen(false)}
          onSaved={onAdded}
        />
      )}
    </>
  );
}
