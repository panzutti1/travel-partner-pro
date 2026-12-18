// «التسكين الفعلي» (owner 2026-11-22): the page a manifest row opens. The booking at a glance (hotel, dates, what
// was paid and what is left), how many rooms checked in, then the rooms sheet where each room is marked.
// Payments, adding a service and the discussion sit in tabs next to the rooms.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BedDouble,
  Banknote,
  CheckCircle2,
  CirclePlus,
  MapPin,
  MessageSquare,
  Wallet,
  CalendarDays,
  Moon,
  Phone,
  FileText,
  Pencil,
  Copy,
  Building2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading } from "@/components/app/ui";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { BookingThread } from "@/features/chat/BookingThread";
import { coverUrl, detailQuery } from "@/features/hotel-bookings/api";
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import { BookingFollowPage } from "@/features/new-booking/BookingFollow";
import { dateAr, formatMoney } from "@/features/operations/model";
import { HotelAmendById } from "@/features/new-booking/HotelAmend";
import { FollowPay } from "@/features/new-booking/FollowPay";
import { extrasOf } from "@/features/new-booking/planned-rows";
import { CustomerDue } from "@/features/hotel-bookings/CustomerDue";
import { PlanBlock } from "@/features/payments/PlanBlock";
import { SupplierCollectPlan } from "@/features/payments/SupplierCollect";
import { readPlan } from "@/features/payments/api";
import { checkIn as checkInApi, hbKeys } from "@/features/hotel-bookings/api";
import { manifestKeys, returnIn, returnLegQuery, roomArrivalsQuery, type RoomArrival } from "./api";
import { RoomEditPanel } from "./RoomEditPanel";
import { RoomArrivalsBody } from "./RoomArrivals";

type Tab = "rooms" | "money" | "add" | "chat";
const TABS: { key: Tab; label: string; icon: typeof BedDouble }[] = [
  { key: "rooms", label: "توزيع الغرف", icon: BedDouble },
  { key: "money", label: "الدفع والمالية", icon: Banknote },
  { key: "add", label: "إضافة خدمة", icon: CirclePlus },
  { key: "chat", label: "المتابعة", icon: MessageSquare },
];

