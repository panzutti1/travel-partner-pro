// «متابعة الحجز» — the booking's own page is «إنشاء حجز» itself (owner's decision 2026-11-14): the same
// steps, cards and summary, with the booked services on top as cards (photos and details of the hotel
// at every stage, «تم التأكيد من المورد» with an optional number, the service's tabs) and the same tiles
// to add another hotel or service to the booking.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { SupplierCollectStrip } from "@/features/payments/SupplierCollectStrip";
import { useState, type ReactNode } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronDown,
  Hotel,
  Images,
  Pencil,
  Phone,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { hotelIdentity } from "./amend";
import { HotelAmendDialog, HotelGroupAmend, canAmendHotel } from "./HotelAmend";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/features/operations/model";
import {
  coverUrl,
  detailQuery,
  hbKeys,
  hotelConfirm,
  setConfirmation,
  type BookingDetail,
} from "@/features/hotel-bookings/api";
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import { bookedDetails } from "@/features/hotel-bookings/booked";
import { BookingInline, CancelDialog, ServiceEditor } from "@/features/hotel-bookings/Pipeline";
import { stillEditable } from "@/features/hotel-bookings/running";
import { NoEditRegistry, useInPage } from "./edit-registry";
import { PriceApprovalBanner } from "@/features/hotel-bookings/PriceApproval";
import { AmendApprovalBanner } from "./AmendApproval";
import { CancelStateBanner } from "@/features/cancellations/CancelState";
import { HotelDetailsDialog } from "@/features/hotels/HotelDetails";
import { RoomingTyping } from "@/features/hotel-bookings/RoomingList";
import { PERIOD_EDGE } from "./HotelLineCard";
import { SupplierEmailButton, SupplierEmailState } from "@/features/email/SupplierEmail";
import { NB_LABEL, newPax, type Pax } from "./model";
import { NB_ICON, NB_TONE } from "./shared";

const kindLabel = (k: string) =>
  k === "other" ? "خدمة" : ((NB_LABEL as Record<string, string>)[k] ?? "خدمة");

export const STAGE_CHIP: Record<string, string> = {
  awaiting: "bg-muted text-foreground",
  hotel_confirmation: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  confirmed: "bg-good/15 text-good",
  checked_in: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  cancelled: "bg-bad/12 text-bad",
};

/** The service kind as a tile key («إنشاء حجز» tiles). */
export const memberKind = (d: BookingDetail) =>
  d.kind === "hotel" ? "hotel" : (d.service?.kind ?? "other");

/** A registered hotel behind the service (contracted, or an outside hotel bought direct). */
export const memberHotelId = (d: BookingDetail) =>
  d.kind === "hotel"
    ? d.hotel.id
    : d.service?.kind === "hotel"
      ? d.service.details["hotel_id"] || ""
      : "";

export const memberTitle = (d: BookingDetail) =>
  d.kind === "hotel"
    ? (d.hotel?.name ?? "")
    : (d.service?.kind === "hotel" ? String(d.service.details["hotel_name"] || "") : "") ||
      (d.service?.title ?? d.hotel?.name ?? "");

/** Every service of the booking (the group), loaded in full. */
export function useBookingMembers(anchor: BookingDetail) {
  const ids = anchor.group?.members.map((m) => m.reservation_id) ?? [anchor.reservation_id];
  const qs = useQueries({ queries: ids.map((id) => detailQuery(id)) });
  return {
    members: qs.map((q, i) => (ids[i] === anchor.reservation_id ? (q.data ?? anchor) : q.data)),
    loading: qs.some((q) => q.isLoading),
  };
}

/** The booking's travellers as passengers for a new service (names of rooms and seats, once each). */
export function travellersOf(members: readonly (BookingDetail | undefined)[]): Pax[] {
  const seen = new Set<string>();
  const out: Pax[] = [];
  const add = (name: string, phone = "") => {
    const n = name.trim();
    if (n.length < 2 || seen.has(n)) return;
    seen.add(n);
    out.push(newPax({ name: n, phone }));
  };
  for (const d of members) {
    if (!d) continue;
    if (d.kind === "hotel")
      d.rooms.forEach((r) =>
        r.guest_names.forEach((g, i) =>
          g.split(" + ").forEach((n, j) => add(n, j === 0 ? (r.guest_phones?.[i] ?? "") : "")),
        ),
      );
    else (d.service?.guest_names ?? []).forEach((n) => add(n));
  }
  return out.length ? out : [newPax()];
}

