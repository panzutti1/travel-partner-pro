// «حجز جديد» — everything on one page: customer by phone, passengers, then tap the services
// (hotel, transport, flight, visa, hajj & umrah — one tile —, day trips) and «احجز». One call books every line.
// The same page is the booking's own page («متابعة الحجز», `follow`): the booked services sit on top as
// cards (./FollowServices), the customer is the booking's, and the same tiles add another hotel or
// service to the booking (`into` in the payload — owner's decision 2026-11-14).
import { OwnerAssign } from "@/features/hotel-bookings/OwnerAssign";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { catalogQuery } from "@/features/hotel-bookings/api";
import { Link } from "@tanstack/react-router";
import {
  Baby,
  CheckCircle2,
  ExternalLink,
  FileText,
  History,
  RotateCcw,
  Ticket,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { addDays, formatMoney, todayIso } from "@/features/operations/model";
import { newKey } from "@/features/finance/model";
import { useAuth } from "@/lib/auth";
import { clearDraft, hasContent, loadDraft, maxKey, saveDraft, type BookingDraft } from "./draft";
import { hbKeys } from "@/features/hotel-bookings/api";
import { createUnified, type CustomerKind, type FoundCustomer, type UnifiedResult } from "./api";
import { CustomerSection, kindOf } from "./CustomerSection";
import {
  NB_TILES,
  NB_TILE_LABEL,
  onTile,
  tileKind,
  buildPayload,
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
import { StepNav as Stepper } from "@/components/app/StepNav";
import { GroupDocDialog } from "@/features/documents/GroupDocDialog";
import { PaymentSection, usePayment } from "./PaymentSection";
import {
  emptyPay,
  payPayload,
  payProblem,
  restorePay,
  restWayLabel,
  type PayState,
} from "./payment";
import { lineFacts, shortDay } from "./facts";
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { BookingThread } from "@/features/chat/BookingThread";
import { FollowPay } from "./FollowPay";
import {
  FollowServiceCard,
  STAGE_CHIP,
  memberTitle,
  travellersOf,
  useBookingMembers,
} from "./FollowServices";

export type FollowBooking = { anchor: BookingDetail; onBack: () => void };

export function NewBookingPage({ follow }: { follow?: FollowBooking } = {}) {
  const qc = useQueryClient();
  const me = useAuth().profile?.id ?? "";
  // the booking's own page keeps no draft (the booking is saved already)
  const uid = follow ? "" : me;
  const fb = follow?.anchor;
  const { members, loading: membersLoading } = useBookingMembers(
    fb ?? ({ reservation_id: "", group: { members: [] } } as unknown as BookingDetail),
  );
  const live = fb ? members.filter((m): m is BookingDetail => Boolean(m)) : [];
  const [openMember, setOpenMember] = useState<string | null>(null);
  // what was typed before a reload / closed tab comes back (see ./draft)
  const [restored, setRestored] = useState(() => {
    const d = uid ? loadDraft(uid) : null;
    if (d) keysAbove(maxKey(d));
    return d;
  });
  const [phone, setPhone] = useState(restored?.phone ?? "");
  const [customer, setCustomer] = useState<CustomerState | null>(() =>
    fb
      ? {
          mode: "existing",
          id: fb.customer.id,
          name: fb.customer.name,
          phone: fb.customer.phone ?? "",
        }
      : (restored?.customer ?? null),
  );
  // the customer's kind is picked first; the typed name / phone search that kind (./CustomerSection)
  const [ckind, setCkind] = useState<CustomerKind | null>(restored?.ckind ?? null);
  const [newName, setNewName] = useState(restored?.newName ?? "");
  const mode = "phone" as const;
  const [pax, setPax] = useState<Pax[]>(() =>
    fb ? travellersOf([fb]) : (restored?.pax ?? [newPax()]),
  );
  // the booking's page: every service's travellers once they load (until something is typed)
  const paxTouched = useRef(false);
  useEffect(() => {
    if (fb && !membersLoading && !paxTouched.current) setPax(travellersOf(members));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fb?.reservation_id, membersLoading]);
  const [lines, setLines] = useState<Line[]>(restored?.lines ?? []);
  const [notes, setNotes] = useState(restored?.notes ?? "");
  // «الدفع مش دلوقتي» (a date) by default; «العميل هيدفع دلوقتي» = any amount + the rest's way and date
  const [pay, setPay] = useState<PayState>(() =>
    restorePay(
      restored ? { ...restored.pay, now: restored.pay?.now ?? restored.payNow } : undefined,
    ),
  );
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
    ckind,
    newName,
    pax,
    lines,
    notes,
    pay,
    payNow: pay.now,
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
  }, [phone, customer, ckind, newName, pax, lines, notes, pay, key, done]);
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

  // ---------------------------------------------------------------- customer
  // only a registered customer books: a new one is registered from the customer section first
  const effective: CustomerState | null = customer?.mode === "existing" ? customer : null;

  const pickCustomer = (c: FoundCustomer) => {
    setCustomer({ mode: "existing", id: c.id, name: c.name, phone: c.phone });
    setCkind(kindOf(c));
    setPhone(c.phone);
    // a person travels too, unless the first passenger was already typed; a company doesn't
    if (!c.is_individual) return;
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
  };

  // ---------------------------------------------------------------- passengers
  const setP = (k: number, p: Partial<Pax>) => {
    paxTouched.current = true;
    setPax((l) => l.map((x) => (x.key === k ? { ...x, ...p } : x)));
  };
  const addPax = (type: Pax["type"]) => {
    paxTouched.current = true;
    return setPax((l) => {
      const adultPhone = l.find((x) => x.type === "adult" && phoneOk(x.phone))?.phone ?? "";
      return [...l, newPax({ type, phone: type === "child" ? adultPhone : "" })];
    });
  };
  const removePax = (k: number) => setPax((l) => (l.length > 1 ? l.filter((x) => x.key !== k) : l));

  // ---------------------------------------------------------------- services
  const firstDate = useMemo(() => {
    const h = lines.find((l) => l.type === "hotel" || l.type === "external_hotel");
    return h && "checkIn" in h ? h.checkIn : addDays(todayIso(), 1);
  }, [lines]);
  /** the trip's first day (payment date picks) */
  const tripStart = useMemo(() => {
    const ds = lines
      .map((l) => ("checkIn" in l ? l.checkIn : l.date))
      .filter((d) => d && d >= todayIso())
      .sort();
    return ds[0] ?? "";
  }, [lines]);
  const catalog = useQuery({ ...catalogQuery, enabled: lines.some((l) => l.type === "hotel") });
  const hotelName = (id: string) => catalog.data?.find((h) => h.id === id)?.name ?? "";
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
  const payment = usePayment(lines, pax, pay, customerId, currency);
  const problem =
    firstProblem(effective, pax, lines) ??
    payProblem(payment.rows, pay, currency, payment.available, payment.fx, todayIso());
  const book = useMutation({
    mutationFn: () => {
      if (problem) throw new Error(problem);
      const payload = buildPayload({
        key,
        currency,
        notes,
        customer: effective!,
        pax,
        lines,
        pay: payPayload(
          payment.rows,
          pay,
          currency,
          payment.available,
          payment.fx,
          payment.cashMethod,
        ),
      }) as Record<string, unknown>;
      return createUnified((fb ? { ...payload, into: fb.reservation_id } : payload) as never);
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      if (fb) {
        // added to the booking: stay on its page, the new services show up on top
        toast.success(`اتضاف على الحجز: ${r.bookings.map((b) => b.ref).join("، ")}`);
        setLines([]);
        setPay(emptyPay());
        setKey(newKey());
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      toast.success(`تم الحجز: ${r.bookings.map((b) => b.ref).join("، ")}`);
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
    setCkind(null);
    setPax([newPax()]);
    setLines([]);
    setNotes("");
    setPay(emptyPay());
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
      {fb && (
        <div className="flex flex-wrap items-end justify-between gap-3 lg:col-span-2">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold">
              حجز <span dir="ltr">{fb.ref}</span>
            </h1>
            <p className="text-sm text-muted-foreground">
              <bdi>{fb.customer.name}</bdi> ·{" "}
              {live.length === 1 ? "خدمة واحدة" : `${live.length} خدمات`} · اتعمل{" "}
              {shortDay(fb.created_at.slice(0, 10))}
              {(fb.creator_name ?? fb.created_by_name)
                ? ` بواسطة ${fb.creator_name ?? fb.created_by_name}`
                : ""}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              المسؤول: <OwnerAssign b={fb} />
            </p>
          </div>
          <Button type="button" variant="outline" onClick={follow?.onBack}>
            → رجوع للحجوزات
          </Button>
        </div>
      )}
      <Stepper
        className="lg:col-span-2"
        steps={[
          {
            id: "nb-services",
            label: "الخدمة",
            done: fb ? live.length > 0 : lines.length > 0,
          },
          { id: "nb-customer", label: "العميل", done: customer?.mode === "existing" },
          { id: "nb-pax", label: "المسافرين", done: pax.every((p) => p.name.trim() !== "") },
          {
            id: lines.length > 0 ? "nb-pay" : fb ? "nb-collect" : "nb-services",
            label: "الدفع",
            done: fb
              ? lines.length === 0 && live.every((m) => m.outstanding <= 0)
              : lines.length > 0 && !problem,
          },
          ...(fb
            ? [
                {
                  id: "nb-follow",
                  label: "المتابعة",
                  done: live.every((m) => ["checked_in", "cancelled"].includes(m.stage)),
                },
              ]
            : []),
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
          {fb && (
            <div className="mb-5 space-y-3">
              <p className="px-1 font-semibold">
                خدمات الحجز{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  {membersLoading ? "جارٍ التحميل…" : `(${live.length})`}
                </span>
              </p>
              {live.map((m) => (
                <FollowServiceCard
                  key={m.reservation_id}
                  d={m}
                  open={openMember === m.reservation_id}
                  onToggle={() =>
                    setOpenMember((o) => (o === m.reservation_id ? null : m.reservation_id))
                  }
                />
              ))}
            </div>
          )}
          <p className="mb-3 px-1 font-semibold">
            {fb ? "ضيف خدمة على الحجز" : lines.length ? "ضيف خدمة تانية" : "اختار الخدمة"}
          </p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {NB_TILES.map((k) => {
              const Icon = NB_ICON[tileKind(k)];
              const count = lines.filter((l) => onTile(k, l)).length;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => addLine(tileKind(k))}
                  className="group relative flex flex-col items-center gap-2 rounded-xl border p-4 text-sm font-medium transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                >
                  <span
                    className={cn(
                      "grid size-12 place-items-center rounded-2xl",
                      NB_TONE[tileKind(k)],
                    )}
                  >
                    <Icon className="size-6" />
                  </span>
                  {NB_TILE_LABEL[k]}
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

        {/* the booking's page: paying is always right here while money is owed */}
        {fb && <FollowPay anchor={fb} members={live} />}

        {/* customer */}
        {fb ? (
          <section
            id="nb-customer"
            aria-label="العميل"
            className="vx-card scroll-mt-24 rounded-2xl border bg-card p-5 shadow-sm"
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                <UserPlus className="size-4" />
              </span>
              <h2 className="font-semibold">العميل</h2>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs",
                  fb.customer.mode === "credit" ? "bg-primary/10 text-primary" : "bg-muted",
                )}
              >
                {fb.customer.mode === "credit" ? "كريديت" : "كاش"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-muted/30 px-4 py-3">
              <span className="text-base font-semibold">
                <bdi>{fb.customer.name}</bdi>{" "}
                <span dir="ltr" className="text-xs font-normal text-muted-foreground">
                  {fb.customer.code}
                </span>
              </span>
              {fb.customer.phone && (
                <a
                  href={`tel:${fb.customer.phone}`}
                  dir="ltr"
                  className="tabular-nums text-primary hover:underline"
                >
                  {fb.customer.phone}
                </a>
              )}
              <span className="text-xs text-muted-foreground">
                أي خدمة تضيفها بتتسجل على نفس العميل
              </span>
            </div>
          </section>
        ) : (
          <CustomerSection
            kind={ckind}
            onKind={(k) => {
              setCkind(k);
              setCustomer(null);
            }}
            customer={customer}
            name={newName}
            onName={setNewName}
            phone={phone}
            onPhone={setPhone}
            onPick={pickCustomer}
            onClear={clearCustomer}
            amount={sum.by[Object.keys(sum.by)[0] ?? "EGP"] ?? 0}
          />
        )}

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
            {fb
              ? "دول مسافرين الحجز — أي خدمة تضيفها بتاخد أسماءها من هنا، وتقدر تضيف مسافر جديد."
              : "المسافرين اختياري — ممكن تسيبهم فاضيين وتكملهم بعدين. مش بيتسجلوا عملاء، العميل هو اللي فوق بس. التليفون اختياري. Enter في آخر اسم يضيف مسافر."}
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
              pay={pay}
              onPay={setPay}
              start={tripStart}
              state={payment}
              currency={currency}
              customerName={customer?.mode === "existing" ? customer.name : newName}
            />
          </div>
        )}
        <div ref={linesEnd} />
        {fb && (
          <section
            id="nb-follow"
            aria-label="المتابعة"
            className="vx-card scroll-mt-24 space-y-3 rounded-2xl border bg-card p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                <History className="size-4" />
              </span>
              <h2 className="font-semibold">المتابعة</h2>
              <span className="text-xs text-muted-foreground">
                النقاش على الحجز — وسجل كل خدمة في «التفاصيل والتعديل»
              </span>
            </div>
            <BookingThread reservationId={fb.reservation_id} />
          </section>
        )}
        {!fb && lines.length === 0 && (
          <p className="flex items-center justify-center gap-2 rounded-xl border border-dashed py-8 text-sm text-muted-foreground">
            <Search className="size-4" /> اختار خدمة من فوق عشان تبدأ
          </p>
        )}
      </div>

      {/* summary */}
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <div className="vx-card space-y-3 rounded-2xl border bg-card p-5 shadow-sm">
          <h2 className="font-display text-lg font-semibold">ملخص الحجز</h2>
          {fb && <FollowSummary members={live} />}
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
          {fb && lines.length > 0 && (
            <p className="text-xs font-semibold text-primary">هيتضاف على الحجز</p>
          )}
          {lines.length > 0 && (
            <ul className="divide-y rounded-lg border text-sm">
              {lines.map((l) => {
                const t = lineTotal(l, pax);
                const f = lineFacts(l, pax, l.type === "hotel" ? hotelName(l.hotelId) : "");
                return (
                  <li key={l.key} className="space-y-1 px-3 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0">
                        <span className="me-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">
                          {f.kind}
                        </span>
                        <b className="font-medium">{f.title}</b>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {t.amount !== null ? formatMoney(t.amount, t.currency) : "—"}
                      </span>
                    </div>
                    {f.rows.map((r) => (
                      <p key={r} className="text-xs leading-relaxed text-muted-foreground">
                        {r}
                      </p>
                    ))}
                  </li>
                );
              })}
            </ul>
          )}
          {(!fb || lines.length > 0) && (
            <div className="rounded-lg bg-muted/60 px-3 py-2">
              <p className="text-xs text-muted-foreground">{fb ? "إجمالي الإضافة" : "الإجمالي"}</p>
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
          )}
          {lines.length > 0 && (
            <dl className="space-y-1 rounded-lg border px-3 py-2 text-sm">
              {payment.summary.now > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">مدفوع دلوقتي</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatMoney(payment.summary.now, currency)}
                  </dd>
                </div>
              )}
              {payment.summary.needsDate && (
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">
                    {pay.now ? "الباقي" : "هيدفع"}
                    {pay.now && pay.restWay ? ` (${restWayLabel(pay.restWay)})` : ""}
                  </dt>
                  <dd className="text-end">
                    <b className="tabular-nums">{formatMoney(payment.summary.rest, currency)}</b>
                    <span className="block text-xs text-muted-foreground">
                      {pay.dueDate ? shortDay(pay.dueDate) : "لسه مفيش تاريخ"}
                    </span>
                  </dd>
                </div>
              )}
            </dl>
          )}
          {(!fb || lines.length > 0) && (
            <>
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
                {book.isPending ? "جارٍ الحجز…" : fb ? "ضيف على الحجز" : "احجز"}
              </Button>
              <p className="text-center text-[11px] text-muted-foreground">
                Ctrl + Enter · كل خدمة بتتبعت للفندق / المورد على طول
              </p>
            </>
          )}
          {fb && (
            <FollowDocs
              ids={live.filter((m) => m.stage !== "cancelled").map((m) => m.reservation_id)}
              onBack={follow!.onBack}
            />
          )}
        </div>
      </aside>

      {/* phones: total and «احجز» always in reach */}
      <div
        className={cn(
          "sticky bottom-0 z-10 -mx-4 flex items-center gap-3 border-t bg-card/95 px-4 py-2.5 backdrop-blur lg:hidden",
          fb && lines.length === 0 && "hidden",
        )}
      >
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
          {book.isPending ? "جارٍ الحجز…" : fb ? "ضيف" : "احجز"}
        </Button>
      </div>
    </div>
  );
}

/** «متابعة الحجز»: the booking's services, money and payment date in the summary. */
function FollowSummary({ members }: { members: readonly BookingDetail[] }) {
  const by: Record<string, { due: number; paid: number; out: number }> = {};
  for (const m of members) {
    if (m.stage === "cancelled") continue;
    const x = (by[m.currency] ??= { due: 0, paid: 0, out: 0 });
    x.due += m.due;
    x.paid += m.paid;
    x.out += m.outstanding;
  }
  const due = members.find((m) => m.customer_due?.date && m.outstanding > 0)?.customer_due;
  const today = members[0]?.today ?? "";
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-lg border text-sm">
        {members.map((m) => (
          <li key={m.reservation_id} className="space-y-1 px-3 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <b className="min-w-0 truncate font-medium">
                <bdi>{memberTitle(m)}</bdi>
              </b>
              <span className="shrink-0 font-semibold tabular-nums">
                {formatMoney(m.due, m.currency)}
              </span>
            </div>
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span dir="ltr">{m.ref}</span>
              <span className={cn("rounded-full px-1.5", STAGE_CHIP[m.stage])}>
                {STAGE_LABEL[m.stage] ?? m.stage}
              </span>
              {m.check_in && m.kind === "hotel" && (
                <span>
                  {shortDay(m.check_in)} ← {shortDay(m.check_out)}
                </span>
              )}
              {m.kind === "service" && m.service?.date && <span>{shortDay(m.service.date)}</span>}
            </p>
          </li>
        ))}
      </ul>
      {Object.entries(by).map(([c, x]) => (
        <div key={c} className="space-y-2">
          <div className="rounded-lg bg-muted/60 px-3 py-2">
            <p className="text-xs text-muted-foreground">إجمالي الحجز</p>
            <p className="text-2xl font-bold tabular-nums">{formatMoney(x.due, c)}</p>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg bg-good/10 px-3 py-2">
              <dt className="text-xs text-muted-foreground">المدفوع</dt>
              <dd className="font-semibold tabular-nums text-good">{formatMoney(x.paid, c)}</dd>
            </div>
            <div className={cn("rounded-lg px-3 py-2", x.out > 0 ? "bg-bad/10" : "bg-muted/60")}>
              <dt className="text-xs text-muted-foreground">المتبقي</dt>
              <dd className={cn("font-semibold tabular-nums", x.out > 0 && "text-bad")}>
                {formatMoney(Math.max(0, x.out), c)}
              </dd>
            </div>
          </dl>
        </div>
      ))}
      {Object.values(by).some((x) => x.out > 0) && (
        <Button
          type="button"
          className="w-full"
          onClick={() =>
            document
              .getElementById("nb-collect")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          سجّل دفعة
        </Button>
      )}
      {due?.date && (
        <p className="flex justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
          <span className="text-muted-foreground">
            هيدفع{due.way ? ` (${restWayLabel(due.way)})` : ""}
          </span>
          <b className={cn(due.date < today && "text-bad")}>{shortDay(due.date)}</b>
        </p>
      )}
    </div>
  );
}

/** The whole booking's papers (one quote / invoice / voucher for every service) and the way back. */
function FollowDocs({ ids, onBack }: { ids: readonly string[]; onBack: () => void }) {
  const [doc, setDoc] = useState<"quote" | "invoice" | "voucher" | null>(null);
  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-xs font-semibold text-muted-foreground">مستندات الحجز كله</p>
      <div className="grid grid-cols-3 gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!ids.length}
          onClick={() => setDoc("voucher")}
        >
          <Ticket className="size-4" /> فاوتشر
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!ids.length}
          onClick={() => setDoc("quote")}
        >
          <FileText className="size-4" /> عرض سعر
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!ids.length}
          onClick={() => setDoc("invoice")}
        >
          <FileText className="size-4" /> فاتورة
        </Button>
      </div>
      <Button type="button" variant="ghost" className="w-full" onClick={onBack}>
        رجوع للحجوزات
      </Button>
      {doc && <GroupDocDialog ids={ids} kind={doc} onClose={() => setDoc(null)} />}
    </div>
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
        {result.bookings.length === 1 ? "حجز واحد" : `${result.bookings.length} حجوزات`} واتبعت
        للفندق / المورد.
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
                search={{ open: b.id }}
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
          {result.bookings.length > 1 ? "فاوتشر الرحلة" : "الفاوتشر"}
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
