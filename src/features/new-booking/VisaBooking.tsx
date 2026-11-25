// Outside visa in «حجز جديد», made for the phone call like transport and flights: country → the
// visa companies that do it (cards with a call button) → visa type, entries, stay and processing →
// prices per visa → a passport name per applicant → papers to collect.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { QuickAddCompany } from "@/features/suppliers/CompanyForm";
import { useQuery } from "@tanstack/react-query";
import { Check, FileCheck2, Globe2, Minus, Phone, Plus, Search, Stamp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/app/ui";
import { useDebounced } from "@/features/master-data/components";
import { formatMoney, todayIso } from "@/features/operations/model";
import { serviceSuppliersQuery, servicesOf } from "@/features/hotel-bookings/api";
import { transportTotals, type Pax, type ServiceLine, onlyPicked } from "./model";
import { Label, Money, Step } from "./trip-parts";
import { CountInput } from "@/components/app/CountInput";

type D = Record<string, string>;

export const VISA_COUNTRIES = [
  "السعودية",
  "الإمارات",
  "الكويت",
  "قطر",
  "البحرين",
  "عُمان",
  "الأردن",
  "لبنان",
  "تركيا",
  "شنغن",
  "فرنسا",
  "إيطاليا",
  "ألمانيا",
  "إسبانيا",
  "اليونان",
  "بريطانيا",
  "أمريكا",
  "كندا",
  "ماليزيا",
  "تايلاند",
  "إندونيسيا",
  "الصين",
  "اليابان",
  "روسيا",
];
const TYPES = ["سياحية", "زيارة", "عمرة", "عمل", "ترانزيت", "دراسة", "علاج"];
const ENTRIES = ["سفرة واحدة", "متعددة"];
const SPEED = ["عادي", "مستعجل"];
export const VISA_PAPERS = [
  "صورة الباسبور",
  "صورة شخصية خلفية بيضاء",
  "كشف حساب بنكي",
  "خطاب جهة العمل",
  "حجز طيران",
  "حجز فندق",
  "تأمين سفر",
  "شهادة تحركات",
];

const Chips = ({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
  label: string;
}) => (
  <div>
    <Label>{label}</Label>
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cn(
            "rounded-full border px-3 py-1 text-sm transition-colors",
            value === o
              ? "border-primary bg-primary text-primary-foreground"
              : "hover:border-primary/50 hover:bg-primary/5",
          )}
        >
          {o}
        </button>
      ))}
    </div>
  </div>
);

