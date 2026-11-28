import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Pencil, Phone, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { PaymentTermsField } from "@/features/finance-desk/components";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { FormError, NoAccess, useDebounced } from "@/features/master-data/components";
import {
  saveServiceSupplier,
  serviceSuppliersQuery,
  servicesOf,
  type ServiceKind,
  type ServiceSupplier,
  type SupplierService,
} from "@/features/hotel-bookings/api";
import { SERVICE_KINDS, SERVICE_KIND_ORDER, serviceLine } from "@/features/hotel-bookings/model";
import { StopsEditor } from "@/features/hotel-bookings/StopsEditor";
import { SchedulesEditor } from "@/features/hotel-bookings/SchedulesEditor";
import { TermsEditor } from "@/features/payments/TermsEditor";
import { RequirementsPanel } from "@/features/booking-docs/RequirementsPanel";
import { RequirementsEditor } from "@/features/booking-docs/RequirementsEditor";
import type { ReqKind } from "@/features/booking-docs/api";

export const Route = createFileRoute("/_authenticated/service-suppliers")({
  head: () => ({
    meta: [
      { title: "موردو الخدمات — Valley X" },
      {
        name: "description",
        content: "تسجيل شركات الطيران والحج والعمرة والتأشيرات والنقل وخدماتها.",
      },
    ],
  }),
  component: ServiceSuppliersPage,
});

