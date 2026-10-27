// «حجوزات أخرى»: find a service supplier (flights, hajj, umrah, visas, transport…), call them for the price,
// then book for the customer with the agreed cost and sell price. The booking then follows the same pipeline.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Globe2,
  Mail,
  MapPin,
  Phone,
  Plane,
  Search,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Field, Loading, SelectField, TextField } from "@/components/app/ui";
import { FormError, TextAreaField, useDebounced } from "@/features/master-data/components";
import { CustomerPicker, type PickedCustomer } from "@/features/operations/components";
import { addDays, formatMoney, todayIso } from "@/features/operations/model";
import { currenciesListQuery } from "@/features/finance/api";
import { parseAmount } from "@/features/finance/model";
import {
  createServiceBooking,
  hbKeys,
  serviceSuppliersQuery,
  servicesOf,
  type NewCustomer,
  type ServiceKind,
  type ServiceSupplier,
  type SupplierService,
} from "./api";
import { CustomerCreditHint } from "./CustomerCredit";
import {
  SERVICE_FIELDS,
  SERVICE_KINDS,
  SERVICE_KIND_ORDER,
  serviceLine,
  type ServiceKindKey,
} from "./model";

export function ServiceCatalog({ onBooked }: { onBooked: (id: string) => void }) {
  const [kind, setKind] = useState<ServiceKind | null>(null);
  const [q, setQ] = useState("");
  const [country, setCountry] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const f = {
    kind,
    q: useDebounced(q, 300).trim(),
    country: useDebounced(country, 300).trim(),
    from: useDebounced(from, 300).trim(),
    to: useDebounced(to, 300).trim(),
  };
  const list = useQuery(
    serviceSuppliersQuery({
      ...f,
      country: kind === "visa" ? f.country : "",
      from: kind === "transport" ? f.from : "",
      to: kind === "transport" ? f.to : "",
    }),
  );
  const [booking, setBooking] = useState<{
    s: ServiceSupplier;
    svc: SupplierService | null;
  } | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="نوع الخدمة">
        {[null, ...SERVICE_KIND_ORDER].map((k) => (
          <button
            key={k ?? "all"}
            type="button"
            onClick={() => setKind(k)}
            className={cn(
              "rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
              kind === k ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
            )}
          >
            {k ? SERVICE_KINDS[k] : "الكل"}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="بحث عن مورد"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="اسم الشركة، التليفون أو الخدمة"
            className="h-10 pe-9"
          />
        </label>
        {kind === "visa" && (
          <Input
            aria-label="الدولة"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="الدولة (مثلًا: السعودية)"
            className="h-10 w-56"
          />
        )}
        {kind === "transport" && (
          <>
            <Input
              aria-label="من"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder="من (مثلًا: القاهرة)"
              className="h-10 w-44"
            />
            <ArrowLeft className="mb-3 size-4 text-muted-foreground" />
            <Input
              aria-label="إلى"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="إلى (مثلًا: الغردقة)"
              className="h-10 w-44"
            />
          </>
        )}
      </div>

      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ تحميل الموردين" />
      ) : list.data.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          لا يوجد مورد مطابق. التعاقدات تضيف الموردين وخدماتهم من «موردو الخدمات».
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.data.map((s) => (
            <li key={s.party_id}>
              <SupplierCard s={s} kind={kind} onBook={(svc) => setBooking({ s, svc })} />
            </li>
          ))}
        </ul>
      )}

      {booking && (
        <ServiceBookingDialog
          supplier={booking.s}
          service={booking.svc}
          onClose={() => setBooking(null)}
          onBooked={(id) => {
            setBooking(null);
            onBooked(id);
          }}
        />
      )}
    </div>
  );
}

function SupplierCard({
  s,
  kind,
  onBook,
}: {
  s: ServiceSupplier;
  kind: ServiceKind | null;
  onBook: (svc: SupplierService | null) => void;
}) {
  const services = servicesOf(s).filter((x) => x.is_active && (!kind || x.kind === kind));
  return (
    <article className="flex h-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm">
      <header className="flex items-start gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Briefcase className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{s.name}</h3>
          <p className="text-xs text-muted-foreground" dir="ltr">
            {s.code}
          </p>
        </div>
        {s.also_customer && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs">عميل أيضًا</span>
        )}
      </header>
      {s.phone ? (
        <a
          href={`tel:${s.phone}`}
          className="inline-flex items-center gap-2 self-start rounded-lg bg-good/10 px-3 py-2 text-base font-semibold text-good hover:bg-good/15"
          dir="ltr"
        >
          <Phone className="size-4" /> {s.phone}
        </a>
      ) : (
        <p className="text-sm text-muted-foreground">لا يوجد رقم تليفون مسجل</p>
      )}
      {s.email && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground" dir="ltr">
          <Mail className="size-3" /> {s.email}
        </p>
      )}
      <ul className="flex flex-1 flex-col gap-1.5">
        {services.map((x, i) => (
          <li key={x.id ?? i}>
            <button
              type="button"
              onClick={() => onBook(x)}
              className="flex w-full items-center gap-2 rounded-md border px-3 py-2 text-start text-sm hover:border-primary hover:bg-primary/5"
            >
              <span className="rounded bg-primary/10 px-1.5 text-xs font-medium text-primary">
                {SERVICE_KINDS[x.kind]}
              </span>
              {x.kind === "visa" ? (
                <Globe2 className="size-3.5 text-muted-foreground" />
              ) : x.kind === "transport" ? (
                <MapPin className="size-3.5 text-muted-foreground" />
              ) : x.kind === "flight" ? (
                <Plane className="size-3.5 text-muted-foreground" />
              ) : null}
              <span className="flex-1 truncate">{serviceLine(x) || x.title}</span>
              <span className="text-xs text-primary">احجز</span>
            </button>
          </li>
        ))}
      </ul>
      <Button variant="outline" size="sm" onClick={() => onBook(null)}>
        حجز خدمة أخرى من هذه الشركة
      </Button>
    </article>
  );
}

