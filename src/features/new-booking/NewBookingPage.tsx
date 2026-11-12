// «حجز جديد» — everything on one page: customer by phone, passengers, then tap the services
// (hotel, transport, flight, visa, hajj, umrah) and «احجز». One call books every line.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Baby,
  CheckCircle2,
  ExternalLink,
  FileText,
  History,
  RotateCcw,
  Ticket,
  Phone,
  Plus,
  Search,
  Trash2,
  UserPlus,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { FormError, TextAreaField, useDebounced } from "@/features/master-data/components";
import { CustomerPicker } from "@/features/operations/components";
import { addDays, formatMoney, todayIso } from "@/features/operations/model";
import { newKey } from "@/features/finance/model";
import { useAuth } from "@/lib/auth";
import { clearDraft, hasContent, loadDraft, maxKey, saveDraft, type BookingDraft } from "./draft";
import { hbKeys } from "@/features/hotel-bookings/api";
import { CustomerCreditHint } from "@/features/hotel-bookings/CustomerCredit";
import { createUnified, customersByPhone, nbKeys, type UnifiedResult } from "./api";
import {
  NB_KINDS,
  NB_LABEL,
  buildPayload,
  digits,
  firstProblem,
  lineTitle,
  lineTotal,
  newPax,
  nextKey,
  phoneOk,
  totals,
  type CustomerState,
  type Line,
  type NbKind,
  type Pax,
  keysAbove,
} from "./model";
import { HotelLineCard, emptyHotel } from "./HotelLineCard";
import { ServiceLineCard, emptyService } from "./ServiceLineCard";
import { NB_ICON, NB_TONE } from "./shared";
import { GroupDocDialog } from "@/features/documents/GroupDocDialog";
import { PaymentSection, usePayment } from "./PaymentSection";
import { emptyPay, payPayload, payProblem, type PayState } from "./payment";

