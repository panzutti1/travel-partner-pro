// «التسكين الفعلي» (owner 2026-11-22): the page a manifest row opens. The booking at a glance (hotel, dates, what
// was paid and what is left), how many rooms checked in, then the rooms sheet where each room is marked.
// Payments, adding a service and the discussion sit in tabs next to the rooms.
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
import { CustomerDue } from "@/features/hotel-bookings/CustomerDue";
import { PlanBlock } from "@/features/payments/PlanBlock";
import { SupplierCollectPlan } from "@/features/payments/SupplierCollect";
import { readPlan } from "@/features/payments/api";
import { checkIn as checkInApi, hbKeys } from "@/features/hotel-bookings/api";
import { manifestKeys, roomArrivalsQuery, type RoomArrival } from "./api";
import { RoomEditPanel } from "./RoomEditPanel";
import { RoomArrivalsBody } from "./RoomArrivals";

type Tab = "rooms" | "money" | "add" | "chat";
const TABS: { key: Tab; label: string; icon: typeof BedDouble }[] = [
  { key: "rooms", label: "توزيع الغرف", icon: BedDouble },
  { key: "money", label: "الدفع والمالية", icon: Banknote },
  { key: "add", label: "إضافة خدمة", icon: CirclePlus },
  { key: "chat", label: "المتابعة", icon: MessageSquare },
];

function Stat({
  label,
  value,
  icon: Icon,
  tone = "",
}: {
  label: string;
  value: string | number;
  icon: typeof BedDouble;
  tone?: string;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg bg-muted/40 px-3 py-3",
        tone,
      )}
    >
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="break-words text-lg font-bold tabular-nums leading-tight">{value}</p>
      </div>
      <Icon className="hidden size-5 shrink-0 opacity-60 sm:block" />
    </div>
  );
}

