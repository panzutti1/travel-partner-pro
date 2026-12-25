// «عدّل الفندق»: a booked hotel opened in the very card of «إنشاء حجز» (owner, 2026-11-15) — dates,
// nights, meal plan, rooms, who sleeps where, agreed price, extras — at any stage before check-in,
// from the booking page or the arrivals manifest. Nights already booked keep their agreed price; a
// confirmed booking whose hotel-facing details change goes back to «مستني المورد»; another hotel is
// cancel (no fees) + a new booking in the same booking, with the paid money moved over.
import { refundOutcomeText } from "./refund-text";
import { useEditSlot, useInPage, useSharedReason } from "./edit-registry";
import { useOfferHotelDraft, type DraftLine } from "./hotel-draft";
import { stillEditable } from "@/features/hotel-bookings/running";
import { useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, LoaderCircle, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { addDays, dateAr, formatMoney, nights, todayIso } from "@/features/operations/model";
import {
  catalogQuery,
  detailQuery,
  hbKeys,
  roomTypesOf,
  setCustomerDue,
  type BookingDetail,
} from "@/features/hotel-bookings/api";
import { voucherKeys } from "@/features/vouchers/api";
import { newKey } from "@/features/finance/model";
import { manifestKeys } from "@/features/manifest/api";
import {
  amendExternalHotel,
  amendHotel,
  createUnified,
  registerNewHotels,
  switchHotel,
} from "./api";
import { extHasNames, extNamesSig } from "./ext-rooming";
import { saveExtNames } from "./ext-rooming-save";
import { HotelLineCard, nextPeriod } from "./HotelLineCard";
import { REST_WAYS } from "./payment";
import { BelowPriceBox } from "./BelowPriceBox";
import { marginsQuery } from "@/features/margins/api";
import {
  RefundPanel,
  emptyRefund,
  refundPayload,
  refundProblem,
  type RefundInput,
} from "./RefundPanel";
import {
  addonsFromPayload,
  amendExternalPayload,
  amendPayload,
  type AddonsPayload,
  hotelFacing,
  hotelFallback,
  hotelIdentity,
  isSwitch,
  lineFromDetail,
  paxFromDetail,
} from "./amend";
import {
  buildPayload,
  belowIssues,
  firstProblem,
  lineTotal,
  newPax,
  nextKey,
  type ExternalHotelLine,
  type HotelLine,
  type Pax,
} from "./model";

/** «عدّل الخصم» after the GM refused: the editor opens with what was asked (owner 2026-11-25). */
export type AmendSeed = { reservationId: string; addons: AddonsPayload };
/** The hotel's name on a booked hotel (contracted or outside). */
export const hotelTitle = (d: BookingDetail) =>
  d.kind === "hotel"
    ? d.hotel.name
    : String(((d.service?.details ?? {}) as Record<string, unknown>)["hotel_name"] ?? "") || d.ref;

/** before check-in, or checked in and still running («قيد التنفيذ», owner 2026-11-28) */
export const canAmendHotel = (d: Pick<BookingDetail, "stage" | "kind" | "service" | "check_out">) =>
  stillEditable(d) && (d.kind === "hotel" || d.service?.kind === "hotel");

// Shortening a running stay releases the excess payments into the parties' balances.
function keepsCredit(d: BookingDetail, original: Line, edited: Line) {
  const count = nights(edited.checkIn, edited.checkOut);
  return (
    d.stage === "checked_in" && count > 0 && count < nights(original.checkIn, original.checkOut)
  );
}

/** Loads the booking, then opens the editor (for places that only know the id, like the manifest). */
export function HotelAmendById({
  reservationId,
  requireReason = false,
  onClose,
}: {
  reservationId: string;
  /** a reason even before the booking was sent (owner 2026-11-21, «كشف الوصول») */
  requireReason?: boolean;
  onClose: () => void;
}) {
  const q = useQuery(detailQuery(reservationId));
  if (!q.data)
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md">
          <DialogTitle>تعديل الفندق</DialogTitle>
          <DialogDescription className="sr-only">بنحمّل الحجز</DialogDescription>
          {q.error ? <ErrorBox error={q.error} /> : <Loading label="بنحمّل الحجز" />}
        </DialogContent>
      </Dialog>
    );
  return <HotelAmendDialog d={q.data} requireReason={requireReason} onClose={onClose} />;
}

