import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Building2,
  Bus,
  Check,
  FileCheck2,
  Handshake,
  Landmark,
  MoreHorizontal,
  Sailboat,
  Plane,
  Stamp,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { FormError, NoAccess } from "@/features/master-data/components";
import {
  HOTEL_DOC_ACCEPT,
  HOTEL_DOC_KINDS,
  REQUIRED_HOTEL_DOCS,
  accommodationKeys,
  checkHotelFile,
  currenciesQuery,
  findHotelDuplicates,
  hotelSuppliersQuery,
  saveAccommodation,
  uploadHotelDocument,
  type HotelDocKind,
} from "@/features/master-data/api";
import { accommodationSchema, firstIssue, numberOrNull } from "@/features/master-data/validation";
import { DestinationOptions } from "@/features/operations/hotel-components";
import { saveServiceSupplier } from "@/features/hotel-bookings/api";
import { uploadPartyDocument } from "@/features/suppliers/SupplierDocs";
import { saveHotelAgent } from "@/features/new-booking/api";
import { ChannelPick } from "@/features/hotels/ChannelPick";
import { saveTerms, termsQuery } from "@/features/payments/api";
import { CustomerTermsFields, ScheduleEditor } from "@/features/payments/TermsEditor";
import { termsInput, termsProblem, toTermsForm, type TermsForm } from "@/features/payments/model";
import {
  KIND_INFO,
  KIND_ORDER,
  dataProblem,
  emptyDraft,
  reviewLines,
  serviceFor,
  termsChosen,
  type Draft,
  type SupplierKind,
} from "@/features/add-supplier/model";

// «إضافة مورد»: one place to add a hotel or any service supplier, with how and when we pay them.
// The payment schedule then flows on its own: every booking with this supplier gets its instalments
// with dates in «مستحقات الدفع» and «توقع السيولة».
export const Route = createFileRoute("/_authenticated/add-supplier")({
  validateSearch: (s: Record<string, unknown>): { type?: SupplierKind } =>
    typeof s["type"] === "string" && s["type"] in KIND_INFO
      ? { type: s["type"] as SupplierKind }
      : {},
  head: () => ({
    meta: [
      { title: "إضافة مورد — Valley X" },
      { name: "description", content: "فندق أو شركة خدمات، وإمتى بندفع لهم." },
    ],
  }),
  component: AddSupplierPage,
});

const ICONS: Record<SupplierKind, LucideIcon> = {
  hotel: Building2,
  agent: Handshake,
  transport: Bus,
  flight: Plane,
  visa: Stamp,
  umrah: Landmark,
  hajj: Landmark,
  daytrip: Sailboat,
  other: MoreHorizontal,
};
const STEPS = ["النوع", "البيانات", "الدفع", "مراجعة"] as const;

