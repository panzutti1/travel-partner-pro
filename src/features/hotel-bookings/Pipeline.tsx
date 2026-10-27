// Booking pipeline: انتظار التأكيد → تأكيد من الفندق → حجز مؤكد تحصيل / حجز مؤكد → تسكين → (مطلوب رد)
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BedDouble,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Hotel as HotelIcon,
  KeyRound,
  Landmark,
  Minus,
  Phone,
  Plus,
  Search,
  Send,
  Undo2,
  User,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, SelectField, TextField } from "@/components/app/ui";
import { FormError, useDebounced } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { MEAL_PLANS, dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { newKey, parseAmount, todayCairo } from "@/features/finance/model";
import {
  accountsQuery,
  boardQuery,
  cancelBooking,
  catalogQuery,
  checkIn,
  detailQuery,
  flagsQuery,
  hbKeys,
  hotelConfirm,
  methodsQuery,
  recordPayment,
  refundBooking,
  roomTypesOf,
  sendToHotel,
  setRooms,
  type BoardRow,
  type BookingDetail,
  type DetailPayment,
} from "./api";
import { HotelCover } from "./HotelCatalog";
import {
  EVENT_TEXT,
  SECTIONS,
  SECTION_ORDER,
  STAGE_LABEL,
  arrivalText,
  fitNames,
  namesComplete,
  paymentKind,
  roomsText,
  tabOf,
  type SectionKey,
} from "./model";

const mealLabel = (m: string) =>
  MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m;

export function useBoard(q: string, enabled = true) {
  return useQuery({ ...boardQuery(q), enabled });
}

export function sectionCounts(rows: BoardRow[] | undefined): Record<SectionKey, number> {
  const c = Object.fromEntries(SECTION_ORDER.map((k) => [k, 0])) as Record<SectionKey, number>;
  for (const r of rows ?? []) {
    const t = tabOf(r.section);
    // completed bookings only grow; no badge for them
    if (t !== "cancelled" && t !== "done") c[t] += 1;
  }
  return c;
}

export function PipelineList({
  tab,
  onOpen,
  search,
  onSearch,
}: {
  tab: SectionKey;
  onOpen: (id: string) => void;
  search: string;
  onSearch: (v: string) => void;
}) {
  const q = useDebounced(search, 300).trim();
  const board = useBoard(q);
  const flags = useQuery(flagsQuery);
  const rows = (board.data ?? []).filter((r) => tabOf(r.section) === tab);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-64 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="رقم الحجز، العميل، التليفون، الفندق أو اسم مستلم غرفة"
            className="h-10 pe-9"
          />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">{SECTIONS[tab].hint}</p>
      {board.error ? (
        <ErrorBox error={board.error} />
      ) : !board.data ? (
        <Loading label="جارٍ تحميل الحجوزات" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-12 text-center text-muted-foreground">
          لا توجد حجوزات في هذا القسم.
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((r) => (
            <li key={r.reservation_id}>
              <BoardCard
                row={r}
                flags={flags.data?.[r.reservation_id]}
                onOpen={() => onOpen(r.reservation_id)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MoneyLine({
  due,
  paid,
  outstanding,
  currency,
}: {
  due: number;
  paid: number;
  outstanding: number;
  currency: string;
}) {
  return (
    <div className="grid grid-cols-3 gap-2 text-center text-xs">
      <div className="rounded-md bg-muted/60 px-2 py-1.5">
        <p className="text-muted-foreground">الإجمالي</p>
        <p className="font-semibold tabular-nums">{formatMoney(due, currency)}</p>
      </div>
      <div className="rounded-md bg-good/10 px-2 py-1.5">
        <p className="text-muted-foreground">المدفوع</p>
        <p className="font-semibold tabular-nums text-good">{formatMoney(paid, currency)}</p>
      </div>
      <div
        className={cn(
          "rounded-md px-2 py-1.5",
          outstanding > 0 ? "bg-bad/10" : outstanding < 0 ? "bg-warn/15" : "bg-muted/60",
        )}
      >
        <p className="text-muted-foreground">{outstanding < 0 ? "زيادة للعميل" : "المتبقي"}</p>
        <p className={cn("font-semibold tabular-nums", outstanding > 0 && "text-bad")}>
          {formatMoney(Math.abs(outstanding), currency)}
        </p>
      </div>
    </div>
  );
}

function BoardCard({
  row: r,
  flags,
  onOpen,
}: {
  row: BoardRow;
  flags: { pending: number; rejected: number } | undefined;
  onOpen: () => void;
}) {
  const today = todayCairo();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full gap-3 rounded-xl border bg-card p-3 text-start shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <HotelCover
        path={r.cover_path}
        name={r.hotel_name}
        className="hidden h-auto w-24 shrink-0 rounded-lg sm:block"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold">
              <span dir="ltr" className="me-2 text-primary">
                {r.ref}
              </span>
              {r.customer_name}
            </p>
            <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <HotelIcon className="size-3" /> {r.hotel_name}
              </span>
              {r.customer_phone && (
                <span dir="ltr" className="inline-flex items-center gap-1">
                  <Phone className="size-3" /> {r.customer_phone}
                </span>
              )}
            </p>
          </div>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
            {arrivalText(today, r.check_in)}
          </span>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-3.5 text-muted-foreground" />
            {dateAr(r.check_in)} ← {dateAr(r.check_out)} · {r.nights} ليالٍ
          </span>
          <span className="inline-flex items-center gap-1">
            <BedDouble className="size-3.5 text-muted-foreground" />
            {roomsText(r.rooms as unknown as { name: string; qty: number }[])}
          </span>
        </p>
        <MoneyLine due={r.due} paid={r.paid} outstanding={r.outstanding} currency={r.currency} />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <User className="size-3" /> {r.created_by_name ?? "—"} · {dateTimeAr(r.created_at)}
          </span>
          {!r.names_complete && r.stage !== "cancelled" && (
            <span className="inline-flex items-center gap-1 text-[oklch(0.5_0.12_65)]">
              <AlertTriangle className="size-3" /> أسماء مستلمين ناقصة
            </span>
          )}
          {flags && flags.rejected > 0 && r.outstanding > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-bad">
              <XCircle className="size-3" /> تحويل مرفوض من الحسابات
            </span>
          )}
          {flags && flags.pending > 0 && (
            <span className="inline-flex items-center gap-1 text-[oklch(0.5_0.12_65)]">
              <Clock className="size-3" /> تحويل بانتظار تأكيد الحسابات
            </span>
          )}
          {r.section === "done" && (
            <span className="inline-flex items-center gap-1 text-good">
              <CheckCircle2 className="size-3" /> مكتمل
            </span>
          )}
          {r.hotel_confirmation_no && <span dir="ltr">#{r.hotel_confirmation_no}</span>}
        </div>
      </div>
    </button>
  );
}

// ------------------------------------------------------------------ booking dialog
const STEPS = [
  { key: "awaiting", label: "انتظار التأكيد" },
  { key: "hotel_confirmation", label: "تأكيد من الفندق" },
  { key: "confirmed", label: "حجز مؤكد" },
  { key: "checked_in", label: "تسكين" },
  { key: "done", label: "حجز مكتمل" },
] as const;

function Stepper({ stage, settled }: { stage: BookingDetail["stage"]; settled: boolean }) {
  // checked in with nothing due or to refund = completed (all steps done)
  const idx =
    stage === "checked_in" && settled ? STEPS.length : STEPS.findIndex((s) => s.key === stage);
  return (
    <ol className="flex items-center gap-1 text-xs sm:text-sm">
      {STEPS.map((s, i) => (
        <li key={s.key} className="flex flex-1 items-center gap-1">
          <span
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1",
              i < idx && "text-good",
              i === idx && "bg-primary text-primary-foreground",
              i > idx && "text-muted-foreground",
            )}
          >
            {i < idx ? <CheckCircle2 className="size-3.5" /> : <Circle className="size-3.5" />}
            {s.label}
          </span>
          {i < STEPS.length - 1 && (
            <span className={cn("h-px flex-1", i < idx ? "bg-good" : "bg-border")} />
          )}
        </li>
      ))}
    </ol>
  );
}

export function BookingDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const d = useQuery(detailQuery(id));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94vh] gap-0 overflow-y-auto p-0 sm:max-w-4xl">
        {d.error ? (
          <div className="p-6">
            <DialogTitle className="sr-only">الحجز</DialogTitle>
            <ErrorBox error={d.error} />
          </div>
        ) : !d.data ? (
          <div className="p-6">
            <DialogTitle className="sr-only">الحجز</DialogTitle>
            <Loading label="جارٍ تحميل الحجز" />
          </div>
        ) : (
          <BookingBody b={d.data} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Block({
  title,
  icon,
  actions,
  children,
}: {
  title: string;
  icon: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
        <h3 className="flex items-center gap-2 font-semibold">
          {icon}
          {title}
        </h3>
        {actions}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

function BookingBody({ b, onClose }: { b: BookingDetail; onClose: () => void }) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const canManage = allows("hotel_bookings.manage");
  const canPay = canManage || allows("receipts.create");
  const canRefund = allows("receipts.create");
  const editable = canManage && ["awaiting", "hotel_confirmation", "confirmed"].includes(b.stage);
  const refresh = () => void qc.invalidateQueries({ queryKey: hbKeys.all });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);

  return (
    <>
      <div className="relative">
        <HotelCover path={b.hotel.cover_path} name={b.hotel.name} className="h-28 w-full" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 to-black/10" />
        <div className="absolute inset-x-5 bottom-3 flex flex-wrap items-end justify-between gap-2 text-white">
          <div>
            <DialogTitle className="text-xl font-bold text-white">
              <span dir="ltr">{b.ref}</span> · {b.customer.name}
            </DialogTitle>
            <DialogDescription className="text-sm text-white/85">
              {b.hotel.name} · {dateAr(b.check_in)} ← {dateAr(b.check_out)} ({b.nights} ليالٍ) ·{" "}
              {mealLabel(b.meal_plan)}
            </DialogDescription>
          </div>
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs backdrop-blur">
            {STAGE_LABEL[b.stage] ?? b.stage}
          </span>
        </div>
      </div>

      <div className="space-y-4 p-5">
        {b.stage !== "cancelled" && <Stepper stage={b.stage} settled={b.outstanding === 0} />}
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <p className="flex items-center gap-2">
            <User className="size-4 text-muted-foreground" /> أنشأه:{" "}
            <b>{b.created_by_name ?? "—"}</b>
          </p>
          <p className="flex items-center gap-2">
            <Phone className="size-4 text-muted-foreground" /> العميل:{" "}
            <span dir="ltr">{b.customer.phone ?? "—"}</span>
          </p>
          <p className="flex items-center gap-2">
            <HotelIcon className="size-4 text-muted-foreground" /> الفندق:{" "}
            <a href={`tel:${b.hotel.phone}`} dir="ltr" className="text-primary hover:underline">
              {b.hotel.phone || "—"}
            </a>
          </p>
        </div>
        <MoneyLine due={b.due} paid={b.paid} outstanding={b.outstanding} currency={b.currency} />

        {b.stage === "awaiting" && <RoomsEditor b={b} editable={editable} onSaved={refresh} />}
        <StageActions
          b={b}
          canManage={canManage}
          onDone={refresh}
          onCancel={() => setCancelOpen(true)}
          onCheckIn={() => setCheckInOpen(true)}
        />
        {b.stage !== "awaiting" && <RoomsEditor b={b} editable={editable} onSaved={refresh} />}

        {b.rejected_transfers.length > 0 && (
          <div className="space-y-1 rounded-lg border-2 border-bad/40 bg-bad/5 p-3 text-sm">
            <p className="flex items-center gap-2 font-semibold text-bad">
              <XCircle className="size-4" /> تحويل لم يصل — رفضته الحسابات
            </p>
            {b.rejected_transfers.map((t) => (
              <p key={t.ref}>
                {formatMoney(t.amount, t.currency)} على {t.account} · رقم التحويل{" "}
                <span dir="ltr">{t.transfer_ref}</span> · السبب: <b>{t.reason}</b>
                <span className="text-xs text-muted-foreground">
                  {" "}
                  ({t.by ?? "الحسابات"} · {dateTimeAr(t.at)})
                </span>
              </p>
            ))}
            <p className="text-xs text-muted-foreground">
              تم إلغاء المبلغ من المدفوع؛ تواصل مع العميل وسجّل الدفع من جديد.
            </p>
          </div>
        )}

        <Block title="المدفوعات" icon={<Wallet className="size-4" />}>
          {b.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">لم تُسجل أي دفعة بعد.</p>
          ) : (
            <ul className="divide-y text-sm">
              {b.payments.map((p) => (
                <li
                  key={p.ref + p.created_at}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span>
                        <span dir="ltr">{p.ref}</span> · {formatMoney(p.amount, p.currency)}
                      </span>
                      <TransferBadge p={p} />
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {p.method} ← {p.account}
                      {p.transfer_ref && (
                        <>
                          {" "}
                          · رقم التحويل <span dir="ltr">{p.transfer_ref}</span>
                        </>
                      )}
                      {p.receiver && <> · المستلم {p.receiver}</>}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {dateAr(p.date)} · {p.by ?? "—"}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {b.refund && (
            <p className="mt-2 rounded-md bg-muted p-2 text-sm">
              تم رد {formatMoney(b.refund.amount, b.currency)} للعميل بالسند{" "}
              <span dir="ltr">{b.refund.ref}</span> من {b.refund.account} · {dateAr(b.refund.date)}
            </p>
          )}
          {canPay && b.outstanding > 0 && b.stage !== "cancelled" && b.stage !== "awaiting" && (
            <div className="mt-3 border-t pt-3">
              <PaymentForm b={b} onDone={refresh} />
            </div>
          )}
        </Block>

        {canRefund && b.stage === "checked_in" && b.outstanding < 0 && (
          <RefundForm b={b} onDone={refresh} />
        )}

        <details className="rounded-lg border">
          <summary className="cursor-pointer select-none px-4 py-2.5 font-semibold">
            <Clock className="me-2 inline size-4" />
            سجل الحجز ({b.events.length})
          </summary>
          <ol className="space-y-2 border-t p-4 text-sm">
            {b.events.map((e, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2">
                <span>
                  {EVENT_TEXT[e.event] ?? e.event}
                  {e.reason && <span className="text-muted-foreground"> — {e.reason}</span>}
                </span>
                <span className="text-xs text-muted-foreground">
                  {e.by ?? "النظام"} · {dateTimeAr(e.at)}
                </span>
              </li>
            ))}
          </ol>
        </details>
        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>
            إغلاق
          </Button>
        </div>
      </div>

      {cancelOpen && (
        <ActionDialog
          title="إلغاء الحجز"
          description="الإلغاء متاح قبل تسجيل أي دفعة."
          submitLabel="إلغاء الحجز"
          destructive
          needReason
          reasonLabel="سبب الإلغاء"
          onSubmit={async (reason) => {
            await cancelBooking(b.reservation_id, reason);
            toast.success("تم إلغاء الحجز");
            refresh();
          }}
          onClose={() => setCancelOpen(false)}
        />
      )}
      {checkInOpen && (
        <ActionDialog
          title="تأكيد التسكين"
          description={`تأكيد أن الغرف المتفق عليها (${roomsText(b.rooms)}) تم تسكينها في ${b.hotel.name}. بعد التأكيد لا يمكن تعديل الحجز.`}
          submitLabel="تأكيد التسكين"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          extra={
            b.outstanding > 0 ? (
              <p className="rounded-md bg-bad/10 p-2 text-sm text-bad">
                تنبيه: متبقي على العميل {formatMoney(b.outstanding, b.currency)} وسيظل في «حجز مؤكد
                تحصيل».
              </p>
            ) : undefined
          }
          onSubmit={async (note) => {
            await checkIn(b.reservation_id, note);
            toast.success("تم تأكيد التسكين");
            refresh();
          }}
          onClose={() => setCheckInOpen(false)}
        />
      )}
    </>
  );
}

function StageActions({
  b,
  canManage,
  onDone,
  onCancel,
  onCheckIn,
}: {
  b: BookingDetail;
  canManage: boolean;
  onDone: () => void;
  onCancel: () => void;
  onCheckIn: () => void;
}) {
  const [conf, setConf] = useState("");
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: () => sendToHotel(b.reservation_id),
    onSuccess: () => {
      toast.success("تم الإرسال — تأكيد من الفندق");
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإرسال"),
  });
  const confirm = useMutation({
    mutationFn: () => {
      if (!conf.trim()) throw new Error("أدخل رقم تأكيد الفندق");
      return hotelConfirm(b.reservation_id, conf.trim());
    },
    onSuccess: () => {
      toast.success("تم تأكيد الحجز من الفندق");
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التأكيد"),
  });
  if (!canManage && b.stage !== "awaiting") return null;

  if (b.stage === "awaiting") {
    return (
      <div className="rounded-lg border-2 border-primary/30 bg-primary/5 p-4">
        <p className="mb-1 font-semibold">انتظار التأكيد</p>
        <p className="mb-3 text-sm text-muted-foreground">
          للانتقال إلى «تأكيد من الفندق»: اكتب اسم مستلم كل غرفة، وسجّل دفعة مقدمًا أو المبلغ كاملًا
          مع مكان الدفع.
        </p>
        <ul className="mb-3 space-y-1 text-sm">
          <Check ok={b.names_complete}>أسماء مستلمي كل الغرف</Check>
          <Check ok={b.paid > 0}>دفعة مسجلة ({formatMoney(b.paid, b.currency)})</Check>
        </ul>
        {canManage && b.paid <= 0 && <PaymentForm b={b} onDone={onDone} sendAfter />}
        {canManage && b.paid > 0 && (
          <Button onClick={() => send.mutate()} disabled={send.isPending || !b.names_complete}>
            <Send className="size-4" />
            إرسال للفندق
          </Button>
        )}
        {canManage && b.paid <= 0 && (
          <Button variant="ghost" className="mt-2 text-bad" onClick={onCancel}>
            إلغاء الحجز
          </Button>
        )}
        <FormError message={error} />
      </div>
    );
  }
  if (b.stage === "hotel_confirmation") {
    return (
      <form
        className="rounded-lg border-2 border-primary/30 bg-primary/5 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          confirm.mutate();
        }}
      >
        <p className="mb-1 font-semibold">تأكيد من الفندق</p>
        <p className="mb-3 text-sm text-muted-foreground">
          اتصل بالفندق <span dir="ltr">{b.hotel.phone}</span> وأكد الحجز، ثم اكتب رقم التأكيد.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <TextField
            label="رقم تأكيد الفندق"
            dir="ltr"
            value={conf}
            onChange={(e) => setConf(e.target.value)}
            maxLength={80}
            required
          />
          <Button type="submit" disabled={confirm.isPending}>
            <CheckCircle2 className="size-4" />
            تم التأكيد من الفندق
          </Button>
        </div>
        <FormError message={error} />
      </form>
    );
  }
  if (b.stage === "confirmed") {
    const arrived = b.check_in <= b.today;
    return (
      <div
        className={cn(
          "rounded-lg border p-4",
          arrived && "border-2 border-primary/30 bg-primary/5",
        )}
      >
        <p className="font-semibold">
          {b.outstanding > 0 ? "حجز مؤكد — مطلوب تحصيل" : "حجز مؤكد"}
          {b.hotel_confirmation_no && (
            <span className="ms-2 text-sm font-normal text-muted-foreground">
              رقم تأكيد الفندق <span dir="ltr">{b.hotel_confirmation_no}</span>
            </span>
          )}
        </p>
        <p className="mb-3 text-sm text-muted-foreground">
          {arrived
            ? "اليوم يوم الوصول أو بعده: أكد أن نفس الغرف المتفق عليها تم تسكينها."
            : `${arrivalText(b.today, b.check_in)}. زر التسكين يظهر يوم الوصول.`}
        </p>
        {arrived && b.pending_transfers > 0 && (
          <p className="mb-2 flex items-center gap-2 rounded-md bg-warn/15 p-2 text-sm">
            <Clock className="size-4" />
            يوجد {b.pending_transfers === 1 ? "تحويل" : `${b.pending_transfers} تحويلات`} لم تؤكده
            الحسابات بعد؛ التسكين بعد التأكيد.
          </p>
        )}
        {arrived && (
          <Button onClick={onCheckIn} disabled={b.pending_transfers > 0}>
            <KeyRound className="size-4" />
            تأكيد التسكين
          </Button>
        )}
      </div>
    );
  }
  if (b.stage === "checked_in") {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-good/40 bg-good/5 p-3 text-sm">
        <CheckCircle2 className="size-4 text-good" />
        تم التسكين {b.checked_in_at ? `في ${dateTimeAr(b.checked_in_at)}` : ""} — لا يمكن تعديل
        الحجز.
        {b.outstanding < 0 && " مطلوب رد الزيادة للعميل من الحسابات."}
        {b.outstanding > 0 && " متبقي تحصيل من العميل."}
        {b.outstanding === 0 && " الحساب مسدد بالكامل — حجز مكتمل."}
      </p>
    );
  }
  return <p className="rounded-lg border p-3 text-sm text-muted-foreground">الحجز ملغى.</p>;
}

function TransferBadge({ p }: { p: DetailPayment }) {
  if (p.check === "confirmed")
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-good/10 px-2 py-0.5 text-xs font-normal text-good"
        title={`${p.checked_by ?? ""} ${p.checked_at ? dateTimeAr(p.checked_at) : ""}`}
      >
        <CheckCircle2 className="size-3" /> تم تأكيد التحويل
      </span>
    );
  if (p.check === "pending")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-2 py-0.5 text-xs font-normal">
        <Clock className="size-3" /> بانتظار تأكيد الحسابات
      </span>
    );
  return null;
}

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className={cn("flex items-center gap-2", ok ? "text-good" : "text-muted-foreground")}>
      {ok ? <CheckCircle2 className="size-4" /> : <Circle className="size-4" />}
      {children}
    </li>
  );
}

// ------------------------------------------------------------------ rooms & receiver names
type EditLine = {
  room_type_id: string;
  code: string;
  name: string;
  qty: number;
  names: string[];
  unit: number | null;
};

function RoomsEditor({
  b,
  editable,
  onSaved,
}: {
  b: BookingDetail;
  editable: boolean;
  onSaved: () => void;
}) {
  const catalog = useQuery({ ...catalogQuery, enabled: editable });
  const initial = useMemo<EditLine[]>(
    () =>
      b.rooms.map((r) => ({
        room_type_id: r.room_type_id,
        code: r.code,
        name: r.name,
        qty: r.qty,
        names: fitNames(r.guest_names, r.qty),
        unit: r.unit_total,
      })),
    [b.rooms],
  );
  const [lines, setLines] = useState<EditLine[]>(initial);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  useEffect(() => setLines(initial), [initial]);

  const hotelTypes = roomTypesOf(
    catalog.data?.find((h) => h.id === b.hotel.id) ?? ({ room_types: [] } as never),
  );
  const addable = hotelTypes.filter((t) => !lines.some((l) => l.room_type_id === t.id));
  const qtyChanged = lines.some(
    (l) => l.qty !== (initial.find((i) => i.room_type_id === l.room_type_id)?.qty ?? 0),
  );
  const dirty =
    qtyChanged ||
    lines.some(
      (l) =>
        l.names.join("|") !==
        (initial.find((i) => i.room_type_id === l.room_type_id)?.names.join("|") ?? ""),
    );
  const preview = lines.reduce((s, l) => s + (l.unit ?? 0) * l.qty, 0);
  const unknownPrice = lines.some((l) => l.unit === null && l.qty > 0);

  const save = useMutation({
    mutationFn: () => {
      if (!lines.some((l) => l.qty > 0)) throw new Error("الحجز يحتاج غرفة واحدة على الأقل");
      if (qtyChanged && b.stage !== "awaiting" && !reason.trim())
        throw new Error("اكتب سبب تعديل الغرف");
      return setRooms(
        b.reservation_id,
        lines.map((l) => ({
          room_type_id: l.room_type_id,
          qty: l.qty,
          guest_names: fitNames(l.names, l.qty).map((x) => x.trim()),
        })),
        reason.trim(),
      );
    },
    onSuccess: () => {
      toast.success(qtyChanged ? "تم تعديل الغرف" : "تم حفظ الأسماء");
      setReason("");
      onSaved();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  const update = (i: number, patch: Partial<EditLine>) =>
    setLines((s) =>
      s.map((l, j) =>
        j === i
          ? { ...l, ...patch, names: fitNames(patch.names ?? l.names, patch.qty ?? l.qty) }
          : l,
      ),
    );

  return (
    <Block
      title="الغرف ومستلموها"
      icon={<BedDouble className="size-4" />}
      actions={
        !namesComplete(lines.map((l) => ({ qty: l.qty, guest_names: l.names }))) &&
        b.stage !== "cancelled" ? (
          <span className="inline-flex items-center gap-1 text-xs text-[oklch(0.5_0.12_65)]">
            <AlertTriangle className="size-3.5" /> اسم المستلم إجباري لكل غرفة
          </span>
        ) : undefined
      }
    >
      <ul className="space-y-3">
        {lines.map((l, i) => (
          <li key={l.room_type_id} className="rounded-md border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {l.name}{" "}
                <span dir="ltr" className="text-xs text-muted-foreground">
                  {l.code}
                </span>
                <span className="ms-2 text-xs text-muted-foreground">
                  {l.unit !== null
                    ? `${formatMoney(l.unit, b.currency)} للغرفة عن المدة`
                    : "يُسعّر بسعر اليوم عند الحفظ"}
                </span>
              </p>
              {editable ? (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-8"
                    disabled={l.qty === 0}
                    onClick={() => update(i, { qty: l.qty - 1 })}
                    aria-label="أقل"
                  >
                    <Minus className="size-4" />
                  </Button>
                  <span className="w-8 text-center font-semibold tabular-nums">{l.qty}</span>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-8"
                    onClick={() => update(i, { qty: l.qty + 1 })}
                    aria-label="أكثر"
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
              ) : (
                <span className="font-semibold tabular-nums">× {l.qty}</span>
              )}
            </div>
            {l.qty > 0 && (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {l.names.map((v, k) =>
                  editable ? (
                    <Input
                      key={k}
                      value={v}
                      maxLength={120}
                      placeholder={`اسم مستلم الغرفة ${k + 1}`}
                      className={cn("h-8 text-sm", !v.trim() && "border-[oklch(0.75_0.12_65)]")}
                      onChange={(e) =>
                        update(i, { names: l.names.map((x, z) => (z === k ? e.target.value : x)) })
                      }
                    />
                  ) : (
                    <p key={k} className="rounded bg-muted/50 px-2 py-1 text-sm">
                      {k + 1}. {v || "—"}
                    </p>
                  ),
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {editable && addable.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">إضافة نوع غرفة:</span>
          {addable.map((t) => (
            <Button
              key={t.id}
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setLines((s) => [
                  ...s,
                  {
                    room_type_id: t.id,
                    code: t.code,
                    name: t.name,
                    qty: 1,
                    names: [""],
                    unit: null,
                  },
                ])
              }
            >
              <Plus className="size-3.5" /> {t.name}
            </Button>
          ))}
        </div>
      )}
      {editable && dirty && (
        <form
          className="mt-4 space-y-3 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          {qtyChanged && (
            <p className="rounded-md bg-muted p-2 text-sm">
              الإجمالي بعد التعديل:{" "}
              <b className="tabular-nums">{formatMoney(preview, b.currency)}</b>
              {unknownPrice && " + سعر الغرف الجديدة"} (الحالي {formatMoney(b.due, b.currency)}).
              {preview > b.due && b.stage !== "awaiting" && " الزيادة تنتقل إلى «حجز مؤكد تحصيل»."}
              {preview < b.paid && " العميل دفع أكثر؛ الزيادة تُرد له من الحسابات بعد التسكين."}
            </p>
          )}
          {qtyChanged && b.stage !== "awaiting" && (
            <TextField
              label="سبب تعديل الغرف"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              required
            />
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>
              {qtyChanged ? "حفظ تعديل الغرف" : "حفظ الأسماء"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setLines(initial)}>
              تراجع
            </Button>
          </div>
          <FormError message={error} />
        </form>
      )}
    </Block>
  );
}

// ------------------------------------------------------------------ payment (booking team / finance)
function useAccountsFor(currency: string) {
  const accounts = useQuery(accountsQuery);
  const methods = useQuery(methodsQuery);
  return {
    accounts: (accounts.data ?? []).filter((a) => a.currency === currency),
    methods: methods.data ?? [],
    error: accounts.error ?? methods.error,
    loading: !accounts.data || !methods.data,
  };
}

function PaymentForm({
  b,
  onDone,
  sendAfter,
}: {
  b: BookingDetail;
  onDone: () => void;
  sendAfter?: boolean;
}) {
  const { accounts, methods, error: loadError, loading } = useAccountsFor(b.currency);
  const [key, setKey] = useState(newKey);
  const [amount, setAmount] = useState(String(b.outstanding > 0 ? b.outstanding : ""));
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [ref, setRef] = useState("");
  const [receiver, setReceiver] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [error, setError] = useState("");
  const acc = accounts.find((a) => a.id === account);
  const kind = paymentKind(acc?.kind);
  const transferMethods = methods.filter((m) => m.kind !== "cash" && m.kind !== "hotel_direct");
  const cash = methods.find((m) => m.kind === "cash");

  const pay = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (v > b.outstanding)
        throw new Error(`المبلغ أكبر من المتبقي (${formatMoney(b.outstanding, b.currency)})`);
      if (!acc) throw new Error("اختر الحساب أو الخزينة");
      if (sendAfter && !b.names_complete)
        throw new Error("اكتب اسم مستلم كل غرفة واحفظ الأسماء أولًا");
      const m = kind === "cash" ? cash?.id : method;
      if (!m) throw new Error("اختر طريقة التحويل");
      if (kind === "transfer" && !ref.trim()) throw new Error("اكتب رقم التحويل");
      if (kind === "cash" && !receiver.trim()) throw new Error("اكتب اسم مستلم المبلغ في الخزينة");
      await recordPayment({
        key,
        id: b.reservation_id,
        amount: v,
        account: acc.id,
        method: m,
        transferRef: kind === "transfer" ? ref.trim() : "",
        receiver: kind === "cash" ? receiver.trim() : "",
        date,
        notes: "",
      });
      if (sendAfter) await sendToHotel(b.reservation_id);
    },
    onSuccess: () => {
      toast.success(
        sendAfter ? "تم تسجيل الدفع وإرسال الحجز — تأكيد من الفندق" : "تم تسجيل الدفعة",
      );
      setKey(newKey());
      onDone();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "تعذر تسجيل الدفع");
      onDone();
    },
  });

  if (loadError) return <ErrorBox error={loadError} />;
  if (loading) return <Loading label="جارٍ تحميل الحسابات" />;
  const quick = [
    { label: "المبلغ كامل", v: b.outstanding },
    { label: "مقدم 50%", v: Math.round((b.outstanding / 2) * 100) / 100 },
    { label: "مقدم 25%", v: Math.round((b.outstanding / 4) * 100) / 100 },
  ];
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        pay.mutate();
      }}
    >
      <p className="flex items-center gap-2 font-medium">
        <Landmark className="size-4" /> {sendAfter ? "تسجيل الدفع (مقدم أو كامل)" : "تسجيل دفعة"}
      </p>
      {accounts.length === 0 ? (
        <p className="rounded-md bg-bad/10 p-2 text-sm text-bad">
          لا يوجد حساب أو خزينة بعملة {b.currency}؛ تواصل مع المالية.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {quick.map((q) => (
              <Button
                key={q.label}
                type="button"
                size="sm"
                variant={Number(amount) === q.v ? "default" : "outline"}
                onClick={() => setAmount(String(q.v))}
              >
                {q.label}
              </Button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField
              label={`المبلغ (${b.currency})`}
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
            <SelectField
              label="الدفع تم على"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              required
            >
              <option value="">اختر حساب الشركة أو الخزينة</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.kind === "cashbox" ? "خزينة" : a.kind === "wallet" ? "محفظة" : "حساب"}:{" "}
                  {a.name}
                  {a.bank_name ? ` — ${a.bank_name}` : ""} {a.account_number}
                </option>
              ))}
            </SelectField>
            <TextField
              label="تاريخ الدفع"
              type="date"
              dir="ltr"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
            {acc && kind === "transfer" && (
              <>
                <SelectField
                  label="طريقة التحويل"
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  required
                >
                  <option value="">اختر</option>
                  {transferMethods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name_ar}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label="رقم التحويل"
                  dir="ltr"
                  value={ref}
                  onChange={(e) => setRef(e.target.value)}
                  maxLength={120}
                  required
                />
              </>
            )}
            {acc && kind === "cash" && (
              <TextField
                label="اسم مستلم المبلغ"
                value={receiver}
                onChange={(e) => setReceiver(e.target.value)}
                maxLength={200}
                required
              />
            )}
          </div>
          <Button type="submit" disabled={pay.isPending}>
            {sendAfter ? <Send className="size-4" /> : <Wallet className="size-4" />}
            {sendAfter ? "تسجيل الدفع والإرسال للفندق" : "تسجيل الدفعة"}
          </Button>
        </>
      )}
      <FormError message={error} />
    </form>
  );
}

function RefundForm({ b, onDone }: { b: BookingDetail; onDone: () => void }) {
  const { accounts, methods, error: loadError, loading } = useAccountsFor(b.currency);
  const [key, setKey] = useState(newKey);
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [ref, setRef] = useState("");
  const [to, setTo] = useState(b.customer.name);
  const [date, setDate] = useState(todayCairo());
  const [error, setError] = useState("");
  const acc = accounts.find((a) => a.id === account);
  const kind = paymentKind(acc?.kind);
  const excess = -b.outstanding;
  const refund = useMutation({
    mutationFn: () => {
      if (!acc) throw new Error("اختر الحساب أو الخزينة");
      const m = kind === "cash" ? methods.find((x) => x.kind === "cash")?.id : method;
      if (!m) throw new Error("اختر طريقة التحويل");
      if (kind === "transfer" && !ref.trim()) throw new Error("اكتب رقم التحويل");
      return refundBooking({
        key,
        id: b.reservation_id,
        account: acc.id,
        method: m,
        transferRef: ref.trim(),
        counterparty: to.trim(),
        date,
        notes: "",
      });
    },
    onSuccess: () => {
      toast.success("تم رد المبلغ للعميل — حجز مكتمل");
      setKey(newKey());
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الرد"),
  });
  if (loadError) return <ErrorBox error={loadError} />;
  if (loading) return <Loading label="جارٍ التحميل" />;
  return (
    <Block
      title={`مطلوب رد ${formatMoney(excess, b.currency)} للعميل`}
      icon={<Undo2 className="size-4" />}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          refund.mutate();
        }}
      >
        <p className="text-sm text-muted-foreground">
          تم تقليل الغرف بعد الدفع. سجّل تحويل الزيادة للعميل؛ بعد التسجيل يُغلق الحجز وينتقل إلى
          «حجز مكتمل».
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label="الرد من"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            required
          >
            <option value="">اختر الحساب أو الخزينة</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.kind === "cashbox" ? "خزينة" : "حساب"}: {a.name}
              </option>
            ))}
          </SelectField>
          {acc && kind === "transfer" && (
            <>
              <SelectField
                label="طريقة التحويل"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                required
              >
                <option value="">اختر</option>
                {methods
                  .filter((m) => m.kind !== "cash" && m.kind !== "hotel_direct")
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name_ar}
                    </option>
                  ))}
              </SelectField>
              <TextField
                label="رقم التحويل"
                dir="ltr"
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                required
              />
            </>
          )}
          <TextField
            label="المستلم"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            maxLength={200}
          />
          <TextField
            label="التاريخ"
            type="date"
            dir="ltr"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={refund.isPending}>
          <Undo2 className="size-4" /> تسجيل رد {formatMoney(excess, b.currency)}
        </Button>
        <FormError message={error} />
      </form>
    </Block>
  );
}