export function VisaBooking({
  line,
  pax,
  onChange,
}: {
  line: ServiceLine;
  pax: readonly Pax[];
  onChange: (l: ServiceLine) => void;
}) {
  const d: D = line.details;
  const people = line.seatNames ?? pax.map((p) => p.name);
  const update = (patch: {
    details?: D;
    supplierId?: string;
    date?: string;
    people?: string[];
  }) => {
    const next: ServiceLine = {
      ...line,
      ...(patch.supplierId !== undefined ? { supplierId: patch.supplierId } : {}),
      ...(patch.date !== undefined ? { date: patch.date } : {}),
      pax: null,
      seatNames: patch.people ?? people,
      details: { ...d, ...(patch.details ?? {}) },
    };
    const t = transportTotals(next);
    onChange({ ...next, cost: t.cost, sell: t.sell, title: t.title });
  };
  const setD = (k: string, v: string) => update({ details: { [k]: v } });

  const country = useDebounced(d["country"] ?? "", 250).trim();
  const byCountry = useQuery(
    serviceSuppliersQuery({ kind: "visa", q: "", country, from: "", to: "" }),
  );
  const all = useQuery({
    ...serviceSuppliersQuery({ kind: "visa", q: "", country: "", from: "", to: "" }),
    enabled: Boolean(byCountry.data && byCountry.data.length === 0),
  });
  const exact = Boolean(byCountry.data && byCountry.data.length > 0);
  const companies = exact ? byCountry.data! : (all.data ?? []);
  const picked = companies.find((c) => c.party_id === line.supplierId);
  const t = transportTotals(line);
  const papers = (d["papers"] ?? "").split("|").filter(Boolean);
  const setCount = (n: number) => {
    const k = Math.max(1, n);
    const next = people.slice(0, k);
    while (next.length < k) {
      const free = pax.find((p) => p.name.trim() && !next.includes(p.name));
      next.push(free?.name ?? "");
    }
    update({ people: next });
  };
  const near = (a: string) => country !== "" && (a.includes(country) || country.includes(a));

  return (
    <div className="space-y-5">
      <Step n={1} title="الدولة" done={Boolean(d["country"]?.trim())}>
        <datalist id={`countries-${line.key}`}>
          {VISA_COUNTRIES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <label className="relative block max-w-sm">
          <span className="sr-only">دولة التأشيرة</span>
          <Globe2 className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            list={`countries-${line.key}`}
            aria-label="دولة التأشيرة"
            placeholder="السعودية، الإمارات، شنغن…"
            className="pe-9"
            value={d["country"] ?? ""}
            onChange={(e) => setD("country", e.target.value)}
          />
        </label>
      </Step>

      <Step n={2} title="شركات التأشيرات — اتصل وخد السعر واختار" done={Boolean(line.supplierId)}>
        <QuickAddCompany
          offer="visa"
          preset={{ countries: d["country"]?.trim() ?? "" }}
          onAdded={(id) => update({ supplierId: id })}
          className="mb-2"
        />
        {!byCountry.data ? (
          <Loading label="بندوّر على الشركات" />
        ) : companies.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            مفيش شركات تأشيرات متسجلة — التعاقدات بتضيفها من «إضافة خدمة» أو زرار «شركة مش موجودة».
          </p>
        ) : (
          <>
            {!exact && country && (
              <p className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Search className="size-3.5" /> مفيش شركة متسجلة لـ«{country}» بالظبط — دي كل شركات
                التأشيرات:
              </p>
            )}
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>li]:min-w-0">
              {onlyPicked(companies, line.supplierId).map((c) => {
                const on = c.party_id === line.supplierId;
                const countries = [
                  ...new Set(
                    servicesOf(c)
                      .filter((s) => s.kind === "visa")
                      .flatMap((s) => s.countries ?? []),
                  ),
                ];
                return (
                  <li key={c.party_id}>
                    <div
                      className={cn(
                        "flex h-full flex-col gap-2 rounded-xl border p-3 transition-colors",
                        on
                          ? "border-primary bg-primary/6 ring-1 ring-primary/40"
                          : "hover:border-primary/40",
                      )}
                    >
                      <div className="flex items-start gap-2">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet-500/12 text-violet-700 dark:text-violet-300">
                          <Stamp className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold leading-snug">
                            <SupplierLink id={c.party_id} name={c.name} newTab />
                          </p>
                          {c.email && (
                            <p
                              dir="ltr"
                              className="truncate text-end text-[11px] text-muted-foreground rtl:text-start"
                            >
                              {c.email}
                            </p>
                          )}
                        </div>
                        {on && <Check className="size-5 shrink-0 text-primary" />}
                      </div>
                      {countries.length > 0 && (
                        <ul className="flex flex-wrap gap-1" aria-label={`دول ${c.name}`}>
                          {countries.map((x) => (
                            <li
                              key={x}
                              className={cn(
                                "rounded-md px-2 py-0.5 text-xs",
                                near(x)
                                  ? "bg-violet-500/16 font-medium text-violet-800 dark:text-violet-200"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              {x}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-auto flex items-center gap-2">
                        {c.phone ? (
                          <a
                            href={`tel:${c.phone}`}
                            dir="ltr"
                            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border bg-background px-2 text-sm font-medium tabular-nums hover:bg-muted"
                          >
                            <Phone className="size-3.5 text-primary" /> {c.phone}
                          </a>
                        ) : (
                          <span className="flex-1 text-xs text-muted-foreground">مفيش تليفون</span>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant={on ? "default" : "outline"}
                          onClick={() => update({ supplierId: on ? "" : c.party_id })}
                        >
                          {on ? "إلغاء الاختيار" : "اختار"}
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Step>

      {line.supplierId && (
        <>
          <Step
            n={3}
            title={`التأشيرة${picked ? ` مع ${picked.name}` : ""}`}
            done={Boolean(d["visa_type"] && line.date)}
          >
            <div className="space-y-3">
              <Chips
                label="النوع"
                options={TYPES}
                value={d["visa_type"] ?? ""}
                onChange={(v) => setD("visa_type", v)}
              />
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <Chips
                  label="عدد السفرات"
                  options={ENTRIES}
                  value={d["entries"] ?? ""}
                  onChange={(v) => setD("entries", v)}
                />
                <Chips
                  label="الاستخراج"
                  options={SPEED}
                  value={d["processing"] ?? ""}
                  onChange={(v) => setD("processing", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label>
                  <Label>مدة الإقامة</Label>
                  <Input
                    aria-label="مدة الإقامة"
                    placeholder="30 يوم"
                    maxLength={40}
                    value={d["duration"] ?? ""}
                    onChange={(e) => setD("duration", e.target.value)}
                  />
                </label>
                <label>
                  <Label>تاريخ السفر المتوقع</Label>
                  <Input
                    type="date"
                    dir="ltr"
                    aria-label="تاريخ السفر المتوقع"
                    min={todayIso()}
                    value={line.date}
                    onChange={(e) => update({ date: e.target.value })}
                  />
                </label>
                <label>
                  <Label>ميعاد التسليم المتوقع</Label>
                  <Input
                    type="date"
                    dir="ltr"
                    aria-label="ميعاد التسليم المتوقع"
                    min={todayIso()}
                    value={d["ready_date"] ?? ""}
                    onChange={(e) => setD("ready_date", e.target.value)}
                  />
                </label>
              </div>
            </div>
          </Step>

          <Step n={4} title="عدد التأشيرات والأسعار" done={t.ready}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <label>
                <Label>عدد التأشيرات</Label>
                <div className="flex h-9 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9"
                    aria-label="تأشيرة أقل"
                    disabled={people.length <= 1}
                    onClick={() => setCount(people.length - 1)}
                  >
                    <Minus className="size-4" />
                  </Button>
                  <CountInput
                    value={people.length}
                    onChange={setCount}
                    min={1}
                    label="عدد التأشيرات"
                    className="h-9"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9"
                    aria-label="تأشيرة زيادة"
                    onClick={() => setCount(people.length + 1)}
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
              </label>
              <Money
                label="سعر التأشيرة"
                hint="سعر الشركة"
                value={d["seat_price"] ?? ""}
                onChange={(v) => setD("seat_price", v)}
              />
              <Money
                label="التأشيرة المتفق عليها"
                hint="فاضي = سعر الشركة"
                value={d["seat_cost"] ?? ""}
                placeholder={d["seat_price"] ?? ""}
                onChange={(v) => setD("seat_cost", v)}
              />
              <Money
                label="سعر البيع للتأشيرة"
                hint="للعميل"
                value={d["seat_sell"] ?? ""}
                onChange={(v) => setD("seat_sell", v)}
              />
              <div className="col-span-2 rounded-lg bg-muted/60 px-3 py-2 sm:col-span-1">
                <p className="text-xs text-muted-foreground">
                  {people.length} {people.length === 1 ? "تأشيرة" : "تأشيرات"}
                </p>
                <p className="text-xs tabular-nums">
                  تكلفة {t.costN !== null ? formatMoney(t.costN, line.currency) : "—"}
                </p>
                <p className="font-semibold tabular-nums">
                  بيع {t.sellN !== null ? formatMoney(t.sellN, line.currency) : "—"}
                </p>
                {t.costN !== null && t.sellN !== null && (
                  <p
                    className={cn(
                      "text-xs tabular-nums",
                      t.sellN - t.costN >= 0 ? "text-good" : "text-bad",
                    )}
                  >
                    ربح {formatMoney(t.sellN - t.costN, line.currency)}
                  </p>
                )}
              </div>
            </div>
          </Step>

          <Step
            n={5}
            title="المتقدمين (الاسم زي الباسبور)"
            done={people.every((n) => n.trim().length >= 2)}
          >
            <datalist id={`visa-names-${line.key}`}>
              {pax
                .filter((p) => p.name.trim())
                .map((p) => (
                  <option key={p.key} value={p.name.trim()} />
                ))}
            </datalist>
            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {people.map((name, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-violet-500/12 text-xs font-bold text-violet-800 tabular-nums dark:text-violet-200">
                    {i + 1}
                  </span>
                  <Input
                    aria-label={`اسم المتقدم ${i + 1}`}
                    list={`visa-names-${line.key}`}
                    maxLength={120}
                    placeholder="الاسم زي الباسبور"
                    className="h-9"
                    value={name}
                    onChange={(e) => {
                      const next = [...people];
                      next[i] = e.target.value;
                      update({ people: next });
                    }}
                  />
                </li>
              ))}
            </ol>
          </Step>

          <Step n={6} title="الورق المطلوب من العميل" done={papers.length > 0}>
            <div className="flex flex-wrap gap-1.5">
              {VISA_PAPERS.map((x) => {
                const on = papers.includes(x);
                return (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setD(
                        "papers",
                        (on ? papers.filter((y) => y !== x) : [...papers, x]).join("|"),
                      )
                    }
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors",
                      on
                        ? "border-violet-500/50 bg-violet-500/12 text-violet-800 dark:text-violet-200"
                        : "hover:bg-muted",
                    )}
                  >
                    <FileCheck2 className={cn("size-3.5", !on && "text-muted-foreground")} /> {x}
                  </button>
                );
              })}
            </div>
            <Input
              aria-label="ورق تاني"
              className="mt-2 h-9"
              maxLength={200}
              placeholder="ورق تاني أو ملاحظات للشركة"
              value={d["papers_note"] ?? ""}
              onChange={(e) => setD("papers_note", e.target.value)}
            />
          </Step>
        </>
      )}
    </div>
  );
}