export function NewBookingPage() {
  const qc = useQueryClient();
  const uid = useAuth().profile?.id ?? "";
  // what was typed before a reload / closed tab comes back (see ./draft)
  const [restored, setRestored] = useState(() => {
    const d = uid ? loadDraft(uid) : null;
    if (d) keysAbove(maxKey(d));
    return d;
  });
  const [phone, setPhone] = useState(restored?.phone ?? "");
  const [customer, setCustomer] = useState<CustomerState | null>(restored?.customer ?? null);
  // how the customer is found: by phone, by name, or added here (a new individual only)
  const [mode, setMode] = useState<"phone" | "name" | "new">(restored?.mode ?? "phone");
  const [newName, setNewName] = useState(restored?.newName ?? "");
  const [pax, setPax] = useState<Pax[]>(() => restored?.pax ?? [newPax()]);
  const [lines, setLines] = useState<Line[]>(restored?.lines ?? []);
  const [notes, setNotes] = useState(restored?.notes ?? "");
  const [pay, setPay] = useState<PayState>(() => restored?.pay ?? emptyPay());
  // «حجز مبدئي — الدفع بعدين» by default; payment details only when the customer pays now
  const [payNow, setPayNow] = useState(restored?.payNow ?? false);
  const usedPay = payNow ? pay : emptyPay();
  const [key, setKey] = useState(() => restored?.key ?? newKey());
  const [error, setError] = useState("");
  const [done, setDone] = useState<UnifiedResult | null>(null);

  // ---------------------------------------------------------------- keep a draft
  const latest = useRef<BookingDraft | null>(null);
  latest.current = {
    v: 2,
    savedAt: Date.now(),
    phone,
    customer,
    mode,
    newName,
    pax,
    lines,
    notes,
    pay,
    payNow,
    key,
  };
  const flush = useRef(() => {});
  flush.current = () => {
    const d = latest.current;
    if (!uid || !d) return;
    if (done || !hasContent(d)) clearDraft(uid);
    else saveDraft(uid, { ...d, savedAt: Date.now() });
  };
  useEffect(() => {
    const t = window.setTimeout(() => flush.current(), 400);
    return () => window.clearTimeout(t);
  }, [phone, customer, mode, newName, pax, lines, notes, pay, payNow, key, done]);
  useEffect(() => {
    // leaving the tab or the page: save right away, not after the pause
    const now = () => flush.current();
    const hidden = () => document.visibilityState === "hidden" && now();
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      now();
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  const linesEnd = useRef<HTMLDivElement>(null);

  // ---------------------------------------------------------------- customer by phone
  const phoneQ = useDebounced(phone, 250);
  const matches = useQuery({
    queryKey: nbKeys.phone(digits(phoneQ)),
    queryFn: () => customersByPhone(phoneQ),
    enabled: phoneOk(phoneQ) && customer?.mode !== "existing",
  });
  const found = matches.data ?? [];
  // a single match is the customer; otherwise it's a new customer with this phone
  useEffect(() => {
    if (customer?.mode === "existing" || !phoneOk(phoneQ) || !matches.data) return;
    const only = found.length === 1 ? found[0] : undefined;
    if (only)
      pickCustomer({
        id: only.id,
        name: only.name,
        phone: only.phone,
        individual: only.is_individual,
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches.data]);
  const effective: CustomerState | null =
    customer?.mode === "existing"
      ? customer
      : mode === "new" && phoneOk(phone) && found.length === 0
        ? { mode: "new", name: newName, phone, kind: "individual" }
        : null;

  const pickCustomer = (c: { id: string; name: string; phone: string; individual: boolean }) => {
    setCustomer({ mode: "existing", id: c.id, name: c.name, phone: c.phone });
    setPhone(c.phone);
    // a person travels too, unless the first passenger was already typed; a company doesn't
    if (!c.individual) return;
    setPax((list) => {
      const [first, ...rest] = list;
      if (first && !first.name.trim() && !first.phone.trim())
        return [{ ...first, name: c.name, phone: c.phone }, ...rest];
      return list;
    });
  };
  const clearCustomer = () => {
    setCustomer(null);
    setPhone("");
    setNewName("");
    setMode("phone");
  };
  // a new customer's name/phone flows into passenger 1 while it's still the same person
  const syncFirst = (name: string, ph: string) =>
    setPax((list) => {
      const [first, ...rest] = list;
      if (!first) return list;
      return [{ ...first, name, phone: ph }, ...rest];
    });

  // ---------------------------------------------------------------- passengers
  const setP = (k: number, p: Partial<Pax>) =>
    setPax((l) => l.map((x) => (x.key === k ? { ...x, ...p } : x)));
  const addPax = (type: Pax["type"]) =>
    setPax((l) => {
      const adultPhone = l.find((x) => x.type === "adult" && phoneOk(x.phone))?.phone ?? "";
      return [...l, newPax({ type, phone: type === "child" ? adultPhone : "" })];
    });
  const removePax = (k: number) => setPax((l) => (l.length > 1 ? l.filter((x) => x.key !== k) : l));

  // ---------------------------------------------------------------- services
  const firstDate = useMemo(() => {
    const h = lines.find((l) => l.type === "hotel" || l.type === "external_hotel");
    return h && "checkIn" in h ? h.checkIn : addDays(todayIso(), 1);
  }, [lines]);
  const addLine = (k: NbKind) => {
    const key = nextKey();
    setLines((l) => [...l, k === "hotel" ? emptyHotel(key) : emptyService(key, k, firstDate)]);
    setTimeout(() => linesEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 50);
  };
  const setLine = (l: Line) => setLines((all) => all.map((x) => (x.key === l.key ? l : x)));
  const removeLine = (k: number) => setLines((all) => all.filter((x) => x.key !== k));

  // ---------------------------------------------------------------- book
  const sum = totals(lines, pax);
  const currency = lines.map((l) => lineTotal(l, pax).currency)[0] ?? "EGP";
  const customerId = customer?.mode === "existing" ? customer.id : null;
  const payment = usePayment(lines, pax, usedPay, customerId, currency);
  const problem =
    firstProblem(effective, pax, lines) ??
    payProblem(payment.rows, usedPay, currency, payment.available, payment.fx);
  const book = useMutation({
    mutationFn: () => {
      if (problem) throw new Error(problem);
      return createUnified(
        buildPayload({
          key,
          currency,
          notes,
          customer: effective!,
          pax,
          lines,
          pay: payPayload(payment.rows, usedPay, currency, payment.cashMethod),
        }),
      );
    },
    onSuccess: (r) => {
      toast.success(`تم الحجز: ${r.bookings.map((b) => b.ref).join("، ")}`);
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      setDone(r);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر إنشاء الحجز"),
  });
  const submit = () => {
    setError("");
    if (!book.isPending) book.mutate();
  };
  const reset = () => {
    setRestored(null);
    if (uid) clearDraft(uid);
    clearCustomer();
    setPax([newPax()]);
    setLines([]);
    setNotes("");
    setPay(emptyPay());
    setPayNow(false);
    setKey(newKey());
    setDone(null);
    setError("");
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (done) return <Done result={done} lines={lines} onAgain={reset} />;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Stepper
        className="lg:col-span-2"
        steps={[
          { id: "nb-services", label: "الخدمة", done: lines.length > 0 },
          { id: "nb-customer", label: "العميل", done: Boolean(customer) || newName.trim() !== "" },
          { id: "nb-pax", label: "المسافرين", done: pax.every((p) => p.name.trim() !== "") },
          {
            id: lines.length > 0 ? "nb-pay" : "nb-services",
            label: "الدفع",
            done: lines.length > 0 && !problem,
          },
        ]}
      />
      <div className="min-w-0 space-y-4">
        {restored && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/30 bg-primary/8 px-4 py-3 text-sm"
          >
            <History className="size-4 shrink-0 text-primary" />
            <p className="min-w-0 flex-1">
              رجّعنالك الحجز اللي كنت بتعمله
              <span className="text-muted-foreground">
                {" "}
                — آخر حفظ{" "}
                {new Date(restored.savedAt).toLocaleTimeString("ar-EG", {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </span>
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={() => setRestored(null)}>
              تمام
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={reset}>
              <RotateCcw className="size-4" /> ابدأ حجز جديد
            </Button>
          </div>
        )}
        {/* services first: what the customer wants decides the rest */}
        <section
          id="nb-services"
          aria-label="الخدمات"
          className="vx-card scroll-mt-24 rounded-2xl border bg-card p-5 shadow-sm"
        >
          <p className="mb-3 px-1 font-semibold">
            {lines.length ? "ضيف خدمة تانية" : "اختار الخدمة"}
          </p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {NB_KINDS.map((k) => {
              const Icon = NB_ICON[k];
              const count = lines.filter((l) =>
                l.type === "service" ? l.kind === k : k === "hotel",
              ).length;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => addLine(k)}
                  className="group relative flex flex-col items-center gap-2 rounded-xl border p-4 text-sm font-medium transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                >
                  <span className={cn("grid size-12 place-items-center rounded-2xl", NB_TONE[k])}>
                    <Icon className="size-6" />
                  </span>
                  {NB_LABEL[k]}
                  {count > 0 && (
                    <span className="absolute end-1.5 top-1.5 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] text-primary-foreground tabular-nums">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* customer */}
        <section
          id="nb-customer"
          className="vx-card scroll-mt-24 rounded-2xl border bg-card p-5 shadow-sm"
          aria-label="العميل"
        >
          <div className="mb-3 flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
              <UserRound className="size-4" />
            </span>
            <h2 className="font-semibold">العميل</h2>
            {!customer && (
              <div className="ms-auto flex items-center gap-3 text-xs">
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => setMode(mode === "name" ? "phone" : "name")}
                >
                  {mode === "name" ? "بحث بالتليفون" : "بحث بالاسم"}
                </button>
                {mode !== "new" && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setMode("new")}>
                    <UserPlus className="size-4" /> عميل جديد (فرد)
                  </Button>
                )}
              </div>
            )}
          </div>
          {customer?.mode === "existing" ? (
            <div className="space-y-2">
              <div className="flex items-center gap-3 rounded-lg bg-primary/8 px-3 py-2">
                <CheckCircle2 className="size-5 text-primary" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{customer.name}</p>
                  <p dir="ltr" className="text-end text-xs text-muted-foreground rtl:text-start">
                    {customer.phone}
                  </p>
                </div>
                <Button type="button" size="sm" variant="ghost" onClick={clearCustomer}>
                  <X className="size-4" /> تغيير
                </Button>
              </div>
              <CustomerCreditHint
                party={customer.id}
                amount={sum.by[Object.keys(sum.by)[0] ?? "EGP"] ?? 0}
              />
            </div>
          ) : mode === "name" ? (
            <CustomerPicker
              value={null}
              label="ابحث عن العميل"
              onChange={(c) => {
                if (!c) return;
                pickCustomer({
                  id: c.id,
                  name: c.name,
                  phone: "",
                  individual: c.code.startsWith("IND"),
                });
              }}
            />
          ) : mode === "new" ? (
            <div className="space-y-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3">
              <p className="flex items-center gap-2 text-sm font-medium">
                <UserPlus className="size-4 text-primary" /> عميل جديد — فرد
              </p>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
                <Input
                  autoFocus
                  aria-label="اسم العميل الجديد"
                  placeholder="الاسم"
                  className="h-10"
                  maxLength={200}
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    syncFirst(e.target.value, phone);
                  }}
                />
                <label className="relative block">
                  <span className="sr-only">تليفون العميل</span>
                  <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    dir="ltr"
                    inputMode="tel"
                    maxLength={40}
                    placeholder="01xxxxxxxxx"
                    aria-label="تليفون العميل"
                    className="h-10 pl-9 tabular-nums"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      syncFirst(newName, e.target.value);
                    }}
                  />
                </label>
              </div>
              {found.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">الرقم ده مسجل لعملاء:</span>
                  {found.map((c) => (
                    <Button
                      key={c.id}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => pickCustomer({ ...c, individual: c.is_individual })}
                    >
                      {c.name}
                    </Button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {matches.isFetching
                    ? "بندوّر على الرقم…"
                    : "هيتسجل عميل فرد مع الحجز. لو الرقم مسجل قبل كده هيتختار لوحده."}{" "}
                  الشركات تتضاف من{" "}
                  <Link to="/parties" className="text-primary hover:underline">
                    «العملاء والموردون»
                  </Link>
                  .
                </p>
              )}
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => {
                  setMode("phone");
                  setNewName("");
                }}
              >
                رجوع للبحث
              </button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
              <label className="relative block">
                <span className="sr-only">تليفون العميل</span>
                <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  autoFocus
                  dir="ltr"
                  inputMode="tel"
                  maxLength={40}
                  placeholder="01xxxxxxxxx"
                  aria-label="تليفون العميل"
                  className="h-10 pl-9 text-base tabular-nums"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
              {found.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">الرقم ده لأكتر من عميل:</span>
                  {found.map((c) => (
                    <Button
                      key={c.id}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => pickCustomer({ ...c, individual: c.is_individual })}
                    >
                      {c.name}
                    </Button>
                  ))}
                </div>
              ) : phoneOk(phone) && found.length === 0 && !matches.isFetching ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">مفيش عميل بالرقم ده.</span>
                  <Button type="button" size="sm" onClick={() => setMode("new")}>
                    <UserPlus className="size-4" /> سجّله عميل جديد
                  </Button>
                </div>
              ) : (
                <p className="self-center text-sm text-muted-foreground">
                  {matches.isFetching ? "بندوّر…" : "اكتب التليفون — لو العميل مسجل هيظهر لوحده"}
                </p>
              )}
            </div>
          )}
        </section>

        {/* passengers */}
        <section
          id="nb-pax"
          className="vx-card scroll-mt-24 rounded-2xl border bg-card p-5 shadow-sm"
          aria-label="المسافرين"
        >
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
              <UserPlus className="size-4" />
            </span>
            <h2 className="font-semibold">المسافرين</h2>
            <span className="text-xs text-muted-foreground">
              {pax.filter((p) => p.type === "adult").length} بالغ
              {pax.some((p) => p.type === "child")
                ? ` · ${pax.filter((p) => p.type === "child").length} طفل`
                : ""}
            </span>
            <div className="ms-auto flex gap-1.5">
              <Button type="button" size="sm" variant="outline" onClick={() => addPax("adult")}>
                <Plus className="size-4" /> بالغ
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => addPax("child")}>
                <Baby className="size-4" /> طفل
              </Button>
            </div>
          </div>
          <ol className="space-y-2">
            {pax.map((p, i) => (
              <li
                key={p.key}
                className="grid grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2 max-sm:rounded-lg max-sm:border max-sm:p-2 sm:grid-cols-[1.5rem_minmax(0,1fr)_12rem_7rem_4.5rem_2rem]"
              >
                <span className="text-center text-xs text-muted-foreground tabular-nums max-sm:row-start-1">
                  {i + 1}
                </span>
                <Input
                  aria-label={`اسم المسافر ${i + 1}`}
                  placeholder="الاسم زي الباسبور"
                  maxLength={120}
                  className="h-9 max-sm:col-span-2 max-sm:row-start-1"
                  value={p.name}
                  onChange={(e) => setP(p.key, { name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (i === pax.length - 1) addPax("adult");
                    }
                  }}
                />
                <Input
                  aria-label={`تليفون المسافر ${i + 1}`}
                  placeholder="التليفون (اختياري)"
                  dir="ltr"
                  inputMode="tel"
                  maxLength={40}
                  className={cn(
                    "h-9 tabular-nums max-sm:col-start-2 max-sm:row-start-2",
                    p.phone && !phoneOk(p.phone) && "border-bad",
                  )}
                  value={p.phone}
                  onChange={(e) => setP(p.key, { phone: e.target.value })}
                />
                <NativeSelect
                  aria-label={`نوع المسافر ${i + 1}`}
                  className="h-9 max-sm:col-start-3 max-sm:row-start-2"
                  value={p.type}
                  onChange={(e) => setP(p.key, { type: e.target.value as Pax["type"] })}
                >
                  <option value="adult">بالغ</option>
                  <option value="child">طفل</option>
                </NativeSelect>
                {p.type === "child" ? (
                  <Input
                    aria-label={`سن الطفل ${i + 1}`}
                    placeholder="السن"
                    type="number"
                    min={0}
                    max={17}
                    dir="ltr"
                    className="h-9 tabular-nums max-sm:col-start-3 max-sm:row-start-3"
                    value={p.age}
                    onChange={(e) => setP(p.key, { age: e.target.value })}
                  />
                ) : (
                  <span className="max-sm:hidden" />
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-bad max-sm:col-start-4 max-sm:row-start-1"
                  aria-label={`شيل المسافر ${i + 1}`}
                  disabled={pax.length === 1}
                  onClick={() => removePax(p.key)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-muted-foreground">
            المسافرين مش بيتسجلوا عملاء — العميل هو اللي فوق بس. التليفون اختياري. Enter في آخر اسم
            يضيف مسافر.
          </p>
        </section>

        {lines.map((l) =>
          l.type === "service" ? (
            <ServiceLineCard
              key={l.key}
              line={l}
              pax={pax}
              onChange={setLine}
              onRemove={() => removeLine(l.key)}
            />
          ) : (
            <HotelLineCard
              key={l.key}
              line={l}
              pax={pax}
              customerId={customerId}
              onChange={setLine}
              onRemove={() => removeLine(l.key)}
            />
          ),
        )}
        {lines.length > 0 && (
          <div id="nb-pay" className="scroll-mt-24">
            <PaymentSection
              lines={lines}
              pay={pay}
              onPay={setPay}
              now={payNow}
              onNow={setPayNow}
              state={payment}
              currency={currency}
              customerName={customer?.mode === "existing" ? customer.name : newName}
            />
          </div>
        )}
        <div ref={linesEnd} />
        {lines.length === 0 && (
          <p className="flex items-center justify-center gap-2 rounded-xl border border-dashed py-8 text-sm text-muted-foreground">
            <Search className="size-4" /> اختار خدمة من فوق عشان تبدأ
          </p>
        )}
      </div>

      {/* summary */}
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <div className="vx-card space-y-3 rounded-2xl border bg-card p-5 shadow-sm">
          <h2 className="font-display text-lg font-semibold">ملخص الحجز</h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">العميل</dt>
              <dd className="truncate font-medium">
                {customer?.mode === "existing" ? customer.name : newName.trim() || "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">المسافرين</dt>
              <dd className="tabular-nums">{pax.length}</dd>
            </div>
          </dl>
          {lines.length > 0 && (
            <ul className="divide-y rounded-lg border text-sm">
              {lines.map((l) => {
                const t = lineTotal(l, pax);
                return (
                  <li key={l.key} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span>{lineTitle(l)}</span>
                    <span className="tabular-nums">
                      {t.amount !== null ? formatMoney(t.amount, t.currency) : "—"}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="rounded-lg bg-muted/60 px-3 py-2">
            <p className="text-xs text-muted-foreground">الإجمالي</p>
            {Object.keys(sum.by).length === 0 ? (
              <p className="text-2xl font-bold">—</p>
            ) : (
              Object.entries(sum.by).map(([c, v]) => (
                <p key={c} className="text-2xl font-bold tabular-nums">
                  {formatMoney(v, c)}
                </p>
              ))
            )}
          </div>
          {payment.summary.now > 0 && (
            <p className="flex justify-between rounded-lg border px-3 py-2 text-sm">
              <span className="text-muted-foreground">مدفوع دلوقتي</span>
              <b className="tabular-nums">{formatMoney(payment.summary.now, currency)}</b>
            </p>
          )}
          <TextAreaField
            label="ملاحظات (اختياري)"
            rows={2}
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <FormError message={error} />
          {problem && !error && <p className="text-xs text-muted-foreground">⟵ {problem}</p>}
          <Button
            type="button"
            className="h-11 w-full text-base"
            disabled={book.isPending || Boolean(problem)}
            onClick={submit}
          >
            {book.isPending ? "جارٍ الحجز…" : "احجز"}
          </Button>
          <p className="text-center text-[11px] text-muted-foreground">
            Ctrl + Enter · كل خدمة بتبقى حجز في «حجز مبدئي»
          </p>
        </div>
      </aside>

      {/* phones: total and «احجز» always in reach */}
      <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-3 border-t bg-card/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-muted-foreground">{problem ?? "جاهز للحجز"}</p>
          <p className="truncate text-lg font-bold tabular-nums">
            {Object.entries(sum.by)
              .map(([c, v]) => formatMoney(v, c))
              .join(" + ") || "—"}
          </p>
        </div>
        <Button
          type="button"
          className="h-10 min-w-28"
          disabled={book.isPending || Boolean(problem)}
          onClick={submit}
        >
          {book.isPending ? "جارٍ الحجز…" : "احجز"}
        </Button>
      </div>
    </div>
  );
}

/** Four numbered steps; each jumps to its section and turns into a check when it is filled. */
function Stepper({
  steps,
  className,
}: {
  steps: { id: string; label: string; done: boolean }[];
  className?: string;
}) {
  const current = steps.findIndex((x) => !x.done);
  return (
    <nav
      aria-label="خطوات الحجز"
      className={cn("vx-card rounded-2xl border bg-card px-4 py-3", className)}
    >
      <ol className="flex items-center gap-2">
        {steps.map((st, i) => {
          const on = i === current;
          return (
            <li key={st.label} className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById(st.id)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                aria-current={on ? "step" : undefined}
                className="flex min-w-0 items-center gap-2 text-start"
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums transition-colors",
                    st.done
                      ? "bg-good text-white"
                      : on
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {st.done ? <CheckCircle2 className="size-4" /> : i + 1}
                </span>
                <span
                  className={cn(
                    "truncate text-sm font-medium max-sm:hidden",
                    on ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {st.label}
                </span>
              </button>
              {i < steps.length - 1 && (
                <span className="h-px min-w-3 flex-1 bg-border" aria-hidden />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Done({
  result,
  lines,
  onAgain,
}: {
  result: UnifiedResult;
  lines: readonly Line[];
  onAgain: () => void;
}) {
  const [doc, setDoc] = useState<"quote" | "invoice" | "voucher" | null>(null);
  return (
    <div className="mx-auto max-w-xl rounded-2xl border bg-card p-6 text-center shadow-sm">
      <CheckCircle2 className="mx-auto size-12 text-good" />
      <h2 className="mt-3 text-xl font-bold">تم الحجز</h2>
      <p className="text-sm text-muted-foreground">
        {result.bookings.length === 1 ? "حجز واحد" : `${result.bookings.length} حجوزات`} في «انتظار
        التأكيد».
      </p>
      <ul className="mt-4 divide-y rounded-lg border text-start">
        {result.bookings.map((b, i) => {
          const hotel = b.type === "hotel";
          return (
            <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span>
                <span className="font-medium">
                  {lines[i] ? lineTitle(lines[i]) : hotel ? "فندق" : "خدمة"}
                </span>{" "}
                <span dir="ltr" className="text-sm text-muted-foreground">
                  {b.ref}
                </span>
              </span>
              <Link
                to="/booking-stages"
                search={{ tab: "awaiting", open: b.id }}
                className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
              >
                افتح <ExternalLink className="size-3.5" />
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button type="button" variant="outline" onClick={() => setDoc("voucher")}>
          <Ticket className="size-4" />
          {result.bookings.length > 1 ? "فاوتشر مبدئي للرحلة" : "فاوتشر مبدئي"}
        </Button>
        <Button type="button" variant="outline" onClick={() => setDoc("quote")}>
          <FileText className="size-4" />
          {result.bookings.length > 1 ? "عرض سعر للحجز كله" : "عرض سعر"}
        </Button>
        <Button type="button" variant="outline" onClick={() => setDoc("invoice")}>
          <FileText className="size-4" />
          {result.bookings.length > 1 ? "فاتورة واحدة للحجز كله" : "فاتورة"}
        </Button>
        <Button type="button" onClick={onAgain}>
          حجز جديد
        </Button>
      </div>
      {doc && (
        <GroupDocDialog
          ids={result.bookings.map((b) => b.id)}
          kind={doc}
          onClose={() => setDoc(null)}
        />
      )}
    </div>
  );
}
