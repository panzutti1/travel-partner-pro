// «التسكين الفعلي» (owner 2026-11-22): the page a manifest row opens. The booking at a glance (hotel, dates, what
// was paid and what is left), how many rooms checked in, then the rooms sheet where each room is marked.
// Payments, adding a service and the discussion sit in tabs next to the rooms.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BedDouble,
  Banknote,
  CheckCircle2,
  CirclePlus,
  MapPin,
  MessageSquare,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading } from "@/components/app/ui";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { BookingThread } from "@/features/chat/BookingThread";
import { coverUrl, detailQuery } from "@/features/hotel-bookings/api";
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import { NB_ICON, NB_TONE } from "@/features/new-booking/shared";
import { NB_TILES, NB_TILE_LABEL, tileKind } from "@/features/new-booking/model";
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
        "flex min-w-0 items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3",
        tone,
      )}
    >
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        <p className="text-lg font-bold tabular-nums leading-tight">{value}</p>
      </div>
      <Icon className="size-6 shrink-0 opacity-60" />
    </div>
  );
}

export function RoomingPage({ id }: { id: string }) {
  const d = useQuery(detailQuery(id));
  const rooms = useQuery(roomArrivalsQuery(id));
  const [tab, setTab] = useState<Tab>("rooms");
  const qc = useQueryClient();
  const [editing, setEditing] = useState<RoomArrival | null>(null);
  const [amend, setAmend] = useState(false);
  const [note, setNote] = useState("");
  const [closing, setClosing] = useState(false);
  if (d.error) return <ErrorBox error={d.error} />;
  if (!d.data) return <Loading label="جارٍ تحميل الحجز" />;
  const b = d.data;
  const list = rooms.data ?? [];
  const total = list.length;
  const checked = list.filter((r) => r.status === "in").length;
  const left = list.filter((r) => r.status === null).length;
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
      <Link to="/manifest" className={cn(buttonVariants({ variant: "outline" }), "w-fit")}>
        <ArrowRight className="size-4" /> رجوع لكشف الوصول
      </Link>

      <section className="vx-card flex flex-wrap items-center gap-5 rounded-2xl border bg-card p-4 shadow-sm">
        {cover && (
          <img
            src={cover}
            alt=""
            className="h-24 w-36 shrink-0 rounded-xl object-cover"
            loading="lazy"
          />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-display text-lg font-bold">{b.hotel.name}</h2>
          {b.hotel.address && (
            <p className="flex items-center gap-1 text-sm text-muted-foreground">
              <MapPin className="size-3.5" /> {b.hotel.address}
            </p>
          )}
          <p className="text-sm">
            <bdi>
              <CustomerLink id={b.customer.id} name={b.customer.name} />
            </bdi>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">الدخول</p>
            <p className="font-semibold tabular-nums">{dateAr(b.check_in)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">الخروج</p>
            <p className="font-semibold tabular-nums">{dateAr(b.check_out)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">الغرف</p>
            <p className="font-semibold tabular-nums">{total}</p>
          </div>
          <div className="text-end">
            <p className="font-display text-xl font-bold" dir="ltr">
              {b.ref}
            </p>
            <span className="rounded-full bg-ok/15 px-2 py-0.5 text-xs text-ok">
              {STAGE_LABEL[b.stage] ?? b.stage}
            </span>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <Stat label="إجمالي الغرف" value={total} icon={BedDouble} />
        <Stat label="غرف مُسكنة" value={checked} icon={CheckCircle2} tone="border-ok/40 bg-ok/10" />
        <Stat label="غرف متبقية" value={left} icon={BedDouble} />
        <Stat label="إجمالي الحجز" value={formatMoney(b.due, b.currency)} icon={Wallet} />
        <Stat label="إجمالي المدفوع" value={formatMoney(b.paid, b.currency)} icon={Banknote} />
        <Stat
          label="إجمالي المتبقي"
          value={formatMoney(b.outstanding, b.currency)}
          icon={Banknote}
          tone={b.outstanding > 0 ? "border-bad/40 bg-bad/10" : ""}
        />
      </section>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">أدوات سريعة:</span>
        {b.hotel.phone && (
          <a
            href={`tel:${b.hotel.phone}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            اتصل بالفندق
          </a>
        )}
        <Link
          to="/booking-stages"
          search={{ open: id }}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          صفحة الحجز والمستندات
        </Link>
        <Button variant="outline" size="sm" onClick={() => setAmend(true)}>
          تعديل الفندق
        </Button>
        <Button variant="outline" size="sm" onClick={() => setTab("chat")}>
          المتابعة
        </Button>
      </div>

      <nav
        className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
        aria-label="أقسام التسكين"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors",
              tab === t.key
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <t.icon className="size-4" /> {t.label}
          </button>
        ))}
      </nav>

      {tab === "rooms" && (
        <section className="vx-card rounded-2xl border bg-card p-4 shadow-sm">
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
          {canClose && (
            <div className="mt-4 space-y-2 rounded-xl border border-ok/40 bg-ok/10 p-3">
              <p className="text-sm font-semibold text-ok">
                كل الغرف اتسكنت — أكّد التسكين وقفل الحجز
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
        <section className="vx-card space-y-4 rounded-2xl border bg-card p-5 shadow-sm">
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
        <section className="vx-card space-y-3 rounded-2xl border bg-card p-5 shadow-sm">
          <p className="text-sm text-muted-foreground">اختار الخدمة اللي هتضيفها على الحجز:</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {NB_TILES.map((k) => {
              const Icon = NB_ICON[tileKind(k)];
              return (
                <Link
                  key={k}
                  to="/booking-stages"
                  search={{ open: id }}
                  className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border bg-muted/20 p-3 text-sm font-semibold transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:bg-primary/5"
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
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {tab === "chat" && (
        <section className="vx-card rounded-2xl border bg-card p-5 shadow-sm">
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