function ServiceBookingDialog({
  supplier,
  service,
  onClose,
  onBooked,
}: {
  supplier: ServiceSupplier;
  service: SupplierService | null;
  onClose: () => void;
  onBooked: (id: string) => void;
}) {
  const qc = useQueryClient();
  const currencies = useQuery(currenciesListQuery);
  const kind: ServiceKindKey = (service?.kind ?? "other") as ServiceKindKey;
  const initialDetails: Record<string, string> = {};
  if (service?.kind === "transport") {
    initialDetails["from"] = service.route_from;
    initialDetails["to"] = service.route_to;
  }
  if (service?.kind === "visa" && service.countries.length === 1)
    initialDetails["country"] = service.countries[0] ?? "";
  const [title, setTitle] = useState(
    service
      ? serviceLine(service)
        ? `${SERVICE_KINDS[kind]} — ${serviceLine(service)}`
        : service.title
      : "",
  );
  const [date, setDate] = useState(addDays(todayIso(), 1));
  const [details, setDetails] = useState<Record<string, string>>(initialDetails);
  const [persons, setPersons] = useState("1");
  const [names, setNames] = useState("");
  const [currency, setCurrency] = useState("EGP");
  const [cost, setCost] = useState("");
  const [sell, setSell] = useState("");
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [picked, setPicked] = useState<PickedCustomer | null>(null);
  const [nc, setNc] = useState<NewCustomer>({ name: "", kind: "individual", phone: "" });
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const c = parseAmount(cost);
  const p = parseAmount(sell);
  const below = c !== null && p !== null && p < c;

  const save = useMutation({
    mutationFn: async () => {
      const n = Number(persons);
      if (!title.trim()) throw new Error("اكتب وصف الخدمة");
      if (!date) throw new Error("اختر تاريخ الخدمة");
      if (!Number.isInteger(n) || n < 1) throw new Error("عدد الأفراد غير صحيح");
      if (c === null || c < 0) throw new Error("أدخل التكلفة التي أعطتها الشركة");
      if (p === null || p <= 0) throw new Error("أدخل سعر البيع للعميل");
      if (p < c) throw new Error("سعر البيع لا يمكن أن يكون أقل من التكلفة");
      if (kind === "transport" && (!details["from"]?.trim() || !details["to"]?.trim()))
        throw new Error("اكتب خط السير: من وإلى");
      if (kind === "visa" && !details["country"]?.trim()) throw new Error("اكتب دولة التأشيرة");
      if (mode === "existing" && !picked) throw new Error("اختر العميل");
      if (mode === "new" && (!nc.name.trim() || !nc.phone.trim()))
        throw new Error("اكتب اسم العميل ورقم التليفون");
      const clean = Object.fromEntries(
        Object.entries(details)
          .map(([k, v]) => [k, v.trim()] as const)
          .filter(([, v]) => v),
      );
      return createServiceBooking({
        supplier: supplier.party_id,
        kind,
        title: title.trim(),
        date,
        details: clean,
        persons: n,
        guestNames: names
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean),
        currency,
        cost: c,
        sell: p,
        customer: mode === "existing" ? (picked?.id ?? null) : null,
        newCustomer:
          mode === "new" ? { name: nc.name.trim(), kind: nc.kind, phone: nc.phone.trim() } : null,
        notes: notes.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(
        r.auto_sent
          ? `تم إنشاء الحجز ${r.ref} وخصمه من حساب العميل — أُرسل للمورد`
          : `تم إنشاء الحجز ${r.ref} — انتظار التأكيد`,
      );
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      onBooked(r.id);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر إنشاء الحجز"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto p-0">
        <div className="bg-gradient-to-l from-primary/70 to-primary p-5 text-white">
          <DialogTitle className="text-xl font-bold text-white">
            حجز {SERVICE_KINDS[kind]} — {supplier.name}
          </DialogTitle>
          <DialogDescription className="text-sm text-white/85">
            اتصل بالشركة لمعرفة السعر، ثم سجّل التكلفة وسعر البيع للعميل.
          </DialogDescription>
          {supplier.phone && (
            <a
              href={`tel:${supplier.phone}`}
              dir="ltr"
              className="mt-2 inline-flex items-center gap-2 rounded-lg bg-white/20 px-3 py-1.5 font-semibold backdrop-blur hover:bg-white/30"
            >
              <Phone className="size-4" /> {supplier.phone}
            </a>
          )}
        </div>
        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <section className="rounded-lg border p-4">
            <h3 className="mb-3 font-semibold">تفاصيل الخدمة</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="وصف الخدمة"
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
                className="sm:col-span-2"
                required
              />
              <TextField
                label="تاريخ الخدمة"
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
              <TextField
                label="عدد الأفراد"
                type="number"
                min={1}
                dir="ltr"
                value={persons}
                onChange={(e) => setPersons(e.target.value)}
                required
              />
              {SERVICE_FIELDS[kind].map((f) => (
                <TextField
                  key={f.key}
                  label={f.label}
                  type={f.type ?? "text"}
                  dir={f.ltr ? "ltr" : undefined}
                  value={details[f.key] ?? ""}
                  onChange={(e) => setDetails((d) => ({ ...d, [f.key]: e.target.value }))}
                  list={
                    f.key === "country" && service ? `countries-${supplier.party_id}` : undefined
                  }
                />
              ))}
              {service && service.countries.length > 0 && (
                <datalist id={`countries-${supplier.party_id}`}>
                  {service.countries.map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              )}
            </div>
            <label className="mt-3 block text-sm">
              <span className="mb-1 block font-medium">أسماء المسافرين (اسم في كل سطر)</span>
              <textarea
                aria-label="أسماء المسافرين"
                className="min-h-20 w-full rounded-md border bg-background p-2"
                value={names}
                onChange={(e) => setNames(e.target.value)}
              />
            </label>
          </section>

          <section className="rounded-lg border p-4">
            <h3 className="mb-3 font-semibold">السعر</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <SelectField
                label="العملة"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {(currencies.data ?? [{ code: "EGP", name_ar: "جنيه مصري" }]).map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.code} — {x.name_ar}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="التكلفة (سعر الشركة)"
                inputMode="decimal"
                dir="ltr"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                required
              />
              <TextField
                label="سعر البيع للعميل"
                inputMode="decimal"
                dir="ltr"
                value={sell}
                onChange={(e) => setSell(e.target.value)}
                required
              />
            </div>
            {below ? (
              <p className="mt-2 rounded-md bg-bad/10 p-2 text-sm text-bad">
                سعر البيع أقل من التكلفة — غير مسموح.
              </p>
            ) : (
              c !== null &&
              p !== null && (
                <p className="mt-2 text-sm text-good">الربح {formatMoney(p - c, currency)}</p>
              )
            )}
          </section>

          <section className="rounded-lg border p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-semibold">
                <Building2 className="size-4" /> العميل
              </h3>
              <div className="inline-flex rounded-md border p-0.5 text-sm">
                {(
                  [
                    ["existing", "عميل مسجل"],
                    ["new", "عميل جديد"],
                  ] as const
                ).map(([k, v]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setMode(k)}
                    className={cn(
                      "rounded px-3 py-1",
                      mode === k ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                    )}
                  >
                    {k === "new" && <UserPlus className="me-1 inline size-3.5" />}
                    {v}
                  </button>
                ))}
              </div>
            </div>
            {mode === "existing" ? (
              <div className="space-y-2">
                <CustomerPicker value={picked} onChange={setPicked} label="ابحث عن العميل" />
                <CustomerCreditHint
                  party={picked?.id ?? null}
                  {...(p !== null ? { amount: p } : {})}
                />
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField
                  label="اسم العميل"
                  value={nc.name}
                  maxLength={200}
                  onChange={(e) => setNc({ ...nc, name: e.target.value })}
                  required
                />
                <Field label="النوع">
                  <div className="flex h-9 items-center gap-4 text-sm">
                    {(
                      [
                        ["individual", "أفراد"],
                        ["company", "شركة"],
                      ] as const
                    ).map(([k, v]) => (
                      <label key={k} className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="radio"
                          name="svc-kind"
                          checked={nc.kind === k}
                          onChange={() => setNc({ ...nc, kind: k })}
                        />
                        {v}
                      </label>
                    ))}
                  </div>
                </Field>
                <TextField
                  label="رقم التليفون"
                  dir="ltr"
                  inputMode="tel"
                  value={nc.phone}
                  maxLength={40}
                  onChange={(e) => setNc({ ...nc, phone: e.target.value })}
                  required
                />
              </div>
            )}
          </section>

          <TextAreaField
            label="ملاحظات"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={1000}
          />
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending || below}>
              تأكيد الحجز
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