export function RoomingPage({ id, leg }: { id: string; leg?: "go" | "return" }) {
  const d = useQuery(detailQuery(id));
  const legs = useQuery({ ...returnLegQuery(id), enabled: leg === "return" });
  // كل الحجوزات بالوحدة (owner 2026-11-23: «الخدمات الخارجية نفس الداخلية بالظبط»): غرفة المتعاقد، غرفة الفندق
  // الخارجي، وفرد / مقعد / تذكرة الخدمة — العودة في رحلة رايح جاي بتتأكد مرة واحدة
  const rooms = useQuery({ ...roomArrivalsQuery(id), enabled: !!d.data && leg !== "return" });
  const [tab, setTab] = useState<Tab>("rooms");
  const qc = useQueryClient();
  const [editing, setEditing] = useState<RoomArrival | null>(null);
  const [amend, setAmend] = useState(false);
  const [note, setNote] = useState("");
  const [closing, setClosing] = useState(false);
  if (d.error) return <ErrorBox error={d.error} />;
  if (!d.data) return <Loading label="جارٍ تحميل الحجز" />;
  const b = d.data;
  const contracted = b.kind === "hotel";
  const svc = b.service;
  const isReturn = leg === "return";
  const perUnit = !isReturn;
  const list = rooms.data ?? [];
  const total = perUnit ? list.length : (svc?.persons ?? 0);
  const done = isReturn ? !!legs.data?.return_in_at : b.stage === "checked_in";
  const checked = perUnit ? list.filter((r) => r.status === "in").length : done ? total : 0;
  const left = perUnit ? list.filter((r) => r.status === null).length : done ? 0 : total;
  const unit = contracted || svc?.kind === "hotel" ? "الغرف" : "الأفراد";
  const cover = coverUrl(b.hotel.cover_path);
  const plan = readPlan(b.payment_plan);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: hbKeys.all });
    void qc.invalidateQueries({ queryKey: manifestKeys.all });
  };
  // «المكتملة»: خلصت مدتها بعد التسكين — للقراءة بس
  const legEnd = isReturn
    ? (legs.data?.return_date ?? b.check_out)
    : leg === "go"
      ? b.check_in
      : b.check_out;
  const readOnly = (checked > 0 || done) && legEnd < b.today;
  const tabs = readOnly ? TABS.filter((t) => t.key !== "add") : TABS;
  const canClose =
    !readOnly &&
    (perUnit ? total > 0 && checked === total : true) &&
    !done &&
    (isReturn ? b.stage === "checked_in" : b.stage !== "checked_in") &&
    b.stage !== "cancelled";
  async function closeCheckIn() {
    if (note.trim().length < 3) {
      toast.error("اكتب ملاحظة التسكين");
      return;
    }
    setClosing(true);
    try {
      if (isReturn) await returnIn(id, note.trim());
      else await checkInApi(id, note.trim(), null);
      toast.success(isReturn ? "اتأكد تنفيذ العودة" : "اتأكد التسكين");
      void qc.invalidateQueries({ queryKey: ["manifest", "return-leg", id] });
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تأكيد التسكين");
    } finally {
      setClosing(false);
    }
  }

  return (
    <div className="space-y-5">
      <section
        aria-label="ملخص الحجز"
        className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-l from-primary/10 via-card to-card shadow-lg"
      >
        <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-center">
          <div className="relative h-36 w-full overflow-hidden rounded-xl sm:h-40 lg:w-64">
            {cover ? (
              <img
                src={cover}
                alt={b.hotel.name}
                className="size-full object-cover"
                loading="lazy"
              />
            ) : (
              <div className="grid size-full place-items-center bg-primary/10">
                <BedDouble className="size-12 text-primary/60" />
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-background/90 to-transparent p-3">
              <h2 className="break-words font-display text-lg font-bold leading-tight">
                {contracted ? b.hotel.name : (svc?.title ?? b.hotel.name)}
              </h2>
              {contracted && b.hotel.address && (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="size-3.5 shrink-0" />
                  <span className="truncate">{b.hotel.address}</span>
                </p>
              )}
              {!contracted && svc && (
                <p className="text-xs text-muted-foreground">
                  <SupplierLink id={svc.supplier.id} name={svc.supplier.name} />
                </p>
              )}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["الدخول", dateAr(b.check_in), CalendarDays],
                ["الخروج", dateAr(b.check_out), CalendarDays],
                [
                  "المدة",
                  `${b.nights || Math.max(0, Math.round((Date.parse(b.check_out) - Date.parse(b.check_in)) / 86400000))} ليالي`,
                  Moon,
                ],
                [unit === "الغرف" ? "الغرف" : "الأفراد", String(total), BedDouble],
              ] as [string, string, typeof BedDouble][]
            ).map(([k, v, I]) => (
              <div key={k} className="rounded-xl border bg-background/40 p-3">
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <I className="size-3.5 text-primary" />
                  {k}
                </dt>
                <dd className="mt-1 font-display text-base font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 lg:block lg:min-w-48 lg:space-y-3 lg:border-s lg:border-t-0 lg:ps-5 lg:pt-0">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(b.ref);
                toast.success("اتنسخ رقم الحجز");
              }}
              className="flex items-center gap-2 font-display text-2xl font-bold text-primary"
              dir="ltr"
              title="انسخ رقم الحجز"
            >
              {b.ref}
              <Copy className="size-4 opacity-70" />
            </button>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium",
                b.stage === "cancelled"
                  ? "border-bad/40 bg-bad/10 text-bad"
                  : "border-good/40 bg-good/10 text-good",
              )}
            >
              <CheckCircle2 className="size-3.5" />
              {STAGE_LABEL[b.stage] ?? b.stage}
            </span>
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <Building2 className="size-4 text-muted-foreground" />
              <CustomerLink id={b.customer.id} name={b.customer.name} />
            </p>
          </div>
        </div>
      </section>

      <section
        aria-label="تقدم التسكين"
        className="grid gap-3 rounded-2xl border bg-card/70 p-3 sm:p-4 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.4fr)]"
      >
        {(
          [
            [`إجمالي ${unit}`, total, "border-border bg-muted/30", ""],
            [
              unit === "الغرف" ? "غرف مُسكنة" : "تم التنفيذ",
              checked,
              "border-good/40 bg-good/10",
              "text-good",
            ],
            [
              unit === "الغرف" ? "غرف متبقية" : "المتبقي",
              left,
              "border-gold/40 bg-gold/10",
              "text-gold",
            ],
          ] as [string, number, string, string][]
        ).map(([k, v, box, txt]) => (
          <div
            key={k}
            className={cn("flex items-center justify-between rounded-xl border px-4 py-3", box)}
          >
            <div>
              <p className={cn("font-display text-3xl font-bold tabular-nums", txt)}>{v}</p>
              <p className="text-xs text-muted-foreground">{k}</p>
            </div>
            <BedDouble className={cn("size-8 opacity-70", txt)} />
          </div>
        ))}
        <div className="flex flex-col justify-center gap-2 px-2">
          <div className="flex items-center justify-between text-sm">
            <span className="font-display font-semibold">تقدّم التسكين</span>
            <span className="tabular-nums text-muted-foreground">
              <bdi>
                {checked} / {total}
              </bdi>{" "}
              · {total ? Math.round((checked / total) * 100) : 0}%
            </span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-l from-primary to-good shadow-[0_0_12px_var(--primary)] transition-all"
              style={{ width: `${total ? (checked / total) * 100 : 0}%` }}
            />
          </div>
        </div>
      </section>

      <section aria-label="ملخص المدفوعات" className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ["إجمالي الحجز", b.due, Wallet, ""],
            ["إجمالي المدفوع", b.paid, Banknote, "text-good"],
            [
              "إجمالي المتبقي",
              b.outstanding,
              Banknote,
              b.outstanding > 0 ? "text-bad" : "text-good",
            ],
          ] as [string, number, typeof Wallet, string][]
        ).map(([k, v, I, txt]) => (
          <div key={k} className="flex items-center gap-3 rounded-xl border bg-card/60 px-4 py-3">
            <span className={cn("grid size-10 place-items-center rounded-full bg-muted", txt)}>
              <I className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{k}</p>
              <p className={cn("break-words font-display text-lg font-bold tabular-nums", txt)}>
                {formatMoney(v, b.currency)}
              </p>
            </div>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {(contracted ? b.hotel.phone : svc?.supplier.phone) && (
          <a
            href={`tel:${contracted ? b.hotel.phone : (svc?.supplier.phone ?? "")}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Phone className="size-4" />
            اتصل بالمورد
          </a>
        )}
        <Link
          to="/booking-stages"
          search={{ open: id }}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <FileText className="size-4" />
          الحجز والمستندات
        </Link>
        {!readOnly && (contracted || svc?.kind === "hotel") && (
          <Button variant="outline" size="sm" onClick={() => setAmend(true)}>
            <Pencil className="size-4" />
            تعديل الفندق
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => setTab("chat")}>
          <MessageSquare className="size-4" />
          المتابعة
        </Button>
      </div>

      {readOnly && (
        <p className="rounded-xl border border-ok/40 bg-ok/10 px-4 py-2 text-sm text-ok">
          الخدمة دي مكتملة — للقراءة بس، مفيش تعديل.
        </p>
      )}

      <nav
        className="grid grid-cols-2 gap-1 rounded-2xl border bg-card/60 p-1 sm:grid-cols-4"
        aria-label="أقسام التسكين"
      >
        {tabs.map((t) => (
          <Button
            key={t.key}
            type="button"
            variant="ghost"
            onClick={() => setTab(t.key)}
            aria-pressed={tab === t.key}
            className={cn(
              "h-11 rounded-xl text-xs sm:text-sm",
              tab === t.key
                ? "bg-primary-solid text-primary-foreground shadow-md hover:bg-primary/90 hover:text-primary-foreground"
                : "text-muted-foreground",
            )}
          >
            <t.icon className="size-4 shrink-0" />
            {t.label}
          </Button>
        ))}
      </nav>

      {tab === "rooms" && (
        <section className="min-w-0 space-y-4">
          {perUnit ? (
            <>
              {!readOnly && (contracted || svc?.kind === "hotel") && (
                <div className="mb-3 flex justify-end">
                  <Button variant="outline" size="sm" onClick={() => setAmend(true)}>
                    <CirclePlus className="size-4" /> إضافة غرفة
                  </Button>
                </div>
              )}
              <fieldset disabled={readOnly} className="contents">
                <RoomArrivalsBody
                  id={id}
                  currency={b.currency}
                  onClose={() => undefined}
                  onEdit={readOnly ? undefined : setEditing}
                />
              </fieldset>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  {svc?.title ?? b.hotel.name} · {svc?.date ? dateAr(svc.date) : dateAr(b.check_in)}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => (svc?.kind === "hotel" ? setAmend(true) : setTab("add"))}
                >
                  تعديل / إضافة
                </Button>
              </div>
              <ul className="divide-y rounded-xl border text-sm">
                {(b.ext_rooms ?? []).map((r) => (
                  <li key={r.room_type_id} className="px-3 py-2">
                    <span className="font-medium">
                      {r.name} × {r.qty}
                    </span>
                    {r.guest_names.filter(Boolean).length > 0 && (
                      <span className="ms-2 text-muted-foreground">
                        {r.guest_names.filter(Boolean).join("، ")}
                      </span>
                    )}
                  </li>
                ))}
                {!b.ext_rooms?.length && (
                  <li className="px-3 py-2 text-muted-foreground">
                    {svc?.guest_names?.filter(Boolean).join("، ") || "—"}
                  </li>
                )}
              </ul>
            </div>
          )}
          {canClose && (
            <div className="mt-4 space-y-2 rounded-xl border border-ok/40 bg-ok/10 p-3">
              <p className="text-sm font-semibold text-ok">
                {perUnit && !leg
                  ? unit === "الغرف"
                    ? "كل الغرف اتسكنت — أكّد التسكين وقفل الحجز"
                    : "كل الأفراد اتنفذت — أكّد التنفيذ وقفل الحجز"
                  : isReturn
                    ? "تمت رحلة العودة؟ أكّد تنفيذها"
                    : leg === "go"
                      ? "تمت رحلة الذهاب؟ أكّد تنفيذها (العودة بتفضل مستنية)"
                      : "تم التنفيذ؟ أكّد وقفل الحجز"}
              </p>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="min-w-56 flex-1"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="ملاحظة التسكين"
                />
                <Button onClick={() => void closeCheckIn()} disabled={closing}>
                  تأكيد التسكين
                </Button>
              </div>
              {b.outstanding > 0 && (
                <p className="text-xs text-muted-foreground">
                  لسه على العميل {formatMoney(b.outstanding, b.currency)} — الحجز هيفضل في «مطلوب
                  تحصيل» لحد ما يتحصّل.
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {tab === "money" && (
        <fieldset disabled={readOnly} className="space-y-4 py-3">
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <div className="rounded-lg border p-3">
              <dt className="text-muted-foreground">إجمالي الحجز</dt>
              <dd className="text-lg font-bold tabular-nums">{formatMoney(b.due, b.currency)}</dd>
            </div>
            <div className="rounded-lg border p-3">
              <dt className="text-muted-foreground">دفع</dt>
              <dd className="text-lg font-bold tabular-nums">{formatMoney(b.paid, b.currency)}</dd>
            </div>
            <div
              className={cn(
                "rounded-lg border p-3",
                b.outstanding > 0 && "border-bad/40 bg-bad/10",
              )}
            >
              <dt className="text-muted-foreground">متبقي</dt>
              <dd className="text-lg font-bold tabular-nums">
                {formatMoney(b.outstanding, b.currency)}
              </dd>
            </div>
          </dl>
          <CustomerDue
            id={id}
            due={b.customer_due}
            outstanding={b.outstanding}
            debt={readPlan(b.payment_plan)?.debt_left ?? 0}
            extras={extrasOf([
              { reservation_id: b.reservation_id, plan: readPlan(b.payment_plan) },
            ])}
            currency={b.currency}
            canEdit
            onDone={refresh}
            start={b.check_in}
          />
          {plan ? (
            <PlanBlock
              id={id}
              plan={plan}
              stage={b.stage}
              outstanding={b.outstanding}
              canCollect
              hotelWord="الفندق"
              onDone={refresh}
            />
          ) : (
            b.outstanding > 0 && (
              <SupplierCollectPlan
                id={id}
                outstanding={b.outstanding}
                currency={b.currency}
                word="الفندق"
                onDone={refresh}
              />
            )
          )}
          {b.outstanding > 0 && b.stage !== "cancelled" && <FollowPay anchor={b} members={[b]} />}
        </fieldset>
      )}

      {tab === "add" && (
        <section className="min-w-0 py-3">
          <BookingFollowPage
            id={id}
            onBack={() => {
              setTab("rooms");
              refresh();
            }}
          />
        </section>
      )}

      {tab === "chat" && (
        <section className="py-3">
          <BookingThread reservationId={id} />
        </section>
      )}

      {editing && (
        <RoomEditPanel
          id={id}
          room={editing}
          checkIn={b.check_in}
          checkOut={b.check_out}
          currency={b.currency}
          customerId={b.customer.id}
          onAmend={() => {
            setEditing(null);
            setAmend(true);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {amend && (
        <HotelAmendById
          reservationId={id}
          requireReason
          onClose={() => {
            setAmend(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}