export function RoomingPage({ id }: { id: string }) {
  const d = useQuery(detailQuery(id));
  const rooms = useQuery({ ...roomArrivalsQuery(id), enabled: d.data?.kind === "hotel" });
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
  const outsideRooms = (b.ext_rooms ?? []).reduce((n, r) => n + r.qty, 0);
  const list = rooms.data ?? [];
  const total = contracted
    ? list.length
    : svc?.kind === "hotel"
      ? outsideRooms
      : (svc?.persons ?? 0);
  const done = b.stage === "checked_in";
  const checked = contracted ? list.filter((r) => r.status === "in").length : done ? total : 0;
  const left = contracted ? list.filter((r) => r.status === null).length : done ? 0 : total;
  const unit = contracted || svc?.kind === "hotel" ? "الغرف" : "الأفراد";
  const cover = coverUrl(b.hotel.cover_path);
  const plan = readPlan(b.payment_plan);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: hbKeys.all });
    void qc.invalidateQueries({ queryKey: manifestKeys.all });
  };
  const canClose =
    total > 0 && checked === total && b.stage !== "checked_in" && b.stage !== "cancelled";
  async function closeCheckIn() {
    if (note.trim().length < 3) {
      toast.error("اكتب ملاحظة التسكين");
      return;
    }
    setClosing(true);
    try {
      await checkInApi(id, note.trim(), null);
      toast.success("اتأكد التسكين");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تأكيد التسكين");
    } finally {
      setClosing(false);
    }
  }

  return (
    <div className="space-y-4">
      <section aria-label="ملخص الحجز" className="overflow-hidden rounded-lg border bg-card/70">
        <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] md:items-center xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
          <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
            {cover && (
              <img
                src={cover}
                alt={b.hotel.name}
                className="h-24 w-28 rounded-lg object-cover sm:w-40"
                loading="lazy"
              />
            )}
            <div className="min-w-0 space-y-2">
              <h2 className="break-words font-display text-lg font-bold">
                {contracted ? b.hotel.name : (svc?.title ?? b.hotel.name)}
              </h2>
              {contracted && b.hotel.address && (
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="mt-0.5 size-3.5 shrink-0" />
                  {b.hotel.address}
                </p>
              )}
              {!contracted && svc && (
                <p className="text-sm text-muted-foreground">{svc.supplier.name}</p>
              )}
              <p className="text-sm">
                <CustomerLink id={b.customer.id} name={b.customer.name} />
              </p>
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div className="min-w-0">
              <dt className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
                <CalendarDays className="size-3.5" />
                الدخول
              </dt>
              <dd className="font-medium tabular-nums">{dateAr(b.check_in)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
                <CalendarDays className="size-3.5" />
                الخروج
              </dt>
              <dd className="font-medium tabular-nums">{dateAr(b.check_out)}</dd>
            </div>
            <div>
              <dt className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
                <Moon className="size-3.5" />
                الليالي
              </dt>
              <dd className="font-medium tabular-nums">{b.nights}</dd>
            </div>
          </dl>
          <div className="flex items-center justify-between gap-3 md:col-span-2 xl:col-span-1 xl:block xl:space-y-2 xl:border-s xl:ps-5">
            <p className="font-display text-xl font-bold text-primary" dir="ltr">
              {b.ref}
            </p>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs",
                b.stage === "cancelled" ? "bg-bad/10 text-bad" : "bg-primary/10 text-primary",
              )}
            >
              <CheckCircle2 className="size-3.5" />
              {STAGE_LABEL[b.stage] ?? b.stage}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 border-t p-3 xl:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.6fr)]">
          <Stat label={`إجمالي ${unit}`} value={total} icon={BedDouble} />
          <Stat
            label={contracted ? "غرف مُسكنة" : "تم التنفيذ"}
            value={checked}
            icon={CheckCircle2}
            tone="bg-good/10 text-good"
          />
          <Stat label="المتبقي للتنفيذ" value={left} icon={BedDouble} />
          <div className="col-span-3 space-y-2 px-3 py-2 xl:col-span-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">تقدّم التسكين</span>
              <span className="tabular-nums text-muted-foreground">
                <bdi>
                  {checked} / {total}
                </bdi>{" "}
                · {total ? Math.round((checked / total) * 100) : 0}%
              </span>
            </div>
            <progress
              aria-label="تقدّم التسكين"
              value={checked}
              max={total || 1}
              className="h-2 w-full overflow-hidden rounded-full bg-muted [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary"
            />
          </div>
        </div>
      </section>

      <section aria-label="ملخص المدفوعات" className="grid gap-3 border-b pb-4 sm:grid-cols-3">
        <Stat label="إجمالي الحجز" value={formatMoney(b.due, b.currency)} icon={Wallet} />
        <Stat label="إجمالي المدفوع" value={formatMoney(b.paid, b.currency)} icon={Banknote} />
        <Stat
          label="إجمالي المتبقي"
          value={formatMoney(b.outstanding, b.currency)}
          icon={Banknote}
          tone={b.outstanding > 0 ? "bg-bad/10 text-bad" : "bg-good/10 text-good"}
        />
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
        <Button variant="outline" size="sm" onClick={() => setAmend(true)}>
          <Pencil className="size-4" />
          تعديل الفندق
        </Button>
        <Button variant="outline" size="sm" onClick={() => setTab("chat")}>
          <MessageSquare className="size-4" />
          المتابعة
        </Button>
      </div>

      <nav className="grid grid-cols-2 gap-1 border-b sm:grid-cols-4" aria-label="أقسام التسكين">
        {TABS.map((t) => (
          <Button
            key={t.key}
            type="button"
            variant="ghost"
            onClick={() => setTab(t.key)}
            aria-pressed={tab === t.key}
            className={cn(
              "h-11 rounded-b-none border-b-2 text-xs sm:text-sm",
              tab === t.key
                ? "border-primary bg-primary/10 text-primary"
                : "border-transparent text-muted-foreground",
            )}
          >
            <t.icon className="size-4 shrink-0" />
            {t.label}
          </Button>
        ))}
      </nav>

      {tab === "rooms" && (
        <section className="min-w-0 space-y-4">
          {contracted ? (
            <>
              <div className="mb-3 flex justify-end">
                <Button variant="outline" size="sm" onClick={() => setAmend(true)}>
                  <CirclePlus className="size-4" /> إضافة غرفة
                </Button>
              </div>
              <RoomArrivalsBody
                id={id}
                currency={b.currency}
                onClose={() => undefined}
                onEdit={setEditing}
              />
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
                {contracted
                  ? "كل الغرف اتسكنت — أكّد التسكين وقفل الحجز"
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
        <section className="space-y-4 py-3">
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
        </section>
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
