// «حجز جديد» — everything on one page: customer by phone, passengers, then tap the services
// (hotel, transport, flight, visa, hajj & umrah — one tile —, day trips) and «احجز». One call books every line.
// The same page is the booking's own page («متابعة الحجز», `follow`): the booked services sit on top as
// cards (./FollowServices), the customer is the booking's, and the same tiles add another hotel or
// service to the booking (`into` in the payload — owner's decision 2026-11-14).
import { bookingNo } from "@/features/bookings/number";
import { DecorArt, EmptyArt } from "@/features/customers/ProfileArt";
import { CashReceiptsButton } from "@/features/cash-receipts/CashReceiptsButton";
import { CashPaymentsButton } from "@/features/cash-payments/CashPaymentsButton";
import { BookingWhtButton } from "@/features/wht/BookingWhtButton";
import { BookingEmailButton } from "@/features/email/BookingEmail";
import { CollectionRequestButton } from "@/features/collection-request/CollectionRequestButton";
import { OwnerAssign } from "@/features/hotel-bookings/OwnerAssign";
import { StartOver } from "./StartOver";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { catalogQuery } from "@/features/hotel-bookings/api";
import { Link } from "@tanstack/react-router";
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  BedDouble,
  Banknote,
  CirclePlus,
  History,
  RotateCcw,
  Ticket,
  Search,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { FormError, TextAreaField } from "@/features/master-data/components";
import {
  LATE_DAYS,
  addDays,
  earliestBookDate,
  formatMoney,
  todayIso,
} from "@/features/operations/model";
import { newKey } from "@/features/finance/model";
import { useAuth } from "@/lib/auth";
import {
  clearDraft,
  DRAFT_TTL,
  hasContent,
  loadDraft,
  maxKey,
  saveDraft,
  type BookingDraft,
} from "./draft";
import { hbKeys, setCustomerDue } from "@/features/hotel-bookings/api";
import { saveCreatedExtNames } from "./ext-rooming-save";
import {
  createUnified,
  hotelPriceRequest,
  registerNewHotels,
  registerNewTransport,
  groupPay,
  type CustomerKind,
  type FoundCustomer,
  type UnifiedResult,
} from "./api";
import { requestAct, webKeys } from "@/features/website/api";
import { CustomerSection, kindOf } from "./CustomerSection";
import {
  NB_TILES,
  NB_TILE_LABEL,
  onTile,
  tileKind,
  buildPayload,
  firstProblem,
  belowIssues,
  deferBelowHotels,
  type DeferredPrice,
  lineTitle,
  lineTotal,
  newPax,
  nextKey,
  periodGroup,
  sameHotelLine,
  sharedPeriod,
  totals,
  type CustomerState,
  type Line,
  type NbKind,
  type Pax,
  keysAbove,
} from "./model";
import { HotelLineCard, emptyHotel, nextPeriod } from "./HotelLineCard";
import { nightsBetween } from "@/lib/format";
import { ReceiverSection } from "./ReceiverSection";
import { SalesPeople } from "./SalesPeople";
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
import { marginsQuery } from "@/features/margins/api";
import { Capsule } from "@/components/app/Capsule";
import { LineFold } from "./LineFold";
import { BelowPriceBox } from "./BelowPriceBox";
import { GroupRoomingPanel } from "@/features/hotel-bookings/GroupRooming";
import { samePeriodsWaiting } from "@/features/hotel-bookings/rooming";
import { FollowPay } from "./FollowPay";
import { useEditAll } from "./edit-registry";
import {
  FollowHotelGroup,
  FollowServiceCard,
  followBlocks,
  isStackable,
  STAGE_CHIP,
  memberTitle,
  travellersOf,
  useBookingMembers,
} from "./FollowServices";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { readPlan } from "@/features/payments/api";
import { plannedLeft } from "./planned-rows";

export type FollowBooking = { anchor: BookingDetail; onBack: () => void };

/** A request from the B2B site turned into a booking here («طلبات الموقع» → «حوّله لحجز»). */
export type WebStart = {
  id: string;
  ref: string;
  company: string;
  phone: string;
  pax: Pax[];
  line: Line | null;
  notes: string;
  summary: string;
};

/** «حجز جديد ليه» from the customer page: the customer is picked already. */
export type CustomerStart = {
  id: string;
  name: string;
  phone: string;
  individual: boolean;
  kind?: CustomerKind;
};