export function HotelAmendDialog({
  d,
  requireReason = false,
  seed,
  onClose,
}: {
  d: BookingDetail;
  requireReason?: boolean;
  seed?: AmendSeed;
  onClose: () => void;
}) {
  const catalog = useQuery(catalogQuery);
  const ready = d.kind !== "hotel" || Boolean(catalog.data);
  const isHotel = d.kind === "hotel" || d.service?.kind === "hotel";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[95vh] w-[min(97vw,1000px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="border-b px-5 py-3">
          <DialogTitle className="text-lg">تعديل الفندق — {hotelTitle(d)}</DialogTitle>
          <DialogDescription className="text-xs">
            نفس كارت «إنشاء حجز». الليالي المحجوزة بتفضل بسعرها المتفق عليه، والليالي أو الغرف
            الجديدة بسعر النهارده.
          </DialogDescription>
        </div>
        {catalog.error && d.kind === "hotel" ? (
          <div className="p-5">
            <ErrorBox error={catalog.error} />
          </div>
        ) : !ready ? (
          <Loading label="بنحمّل الفندق" />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            {isHotel ? (
              <HotelPeriods d={d} onClose={onClose} requireReason={requireReason} seed={seed} />
            ) : (
              <Editor d={d} onClose={onClose} requireReason={requireReason} seed={seed} />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The same editor inside the booking itself (the booking's «التفاصيل والتعديل», the booking page):
 * the card shows the booking as it is; the save bar shows up once something changes.
 */
export function HotelAmendInline({ d }: { d: BookingDetail }) {
  const catalog = useQuery(catalogQuery);
  if (d.kind === "hotel" && !catalog.data)
    return catalog.error ? <ErrorBox error={catalog.error} /> : <Loading label="بنحمّل الفندق" />;
  // a fresh editor after every save (the booking reloads with new events)
  if (d.kind === "hotel" || d.service?.kind === "hotel") return <HotelPeriods d={d} inline />;
  return <Editor key={`${d.reservation_id}-${d.events.length}-${d.stage}`} d={d} inline />;
}

function Editor({
  d,
  onClose,
  inline = false,
  requireReason = false,
  seed,
}: {
  d: BookingDetail;
  onClose?: () => void;
  inline?: boolean;
  requireReason?: boolean;
  seed?: AmendSeed | undefined;
}) {
  const qc = useQueryClient();
  const catalog = useQuery(catalogQuery).data;
  const start = useMemo(() => {
    const h = catalog?.find((x) => x.id === d.hotel?.id);
    const types = h ? roomTypesOf(h) : [];
    const { pax, assign } = paxFromDetail(d);
    const line = lineFromDetail(d, types, assign);
    return {
      pax,
      line,
      addons: JSON.stringify(line.addons ?? null),
      sig: payloadSig(line, pax, false),
      names: line.type === "external_hotel" ? extNamesSig(line) : "",
      hadNames: line.type === "external_hotel" && extHasNames(line),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.reservation_id]);
  const [line, setLine] = useState<HotelLine | ExternalHotelLine>(() =>
    seed && seed.reservationId === d.reservation_id
      ? { ...start.line, addons: addonsFromPayload(seed.addons) }
      : start.line,
  );
  const [pax, setPax] = useState<Pax[]>(start.pax);
  const [reason, setReason] = useState("");
  const [belowReason, setBelowReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refund, setRefund] = useState<RefundInput>(emptyRefund);
  const [forceRefund, setForceRefund] = useState(false);
  const margins = useMargins();

  const switching = isSwitch(d, line);
  const facing = switching || hotelFacing(d, line);
  const addonsTouched = JSON.stringify(line.addons ?? null) !== start.addons;
  const newTotal = lineTotal(line, pax);
  const needReason = requireReason || d.stage !== "awaiting";
  // what the customer owes after the change, and (optional) when / how he pays the rest (owner 2026-11-21)
  const left =
    newTotal.amount === null || newTotal.currency !== d.currency ? null : newTotal.amount - d.paid;
  const [payDate, setPayDate] = useState("");
  const [payWay, setPayWay] = useState(d.customer_due?.way ?? "");
  // an outside hotel's names live in its rooming sheet, saved apart from the amendment (owner 2026-11-22)
  const renamed = line.type === "external_hotel" && extNamesSig(line) !== start.names;
  const shapeTouched = addonsTouched || payloadSig(line, pax, false) !== start.sig;
  const dirty = switching || shapeTouched || renamed;
  const credit = keepsCredit(d, start.line, line);
  const refunding =
    !switching && dirty && !credit && ((left !== null && left < -0.005) || forceRefund);
  const customer = {
    mode: "existing" as const,
    id: d.customer.id,
    name: d.customer.name,
    phone: d.customer.phone ?? "",
  };
  // under the minimum / cost (a customer discount too): saved with a reason and held for the GM (owner 2026-11-25:
  // «حتى لو أقل من الحد الأدنى ليه مش بيبعت للمدير العام»)
  // the page can't see the cost: when the server says the price needs the GM (under cost after the discount),
  // the reason box opens with its words and the next save sends it (owner 2026-11-25: «مراحش لمدير العام»)
  const [serverBelow, setServerBelow] = useState<{ sig: string; msg: string } | null>(null);
  const sigNow = payloadSig(line, pax, false) + JSON.stringify(line.addons ?? null);
  const fromServer = serverBelow && serverBelow.sig === sigNow ? [serverBelow.msg] : [];
  const below = dirty ? [...belowIssues([line], pax, margins), ...fromServer] : [];
  const problem =
    firstProblem(customer, pax, [line], { allowBelow: true }) ??
    (below.length > 0 && belowReason.trim().length < 3
      ? "السعر أقل من الحد الأدنى أو التكلفة — اكتب السبب للمدير العام"
      : null) ??
    (line.type === "hotel" && line.rooms.every((r) => r.qty === 0)
      ? "الحجز محتاج غرفة واحدة على الأقل — لإلغاء الفندق استخدم «إلغاء الحجز»"
      : null) ??
    (needReason && reason.trim().length < 3 ? "اكتب سبب التعديل" : null) ??
    (refunding && reason.trim().length < 3 ? "اكتب سبب التعديل" : null) ??
    (refunding ? refundProblem(refund) : null) ??
    (payDate && payDate < todayIso() ? "ميعاد سداد الباقي لازم يكون النهارده أو بعده" : null);

  async function save(): Promise<boolean> {
    if (problem) {
      toast.error(problem);
      return false;
    }
    setBusy(true);
    try {
      if (switching) {
        const due =
          d.customer_due?.date && d.customer_due.date >= todayIso()
            ? d.customer_due.date
            : todayIso();
        const payload = buildPayload({
          key: newKey(),
          currency: line.currency,
          notes: "",
          customer,
          pax,
          lines: await registerNewHotels([line]),
          pay: { lines: {}, group: { payments: [], due_date: due, rest_way: "" } },
        });
        const r = await switchHotel(d.reservation_id, reason.trim(), payload);
        toast.success(
          `الفندق القديم اتلغى واتحجز الجديد (${r.bookings.map((b) => b.ref).join("، ")})` +
            (r.moved > 0 ? ` — ${formatMoney(r.moved, r.currency)} من المدفوع اتنقلت عليه` : ""),
          { duration: 8000 },
        );
      } else {
        const r =
          line.type === "hotel"
            ? await amendHotel(
                d.reservation_id,
                {
                  ...amendPayload(line, pax, addonsTouched),
                  ...(refunding ? { refund: refundPayload(refund) } : {}),
                  ...(below.length > 0 ? { below_reason: belowReason.trim() } : {}),
                },
                reason.trim(),
              )
            : shapeTouched
              ? await amendExternalHotel(
                  d.reservation_id,
                  {
                    ...amendExternalPayload(line, addonsTouched),
                    ...(refunding ? { refund: refundPayload(refund) } : {}),
                    ...(below.length > 0 ? { below_reason: belowReason.trim() } : {}),
                  },
                  reason.trim(),
                )
              : ({ changed: false, stage: d.stage } as Awaited<ReturnType<typeof amendHotel>>);
        if (r.held) {
          toast.success(
            "اتبعت للمدير العام يوافق — الحجز فاضل زي ما هو (لا الحساب ولا الفندق اتغيروا) لحد ما يوافق",
            { duration: 9000 },
          );
          await qc.invalidateQueries({ queryKey: hbKeys.all });
          onClose?.();
          return true;
        }
        if (
          line.type === "external_hotel" &&
          (shapeTouched || renamed) &&
          (extHasNames(line) || start.hadNames)
        ) {
          // the rooming sheet follows the amendment (room ids come from the booking as it stands now)
          if (!(await saveExtNames(qc, d.reservation_id, line)))
            toast.warning("الأسماء ماتحفظتش — افتح شيت التسكين وحاول تاني");
        }
        if (r.changed && payDate && left !== null && left > 0.005)
          await setCustomerDue(d.reservation_id, payDate, payWay);
        if (!r.changed) toast.success("مفيش تغيير في الحجز — الأسماء اتحفظت");
        else
          toast.success(
            "التعديل اتحفظ" +
              (r.stage === "hotel_confirmation" && d.stage === "confirmed"
                ? " — الحجز رجع «مستني المورد» لحد ما الفندق يأكد"
                : "") +
              refundOutcomeText(r, r.currency ?? d.currency),
            { duration: 8000 },
          );
      }
      await qc.invalidateQueries({ queryKey: hbKeys.all });
      await qc.invalidateQueries({ queryKey: voucherKeys.all });
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      onClose?.();
      return true;
    } catch (e) {
      const m = e instanceof Error ? e.message : "تعذر حفظ التعديل";
      if (m.includes("حساب الرد") || m.includes("تتعهد")) setForceRefund(true);
      if (m.includes("محتاج موافقة المدير العام")) {
        setServerBelow({ sig: sigNow, msg: belowWords(m) });
        toast.warning("السعر محتاج موافقة المدير العام — اكتب السبب تحت ودوس حفظ تاني يتبعتله");
      } else toast.error(m);
      return false;
    } finally {
      setBusy(false);
    }
  }
  // on the booking's page the card joins the page's «احفظ التعديلات» (owner 2026-12-05)
  const inPage = useInPage() && inline;
  useEditSlot(
    `hotel:${d.reservation_id}`,
    {
      label: hotelTitle(d),
      dirty: inline && dirty,
      problem: dirty ? problem : null,
      save,
    },
    inPage,
  );

  const body = (
    <>
      <Travellers pax={pax} onChange={setPax} />
      <HotelLineCard
        line={line}
        pax={pax}
        customerId={d.customer.id}
        onChange={setLine}
        fallbackHotel={hotelFallback([d]) ?? undefined}
        amend={{
          reservationId: d.reservation_id,
          hotelId: d.kind === "hotel" ? d.hotel.id : "",
          currency: d.currency,
        }}
      />
    </>
  );
  const bar = (
    <div
      className={
        inline
          ? "space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-3"
          : "space-y-3 border-t bg-muted/30 px-4 py-3 sm:px-5"
      }
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
        <span>
          قبل: <b className="tabular-nums">{formatMoney(d.due, d.currency)}</b>
        </span>
        <span>
          بعد:{" "}
          <b className="tabular-nums">
            {newTotal.amount === null ? "—" : formatMoney(newTotal.amount, newTotal.currency)}
          </b>
        </span>
        <span className="text-muted-foreground">مدفوع {formatMoney(d.paid, d.currency)}</span>
        {dirty && left !== null && !switching && (
          <b className={left > 0.005 ? "text-bad" : "text-good"}>
            {left > 0.005
              ? `هيبقى عليه ${formatMoney(left, d.currency)}`
              : left < -0.005
                ? `هيرجعله ${formatMoney(-left, d.currency)} لرصيده`
                : "مش هيبقى عليه حاجة"}
          </b>
        )}
      </div>
      {dirty && !switching && left !== null && left > 0.005 && (
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="space-y-1">
            <span>الباقي هيدفعه إمتى؟ (اختياري)</span>
            <Input
              type="date"
              min={todayIso()}
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              dir="ltr"
              className="h-9 w-auto"
            />
          </label>
          <label className="space-y-1">
            <span>إزاي؟</span>
            <NativeSelect
              className="h-9 w-auto"
              value={payWay}
              onChange={(e) => setPayWay(e.target.value)}
            >
              <option value="">— مش محدد —</option>
              {REST_WAYS.map((w) => (
                <option key={w.key} value={w.key}>
                  {w.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          {d.customer_due?.date && !payDate && (
            <span className="pb-2 text-xs text-muted-foreground">
              الميعاد الحالي: {dateAr(d.customer_due.date)}
            </span>
          )}
        </div>
      )}
      {switching ? (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          ده فندق تاني: الفندق القديم هيتلغي من غير رسوم، والجديد هيتحجز في نفس الحجز ويتبعت للمورد،
          والفلوس المدفوعة تتنقل عليه.
        </p>
      ) : (
        facing &&
        d.stage === "confirmed" && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            الحجز متأكد — بعد التعديل هيرجع «مستني المورد» لحد ما الفندق يأكد التعديل، والفاوتشر
            يبقى «تحت التأكيد».
          </p>
        )
      )}
      {refunding && (
        <RefundPanel
          customerId={d.customer.id}
          amount={left !== null && left < 0 ? -left : null}
          currency={d.currency}
          value={refund}
          onChange={setRefund}
        />
      )}
      {below.length > 0 && !switching && (
        <BelowPriceBox
          issues={below}
          reason={belowReason}
          onReason={setBelowReason}
          note={
            "التعديل هيتحفظ، بس مش هيتبعت للفندق / المورد غير لما المدير العام يوافق من مكتبه. لو رفض هيرجعلك تعدّل السعر."
          }
        />
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[220px] flex-1 text-sm">
          سبب التعديل {needReason || refunding ? "" : "(اختياري)"}
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="مثلًا: العميل مد ليلة"
          />
        </label>
        {!inPage && (
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
            {switching ? "غيّر الفندق" : refunding ? "احفظ التعديل واطلب الرد" : "احفظ التعديل"}
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => {
            if (onClose) onClose();
            else {
              setLine(start.line);
              setPax(start.pax);
              setReason("");
            }
          }}
        >
          <X className="size-4" /> {onClose ? "رجوع" : "الغي التعديل"}
        </Button>
      </div>
      {problem && <p className="text-xs text-bad">{problem}</p>}
    </div>
  );
  if (inline)
    return (
      <div className="space-y-4">
        {body}
        {dirty && bar}
      </div>
    );
  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">{body}</div>
      {bar}
    </>
  );
}

/**
 * Every way into «عدّل الفندق» (the booking page, the arrivals manifest, the booking's follow-up) opens
 * the card of «إنشاء حجز» for ALL the periods of that hotel in the booking, not one period alone.
 */
function HotelPeriods({
  d,
  inline = false,
  requireReason = false,
  seed,
  onClose,
}: {
  d: BookingDetail;
  inline?: boolean;
  requireReason?: boolean;
  seed?: AmendSeed | undefined;
  onClose?: () => void;
}) {
  const ids = d.group?.members.map((m) => m.reservation_id) ?? [d.reservation_id];
  const qs = useQueries({ queries: ids.map((id) => detailQuery(id)) });
  if (qs.some((q, i) => ids[i] !== d.reservation_id && q.isLoading))
    return <Loading label="بنحمّل فترات الفندق" />;
  const all = qs
    .map((q, i) => (ids[i] === d.reservation_id ? (q.data ?? d) : q.data))
    .filter((m): m is BookingDetail => Boolean(m));
  const same = all
    .filter((m) => hotelIdentity(m) === hotelIdentity(d) && canAmendHotel(m))
    .sort((a, b) => a.check_in.localeCompare(b.check_in));
  const members = same.some((m) => m.reservation_id === d.reservation_id) ? same : [d];
  return (
    <GroupEditor
      key={members.map((m) => `${m.reservation_id}-${m.events.length}-${m.stage}`).join()}
      members={members}
      addNew={false}
      inline={inline}
      requireReason={requireReason}
      seed={seed}
      onClose={onClose ?? (() => {})}
    />
  );
}

/**
 * «عدّل الفندق» for a hotel with periods: every booked period (and a new one) in the very card of
 * «إنشاء حجز» — periods stacked, one combined sheet. Each booked period is amended on its own (its price
 * and confirmation stay its own); a new period is booked into the same booking.
 */
export function HotelGroupAmend({
  members,
  addNew = false,
  inline = false,
  onClose,
}: {
  members: readonly BookingDetail[];
  /** open with one more period ready to fill */
  addNew?: boolean;
  /** always open on the booking's page (its «احفظ التعديلات» saves it) */
  inline?: boolean;
  onClose: () => void;
}) {
  const catalog = useQuery(catalogQuery);
  if (members[0]!.kind === "hotel" && !catalog.data)
    return catalog.error ? <ErrorBox error={catalog.error} /> : <Loading label="بنحمّل الفندق" />;
  return <GroupEditor members={members} addNew={addNew} inline={inline} onClose={onClose} />;
}

function GroupEditor({
  members,
  addNew,
  inline = false,
  requireReason = false,
  seed,
  onClose,
}: {
  members: readonly BookingDetail[];
  addNew: boolean;
  inline?: boolean;
  requireReason?: boolean;
  seed?: AmendSeed | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const catalog = useQuery(catalogQuery).data;
  const first = members[0]!;
  const starts = useMemo(
    () =>
      members.map((d) => {
        const h = catalog?.find((x) => x.id === d.hotel?.id);
        const { pax, assign } = paxFromDetail(d);
        const line = lineFromDetail(d, h ? roomTypesOf(h) : [], assign);
        return {
          d,
          pax,
          line,
          addons: JSON.stringify(line.addons ?? null),
          sig: payloadSig(line, pax, false),
          names: line.type === "external_hotel" ? extNamesSig(line) : "",
          hadNames: line.type === "external_hotel" && extHasNames(line),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [lines, setLines] = useState<Line[]>(() =>
    starts.map((x) =>
      seed && x.d.reservation_id === seed.reservationId
        ? ({ ...x.line, addons: addonsFromPayload(seed.addons) } as Line)
        : x.line,
    ),
  );
  const [pax, setPax] = useState<Pax[]>(() => starts.flatMap((x) => x.pax));
  const [fresh, setFresh] = useState<Line[]>(() => {
    if (!addNew) return [];
    const l = starts[starts.length - 1]!.line;
    return [periodAfter(l, lines0(starts))];
  });
  const [reason, setReason] = useState("");
  const [belowReason, setBelowReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refund, setRefund] = useState<RefundInput>(emptyRefund);
  const [forceRefund, setForceRefund] = useState(false);
  const margins = useMargins();
  // the quick panel asks ONE reason for every change when «حفظ التعديلات» is pressed (owner 2026-12-06)
  const shared = useSharedReason();

  const main = lines[0]!;
  // the travellers a period sees: its own, and the ones not sitting in any period yet
  const seated = new Set(
    [...lines, ...fresh].flatMap((l) =>
      l.type === "hotel" ? Object.keys(l.assign).map((k) => Number(k)) : [],
    ),
  );
  const paxOf = (l: Line): readonly Pax[] =>
    l.type === "hotel"
      ? pax.filter((p) => l.assign[p.key] !== undefined || !seated.has(p.key))
      : pax;
  const touched = lines.map(
    (l, i) =>
      payloadSig(l, paxOf(l), false) !== starts[i]!.sig ||
      JSON.stringify(l.addons ?? null) !== starts[i]!.addons,
  );
  // the names typed on an outside hotel's sheet: saved through the rooming import, not the amendment
  const renamed = lines.map(
    (l, i) => l.type === "external_hotel" && extNamesSig(l) !== starts[i]!.names,
  );
  const newOnes = fresh.filter((l) => qtyList(l).some((q) => q > 0));
  const dirty = touched.some(Boolean) || renamed.some(Boolean) || fresh.length > 0;
  const needReason = requireReason || members.some((m) => m.stage !== "awaiting");
  const customer = {
    mode: "existing" as const,
    id: first.customer.id,
    name: first.customer.name,
    phone: first.customer.phone ?? "",
  };
  const before = members.reduce((s, m) => s + m.due, 0);
  const afterParts = [...lines, ...fresh].map((l) => lineTotal(l, paxOf(l)));
  const after = afterParts.every((t) => t.amount !== null && t.currency === first.currency)
    ? afterParts.reduce((s, t) => s + (t.amount ?? 0), 0)
    : null;
  // A shared refund account applies only to periods that require a payout request.
  const credit = lines.map((l, i) => keepsCredit(members[i]!, starts[i]!.line, l));
  const excess = lines.map((l, i) => {
    const m = members[i]!;
    const t = afterParts[i]!;
    if (!touched[i]) return 0;
    return t.amount === null || t.currency !== m.currency ? 0 : Math.max(0, m.paid - t.amount);
  });
  const giveBack = excess.reduce((sum, amount, i) => sum + (credit[i] ? 0 : amount), 0);
  const refunding =
    touched.some((changed, i) => changed && !credit[i]) && (giveBack > 0.005 || forceRefund);
  const [serverBelow, setServerBelow] = useState<{ sig: string; msg: string } | null>(null);
  const sigNow = JSON.stringify(
    lines.map((l) => [payloadSig(l, paxOf(l), false), l.addons ?? null]),
  );
  const below = [
    ...lines.flatMap((l, i) => (touched[i] ? belowIssues([l], paxOf(l), margins) : [])),
    ...newOnes.flatMap((l) => belowIssues([l], paxOf(l), margins)),
    ...(serverBelow && serverBelow.sig === sigNow ? [serverBelow.msg] : []),
  ];
  const problem =
    [...lines, ...fresh]
      .map((l) => firstProblem(customer, paxOf(l), [l], { allowBelow: true }))
      .find((x) => x !== null) ??
    (!shared && below.length > 0 && belowReason.trim().length < 3
      ? "السعر أقل من الحد الأدنى أو التكلفة — اكتب السبب للمدير العام"
      : null) ??
    (lines.some((l, i) => isSwitch(members[i]!, l))
      ? "ده فندق تاني — لتغيير الفندق أو الشركة الغي الحجز واعمل حجز جديد"
      : null) ??
    (lines.some((l) => qtyList(l).every((q) => q === 0))
      ? "كل فترة محتاجة غرفة واحدة على الأقل — لإلغاء فترة استخدم «إلغاء الحجز» عليها"
      : null) ??
    (!shared && needReason && dirty && reason.trim().length < 3 ? "اكتب سبب التعديل" : null) ??
    (!shared && refunding && reason.trim().length < 3 ? "اكتب سبب التعديل" : null) ??
    (refunding ? refundProblem(refund) : null);

  async function save(): Promise<boolean> {
    if (problem) {
      toast.error(problem);
      return false;
    }
    const why = reason.trim() || shared?.() || "";
    const belowWhy = belowReason.trim() || shared?.() || "";
    if ((needReason || refunding || below.length > 0) && why.length < 3) {
      toast.error("اكتب سبب التعديل");
      return false;
    }
    setBusy(true);
    try {
      let done = 0;
      let heldN = 0;
      const heldIds = new Set<number>();
      for (const [i, l] of lines.entries()) {
        if (!touched[i]) continue;
        const addonsTouched = JSON.stringify(l.addons ?? null) !== starts[i]!.addons;
        const r =
          l.type === "hotel"
            ? await amendHotel(
                members[i]!.reservation_id,
                {
                  ...amendPayload(l, paxOf(l), addonsTouched),
                  ...(refunding && !credit[i] ? { refund: refundPayload(refund) } : {}),
                  ...(below.length > 0 ? { below_reason: belowWhy } : {}),
                },
                why,
              )
            : await amendExternalHotel(
                members[i]!.reservation_id,
                {
                  ...amendExternalPayload(l, addonsTouched),
                  ...(refunding && !credit[i] ? { refund: refundPayload(refund) } : {}),
                  ...(below.length > 0 ? { below_reason: belowWhy } : {}),
                },
                why,
              );
        if (r.held) {
          heldN++;
          heldIds.add(i);
        } else done++;
      }
      let named = 0;
      for (const [i, l] of lines.entries()) {
        if (l.type !== "external_hotel") continue;
        if (!(touched[i] || renamed[i]) || !(extHasNames(l) || starts[i]!.hadNames)) continue;
        if (heldIds.has(i)) continue; // waits for the GM: its rooms are still the old ones
        if (await saveExtNames(qc, members[i]!.reservation_id, l)) named++;
        else toast.warning("الأسماء ماتحفظتش — افتح شيت التسكين وحاول تاني");
      }
      if (newOnes.length > 0) {
        const payload = buildPayload({
          key: newKey(),
          currency: main.currency,
          notes: "",
          customer,
          pax,
          lines: await registerNewHotels(newOnes),
          pay: {
            lines: {},
            group: { payments: [], due_date: todayIso(), rest_way: "" },
          },
        }) as Record<string, unknown>;
        const r = await createUnified({
          ...payload,
          into: first.reservation_id,
          ...(below.length > 0 ? { below_reason: belowWhy } : {}),
        } as never);
        toast.success(`اتضافت فترة على الحجز: ${r.bookings.map((b) => b.ref).join("، ")}`);
        // the names typed for a new outside period: its booking comes back in the order of the lines
        const made = r.bookings.filter((b) => b.type === "external_hotel");
        const exts = newOnes.filter((l) => l.type === "external_hotel");
        if (made.length === exts.length)
          for (const [j, l] of exts.entries())
            if (extHasNames(l) && (await saveExtNames(qc, made[j]!.id, l))) named++;
      }
      if (named > 0 && done === 0) toast.success("اتحفظ التسكين");
      if (done > 0)
        toast.success(done > 1 ? `اتحفظ تعديل ${done} فترات` : "التعديل اتحفظ", {
          duration: 8000,
        });
      if (heldN > 0)
        toast.success(
          (heldN > 1 ? `تعديل ${heldN} فترات` : "التعديل") +
            " اتبعت للمدير العام يوافق — الحجز فاضل زي ما هو لحد ما يوافق",
          { duration: 9000 },
        );
      await qc.invalidateQueries({ queryKey: hbKeys.all });
      await qc.invalidateQueries({ queryKey: voucherKeys.all });
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      onClose();
      return true;
    } catch (e) {
      const m = e instanceof Error ? e.message : "تعذر حفظ التعديل";
      if (m.includes("حساب الرد") || m.includes("تتعهد")) setForceRefund(true);
      if (m.includes("محتاج موافقة المدير العام")) {
        setServerBelow({ sig: sigNow, msg: belowWords(m) });
        toast.warning(
          shared
            ? "السعر محتاج موافقة المدير العام — دوس «حفظ التعديلات» تاني يتبعتله بنفس السبب"
            : "السعر محتاج موافقة المدير العام — اكتب السبب تحت ودوس حفظ تاني يتبعتله",
        );
      } else toast.error(m);
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      return false;
    } finally {
      setBusy(false);
    }
  }
  // on the booking's page every hotel joins the page's «احفظ التعديلات» (owner 2026-12-05)
  const inPage = useInPage() && inline;
  useEditSlot(
    `hotels:${first.reservation_id}`,
    {
      label: hotelTitle(first),
      dirty: inline && dirty,
      problem: dirty ? problem : null,
      save,
      // the panel's one reason box asks the refund account too (owner 2026-12-06)
      ...(shared && refunding
        ? {
            extra: () => (
              <RefundPanel
                customerId={first.customer.id}
                amount={giveBack > 0.005 ? giveBack : null}
                currency={first.currency}
                value={refund}
                onChange={setRefund}
              />
            ),
          }
        : {}),
      sig: JSON.stringify([refunding, refund, giveBack]),
    },
    inPage,
  );

  // the quick panel's small dialogs change these very lines (`hotel-draft.tsx`)
  useOfferHotelDraft(
    {
      ids: members.map((m) => m.reservation_id),
      start: starts.map((x) => x.line),
      lines,
      fresh,
      setLine: (id, fn) => {
        const i = members.findIndex((m) => m.reservation_id === id);
        if (i >= 0) setLines((all) => all.map((l, j) => (j === i ? (fn(l) as Line) : l)));
      },
      addPeriod: (make) =>
        setFresh((all) => [
          ...all,
          make((all[all.length - 1] ?? lines[lines.length - 1]!) as DraftLine, main) as Line,
        ]),
      dropFresh: (k) => setFresh((all) => all.filter((l) => l.key !== k)),
      reset: onClose,
      problem: dirty ? problem : null,
    },
    JSON.stringify([lines, fresh, dirty ? problem : null]),
  );
  // a room whose dates changed in the sheet moved to another period (or opened a new one): the booked
  // periods keep their reservation, their extras and their own price; a new date pair is a new period
  const regroup = (next: Line[]) => {
    const kept = new Set(next.map((l) => l.key));
    if (lines.some((l) => !kept.has(l.key))) {
      toast.error("ده آخر غرفة في الفترة — لإلغاء فترة كاملة استخدم «إلغاء الحجز» على الفترة دي");
      return;
    }
    const byKeyNext = new Map(next.map((l) => [l.key, l]));
    setLines((all) =>
      all.map((l, i) => {
        const n = byKeyNext.get(l.key) ?? l;
        const { periodOf: _p, ...rest } = n;
        return {
          ...rest,
          ...(starts[i]!.line.addons ? { addons: starts[i]!.line.addons } : {}),
        } as Line;
      }),
    );
    const booked = new Set(lines.map((l) => l.key));
    setFresh(next.filter((l) => !booked.has(l.key)));
  };
  const byKey = new Map(lines.map((l, i) => [l.key, i]));
  const ctx = (i: number) => ({
    reservationId: members[i]!.reservation_id,
    hotelId: members[i]!.kind === "hotel" ? members[i]!.hotel.id : "",
    currency: members[i]!.currency,
  });
  return (
    <div className="space-y-4 border-t p-4">
      <HotelLineCard
        line={main}
        pax={pax}
        onPax={setPax}
        paxFor={(k) => paxOf([...lines, ...fresh].find((l) => l.key === k) ?? main)}
        customerId={first.customer.id}
        onChange={(n) => setLines((all) => all.map((l, i) => (i === 0 ? n : l)))}
        amend={ctx(0)}
        fallbackHotel={hotelFallback(members) ?? undefined}
        periods={[...lines.slice(1).map((l) => ({ ...l, periodOf: main.key })), ...fresh]}
        periodAmend={(k) => {
          const i = byKey.get(k);
          return i === undefined ? undefined : ctx(i);
        }}
        onPeriodChange={(n) => {
          const i = byKey.get(n.key);
          if (i !== undefined) setLines((all) => all.map((l, j) => (j === i ? n : l)));
          else setFresh((all) => all.map((l) => (l.key === n.key ? n : l)));
        }}
        onGroup={regroup}
        onPeriodRemove={(k) => setFresh((all) => all.filter((l) => l.key !== k))}
        onAddPeriod={() =>
          setFresh((all) => [
            ...all,
            periodAfter(all[all.length - 1] ?? lines[lines.length - 1]!, main),
          ])
        }
      />
      {dirty && (
        <div className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
            <span>
              قبل: <b className="tabular-nums">{formatMoney(before, first.currency)}</b>
            </span>
            <span>
              بعد:{" "}
              <b className="tabular-nums">
                {after === null ? "—" : formatMoney(after, first.currency)}
              </b>
            </span>
          </div>
          {members.some((m) => m.stage === "confirmed") && touched.some(Boolean) && (
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              الفترة المتأكدة اللي تتعدّل بيرجع حجزها «مستني المورد» لحد ما الفندق يأكد التعديل.
            </p>
          )}
          {excess.map((amount, i) =>
            credit[i] && amount > 0.005 ? (
              <p key={members[i]!.reservation_id} className="text-sm text-good">
                الفترة {i + 1} · {formatMoney(amount, members[i]!.currency)} هترجع لرصيد العميل
              </p>
            ) : null,
          )}
          {refunding && (
            <RefundPanel
              customerId={first.customer.id}
              amount={giveBack > 0.005 ? giveBack : null}
              currency={first.currency}
              value={refund}
              onChange={setRefund}
            />
          )}
          {below.length > 0 && (
            <BelowPriceBox
              issues={below}
              reason={belowReason}
              onReason={setBelowReason}
              note={
                "التعديل هيتحفظ، بس مش هيتبعت للفندق / المورد غير لما المدير العام يوافق من مكتبه. لو رفض هيرجعلك تعدّل السعر."
              }
            />
          )}
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[220px] flex-1 text-sm">
              سبب التعديل {needReason || refunding ? "" : "(اختياري)"}
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="مثلًا: العميل مد ليلة"
              />
            </label>
            {!inPage && (
              <>
                <Button onClick={() => void save()} disabled={busy}>
                  {busy ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Save className="size-4" />
                  )}
                  {refunding ? "احفظ التعديل واطلب الرد" : "احفظ التعديل"}
                </Button>
                <Button variant="outline" onClick={onClose} disabled={busy}>
                  <X className="size-4" /> الغي
                </Button>
              </>
            )}
            {inPage && (
              <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
                <X className="size-4" /> الغي تعديل الفندق ده
              </Button>
            )}
          </div>
          {problem && <p className="text-xs text-bad">{problem}</p>}
        </div>
      )}
      {!dirty && !inline && (
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            <X className="size-4" /> اقفل التعديل
          </Button>
        </div>
      )}
    </div>
  );
}

type Line = HotelLine | ExternalHotelLine;
const qtyList = (l: Line): number[] => (l.rooms as { qty: number }[]).map((r) => r.qty);
const lines0 = (starts: readonly { line: Line }[]) => starts[0]!.line;

/** The next period starts where the last one ends (two nights), for the same hotel, meal and currency. */
function periodAfter(prev: Line, main: Line): Line {
  return {
    ...nextPeriod(main, nextKey()),
    periodOf: main.key,
    checkIn: prev.checkOut,
    checkOut: addDays(prev.checkOut, 2),
  };
}

/** What would be sent (to tell whether the agent changed anything). */
function payloadSig(l: HotelLine | ExternalHotelLine, pax: readonly Pax[], addons: boolean) {
  return JSON.stringify(
    l.type === "hotel" ? amendPayload(l, pax, addons) : amendExternalPayload(l, addons),
  );
}

/** The travellers who sleep in the rooms (names, adult / child + age). */
function Travellers({ pax, onChange }: { pax: Pax[]; onChange: (p: Pax[]) => void }) {
  const set = (k: number, p: Partial<Pax>) =>
    onChange(pax.map((x) => (x.key === k ? { ...x, ...p } : x)));
  return (
    <section className="rounded-2xl border bg-card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-display text-base font-semibold">المسافرين</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange([...pax, newPax()])}
        >
          <Plus className="size-4" /> مسافر
        </Button>
      </div>
      <ul className="grid gap-2 lg:grid-cols-2">
        {pax.map((p, i) => (
          <li key={p.key} className="flex items-center gap-2">
            <Input
              aria-label={`اسم المسافر ${i + 1}`}
              value={p.name}
              placeholder={`مسافر ${i + 1}`}
              onChange={(e) => set(p.key, { name: e.target.value })}
            />
            {p.type === "adult" && (
              <Input
                aria-label={`تليفون المسافر ${i + 1}`}
                className="w-36"
                dir="ltr"
                inputMode="tel"
                placeholder="تليفون (اختياري)"
                value={p.phone}
                onChange={(e) => set(p.key, { phone: e.target.value })}
              />
            )}
            <select
              aria-label="بالغ أو طفل"
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={p.type}
              onChange={(e) => set(p.key, { type: e.target.value as Pax["type"] })}
            >
              <option value="adult">بالغ</option>
              <option value="child">طفل</option>
            </select>
            {p.type === "child" && (
              <Input
                aria-label="السن"
                className="w-16"
                type="number"
                min={0}
                max={17}
                value={p.age}
                onChange={(e) => set(p.key, { age: e.target.value })}
              />
            )}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-8 shrink-0"
              aria-label="شيل المسافر"
              disabled={pax.length <= 1}
              onClick={() => onChange(pax.filter((x) => x.key !== p.key))}
            >
              <Trash2 className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The GM's minimum profit per outside kind (the same rule the booking page checks as the price is typed). */
function useMargins(): Record<string, number> {
  const q = useQuery(marginsQuery());
  return useMemo(
    () => Object.fromEntries((q.data?.items ?? []).map((i) => [i.kind, i.amount])),
    [q.data],
  );
}

/** The server's «… — محتاج موافقة المدير العام: …» without its instruction, for the reason box. */
export function belowWords(m: string): string {
  return m.split(/\s*—\s*محتاج موافقة المدير العام/)[0]!.trim() || m;
}