function ServiceSuppliersPage() {
  const { allows } = useAuth();
  const canSee = allows("suppliers.view") || allows("hotel_bookings.manage");
  const canCreate = allows("suppliers.create");
  const canEdit = allows("suppliers.edit");
  const [kind, setKind] = useState<ServiceKind | null>(null);
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const list = useQuery({
    ...serviceSuppliersQuery({ kind, q, country: "", from: "", to: "" }),
    enabled: canSee,
  });
  const [editing, setEditing] = useState<ServiceSupplier | "new" | null>(null);
  const navigate = useNavigate();
  if (!canSee) return <NoAccess what="موردي الخدمات" />;
  return (
    <>
      <PageHeader
        title="موردو الخدمات"
        description="سجّل كل شركة وخدماتها: طيران، حج، عمرة، تأشيرات (بالدول)، نقل (من/إلى). السعر لا يُسجل هنا — فريق الحجوزات يتصل بالشركة ويسجل التكلفة في كل حجز."
        actions={
          canCreate ? (
            <Button onClick={() => void navigate({ to: "/add-supplier" })}>
              <Plus className="size-4" /> إضافة مورد
            </Button>
          ) : undefined
        }
      />
      {allows("suppliers.view") && (
        <RequirementsPanel canEdit={canEdit || allows("rates.manage") || allows("hotels.manage")} />
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="نوع الخدمة">
          {[null, ...SERVICE_KIND_ORDER].map((k) => (
            <button
              key={k ?? "all"}
              type="button"
              onClick={() => setKind(k)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                kind === k ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
              )}
            >
              {k ? SERVICE_KINDS[k] : "الكل"}
            </button>
          ))}
        </div>
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="بحث عن مورد"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="اسم الشركة أو التليفون"
            className="h-10 pe-9"
          />
        </label>
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل الموردين" />
      ) : list.data.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          لا يوجد موردو خدمات بعد.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="p-3 text-start font-medium">الشركة</th>
                <th className="p-3 text-start font-medium">التليفون</th>
                <th className="p-3 text-start font-medium">الخدمات</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.data.map((s) => (
                <tr key={s.party_id}>
                  <td className="p-3">
                    <p className="font-medium">
                      <SupplierLink id={s.party_id} name={s.name} />
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <span dir="ltr">{s.code}</span>
                      {s.also_customer && " · عميل أيضًا"}
                    </p>
                    <PaymentTermsField
                      party={s.party_id}
                      compact
                      canEdit={canEdit || allows("transfer_requests.execute")}
                    />
                  </td>
                  <td className="p-3" dir="ltr">
                    {s.phone && (
                      <a
                        href={`tel:${s.phone}`}
                        className="inline-flex items-center gap-1 text-primary"
                      >
                        <Phone className="size-3" /> {s.phone}
                      </a>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {servicesOf(s)
                        .filter((x) => x.is_active)
                        .map((x, i) => (
                          <span
                            key={x.id ?? i}
                            className="rounded-full bg-primary/10 px-2 py-0.5 text-xs"
                          >
                            {SERVICE_KINDS[x.kind]}
                            {serviceLine(x) && serviceLine(x) !== x.title
                              ? `: ${serviceLine(x)}`
                              : x.title
                                ? `: ${x.title}`
                                : ""}
                          </span>
                        ))}
                    </div>
                  </td>
                  <td className="p-3 text-end">
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(s)}
                        aria-label={`تعديل ${s.name}`}
                      >
                        <Pencil className="size-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <SupplierDialog s={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

const blank = (kind: ServiceKind = "transport"): SupplierService => ({
  kind,
  title: "",
  countries: [],
  route_from: "",
  route_to: "",
  notes: "",
  is_active: true,
  stops: [],
  schedules: [],
});

function SupplierDialog({ s, onClose }: { s: ServiceSupplier | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { allows } = useAuth();
  const [name, setName] = useState(s?.name ?? "");
  const [phone, setPhone] = useState(s?.phone ?? "");
  const [email, setEmail] = useState(s?.email ?? "");
  const [isCustomer, setIsCustomer] = useState(s?.also_customer ?? false);
  const [services, setServices] = useState<(SupplierService & { countriesText: string })[]>(
    (s ? servicesOf(s).filter((x) => x.is_active) : [blank()]).map((x) => ({
      ...x,
      countriesText: (x.countries ?? []).join("، "),
    })),
  );
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const patch = (i: number, p: Partial<SupplierService & { countriesText: string }>) =>
    setServices((list) => list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const save = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("اكتب اسم الشركة");
      if (phone.replace(/\D/g, "").length < 7) throw new Error("اكتب رقم تليفون الشركة");
      if (services.length === 0) throw new Error("أضف خدمة واحدة على الأقل");
      const out: SupplierService[] = services.map((x, i) => {
        const countries = x.countriesText
          .split(/[،,\n]/)
          .map((c) => c.trim())
          .filter(Boolean);
        if (x.kind === "visa" && countries.length === 0)
          throw new Error(`الخدمة ${i + 1}: اكتب دولة واحدة على الأقل للتأشيرات`);
        if (x.kind === "transport" && (!x.route_from.trim() || !x.route_to.trim()))
          throw new Error(`الخدمة ${i + 1}: اكتب خط السير من وإلى`);
        const { countriesText: _ignored, ...rest } = x;
        void _ignored;
        return {
          ...rest,
          title: x.title.trim(),
          countries: x.kind === "visa" ? countries : [],
          route_from: x.kind === "transport" || x.kind === "flight" ? x.route_from.trim() : "",
          route_to: x.kind === "transport" || x.kind === "flight" ? x.route_to.trim() : "",
          stops:
            x.kind === "transport"
              ? (x.stops ?? [])
                  .filter((t) => t.place.trim())
                  .map((t) => ({ ...t, place: t.place.trim() }))
              : [],
          schedules:
            x.kind === "flight"
              ? (x.schedules ?? [])
                  .filter((t) => t.airline.trim() || t.flight_no.trim())
                  .map((t) => ({ ...t, airline: t.airline.trim(), flight_no: t.flight_no.trim() }))
              : [],
          is_active: true,
        };
      });
      return saveServiceSupplier({
        party: s?.party_id ?? null,
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        isCustomer,
        services: out,
        notes: s ? null : notes.trim(),
      });
    },
    onSuccess: () => {
      toast.success(s ? "تم حفظ المورد" : "تم إضافة المورد");
      void qc.invalidateQueries({ queryKey: ["hb", "service-suppliers"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogTitle>{s ? `تعديل ${s.name}` : "مورد خدمات جديد"}</DialogTitle>
        <DialogDescription>
          بدون أسعار — السعر يُسجل في كل حجز بعد الاتصال بالشركة.
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="اسم الشركة"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={200}
              required
            />
            <TextField
              label="تليفون الشركة"
              dir="ltr"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={40}
              required
            />
            <TextField
              label="البريد الإلكتروني"
              dir="ltr"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input
                type="checkbox"
                checked={isCustomer}
                onChange={(e) => setIsCustomer(e.target.checked)}
              />
              الشركة عميل لدينا أيضًا (تأخذ حجوزات)
            </label>
            {!s && (
              <TextField
                label="ملاحظات"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="sm:col-span-2"
              />
            )}
          </div>

          <section className="space-y-2">
            <h3 className="flex items-center gap-2 font-semibold">
              <Briefcase className="size-4" /> الخدمات
            </h3>
            {services.map((x, i) => (
              <div
                key={x.id ?? `n${i}`}
                className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[10rem_1fr_auto]"
              >
                <SelectField
                  label="النوع"
                  value={x.kind}
                  onChange={(e) => patch(i, { kind: e.target.value as ServiceKind })}
                >
                  {SERVICE_KIND_ORDER.map((k) => (
                    <option key={k} value={k}>
                      {SERVICE_KINDS[k]}
                    </option>
                  ))}
                </SelectField>
                {x.kind === "visa" ? (
                  <TextField
                    label="الدول (افصل بفاصلة)"
                    value={x.countriesText}
                    onChange={(e) => patch(i, { countriesText: e.target.value })}
                    placeholder="السعودية، الإمارات، تركيا"
                  />
                ) : x.kind === "transport" || x.kind === "flight" ? (
                  <div
                    className={cn(
                      "grid gap-2",
                      x.kind === "flight" ? "grid-cols-3" : "grid-cols-2",
                    )}
                  >
                    <TextField
                      label="من"
                      value={x.route_from}
                      onChange={(e) => patch(i, { route_from: e.target.value })}
                    />
                    <TextField
                      label="إلى"
                      value={x.route_to}
                      onChange={(e) => patch(i, { route_to: e.target.value })}
                    />
                    {x.kind === "flight" && (
                      <TextField
                        label="وصف (اختياري)"
                        value={x.title}
                        onChange={(e) => patch(i, { title: e.target.value })}
                        placeholder="داخلي ودولي"
                      />
                    )}
                  </div>
                ) : (
                  <TextField
                    label="وصف (اختياري)"
                    value={x.title}
                    onChange={(e) => patch(i, { title: e.target.value })}
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  className="self-end text-bad"
                  onClick={() => setServices((l) => l.filter((_, j) => j !== i))}
                  aria-label={`حذف الخدمة ${i + 1}`}
                >
                  <Trash2 className="size-4" />
                </Button>
                {x.kind === "flight" && (
                  <SchedulesEditor
                    rows={x.schedules ?? []}
                    from={x.route_from}
                    to={x.route_to}
                    onChange={(schedules) => patch(i, { schedules })}
                  />
                )}
                {x.kind === "transport" && (
                  <StopsEditor
                    stops={x.stops ?? []}
                    from={x.route_from}
                    to={x.route_to}
                    onChange={(stops) => patch(i, { stops })}
                  />
                )}
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setServices((l) => [...l, { ...blank(), countriesText: "" }])}
            >
              <Plus className="size-4" /> إضافة خدمة
            </Button>
          </section>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              حفظ
            </Button>
          </div>
        </form>
        {s && (
          <section className="mt-2 space-y-2 border-t pt-4">
            <h3 className="font-semibold">المطلوب من العميل — زيادة لهذا المورد</h3>
            {[
              ...new Set(
                servicesOf(s)
                  .filter((x) => x.is_active)
                  .map((x) => x.kind),
              ),
            ].map((k) => (
              <RequirementsEditor
                key={k}
                scope={{ kind: k as ReqKind, party_id: s.party_id }}
                canEdit={
                  allows("suppliers.edit") || allows("rates.manage") || allows("hotels.manage")
                }
                title={SERVICE_KINDS[k as keyof typeof SERVICE_KINDS] ?? k}
              />
            ))}
            <h3 className="pt-2 font-semibold">شروط التعامل والدفع</h3>
            <TermsEditor
              partyId={s.party_id}
              hotelWord="المورد"
              canEdit={
                allows("suppliers.edit") || allows("rates.manage") || allows("hotels.manage")
              }
            />
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