export function NewBookingPage({
  follow,
  web,
  forCustomer,
}: { follow?: FollowBooking; web?: WebStart; forCustomer?: CustomerStart } = {}) {
  const qc = useQueryClient();
  const auth = useAuth();
  const me = auth.profile?.id ?? "";
  // selling under the minimum / cost (owner 2026-11-18): everybody — the GM too — books with a reason
  // and the service waits for the GM's approval (from his desk) before it goes to the hotel / supplier
  const [belowReason, setBelowReason] = useState("");
  // a booking written on paper on a day off, entered later (owner 2026-12-05)
  const [lateNote, setLateNote] = useState("");
  // the booking's own page keeps no draft (the booking is saved already); nor does a site request
  // or a booking started from the customer page
  const uid = follow || web || forCustomer ? "" : me;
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
  const [phone, setPhone] = useState(web?.phone ?? restored?.phone ?? "");
  const [customer, setCustomer] = useState<CustomerState | null>(() =>
    fb
      ? {
          mode: "existing",
          id: fb.customer.id,
          name: fb.customer.name,
          phone: fb.customer.phone ?? "",
        }
      : forCustomer
        ? { mode: "existing", id: forCustomer.id, name: forCustomer.name, phone: forCustomer.phone }
        : (restored?.customer ?? null),
  );
  // the customer's kind is picked first; the typed name / phone search that kind (./CustomerSection)
  const [ckind, setCkind] = useState<CustomerKind | null>(
    web
      ? "company"
      : forCustomer
        ? forCustomer.individual
          ? "individual"
          : (forCustomer.kind ?? "company")
        : (restored?.ckind ?? null),
  );
  const [newName, setNewName] = useState(web?.company ?? restored?.newName ?? "");
  const mode = "phone" as const;
  const [pax, setPax] = useState<Pax[]>(() =>
    fb ? travellersOf([fb]) : web ? web.pax : (restored?.pax ?? [newPax()]),
  );
  // the booking's page: every service's travellers once they load (until something is typed)
  const paxTouched = useRef(false);
  useEffect(() => {
    if (fb && !membersLoading && !paxTouched.current) setPax(travellersOf(members));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fb?.reservation_id, membersLoading]);
  const [lines, setLines] = useState<Line[]>(
    web ? (web.line ? [web.line] : []) : (restored?.lines ?? []),
  );
  const [notes, setNotes] = useState(web?.notes ?? restored?.notes ?? "");
  // who sold it / who brought it (owner 2026-11-28), optional since 2026-11-29: left empty = whoever books it
  const [soldBy, setSoldBy] = useState("");
  // «الدفع مش دلوقتي» (a date) by default; «العميل هيدفع دلوقتي» = any amount + the rest's way and date
  const [pay, setPay] = useState<PayState>(() =>
    restorePay(
      restored ? { ...restored.pay, now: restored.pay?.now ?? restored.payNow } : undefined,
    ),
  );
  const [key, setKey] = useState(() => restored?.key ?? newKey());
  const [payKey, setPayKey] = useState(newKey);
  const [error, setError] = useState("");
  const sentSig = useRef("");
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
  // the 20 minutes count from the last change, not from the last save (opening the page is no change)
  const editedAt = useRef<number>(restored?.savedAt ?? Date.now());
  const lastSig = useRef("");
  const flush = useRef(() => {});
  flush.current = () => {
    const d = latest.current;
    if (!uid || !d) return;
    const { savedAt: _at, ...body } = d;
    const sig = JSON.stringify(body);
    if (lastSig.current && sig !== lastSig.current) editedAt.current = Date.now();
    lastSig.current = sig;
    if (done || !hasContent(d)) clearDraft(uid);
    else saveDraft(uid, { ...d, savedAt: editedAt.current });
  };
  // left open with no change for 20 minutes: the half-made booking goes away by itself
  const resetRef = useRef(() => {});
  useEffect(() => {
    if (!uid) return;
    const t = window.setInterval(() => {
      const d = latest.current;
      if (done || !d || !hasContent(d)) return;
      if (Date.now() - editedAt.current > DRAFT_TTL) {
        resetRef.current();
        toast.info("الحجز اللي كنت بتعمله اتشال — عدّى عليه 20 دقيقة من غير تعديل");
      }
    }, 60_000);
    return () => window.clearInterval(t);
  }, [uid, done]);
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
  // «كولابس» (owner 2026-11-25): the cards that are folded. A new service opens alone (the others fold); a card's
  // header / «اقفل» toggles it; a hotel's periods fold with their card.
  const [folded, setFolded] = useState<Set<number>>(() => new Set());
  const foldReady = useRef(false);
  const mainKeys = (all: readonly Line[]) =>
    all
      .filter(
        (x) =>
          !(
            x.type !== "service" &&
            x.periodOf !== undefined &&
            all.some((y) => y.key === x.periodOf)
          ),
      )
      .map((x) => x.key);
  useEffect(() => {
    // a draft / booking opened with several services: only the last one open
    if (foldReady.current || lines.length === 0) return;
    foldReady.current = true;
    const keys = mainKeys(lines);
    if (keys.length > 1) setFolded(new Set(keys.slice(0, -1)));
  }, [lines]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleFold = (key: number) =>
    setFolded((f) => {
      const n = new Set(f);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const addLine = (k: NbKind) => {
    const key = nextKey();
    foldReady.current = true;
    setFolded(new Set(mainKeys(lines)));
    setLines((l) => [...l, k === "hotel" ? emptyHotel(key) : emptyService(key, k, firstDate)]);
    // Show the new service card's top (owner 2026-11-18: it used to jump to the bottom of the page,
    // past the payment section).
    setTimeout(
      () =>
        document
          .getElementById(`nb-line-${key}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
  };
  // «فترة تانية لنفس الفندق» (owner 2026-11-19): a period lives inside its hotel card (`periodOf`)
  const addPeriod = (from: Line) => {
    if (from.type === "service") return;
    const main = from.periodOf ?? from.key;
    const key = nextKey();
    setFolded((f) => {
      const n = new Set(f);
      n.delete(main);
      return n;
    });
    setLines((all) => {
      const group = periodGroup(all, main);
      const last = group[group.length - 1] ?? from;
      const i = all.findIndex((x) => x.key === last.key);
      const out = [...all];
      // the new period starts where the last one ends, for as many nights as that one (the agent adjusts it)
      const fresh = { ...nextPeriod(group[0] ?? from, key), periodOf: main };
      if (last.checkOut) {
        const stay = Math.max(1, nightsBetween(last.checkIn, last.checkOut));
        fresh.checkIn = last.checkOut;
        fresh.checkOut = addDays(last.checkOut, stay);
      }
      out.splice(i + 1, 0, fresh);
      return out;
    });
    setTimeout(
      () =>
        document
          .getElementById(`nb-line-${key}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
  };
  // the card's hotel, meal, currency and confirmation hold for every period; another hotel drops them
  const setHotelLine = (n: Line) =>
    setLines((all) => {
      const prev = all.find((x) => x.key === n.key);
      if (n.type === "service") return all.map((x) => (x.key === n.key ? n : x));
      if (n.periodOf !== undefined) {
        const main = all.find((x) => x.key === n.periodOf);
        const fixed = main && main.type !== "service" ? sharedPeriod(main, n) : n;
        return all.map((x) => (x.key === n.key ? fixed : x));
      }
      const switched =
        !prev ||
        prev.type !== n.type ||
        ("hotelId" in prev && prev.hotelId !== n.hotelId && Boolean(prev.hotelId));
      const moved =
        prev &&
        (prev.supplierConfirmed !== n.supplierConfirmed ||
          prev.confirmationNo !== n.confirmationNo);
      return all
        .filter((x) => !(switched && x.type !== "service" && x.periodOf === n.key))
        .map((x) => {
          if (x.key === n.key) return n;
          if (x.type !== "service" && x.periodOf === n.key) return sharedPeriod(n, x);
          return moved && sameHotelLine(n, x)
            ? ({
                ...x,
                supplierConfirmed: n.supplierConfirmed,
                confirmationNo: n.confirmationNo,
              } as Line)
            : x;
        });
    });
  // the card and its periods replaced at once (the sheet read back)
  const setGroup = (main: number, next: Line[]) =>
    setLines((all) => {
      const old = new Set(periodGroup(all, main).map((l) => l.key));
      const at = all.findIndex((x) => x.key === main);
      const rest = all.filter((x) => !old.has(x.key));
      const before = rest.filter((x) => all.indexOf(x) < at);
      return [...before, ...next, ...rest.filter((x) => all.indexOf(x) > at)];
    });
  const setLine = (l: Line) => setLines((all) => all.map((x) => (x.key === l.key ? l : x)));
  const removeLine = (k: number) =>
    setLines((all) =>
      all.filter((x) => x.key !== k && !(x.type !== "service" && x.periodOf === k)),
    );

  // ---------------------------------------------------------------- book
  const sum = totals(lines, pax);
  const currency = lines.map((l) => lineTotal(l, pax).currency)[0] ?? "EGP";
  const foldInfo = (l: Line) => {
    const group = l.type === "service" ? [l] : periodGroup(lines, l.key);
    const facts = lineFacts(l, pax, l.type === "hotel" ? hotelName(l.hotelId) : "");
    const totals = group.map((x) => lineTotal(x, pax));
    const cur = totals[0]?.currency ?? currency;
    const known = totals.every((t) => t.amount !== null && t.currency === cur);
    const amount = totals.reduce((n, t) => n + (t.amount ?? 0), 0);
    const problem = firstProblem({ mode: "existing", id: "x", name: "x", phone: "" }, pax, group, {
      allowBelow: true,
    });
    return {
      facts,
      total: known ? formatMoney(amount, cur) : "—",
      periods: group.length,
      problem,
    };
  };
  const customerId = customer?.mode === "existing" ? customer.id : null;
  // adding to a booking (owner 2026-11-25: «يبقى دفع واحد … الحسابات واحدة»): what he already owes on it, in the
  // new services' currency, is part of the same payment
  const owedBefore = fb
    ? Math.round(
        live
          .filter((m) => m.stage !== "cancelled" && m.currency === currency)
          .reduce((n, m) => n + Math.max(0, m.outstanding), 0) * 100,
      ) / 100
    : 0;
  const payment = usePayment(lines, pax, pay, customerId, currency, owedBefore);
  // the GM's minimum profit on outside services, checked as the price is typed (owner 2026-11-19)
  const marginRules = useQuery(marginsQuery());
  const margins = useMemo(
    () => Object.fromEntries((marginRules.data?.items ?? []).map((i) => [i.kind, i.amount])),
    [marginRules.data],
  );
  const below = belowIssues(lines, pax, margins);
  // the earliest day a new service starts: before today = written on paper on a day off (owner 2026-12-05)
  const lateFrom = useMemo(() => {
    const ds = lines
      .map((l) => ("checkIn" in l ? l.checkIn : l.date))
      .filter(Boolean)
      .sort();
    return ds[0] && ds[0] < todayIso() ? ds[0] : "";
  }, [lines]);
  // a server refusal is about what was sent: once the agent changes the price / lines it no longer holds
  // (owner 2026-11-19: «23del 2s3ar yafdal ma3la2»)
  const stale = error !== "" && sentSig.current !== JSON.stringify([lines, pax]);
  const needReason = below.length > 0 || (!stale && /محتاج موافقة المدير العام/.test(error));
  const problem =
    firstProblem(effective, pax, lines, { allowBelow: true }) ??
    (lateFrom && lateFrom < earliestBookDate()
      ? `تاريخ الخدمة فات أكتر من ${LATE_DAYS} أيام — كلّم المدير العام`
      : null) ??
    (lateFrom && lateNote.trim().length < 3
      ? "الحجز ده تاريخه فات — اكتب اتعمل على ورق يوم كام"
      : null) ??
    (needReason && belowReason.trim().length < 3
      ? "السعر أقل من الحد الأدنى أو التكلفة — اكتب السبب للمدير العام"
      : null) ??
    payProblem(payment.rows, pay, currency, payment.available, payment.fx, todayIso()) ??
    // adding to a booking: he can't save until the rest has a way (owner 2026-11-25)
    (fb && payment.summary.rest > 0 && !pay.restWay ? "الدفع: اختار الباقي هيتدفع إزاي" : null);
  const book = useMutation({
    mutationFn: async () => {
      if (problem) throw new Error(problem);
      if (!effective) throw new Error("اختار العميل قبل الحجز");
      // a hotel typed by name (not registered) is registered as a supplier first (owner 2026-11-27)
      // …and a transport company typed by name, the same way (owner 2026-12-02)
      const ready = await registerNewTransport(await registerNewHotels(lines));
      if (ready.some((l, i) => l !== lines[i])) setLines(ready);
      // a contracted hotel under the minimum is booked at the full price; its discount / agreed price goes
      // to the GM as a request right after (owner 2026-11-28). Not with instalments (their total is fixed).
      const plan = pay.split
        ? { send: ready, deferred: [] as DeferredPrice[] }
        : deferBelowHotels(ready, pax, margins);
      const pp = payPayload(
        payment.rows,
        pay,
        currency,
        payment.available,
        payment.fx,
        payment.cashMethod,
      );
      const g = pp.group as { due_date?: string; rest_way?: string };
      // adding to a booking: the new services are booked with the date / way only; the money paid now goes on
      // the WHOLE booking right after (booking_group_pay, earliest service first)
      const payload = buildPayload({
        key,
        currency,
        notes,
        customer: effective,
        pax,
        lines: plan.send,
        pay: pp,
      }) as Record<string, unknown>;
      if (needReason) payload["below_reason"] = belowReason.trim();
      if (lateFrom) payload["late_note"] = lateNote.trim();
      if (!fb) {
        // whoever creates the booking is the one who brought it (owner 2026-11-29); the seller is optional
        if (soldBy) payload["sold_by"] = soldBy;
      }
      // the discount isn't counted yet: what it would leave owed needs a date (today until the GM decides)
      const root = payload["payment"] as Record<string, unknown> | undefined;
      if (plan.deferred.length && root && !root["due_date"]) root["due_date"] = todayIso();
      return createUnified((fb ? { ...payload, into: fb.reservation_id } : payload) as never).then(
        async (r) => {
          if (fb && !(pp.group as Record<string, unknown>)["collection_explicit"]) {
            const gg = pp.group as Record<string, unknown>;
            const money =
              ((gg["payments"] as unknown[] | undefined)?.length ?? 0) > 0 || gg["use_balance"];
            try {
              if (money)
                await groupPay(payKey, fb.reservation_id, {
                  ...(gg["use_balance"] ? { use_balance: gg["use_balance"] } : {}),
                  payments: gg["payments"] ?? [],
                } as never);
              // the services already owed take the same date / way as the new ones
              if (payment.summary.rest > 0 && g.due_date)
                for (const m of live)
                  if (m.stage !== "cancelled" && m.outstanding > 0)
                    await setCustomerDue(m.reservation_id, g.due_date, g.rest_way ?? "");
            } catch (e) {
              toast.error(
                `الخدمة اتضافت، بس ${money ? "الدفعة" : "ميعاد الدفع"} ماتسجلش: ${e instanceof Error ? e.message : ""} — سجّلها من «الدفع والمالية»`,
                { duration: 10000 },
              );
            }
          }
          let asked = 0;
          for (const d of plan.deferred) {
            const b = r.bookings[d.index];
            if (!b) continue;
            try {
              await hotelPriceRequest(b.id, d, belowReason.trim() || "سعر متفق عليه مع العميل");
              asked++;
            } catch (e) {
              toast.error(
                `${b.ref} اتحجز بالسعر الكامل، بس الخصم ماتبعتش للمدير: ${e instanceof Error ? e.message : ""} — عدّله من صفحة الحجز`,
                { duration: 10000 },
              );
            }
          }
          if (asked)
            toast.warning(
              "الحجز اتسجل بالسعر الكامل، والخصم اتبعت للمدير العام — لو وافق السعر بيتعدّل لوحده",
              { duration: 9000 },
            );
          // the names typed on an outside hotel's sheet go to its rooms once the booking exists
          const n = await saveCreatedExtNames(qc, lines, r.bookings);
          if (n.failed)
            toast.warning("الحجز اتعمل بس أسماء الفندق الخارجي ماتحفظتش — اكتبها من «شيت التسكين»");
          return r;
        },
      );
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      setBelowReason("");
      setLateNote("");
      if (r.held?.length)
        toast.warning(
          payment.summary.supplier > 0
            ? "الحجز اتعمل ومستني موافقة المدير العام على السعر — هيتبعت للمورد أول ما يوافق، ووقتها اللي اتدفع عند المورد بيتسجل"
            : "الحجز اتعمل ومستني موافقة المدير العام على السعر — هيتبعت للمورد أول ما يوافق",
          { duration: 8000 },
        );
      // paid more than the booking (owner 2026-12-08): said once more after saving
      if (pay.now && payment.summary.extra > 0)
        toast.info(
          `فيه ${formatMoney(payment.summary.extra, currency)} زيادة — اتحطت رصيد لـ${effective?.name || "العميل"}`,
          { duration: 8000 },
        );
      if (fb) {
        // added to the booking: stay on its page, the new services show up on top
        toast.success(`اتضاف على الحجز: ${r.bookings.map((b) => b.ref).join("، ")}`);
        setLines([]);
        setPay(emptyPay());
        setKey(newKey());
        setPayKey(newKey());
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      toast.success(`تم الحجز: ${r.bookings.map((b) => b.ref).join("، ")}`);
      if (web && r.bookings[0]) {
        // link the site request to the booking just made (it leaves «طلبات الموقع» open list)
        requestAct(web.id, "convert", "", r.bookings[0].id)
          .then(() => void qc.invalidateQueries({ queryKey: webKeys.all }))
          .catch((e: unknown) =>
            toast.error(
              `الحجز اتعمل بس الطلب ${web.ref} ماتربطش: ${e instanceof Error ? e.message : ""}`,
            ),
          );
      }
      setDone(r);
    },
    onError: (e) => {
      sentSig.current = JSON.stringify([lines, pax]);
      setError(e instanceof Error ? e.message : "تعذر إنشاء الحجز");
    },
  });
  // «احجز» is never greyed out (owner 2026-11-21: «مش راضي يخليني أدوس احجز»): with something missing it
  // says what, loudly, instead of a disabled button with a small hint
  const [why, setWhy] = useState("");
  // the booking's page: the cards that changed are saved first, then any new service (owner 2026-12-05)
  const edits = useEditAll();
  const editCount = fb ? edits.dirty.length : 0;
  const editProblem = edits.dirty.find((x) => x.problem)?.problem ?? null;
  const [savingEdits, setSavingEdits] = useState(false);
  const savingRef = useRef(false);
  const saveEdits = async () => {
    if (savingRef.current) return;
    if (editProblem) {
      setWhy(editProblem);
      toast.error(editProblem);
      return;
    }
    if (lines.length > 0 && problem) {
      setWhy(problem);
      toast.error(problem, { description: "كمّل الناقص وبعدين دوس «احفظ التعديلات» تاني" });
      return;
    }
    setWhy("");
    savingRef.current = true;
    setSavingEdits(true);
    try {
      const n = edits.dirty.length;
      if (n && !(await edits.saveAll())) return;
      // each card already said what happened to it (saved / sent to the GM)
      if (n > 1) toast.success(`خلصت ${n} تعديلات`);
      if (lines.length > 0 && !book.isPending) book.mutate();
    } finally {
      savingRef.current = false;
      setSavingEdits(false);
    }
  };
  const submit = () => {
    if (savingRef.current || book.isPending) return;
    setError("");
    if (fb && editCount > 0) {
      void saveEdits();
      return;
    }
    if (problem) {
      setWhy(problem);
      toast.error(problem, { description: "كمّل الناقص وبعدين دوس «احجز» تاني" });
      return;
    }
    setWhy("");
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
    setBelowReason("");
    setLateNote("");
    setPay(emptyPay());
    setKey(newKey());
    setDone(null);
    setError("");
  };
  resetRef.current = reset;
  const cardsBlock = (
    <>
      {lines.map((l) =>
        // a period is shown inside its hotel card
        l.type !== "service" &&
        l.periodOf !== undefined &&
        lines.some((x) => x.key === l.periodOf) ? null : (
          <div key={l.key} id={`nb-line-${l.key}`} className="scroll-mt-24">
            <LineFold
              id={`nb-fold-${l.key}`}
              open={!folded.has(l.key)}
              onToggle={() => toggleFold(l.key)}
              {...foldInfo(l)}
            >
              {l.type === "service" ? (
                <ServiceLineCard
                  line={l}
                  pax={pax}
                  onChange={setLine}
                  onRemove={() => removeLine(l.key)}
                />
              ) : (
                <HotelLineCard
                  line={l}
                  pax={pax}
                  customerId={customerId}
                  onPax={(f) => {
                    paxTouched.current = true;
                    setPax(f);
                  }}
                  customerName={customer?.mode === "existing" ? customer.name : newName}
                  onChange={setHotelLine}
                  onRemove={() => removeLine(l.key)}
                  onAddPeriod={() => addPeriod(l)}
                  periods={periodGroup(lines, l.key).slice(1)}
                  onPeriodChange={setHotelLine}
                  onPeriodRemove={removeLine}
                  onGroup={(next) => setGroup(l.key, next)}
                />
              )}
            </LineFold>
          </div>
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
            before={fb ? owedBefore : 0}
            balanceAllowed={!fb || auth.allows("customer_credit.apply")}
          />
        </div>
      )}
    </>
  );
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

  const waitingConfirm = live.filter((m) =>
    ["awaiting", "hotel_confirmation"].includes(m.stage),
  ).length;
  const owedNow = live.reduce((t, m) => t + Math.max(0, m.outstanding), 0);
  const owedCur = live[0]?.currency ?? "EGP";
  const owedLate = live.some(
    (m) => m.outstanding > 0 && m.customer_due?.date && m.customer_due.date < todayIso(),
  );
  return (
    // one column that never grows past the screen on phones (2026-11-30: without it the column took the widest
    // child's width, ~451px on a 375px phone, and the left side was cut off)
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      {web && (
        <div className="rounded-xl border border-gold/50 bg-gold/10 p-3 text-sm lg:col-span-2">
          <p className="font-semibold">
            بتحوّل طلب الموقع <span dir="ltr">{web.ref}</span> — <bdi>{web.company}</bdi>
          </p>
          <p className="text-muted-foreground">
            {web.summary}
            {web.line
              ? " · الفندق والتواريخ والغرف اتعبّوا من الطلب؛ راجع السعر والأطفال قبل الحجز."
              : " · ضيف الخدمة من «اختار الخدمة» تحت. العميل والمستلم اتعبّوا من الطلب."}
          </p>
        </div>
      )}
      {fb && (
        <div className="flex flex-wrap items-end justify-between gap-3 lg:col-span-2">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold">
              حجز <span dir="ltr">{bookingNo(fb.ref)}</span>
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
      {!fb && (
        <StartOver
          show={!done && latest.current !== null && hasContent(latest.current)}
          onStart={reset}
        />
      )}
      <Stepper
        className="lg:col-span-2"
        steps={[
          {
            id: "nb-services",
            label: "الخدمة",
            done: fb ? live.length > 0 : lines.length > 0,
          },
          { id: "nb-customer", label: "حجز تابع لـ", done: customer?.mode === "existing" },
          { id: "nb-pax", label: "اسم العميل", done: (pax[0]?.name.trim() ?? "") !== "" },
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
            className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/40 bg-amber-400/8 px-4 py-3 text-sm"
          >
            <History className="size-4 shrink-0 text-amber-400" />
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
        {fb ? (
          <>
            <Capsule
              id="nb-services"
              title="خدمات الحجز"
              icon={BedDouble}
              defaultOpen
              summary={
                membersLoading
                  ? "جارٍ التحميل…"
                  : `${live.length} ${live.length === 1 ? "خدمة" : "خدمات"}`
              }
              alert={waitingConfirm > 0 ? `${waitingConfirm} مستنية تأكيد المورد` : null}
            >
              <section aria-label="الخدمات">
                <div className="space-y-3">
                  <p className="px-1 font-semibold">
                    خدمات الحجز{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      {membersLoading ? "جارٍ التحميل…" : `(${live.length})`}
                    </span>
                  </p>
                  <GroupRoomingPanel
                    members={live}
                    onAddLines={(ls) => {
                      setLines((all) => [...all, ...ls]);
                      const k = ls[0]?.key;
                      if (k !== undefined)
                        setTimeout(
                          () =>
                            document
                              .getElementById(`nb-line-${k}`)
                              ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                          80,
                        );
                    }}
                  />
                  {followBlocks(live).map((blk) => {
                    const stacked = blk.length > 1 || isStackable(blk[0]!);
                    const card = (m: BookingDetail) => (
                      <FollowServiceCard
                        key={m.reservation_id}
                        embedded={stacked}
                        d={m}
                        siblings={
                          ["awaiting", "hotel_confirmation"].includes(m.stage)
                            ? samePeriodsWaiting(m, live)
                            : []
                        }
                        open={openMember === m.reservation_id}
                        onToggle={() =>
                          setOpenMember((o) => (o === m.reservation_id ? null : m.reservation_id))
                        }
                      />
                    );
                    return stacked ? (
                      <FollowHotelGroup
                        key={blk[0]!.reservation_id}
                        members={blk}
                        children={blk.map(card)}
                      />
                    ) : (
                      card(blk[0]!)
                    );
                  })}
                </div>
              </section>
            </Capsule>
            <Capsule
              id="nb-add"
              title="ضيف خدمة على الحجز"
              icon={CirclePlus}
              forceOpen={lines.length > 0}
              summary={
                lines.length > 0
                  ? `هيتضاف ${lines.length} على الحجز`
                  : "فندق · نقل · طيران · تأشيرة · حج وعمرة · رحلات"
              }
            >
              <section aria-label="إضافة خدمة">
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
                        className={cn(
                          "group relative flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border bg-muted/20 p-3 text-sm font-semibold transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:bg-primary/5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary",
                          count > 0 && "border-primary bg-primary/10",
                        )}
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
            </Capsule>
          </>
        ) : (
          <section
            id="nb-services"
            aria-label="الخدمات"
            className="vx-card scroll-mt-24 rounded-2xl border border-primary/15 bg-card p-5 shadow-sm"
          >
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
                    className={cn(
                      "group relative flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border bg-muted/20 p-3 text-sm font-semibold transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:bg-primary/5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary",
                      count > 0 && "border-primary bg-primary/10",
                    )}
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
        )}

        {/* adding services: the new cards sit right under the tiles (owner 2026-11-25: «ما تنزلش تحت خالص»),
            with ONE payment for the whole booking */}
        {fb && cardsBlock}
        {/* the booking's page: paying is always right here while money is owed */}
        {fb && lines.length === 0 && (
          <Capsule
            id="nb-collect"
            title="الدفع والمالية"
            icon={Banknote}
            defaultOpen
            hideInnerTitle
            summary={owedNow > 0 ? `باقي ${formatMoney(owedNow, owedCur)}` : "الحجز خالص"}
            alert={owedNow > 0 && owedLate ? "فات ميعاده" : null}
          >
            <FollowPay anchor={fb} members={live} />
          </Capsule>
        )}

        {fb ? (
          <Capsule
            id="nb-people"
            title="حجز تابع لـ واسم العميل"
            icon={UserPlus}
            summary={`${fb.customer.name} · ${fb.customer.mode === "credit" ? "كريديت" : "كاش"}${pax[0]?.name.trim() ? ` · ${pax[0].name.trim()}` : ""}`}
          >
            <section
              id="nb-customer"
              aria-label="حجز تابع لـ"
              className="vx-card scroll-mt-24 rounded-2xl border border-primary/15 bg-card p-5 shadow-sm"
            >
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                  <UserPlus className="size-4" />
                </span>
                <h2 className="font-semibold">حجز تابع لـ</h2>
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
                  <bdi>
                    <CustomerLink id={fb.customer.id} name={fb.customer.name} newTab />
                  </bdi>{" "}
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
            <ReceiverSection
              pax={pax}
              following={Boolean(fb)}
              onPax={(next) => {
                paxTouched.current = true;
                setPax(next);
              }}
            />
          </Capsule>
        ) : (
          <>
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
            <SalesPeople soldBy={soldBy} onSold={setSoldBy} />
            <ReceiverSection
              pax={pax}
              following={Boolean(fb)}
              onPax={(next) => {
                paxTouched.current = true;
                setPax(next);
              }}
            />
          </>
        )}

        {!fb && cardsBlock}
        {fb && (
          <Capsule
            id="nb-follow"
            title="المتابعة"
            icon={History}
            hideInnerTitle
            summary="النقاش على الحجز — وسجل كل خدمة في «التفاصيل والتعديل»"
          >
            <section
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
          </Capsule>
        )}
        {!fb && lines.length === 0 && (
          <div className="rounded-xl border border-dashed py-6 text-sm text-muted-foreground">
            <EmptyArt name="booking-luggage-passport" />
            <p className="flex items-center justify-center gap-2">
              <Search className="size-4" /> اختار خدمة من فوق عشان تبدأ
            </p>
          </div>
        )}
      </div>

      {/* summary */}
      {/* a summary taller than the screen scrolls by itself (owner 2026-11-23) */}
      <aside className="vx-scroll lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain">
        <div className="vx-card space-y-3 rounded-2xl border border-primary/20 bg-gradient-to-b from-primary/5 to-card p-5 shadow-sm">
          <div
            className="relative -mx-5 -mt-5 mb-1 h-24 overflow-hidden rounded-t-2xl"
            aria-hidden="true"
          >
            <DecorArt name="booking-summary-header" className="inset-0 size-full opacity-90" />
            <div className="absolute inset-0 bg-gradient-to-t from-card via-card/20 to-transparent" />
          </div>
          <h2 className="border-b border-primary/20 pb-2 font-display text-lg font-semibold">
            ملخص الحجز
          </h2>
          {fb && <FollowSummary members={live} />}
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">حجز تابع لـ</dt>
              <dd className="truncate font-medium">
                {customer?.mode === "existing" ? customer.name : newName.trim() || "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">اسم العميل</dt>
              <dd className="truncate font-medium">{pax[0]?.name.trim() || "—"}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">الأفراد</dt>
              <dd className="tabular-nums">
                {pax.filter((p) => p.type === "adult").length} بالغ
                {pax.some((p) => p.type === "child")
                  ? ` · ${pax.filter((p) => p.type === "child").length} طفل`
                  : ""}
              </dd>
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
            <div className="rounded-lg border border-primary/25 bg-primary/8 px-3 py-2.5">
              <p className="text-xs font-medium text-muted-foreground">
                {fb ? "إجمالي الإضافة" : "الإجمالي"}
              </p>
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
          {fb && editCount > 0 && lines.length === 0 && (
            <div className="space-y-2 rounded-lg border border-amber-400/50 bg-amber-400/10 p-3">
              <p className="text-sm font-semibold">
                {editCount === 1 ? "تعديل واحد مستني الحفظ" : `${editCount} تعديلات مستنية الحفظ`}
              </p>
              <ul className="list-inside list-disc text-xs text-muted-foreground">
                {edits.dirty.map((x, i) => (
                  <li key={i} className={cn(x.problem && "text-bad")}>
                    <bdi>{x.label}</bdi>
                    {x.problem ? ` — ${x.problem}` : ""}
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                className="h-12 w-full text-base bg-amber-400 font-semibold text-slate-950 shadow-sm hover:bg-amber-300 disabled:bg-muted disabled:text-muted-foreground"
                disabled={savingEdits}
                onClick={submit}
              >
                {savingEdits ? "جارٍ الحفظ…" : "احفظ التعديلات"}
              </Button>
            </div>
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
              {lateFrom && (
                <div
                  className="space-y-2 rounded-lg border border-warn/50 bg-warn/10 p-3"
                  aria-label="حجز بتاريخ فات"
                >
                  <p className="text-sm font-semibold text-warn">
                    الحجز ده بيبدأ يوم {shortDay(lateFrom)} — قبل النهارده
                  </p>
                  <p className="text-xs text-muted-foreground">
                    لو اتعمل على ورق (إجازة مثلاً) اكتب اتعمل يوم كام ومع مين. الحجز هيتعلّم «اتسجل
                    متأخر» والمدير العام هيوصله تنبيه.
                  </p>
                  <TextAreaField
                    label="اتعمل على ورق يوم كام؟"
                    rows={2}
                    maxLength={500}
                    value={lateNote}
                    onChange={(e) => setLateNote(e.target.value)}
                  />
                </div>
              )}
              {(below.length > 0 || needReason) && (
                <BelowPriceBox issues={below} reason={belowReason} onReason={setBelowReason} />
              )}
              <FormError message={stale ? "" : error} />
              {problem && (!error || stale) && (
                <p
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm",
                    why
                      ? "border border-bad/40 bg-bad/10 font-semibold text-bad"
                      : "bg-amber-500/10 text-amber-900 dark:text-amber-200",
                  )}
                >
                  ناقص: {problem}
                </p>
              )}
              <Button
                type="button"
                className="h-12 w-full text-base bg-amber-400 font-semibold text-slate-950 shadow-sm hover:bg-amber-300 disabled:bg-muted disabled:text-muted-foreground"
                disabled={book.isPending || savingEdits}
                onClick={submit}
              >
                {book.isPending || savingEdits
                  ? "جارٍ الحفظ…"
                  : fb
                    ? editCount > 0
                      ? `احفظ التعديلات (${editCount}) وضيف`
                      : "ضيف على الحجز"
                    : "احجز"}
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
          // above the phones' bottom menu bar (fixed, ~5.3rem), not hidden behind it
          "sticky bottom-[calc(5.3rem+env(safe-area-inset-bottom))] z-30 -mx-4 flex items-center gap-3 border-t bg-card/95 px-4 py-2.5 backdrop-blur lg:hidden",
          fb && lines.length === 0 && editCount === 0 && "hidden",
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-muted-foreground">
            {fb && editCount > 0
              ? (editProblem ?? `${editCount} تعديلات مستنية الحفظ`)
              : (problem ?? "جاهز للحجز")}
          </p>
          <p className="truncate text-lg font-bold tabular-nums">
            {Object.entries(sum.by)
              .map(([c, v]) => formatMoney(v, c))
              .join(" + ") || "—"}
          </p>
        </div>
        <Button
          type="button"
          className="h-10 min-w-28 bg-amber-400 font-semibold text-slate-950 shadow-sm hover:bg-amber-300 disabled:bg-muted disabled:text-muted-foreground"
          disabled={book.isPending || savingEdits}
          onClick={submit}
        >
          {book.isPending || savingEdits
            ? "جارٍ الحفظ…"
            : fb
              ? editCount > 0
                ? "احفظ التعديلات"
                : "ضيف"
              : "احجز"}
        </Button>
      </div>
    </div>
  );
}

/** «متابعة الحجز»: the booking's services, money and payment date in the summary. */
function FollowSummary({ members }: { members: readonly BookingDetail[] }) {
  const by: Record<
    string,
    { due: number; paid: number; out: number; extra: number; debt: number }
  > = {};
  for (const m of members) {
    if (m.stage === "cancelled") continue;
    const x = (by[m.currency] ??= { due: 0, paid: 0, out: 0, extra: 0, debt: 0 });
    x.due += m.due;
    x.paid += m.paid;
    x.out += m.outstanding;
    // what was planned above / below what is left (owner 2026-12-18: «المتبقي المبلغ كذا … ونوت … رصيد بالزيادة
    // للعميل كذا، أو دين على العميل هيبقى كذا»)
    const pl = readPlan(m.payment_plan);
    x.extra += pl?.extra_left ?? 0;
    x.debt = Math.max(x.debt, pl?.debt_left ?? 0);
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
      {Object.entries(by).map(([c, x]) => {
        const pl = plannedLeft(x.out, x.extra, x.debt);
        return (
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
                  {formatMoney(pl.left, c)}
                </dd>
              </div>
            </dl>
            {pl.covered > 0.005 && (
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                {formatMoney(pl.covered, c)} من اللي متخطط يدفعه زيادة هتغطي الدين اللي من غير ميعاد
              </p>
            )}
            {pl.extra > 0.005 && (
              <p className="rounded-lg bg-good/10 px-3 py-2 text-xs text-good">
                منها {formatMoney(pl.extra, c)} زيادة هتبقى رصيد للعميل لما يدفعها
              </p>
            )}
            {pl.debt > 0.005 && (
              <p className="rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn">
                منها {formatMoney(pl.debt, c)} دين على العميل من غير ميعاد
              </p>
            )}
          </div>
        );
      })}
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
          <FileText className="size-4" /> بيان حساب
        </Button>
      </div>
      <CashReceiptsButton ids={ids} className="w-full" />
      <CashPaymentsButton ids={ids} className="w-full" />
      <CollectionRequestButton scope={{ kind: "bookings", ids }} className="w-full" />
      <BookingEmailButton ids={ids} className="w-full" />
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
              <span className="flex items-center gap-2">
                {/* «طبّق الخصم 3%» right after booking (owner 2026-11-30) */}
                <BookingWhtButton reservation={b.id} label="الخصم 3%" />
                <Link
                  to="/booking-stages"
                  search={{ open: b.id }}
                  className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                >
                  افتح <ExternalLink className="size-3.5" />
                </Link>
              </span>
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
          {result.bookings.length > 1 ? "بيان حساب واحد للحجز كله" : "بيان حساب"}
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

/** Under the minimum / under cost: the reason the general manager reads before approving. */