/** A hotel (contracted or outside) that still stands: its periods stack in one card. */
export const isStackable = (d: BookingDetail) =>
  (d.kind === "hotel" || d.service?.kind === "hotel") && d.stage !== "cancelled";

/** The booking's services in blocks: the periods of one hotel together (by date), the rest alone. */
export function followBlocks(live: readonly BookingDetail[]): BookingDetail[][] {
  const out: BookingDetail[][] = [];
  const byHotel = new Map<string, BookingDetail[]>();
  for (const m of live) {
    if (!isStackable(m)) {
      out.push([m]);
      continue;
    }
    const id = hotelIdentity(m);
    let g = byHotel.get(id);
    if (!g) {
      g = [];
      byHotel.set(id, g);
      out.push(g);
    }
    g.push(m);
  }
  for (const g of byHotel.values()) g.sort((x, y) => x.check_in.localeCompare(y.check_in));
  return out;
}

/**
 * The booked periods of one hotel in ONE card, like «إنشاء حجز»: the hotel on top, its periods one under
 * the other (each keeps its own confirmation, price and details), and «عدّل الفندق» / «ضيف فترة تانية»
 * open the very card of «إنشاء حجز» right below, for every period at once.
 */
export function FollowHotelGroup({
  members,
  children,
}: {
  members: readonly BookingDetail[];
  /** the period cards, in the same order as `members` */
  children: ReactNode[];
}) {
  const first = members[0]!;
  const { allows } = useAuth();
  const qc = useQueryClient();
  const [typing, setTyping] = useState(false);
  const [photos, setPhotos] = useState(false);
  const [edit, setEdit] = useState<null | "edit" | "add">(null);
  // «الغي تعديل الفندق ده» / after saving: the card starts again from the booking
  const [round, setRound] = useState(0);
  const canManage = allows("hotel_bookings.manage");
  const editable = canManage ? members.filter(canAmendHotel) : [];
  // on the booking's page the hotel is open in its «إنشاء حجز» card all the time (owner 2026-12-05)
  const inPage = useInPage();
  const cover = coverUrl(first.hotel?.cover_path);
  const hotelId = memberHotelId(first);
  const phone = first.hotel?.phone ?? first.service?.supplier?.phone ?? "";
  const outside = first.kind !== "hotel";
  return (
    <article
      className="overflow-hidden rounded-2xl border bg-card shadow-sm"
      aria-label={`فترات ${memberTitle(first)}`}
    >
      <div className="flex gap-3 p-4">
        {cover ? (
          <button
            type="button"
            onClick={() => hotelId && setPhotos(true)}
            className="relative size-20 shrink-0 overflow-hidden rounded-xl sm:size-24"
            aria-label="صور وتفاصيل الفندق"
          >
            <img src={cover} alt="" className="size-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 bg-black/45 py-0.5 text-center text-[10px] text-white">
              صور
            </span>
          </button>
        ) : (
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-muted">
            <Hotel className="size-6" />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary">
              {outside ? "فندق خارجي" : "فندق"}
            </span>
            <span className="text-muted-foreground">
              {members.length > 1 ? `${members.length} فترات` : "فترة واحدة"}
            </span>
          </div>
          <h3 className="truncate text-base font-semibold">
            <bdi>{memberTitle(first)}</bdi>
          </h3>
        </div>
        <div className="shrink-0 text-end">
          <p className="font-bold tabular-nums">
            {formatMoney(
              members.reduce((s, m) => s + m.due, 0),
              first.currency,
            )}
          </p>
          {members.reduce((s, m) => s + m.outstanding, 0) > 0 ? (
            <p className="text-xs text-bad tabular-nums">
              باقي{" "}
              {formatMoney(
                members.reduce((s, m) => s + m.outstanding, 0),
                first.currency,
              )}
            </p>
          ) : (
            <p className="text-xs text-good">خالص</p>
          )}
        </div>
      </div>

      <div className="divide-y border-t">
        {members.map((m, i) => (
          <div
            key={m.reservation_id}
            className={cn("border-s-4", PERIOD_EDGE[i % PERIOD_EDGE.length])}
          >
            {members.length > 1 && (
              <p className="px-4 pt-2 text-xs font-medium text-muted-foreground">الفترة {i + 1}</p>
            )}
            {children[i]}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t bg-muted/25 px-4 py-2.5">
        {hotelId && (
          <Button type="button" size="sm" variant="outline" onClick={() => setPhotos(true)}>
            <Images className="size-4" /> صور وتفاصيل الفندق
          </Button>
        )}
        {phone && (
          <a
            href={`tel:${phone}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs hover:bg-muted"
          >
            <Phone className="size-3.5" />
            <span dir="ltr" className="tabular-nums">
              {phone}
            </span>
          </a>
        )}
        {editable.length > 0 && (
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setTyping(true)}>
              <Users className="size-4" /> شيت التسكين{editable.length > 1 ? " للفترات كلها" : ""}
            </Button>
            {!inPage && (
              <Button
                type="button"
                size="sm"
                variant={edit ? "default" : "outline"}
                onClick={() => setEdit((e) => (e ? null : "edit"))}
              >
                <Pencil className="size-4" /> عدّل الفندق
              </Button>
            )}
          </div>
        )}
      </div>
      {inPage && editable.length > 0 && (
        <div className="border-t bg-primary/[0.03] p-3 sm:p-4">
          <HotelGroupAmend
            key={`${round}|${editable.map((m) => `${m.reservation_id}-${m.events.length}-${m.stage}`).join()}`}
            members={editable}
            addNew={false}
            inline
            onClose={() => setRound((n) => n + 1)}
          />
        </div>
      )}
      {editable.length > 0 && !inPage && !edit && (
        <div className="flex flex-wrap items-center gap-3 border-t border-dashed p-3 text-sm">
          <Button type="button" size="sm" variant="outline" onClick={() => setEdit("add")}>
            <Plus className="size-4" /> ضيف فترة تانية لنفس الفندق
          </Button>
          <span className="text-xs text-muted-foreground">
            غرف بتواريخ مختلفة في نفس الفندق — بتتحجز كفترة مستقلة بسعرها وتأكيدها.
          </span>
        </div>
      )}
      {!inPage && edit && (
        <HotelGroupAmend
          key={edit}
          members={editable}
          addNew={edit === "add"}
          onClose={() => setEdit(null)}
        />
      )}
      {typing && (
        <RoomingTyping
          members={editable}
          onClose={() => setTyping(false)}
          onSaved={() => void qc.invalidateQueries({ queryKey: hbKeys.all })}
        />
      )}
      {photos && hotelId && (
        <HotelDetailsDialog hotelId={hotelId} onClose={() => setPhotos(false)} />
      )}
    </article>
  );
}

export function FollowServiceCard({
  d,
  open,
  onToggle,
  siblings = [],
  embedded = false,
}: {
  d: BookingDetail;
  open: boolean;
  onToggle: () => void;
  /** other periods of the same hotel still waiting: one «تم التأكيد» confirms them all (owner 2026-11-19) */
  siblings?: readonly BookingDetail[];
  /** one period inside its hotel's card: no card shell, cover or hotel buttons of its own */
  embedded?: boolean;
}) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const canManage = allows("hotel_bookings.manage");
  const [photos, setPhotos] = useState(false);
  const [amending, setAmending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const inPage = useInPage();
  // on the booking's page a service is open in its card, saved by «احفظ التعديلات» (owner 2026-12-05)
  const serviceOpen =
    inPage && canManage && d.kind !== "hotel" && d.service?.kind !== "hotel" && stillEditable(d);
  const canCancel =
    inPage && canManage && ["awaiting", "hotel_confirmation", "confirmed"].includes(d.stage);
  const [no, setNo] = useState("");
  const [busy, setBusy] = useState(false);
  const k = memberKind(d);
  const Icon = NB_ICON[k as keyof typeof NB_ICON] ?? NB_ICON.hotel;
  const hotelId = memberHotelId(d);
  const cover = d.kind === "hotel" ? coverUrl(d.hotel?.cover_path) : null;
  const booked = bookedDetails(d);
  const waiting = d.stage === "hotel_confirmation" || d.stage === "awaiting";
  const missingNo = d.stage === "confirmed" && !d.hotel_confirmation_no;
  const confirm = async () => {
    setBusy(true);
    try {
      if (waiting) {
        await hotelConfirm(d.reservation_id, no.trim());
        for (const x of siblings) await hotelConfirm(x.reservation_id, no.trim());
      } else await setConfirmation(d.reservation_id, no.trim());
      toast.success(
        waiting
          ? siblings.length
            ? `تم التأكيد من المورد — ${siblings.length + 1} فترات`
            : "تم التأكيد من المورد"
          : "اتحفظ رقم التأكيد",
      );
      setNo("");
      void qc.invalidateQueries({ queryKey: hbKeys.all });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر التأكيد");
    } finally {
      setBusy(false);
    }
  };
  const supplier =
    d.kind === "hotel"
      ? { name: d.hotel?.name ?? "", phone: d.hotel?.phone ?? "" }
      : { name: d.service?.supplier?.name ?? "", phone: d.service?.supplier?.phone ?? "" };

  return (
    <article
      className={cn(
        embedded
          ? "bg-card"
          : "overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow",
        open && !embedded && "ring-1 ring-primary/40",
        d.stage === "cancelled" && "opacity-70",
      )}
      aria-label={memberTitle(d)}
    >
      {d.stage === "awaiting" && (
        <div className="px-4 pt-4">
          <PriceApprovalBanner
            reservation={d.reservation_id}
            onEdit={() => {
              if (canAmendHotel(d)) setAmending(true);
              else if (!open) onToggle();
            }}
            onCancel={() => setCancelling(true)}
          />
        </div>
      )}
      {cancelling && (
        <CancelDialog
          b={d}
          onDone={() => {
            setCancelling(false);
            void qc.invalidateQueries({ queryKey: hbKeys.all });
          }}
          onClose={() => setCancelling(false)}
        />
      )}
      {(d.kind === "hotel" || d.service?.kind === "hotel") && <AmendApprovalBanner d={d} />}
      {d.stage === "cancelled" && (
        <CancelStateBanner reservation={d.reservation_id} className="mx-4 mt-4" />
      )}
      <TransferAlerts d={d} />
      <div className="flex gap-3 p-4">
        {embedded ? null : cover ? (
          <button
            type="button"
            onClick={() => hotelId && setPhotos(true)}
            className="relative size-20 shrink-0 overflow-hidden rounded-xl sm:size-24"
            aria-label="صور وتفاصيل الفندق"
          >
            <img src={cover} alt="" className="size-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 bg-black/45 py-0.5 text-center text-[10px] text-white">
              صور
            </span>
          </button>
        ) : (
          <span
            className={cn(
              "grid size-14 shrink-0 place-items-center rounded-2xl",
              NB_TONE[k as keyof typeof NB_TONE] ?? "bg-muted",
            )}
          >
            <Icon className="size-6" />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary">{kindLabel(k)}</span>
            <span dir="ltr" className="font-semibold text-muted-foreground">
              {d.ref}
            </span>
            <span className={cn("rounded-full px-2 py-0.5 font-medium", STAGE_CHIP[d.stage])}>
              {STAGE_LABEL[d.stage] ?? d.stage}
            </span>
            {d.hotel_confirmation_no && (
              <span className="rounded-full bg-muted px-2 py-0.5">
                تأكيد <span dir="ltr">{d.hotel_confirmation_no}</span>
              </span>
            )}
          </div>
          {!embedded && (
            <h3 className="truncate text-base font-semibold">
              <bdi>{memberTitle(d)}</bdi>
            </h3>
          )}
          <dl className="grid gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2">
            {booked.facts
              .filter((f) => f.label !== "الفندق")
              .slice(0, 6)
              .map((f) => (
                <div key={f.label} className="flex gap-1.5">
                  <dt className="text-muted-foreground">{f.label}:</dt>
                  <dd className="min-w-0 truncate" dir={f.ltr ? "ltr" : undefined}>
                    {f.value}
                  </dd>
                </div>
              ))}
          </dl>
          {booked.rooms.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {booked.rooms.map((r) => r.label).join(" + ")}
            </p>
          )}
        </div>
        <div className="shrink-0 text-end">
          <p className="font-bold tabular-nums">{formatMoney(d.due, d.currency)}</p>
          {d.outstanding > 0 ? (
            <p className="text-xs text-bad tabular-nums">
              باقي {formatMoney(d.outstanding, d.currency)}
            </p>
          ) : (
            <p className="text-xs text-good">خالص</p>
          )}
        </div>
      </div>

      <div className="px-4 pb-3 empty:hidden">
        <SupplierCollectStrip
          b={d}
          word={k === "hotel" ? "الفندق" : "المورد"}
          canEdit={canManage || allows("receipts.create")}
          onDone={() => void qc.invalidateQueries({ queryKey: hbKeys.all })}
        />
      </div>
      {canManage && <SupplierEmailState d={d} />}
      <div className="flex flex-wrap items-center gap-2 border-t bg-muted/25 px-4 py-2.5">
        {hotelId && !embedded && (
          <Button type="button" size="sm" variant="outline" onClick={() => setPhotos(true)}>
            <Images className="size-4" /> صور وتفاصيل الفندق
          </Button>
        )}
        {d.kind !== "hotel" && d.service?.supplier?.id && (
          <SupplierLink
            id={d.service.supplier.id}
            newTab
            className="inline-flex h-8 items-center rounded-md border px-2.5 text-xs hover:bg-muted"
          >
            المورد: {d.service.supplier.name}
          </SupplierLink>
        )}
        {supplier.phone && !embedded && (
          <a
            href={`tel:${supplier.phone}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs hover:bg-muted"
          >
            <Phone className="size-3.5" />
            <span dir="ltr" className="tabular-nums">
              {supplier.phone}
            </span>
          </a>
        )}
        {canManage && (waiting || missingNo) && (
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <SupplierEmailButton d={d} />
            <Input
              aria-label="رقم التأكيد"
              placeholder="رقم التأكيد (اختياري)"
              dir="ltr"
              maxLength={80}
              className="h-8 w-44"
              value={no}
              onChange={(e) => setNo(e.target.value)}
            />
            <Button
              type="button"
              size="sm"
              disabled={busy || (missingNo && !no.trim())}
              onClick={() => void confirm()}
            >
              <CheckCircle2 className="size-4" />
              {waiting
                ? siblings.length
                  ? `تم التأكيد من المورد (${siblings.length + 1} فترات)`
                  : "تم التأكيد من المورد"
                : "احفظ الرقم"}
            </Button>
          </div>
        )}
        {canManage && !(waiting || missingNo) && <SupplierEmailButton d={d} onlyIfChanged />}
        {canManage && canAmendHotel(d) && !embedded && !inPage && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={cn(!(waiting || missingNo) && "ms-auto")}
            onClick={() => setAmending(true)}
          >
            <Pencil className="size-4" /> عدّل الفندق
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={cn(!(canManage && (waiting || missingNo || canAmendHotel(d))) && "ms-auto")}
          aria-expanded={open}
          onClick={onToggle}
        >
          {inPage ? "ملف الخدمة" : "التفاصيل والتعديل"}
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </Button>
        {canCancel && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-bad hover:bg-bad/10 hover:text-bad"
            aria-label={`اطلب إلغاء ${d.ref}`}
            title="اطلب إلغاء الخدمة دي"
            onClick={() => setCancelling(true)}
          >
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>

      {serviceOpen && (
        <div className="border-t bg-primary/[0.03] p-3 sm:p-4">
          <ServiceEditor
            key={`${d.reservation_id}-${d.events.length}-${d.stage}`}
            b={d}
            editable
            inPage
            onSaved={() => void qc.invalidateQueries({ queryKey: hbKeys.all })}
          />
        </div>
      )}
      {open && (
        <div className="border-t p-4">
          <NoEditRegistry>
            <BookingInline id={d.reservation_id} />
          </NoEditRegistry>
        </div>
      )}
      {photos && hotelId && (
        <HotelDetailsDialog hotelId={hotelId} onClose={() => setPhotos(false)} />
      )}
      {amending && <HotelAmendDialog d={d} onClose={() => setAmending(false)} />}
    </article>
  );
}

/** Transfers finance marked «موصلتش» (and the ones still waiting), so the booking team knows at once. */
function TransferAlerts({ d }: { d: BookingDetail }) {
  const rejected = d.rejected_transfers ?? [];
  const pending = (d.payments ?? []).filter((p) => p.check === "pending");
  if (!rejected.length && !pending.length) return null;
  return (
    <div className="space-y-2 px-4 pt-4">
      {rejected.length > 0 && (
        <div className="space-y-1 rounded-lg border-2 border-bad/40 bg-bad/5 p-3 text-sm">
          <p className="font-semibold text-bad">تحويل ما وصلش — الحسابات رفضته</p>
          {rejected.map((t) => (
            <p key={t.ref}>
              {formatMoney(t.amount, t.currency)} · رقم التحويل{" "}
              <span dir="ltr">{t.transfer_ref}</span>
              {t.reason ? (
                <>
                  {" "}
                  · السبب: <b>{t.reason}</b>
                </>
              ) : null}
            </p>
          ))}
          <p className="text-xs text-muted-foreground">
            اتشال من المدفوع ومن حساب العميل؛ كلم العميل وسجّل الدفع من جديد.
          </p>
        </div>
      )}
      {pending.length > 0 && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          تحويل {pending.map((p) => formatMoney(p.amount, p.currency)).join(" + ")} مستني تأكيد
          الحسابات — مش محسوب في حساب العميل ولا بيطلع عليه إيصال لسه.
        </p>
      )}
    </div>
  );
}
