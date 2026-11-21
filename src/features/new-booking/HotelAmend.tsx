// «عدّل الفندق»: a booked hotel opened in the very card of «إنشاء حجز» (owner, 2026-11-15) — dates,
// nights, meal plan, rooms, who sleeps where, agreed price, extras — at any stage before check-in,
// from the booking page or the arrivals manifest. Nights already booked keep their agreed price; a
// confirmed booking whose hotel-facing details change goes back to «مستني المورد»; another hotel is
// cancel (no fees) + a new booking in the same booking, with the paid money moved over.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, LoaderCircle, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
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
import { amendExternalHotel, amendHotel, switchHotel } from "./api";
import { HotelLineCard } from "./HotelLineCard";
import { REST_WAYS } from "./payment";
import {
  amendExternalPayload,
  amendPayload,
  hotelFacing,
  isSwitch,
  lineFromDetail,
  paxFromDetail,
} from "./amend";
import {
  buildPayload,
  firstProblem,
  lineTotal,
  newPax,
  type ExternalHotelLine,
  type HotelLine,
  type Pax,
} from "./model";

const STAGES_OK = ["awaiting", "hotel_confirmation", "confirmed"];
export const canAmendHotel = (d: Pick<BookingDetail, "stage" | "kind" | "service">) =>
  STAGES_OK.includes(d.stage) && (d.kind === "hotel" || d.service?.kind === "hotel");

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
  onClose,
}: {
  d: BookingDetail;
  requireReason?: boolean;
  onClose: () => void;
}) {
  const catalog = useQuery(catalogQuery);
  const ready = d.kind !== "hotel" || Boolean(catalog.data);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[95vh] w-[min(97vw,1000px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="border-b px-5 py-3">
          <DialogTitle className="text-lg">تعديل الفندق — {d.ref}</DialogTitle>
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
          <Editor d={d} onClose={onClose} requireReason={requireReason} />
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
  return <Editor key={`${d.reservation_id}-${d.events.length}-${d.stage}`} d={d} inline />;
}

function Editor({
  d,
  onClose,
  inline = false,
  requireReason = false,
}: {
  d: BookingDetail;
  onClose?: () => void;
  inline?: boolean;
  requireReason?: boolean;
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
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.reservation_id]);
  const [line, setLine] = useState<HotelLine | ExternalHotelLine>(start.line);
  const [pax, setPax] = useState<Pax[]>(start.pax);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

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
  const dirty = switching || addonsTouched || payloadSig(line, pax, false) !== start.sig;
  const customer = {
    mode: "existing" as const,
    id: d.customer.id,
    name: d.customer.name,
    phone: d.customer.phone ?? "",
  };
  const problem =
    firstProblem(customer, pax, [line]) ??
    (line.type === "hotel" && line.rooms.every((r) => r.qty === 0)
      ? "الحجز محتاج غرفة واحدة على الأقل — لإلغاء الفندق استخدم «إلغاء الحجز»"
      : null) ??
    (needReason && reason.trim().length < 3 ? "اكتب سبب التعديل" : null) ??
    (payDate && payDate < todayIso() ? "ميعاد سداد الباقي لازم يكون النهارده أو بعده" : null);

  async function save() {
    if (problem) {
      toast.error(problem);
      return;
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
          lines: [line],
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
                amendPayload(line, pax, addonsTouched),
                reason.trim(),
              )
            : await amendExternalHotel(
                d.reservation_id,
                amendExternalPayload(line, addonsTouched),
                reason.trim(),
              );
        if (r.changed && payDate && left !== null && left > 0.005)
          await setCustomerDue(d.reservation_id, payDate, payWay);
        if (!r.changed) toast.success("مفيش تغيير في الحجز — الأسماء اتحفظت");
        else
          toast.success(
            "التعديل اتحفظ" +
              (r.stage === "hotel_confirmation" && d.stage === "confirmed"
                ? " — الحجز رجع «مستني المورد» لحد ما الفندق يأكد"
                : "") +
              (r.back_to_customer
                ? ` — ${formatMoney(r.back_to_customer, r.currency ?? d.currency)} رجعت لرصيد العميل`
                : ""),
            { duration: 8000 },
          );
      }
      await qc.invalidateQueries({ queryKey: hbKeys.all });
      await qc.invalidateQueries({ queryKey: voucherKeys.all });
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      onClose?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر حفظ التعديل");
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <>
      <Travellers pax={pax} onChange={setPax} />
      <HotelLineCard
        line={line}
        pax={pax}
        customerId={d.customer.id}
        onChange={setLine}
        amend={
          d.kind === "hotel"
            ? { reservationId: d.reservation_id, hotelId: d.hotel.id, currency: d.currency }
            : undefined
        }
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
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[220px] flex-1 text-sm">
          سبب التعديل {needReason ? "" : "(اختياري)"}
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="مثلًا: العميل مد ليلة"
          />
        </label>
        <Button onClick={save} disabled={busy}>
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
          {switching ? "غيّر الفندق" : "احفظ التعديل"}
        </Button>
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