function AddSupplierPage() {
  const { allows } = useAuth();
  const s = Route.useSearch();
  const canHotel = allows("hotels.manage");
  const canService = allows("suppliers.create");
  const canTerms = allows("hotels.manage") || allows("rates.manage") || allows("suppliers.edit");
  const kinds = KIND_ORDER.filter((k) => (k === "hotel" ? canHotel : canService));
  const start = s.type && kinds.includes(s.type) ? s.type : null;
  const [kind, setKind] = useState<SupplierKind | null>(start);
  const [step, setStep] = useState(start ? 1 : 0);
  const [d, setD] = useState<Draft>(emptyDraft);
  const [files, setFiles] = useState<Partial<Record<HotelDocKind, File>>>({});
  const [terms, setTerms] = useState<TermsForm>(() => toTermsForm(null));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const lookup = useQuery({ ...termsQuery([], []), enabled: canTerms });
  const currencies = useQuery({ ...currenciesQuery, enabled: kind === "hotel" });
  // intermediary companies («وسيط فنادق») a hotel can be bought through
  const agents = useQuery({
    ...hotelSuppliersQuery,
    enabled: kind === "hotel" && allows("suppliers.view"),
    select: (rows) => rows.filter((r) => r.supplier_types?.includes("agency")),
  });

  if (kinds.length === 0) return <NoAccess what="إضافة الموردين" />;

  const hotel = kind === "hotel";
  const word = hotel ? "الفندق" : "المورد";
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const setT = (p: Partial<TermsForm>) => setTerms((x) => ({ ...x, ...p }));
  const docs = REQUIRED_HOTEL_DOCS.filter((k) => files[k]).length;
  const boxes = lookup.data?.cashboxes ?? [];

  const next = async () => {
    setError("");
    if (step === 1 && kind) {
      const bad = dataProblem(kind, d, docs, REQUIRED_HOTEL_DOCS.length);
      if (bad) return setError(bad);
      for (const k of REQUIRED_HOTEL_DOCS) {
        if (!files[k]) continue; // papers are optional
        const fileBad = checkHotelFile(files[k]);
        if (fileBad) return setError(`${HOTEL_DOC_KINDS[k]}: ${fileBad}`);
      }
      if (hotel) {
        const dups = await findHotelDuplicates({
          name: d.name.trim(),
          tax: d.tax_id.trim(),
          cr: d.cr.trim(),
          exclude: null,
        }).catch(() => []);
        const hard = dups.find((x) => x.match !== "name");
        if (hard) return setError(`الفندق ده متسجل قبل كده: ${hard.name} (${hard.code})`);
      }
      return setStep(canTerms ? 2 : 3);
    }
    if (step === 2) {
      const bad = termsProblem(terms, word);
      if (bad) return setError(bad);
    }
    setStep(step + 1);
  };

  const save = async () => {
    if (!kind) return;
    setError("");
    setBusy(true);
    try {
      let target: { accommodation_id: string } | { party_id: string };
      if (kind === "hotel") {
        const parsed = accommodationSchema.safeParse({
          name: d.name,
          destination_id: d.destination_id || null,
          address: "",
          stars: numberOrNull(d.stars),
          phone: d.phone,
          email: d.email,
          contract_mode: d.contracted ? "contracted" : "on_request",
          supplier_party_id: null,
          intermediary_party_id: d.channel === "intermediary" ? d.via || null : null,
          default_currency: d.currency,
          rules: "",
          notes: d.notes,
          status: "active",
          weekend_days: [4, 5],
          child_order: "oldest_first",
          tax_id: d.tax_id,
          commercial_registration: d.cr,
        });
        if (!parsed.success) throw new Error(firstIssue(parsed.error));
        const id = await saveAccommodation(parsed.data);
        const failed: string[] = [];
        for (const k of REQUIRED_HOTEL_DOCS) {
          const file = files[k];
          if (!file) continue;
          try {
            await uploadHotelDocument(id, k, file);
          } catch {
            failed.push(HOTEL_DOC_KINDS[k]);
          }
        }
        if (failed.length)
          toast.error(`الفندق اتسجل بس متعرفش أرفع: ${failed.join("، ")}. ارفعها من صفحة الفندق.`);
        target = { accommodation_id: id };
      } else if (kind === "agent") {
        const party = await saveHotelAgent({
          name: d.name.trim(),
          phone: d.phone.trim(),
          email: d.email.trim(),
          notes: d.notes.trim(),
        });
        target = { party_id: party };
      } else {
        const party = await saveServiceSupplier({
          party: null,
          name: d.name.trim(),
          phone: d.phone.trim(),
          email: d.email.trim(),
          isCustomer: d.also_customer,
          services: [serviceFor(kind, d)],
          notes: d.notes.trim(),
        });
        target = { party_id: party };
      }
      if ("party_id" in target) {
        // the company's own papers (optional), kept on its supplier page
        const failed: string[] = [];
        for (const k of REQUIRED_HOTEL_DOCS) {
          const file = files[k];
          if (!file) continue;
          try {
            await uploadPartyDocument(target.party_id, k, file);
          } catch {
            failed.push(HOTEL_DOC_KINDS[k]);
          }
        }
        if (failed.length)
          toast.error(`المورد اتسجل بس متعرفش أرفع: ${failed.join("، ")}. ارفعها من صفحة المورد.`);
      }
      if (canTerms && termsChosen(terms)) {
        try {
          await saveTerms({ ...target, ...termsInput(terms) });
        } catch (e) {
          toast.error(
            `${word} اتسجل، بس شروط الدفع ماتحفظتش: ${e instanceof Error ? e.message : ""}`,
          );
        }
      }
      toast.success(hotel ? "اتضاف الفندق" : "اتضاف المورد");
      void qc.invalidateQueries({ queryKey: ["md"] });
      void qc.invalidateQueries({ queryKey: accommodationKeys.all });
      void qc.invalidateQueries({ queryKey: ["hb", "service-suppliers"] });
      void qc.invalidateQueries({ queryKey: ["pay", "terms"] });
      void qc.invalidateQueries({ queryKey: ["new-booking", "sources"] });
      if ("accommodation_id" in target)
        void navigate({ to: "/hotel", search: { id: target.accommodation_id } });
      else void navigate({ to: "/suppliers", search: { id: target.party_id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="إضافة مورد"
        description="فندق أو أي شركة بنتعامل معاها. خطوات قليلة، وإمتى بندفع لهم بيروح لوحده للحسابات."
      />
      <ol className="mb-5 flex flex-wrap gap-2 text-sm" aria-label="الخطوات">
        {STEPS.map((label, i) =>
          i === 2 && !canTerms ? null : (
            <li
              key={label}
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-3 py-1",
                i === step
                  ? "border-primary bg-primary text-primary-foreground"
                  : i < step
                    ? "border-primary/40 text-primary"
                    : "text-muted-foreground",
              )}
            >
              {i < step ? (
                <Check className="size-3.5" />
              ) : (
                <span className="tabular-nums">{i + 1}</span>
              )}
              {label}
            </li>
          ),
        )}
      </ol>

      {step === 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {kinds.map((k) => {
            const Icon = ICONS[k];
            return (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setKind(k);
                  setError("");
                  setStep(1);
                }}
                className={cn(
                  "vx-card flex items-start gap-3 p-4 text-start transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary",
                  k === "hotel" && "sm:col-span-2",
                )}
              >
                <span className="rounded-lg bg-primary/10 p-2 text-primary">
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block font-semibold">{KIND_INFO[k].label}</span>
                  <span className="block text-sm text-muted-foreground">{KIND_INFO[k].hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {step === 1 && kind && (
        <div className="vx-card space-y-4 p-4">
          <h2 className="flex items-center gap-2 font-semibold">
            {(() => {
              const Icon = ICONS[kind];
              return <Icon className="size-4 text-primary" />;
            })()}
            {KIND_INFO[kind].label}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={hotel ? "اسم الفندق" : "اسم الشركة"}
              value={d.name}
              onChange={(e) => set({ name: e.target.value })}
              maxLength={200}
              autoFocus
              required
              className="sm:col-span-2"
            />
            <TextField
              label={hotel ? "التليفون (اختياري)" : "التليفون"}
              dir="ltr"
              inputMode="tel"
              value={d.phone}
              onChange={(e) => set({ phone: e.target.value })}
              maxLength={40}
              required={!hotel}
            />
            <TextField
              label="البريد الإلكتروني (اختياري)"
              dir="ltr"
              type="email"
              value={d.email}
              onChange={(e) => set({ email: e.target.value })}
              maxLength={200}
            />
            {hotel && (
              <>
                <SelectField
                  label="المدينة"
                  value={d.destination_id}
                  onChange={(e) => set({ destination_id: e.target.value })}
                >
                  <option value="">مش محددة</option>
                  <DestinationOptions selected={d.destination_id} />
                </SelectField>
                <SelectField
                  label="النجوم"
                  value={d.stars}
                  onChange={(e) => set({ stars: e.target.value })}
                >
                  <option value="">مش محدد</option>
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={String(n)}>
                      {n}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label="الرقم الضريبي"
                  dir="ltr"
                  value={d.tax_id}
                  onChange={(e) => set({ tax_id: e.target.value })}
                  maxLength={40}
                  hint="اختياري"
                />
                <TextField
                  label="رقم السجل التجاري"
                  dir="ltr"
                  value={d.cr}
                  onChange={(e) => set({ cr: e.target.value })}
                  maxLength={40}
                  hint="اختياري"
                />
                <SelectField
                  label="عملة التعامل"
                  value={d.currency}
                  onChange={(e) => set({ currency: e.target.value })}
                >
                  {(currencies.data ?? [{ code: "EGP", name_ar: "جنيه مصري", is_active: true }])
                    .filter((c) => c.is_active || c.code === d.currency)
                    .map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.name_ar}
                      </option>
                    ))}
                </SelectField>
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    checked={d.contracted}
                    onChange={(e) => set({ contracted: e.target.checked })}
                  />
                  عندنا عقد بأسعار ثابتة (مش بالطلب)
                </label>
              </>
            )}
            {(kind === "transport" || kind === "flight") && (
              <>
                <TextField
                  label={kind === "flight" ? "من (اختياري)" : "من"}
                  value={d.from}
                  onChange={(e) => set({ from: e.target.value })}
                  placeholder="القاهرة"
                  required={kind === "transport"}
                />
                <TextField
                  label={kind === "flight" ? "إلى (اختياري)" : "إلى"}
                  value={d.to}
                  onChange={(e) => set({ to: e.target.value })}
                  placeholder="الغردقة"
                  required={kind === "transport"}
                />
              </>
            )}
            {kind === "visa" && (
              <TextField
                label="الدول (افصل بفاصلة)"
                value={d.countries}
                onChange={(e) => set({ countries: e.target.value })}
                placeholder="السعودية، الإمارات، تركيا"
                required
                className="sm:col-span-2"
              />
            )}
            {hotel && (
              <div className="space-y-3 sm:col-span-2">
                <ChannelPick
                  label="بنتعاقد مع الفندق إزاي؟"
                  value={d.channel}
                  onChange={(channel) => set({ channel })}
                />
                {d.channel === "intermediary" && (
                  <SelectField
                    label="الشركة الوسيط"
                    value={d.via}
                    onChange={(e) => set({ via: e.target.value })}
                    hint={
                      agents.data?.length
                        ? "أسعار التكلفة والحساب هيبقوا على الشركة دي"
                        : "مفيش شركات وسيط مسجلة لسه — سجّلها الأول من «وسيط فنادق»"
                    }
                  >
                    <option value="">اختار الشركة…</option>
                    {(agents.data ?? []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </SelectField>
                )}
              </div>
            )}
            {!hotel && kind !== "agent" && (
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={d.also_customer}
                  onChange={(e) => set({ also_customer: e.target.checked })}
                />
                الشركة دي كمان بتحجز عندنا (عميل)
              </label>
            )}
            <TextField
              label="ملاحظات (اختياري)"
              value={d.notes}
              onChange={(e) => set({ notes: e.target.value })}
              maxLength={2000}
              className="sm:col-span-2"
            />
          </div>
          <fieldset className="space-y-2 rounded-lg border p-3">
            <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
              <FileCheck2 className="size-4 text-primary" />{" "}
              {hotel ? "مستندات الفندق (اختياري)" : "ورق المورد (اختياري)"}
            </legend>
            {REQUIRED_HOTEL_DOCS.map((k) => (
              <label key={k} className="grid items-center gap-2 text-sm sm:grid-cols-[10rem_1fr]">
                <span className="flex items-center gap-1.5">
                  {files[k] && <Check className="size-4 text-good" />}
                  {hotel || k !== "contract" ? HOTEL_DOC_KINDS[k] : "العقد"}
                </span>
                <Input
                  type="file"
                  accept={HOTEL_DOC_ACCEPT}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setFiles((x) => {
                      const n = { ...x };
                      if (file) n[k] = file;
                      else delete n[k];
                      return n;
                    });
                  }}
                />
              </label>
            ))}
            <p className="text-xs text-muted-foreground">
              PDF أو صورة، لحد 10 ميجا للملف. مش لازم — ممكن ترفعها بعدين من صفحة{" "}
              {hotel ? "الفندق" : "المورد"}.
            </p>
          </fieldset>
        </div>
      )}

      {step === 2 && kind && (
        <div className="space-y-4">
          {lookup.error ? (
            <ErrorBox error={lookup.error} />
          ) : !lookup.data ? (
            <Loading label="جارٍ التحميل" />
          ) : (
            <>
              <ScheduleEditor
                rules={terms.sched}
                onChange={(sched) => setT({ sched })}
                hotelWord={word}
              />
              <div className="space-y-3">
                <h2 className="flex items-center gap-2 pt-2 font-semibold">
                  <Wallet className="size-4 text-primary" /> العميل بيدفع لينا إزاي (اختياري)
                </h2>
                <CustomerTermsFields
                  f={terms}
                  set={setT}
                  boxes={boxes}
                  hotelWord={word}
                  hotelPay={hotel}
                />
              </div>
            </>
          )}
        </div>
      )}

      {step === 3 && kind && (
        <Review
          kind={kind}
          d={d}
          terms={terms}
          boxName={boxes.find((b) => b.id === terms.box)?.name}
        />
      )}

      <FormError message={error} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        {step > 0 ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setError("");
              setStep(step === 3 && !canTerms ? 1 : step - 1);
            }}
          >
            <ArrowRight className="size-4" /> رجوع
          </Button>
        ) : (
          <span />
        )}
        {(step === 1 || step === 2) && (
          <Button type="button" onClick={() => void next()}>
            التالي
          </Button>
        )}
        {step === 3 && (
          <Button type="button" disabled={busy} onClick={() => void save()}>
            <Check className="size-4" /> {busy ? "جارٍ الحفظ…" : `حفظ ${word}`}
          </Button>
        )}
      </div>
    </div>
  );
}

function Review({
  kind,
  d,
  terms,
  boxName,
}: {
  kind: SupplierKind;
  d: Draft;
  terms: TermsForm;
  boxName: string | undefined;
}) {
  const r = reviewLines(kind, d, terms, boxName);
  return (
    <div className="vx-card space-y-3 p-4">
      <h2 className="font-semibold">{r.who}</h2>
      <ul className="space-y-1.5 text-sm">
        <li>{r.pay}</li>
        <li>{r.customer}</li>
      </ul>
      <p className="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
        بعد الحفظ، أي حجز مع {kind === "hotel" ? "الفندق ده" : "المورد ده"} بياخد الأقساط دي
        بتواريخها لوحده: بتظهر للحسابات في «مستحقات الدفع» و«توقع السيولة»، والتحويل نفسه بيتطلب
        ويتعتمد زي العادي.
        {kind === "hotel" && " وبعدها هتروح لصفحة الفندق تضيف الغرف والأسعار."}
      </p>
    </div>
  );
}
