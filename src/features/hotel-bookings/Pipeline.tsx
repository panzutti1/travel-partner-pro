// Booking pipeline: انتظار التأكيد → تأكيد من الفندق → حجز مؤكد تحصيل / حجز مؤكد → تسكين → (مطلوب رد)
import { useEditSlot, useSharedReason } from "@/features/new-booking/edit-registry";
import { AddonsBox } from "@/features/new-booking/AddonsBox";
import { addonsFromDetail } from "@/features/new-booking/amend";
import {
  addonsPayload,
  addonsProblem,
  addonsTotals,
  type Addons,
} from "@/features/new-booking/model";
import {
  applyCustWht,
  bookingCustWhtQuery,
  CUST_RATES,
  custTax,
  customerWhtDetailQuery,
  type CustRate,
} from "@/features/wht/customer";
import { refundOutcomeText } from "@/features/new-booking/refund-text";
import {
  RefundPanel,
  emptyRefund,
  refundPayload,
  refundProblem,
  type RefundInput,
} from "@/features/new-booking/RefundPanel";
import { serviceEnd, stillEditable, stillRunning } from "./running";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BadgeCheck,
  BedDouble,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Hotel as HotelIcon,
  KeyRound,
  Landmark,
  MessagesSquare,
  Minus,
  Phone,
  Plus,
  Send,
  Undo2,
  User,
  Users,
  Wallet,
  FileText,
  XCircle,
  Download,
  ListFilter,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getLang } from "@/lib/i18n";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { StepNav } from "@/components/app/StepNav";
import { NB_ICON, NB_TONE } from "@/features/new-booking/shared";
import { restWayLabel } from "@/features/new-booking/payment";
import { shortDay } from "@/features/new-booking/facts";
import { FormError, useDebounced } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { MEAL_PLANS, dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { newKey, parseAmount, todayCairo } from "@/features/finance/model";
import { parseFee } from "@/features/cancellations/model";
import {
  coverUrl,
  accountsQuery,
  boardQuery,
  cancelSettle,
  setConfirmation,
  catalogQuery,
  checkIn,
  creditApprove,
  detailQuery,
  hbKeys,
  hotelConfirm,
  methodsQuery,
  recordPayment,
  refundBooking,
  roomTypesOf,
  sendToHotel,
  setRooms,
  updateServiceBooking,
  type BoardRow,
  type BookingDetail,
  type BookingKind,
  type DetailPayment,
} from "./api";
import { HotelCover } from "./HotelCatalog";
import { OwnerAssign } from "./OwnerAssign";
import { BookingPeople } from "@/features/new-booking/SalesPeople";
import { BookingThread } from "@/features/chat/BookingThread";
import { PLACES, placeOf } from "@/features/home/model";
import { bookedDetails } from "./booked";
import { RoomingListPanel } from "./RoomingList";
import { roomingView } from "./rooming";
import { HotelAmendInline } from "@/features/new-booking/HotelAmend";
import { ChildrenPicker, readyAges, type KidAges } from "./ChildrenPicker";
import { roomTypesQuery } from "@/features/master-data/api";
import { DocumentDialog, type DocRequest } from "@/features/documents/DocumentDialog";
import { GroupDocDialog } from "@/features/documents/GroupDocDialog";
import { DocumentsBar, ReceiptButton } from "@/features/documents/DocumentsBar";
import {
  EVENT_TEXT,
  eventNote,
  SECTION_ORDER,
  SERVICE_FIELDS,
  SERVICE_KINDS,
  STAGE_LABEL,
  arrivalText,
  fitNames,
  kindWords,
  namesComplete,
  paymentKind,
  roomsText,
  sectionHint,
  serviceSummary,
  splitDetails,
  tabOf,
  PROCESS,
  type SectionKey,
  type ServiceKindKey,
} from "./model";
import { BalanceUse, PlanBlock } from "@/features/payments/PlanBlock";
import { extrasOf } from "@/features/new-booking/planned-rows";
import { CustomerDue } from "./CustomerDue";
import { BookingSheet, SheetFilterBar, downloadCsv } from "./BookingSheet";
import {
  emptyFilters,
  filterRows,
  groupBoard,
  groupCounts,
  activeFilters,
  inView,
  prioritizeRows,
  PRIORITY_LABELS,
  type BookingPriority,
  typeLabel,
  type BookingView,
  type SheetFilters,
} from "./sheet";
import { DocsBlock } from "@/features/booking-docs/DocsBlock";
import { SupplierPackDialog } from "@/features/booking-docs/SupplierPackDialog";
import { readDocs } from "@/features/booking-docs/api";
import { readPlan } from "@/features/payments/api";
import { SupplierCollectStrip, ourShare } from "@/features/payments/SupplierCollectStrip";
import { checkInGate, poolCoverage } from "./rooming-gate";
import { CoverageRooms, coverageQuery, coverageSummary } from "./coverage";
import { quoteQuery } from "@/features/fx/api";
import { CrossAmount } from "@/features/fx/CrossAmount";
import { toAccount, toBooking } from "@/features/fx/model";

const mealLabel = (m: string) =>
  MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m;

export function useBoard(kind: BookingKind | "all", q: string, enabled = true) {
  return useQuery({ ...boardQuery(kind, q), enabled });
}

const kindLabel = (k: string | null | undefined) =>
  k && k in SERVICE_KINDS ? SERVICE_KINDS[k as ServiceKindKey] : "خدمة";

/** Bookings per stage for the tab badges (services booked together count once). */
export function sectionCounts(rows: BoardRow[] | undefined): Record<SectionKey, number> {
  return groupCounts(groupBoard(rows ?? []));
}

export function PipelineList({
  kind = "hotel",
  tab,
  onOpen,
  search = "",
  selected,
  priority = "all",
  onPriority,
}: {
  kind?: BookingKind | "all";
  /** one stage, or «open» = every booking not finished yet (stage shown as a column) */
  tab: BookingView;
  onOpen: (id: string) => void;
  search?: string;
  onSearch?: (v: string) => void;
  selected?: string | undefined;
  priority?: BookingPriority;
  onPriority?: ((value: BookingPriority) => void) | undefined;
}) {
  const q = useDebounced(search, 300).trim();
  const board = useBoard(kind, q);
  // the whole board, so a booking keeps all its services when the search finds only one of them
  const full = useBoard(kind, "");
  const [filters, setFilters] = useState<SheetFilters>(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const all = full.data ?? [];
  const hits = new Set((board.data ?? []).map((r) => r.reservation_id));
  const groups = groupBoard(all).filter((g) => g.members.some((m) => hits.has(m.reservation_id)));
  const inTab = groups.filter((g) => inView(g, tab));
  const today = todayCairo();
  const rows = prioritizeRows(filterRows(inTab, filters), priority, today);
  return (
    <div className="space-y-3">
      {tab !== "open" && (
        <p className="text-sm text-muted-foreground">
          {kind === "all" ? PROCESS[tab].hint : sectionHint(tab, kind)}
        </p>
      )}
      {board.error ? (
        <ErrorBox error={board.error} />
      ) : !board.data || !full.data ? (
        <Loading label="جارٍ تحميل الحجوزات" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-12 text-center text-muted-foreground">
          {inTab.length > 0
            ? "مفيش حجوزات بالفلاتر دي — غيّرها أو امسحها."
            : "لا توجد حجوزات في هذا القسم."}
        </p>
      ) : (
        <BookingSheet
          rows={rows}
          onOpen={onOpen}
          showStage={tab === "open"}
          selected={selected}
          priority={priority}
          controls={
            <>
              {onPriority && (
                <div className="flex flex-wrap items-center gap-1" aria-label="عرض سريع">
                  {(Object.keys(PRIORITY_LABELS) as BookingPriority[]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={priority === value}
                      onClick={() => onPriority(value)}
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors",
                        priority === value
                          ? "border-primary bg-primary-solid text-primary-foreground"
                          : "border-border bg-background hover:border-primary/50 hover:bg-primary/10",
                      )}
                    >
                      {PRIORITY_LABELS[value]}
                    </button>
                  ))}
                </div>
              )}
              <Button
                type="button"
                size="sm"
                variant={filtersOpen || activeFilters(filters) > 0 ? "secondary" : "outline"}
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((v) => !v)}
              >
                <ListFilter className="size-4" /> تصفية
                {activeFilters(filters) > 0 ? ` (${activeFilters(filters)})` : ""}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={rows.length === 0}
                onClick={() => downloadCsv(rows, `bookings-${tab}-${todayCairo()}.csv`)}
              >
                <Download className="size-4" /> Excel
              </Button>
            </>
          }
          panel={
            filtersOpen ? (
              <div className="border-b border-border/60 p-3">
                <SheetFilterBar
                  all={all}
                  f={filters}
                  onF={setFilters}
                  shown={rows.length}
                  onDownload={() => downloadCsv(rows, `bookings-${tab}-${todayCairo()}.csv`)}
                />
              </div>
            ) : null
          }
        />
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

// ------------------------------------------------------------------ booking dialog
const stepsFor = (kind: BookingKind) => {
  const w = kindWords(kind);
  return [
    { key: "hotel_confirmation", label: w.confirmStage },
    { key: "confirmed", label: "حجز مؤكد" },
    { key: "checked_in", label: w.doneStep },
    { key: "done", label: "حجز مكتمل" },
  ] as const;
};

function Stepper({
  stage,
  settled,
  kind,
}: {
  stage: BookingDetail["stage"];
  settled: boolean;
  kind: BookingKind;
}) {
  const STEPS = stepsFor(kind);
  // checked in with nothing due or to refund = completed (all steps done)
  const idx =
    stage === "checked_in" && settled ? STEPS.length : STEPS.findIndex((s) => s.key === stage);
  return (
    <ol
      className="relative grid min-w-[30rem] text-center text-xs sm:text-sm"
      style={{ gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))` }}
    >
      {STEPS.map((s, i) => (
        <li
          key={s.key}
          aria-current={i === idx ? "step" : undefined}
          className={cn(
            "relative flex flex-col items-center gap-2",
            i === idx
              ? "font-semibold text-foreground"
              : i < idx
                ? "text-foreground/80"
                : "text-muted-foreground",
          )}
        >
          {i < STEPS.length - 1 && (
            <span
              aria-hidden
              className={cn(
                "absolute top-[1.0625rem] h-[3px] w-full rounded-full ltr:left-1/2 rtl:right-1/2",
                i < idx
                  ? "bg-gradient-to-l from-[var(--nile)] to-[var(--nile)]"
                  : i === idx
                    ? "bg-gradient-to-l from-[var(--gold)] to-border ltr:bg-gradient-to-r"
                    : "bg-border",
              )}
            />
          )}
          <span
            className={cn(
              "relative z-10 grid size-[2.125rem] place-items-center rounded-full border font-display text-sm tabular-nums transition-shadow",
              i < idx && "border-[var(--nile)] bg-[var(--nile)] text-primary-foreground",
              i === idx &&
                "border-[var(--gold)] bg-[var(--gold)] text-[oklch(0.25_0.05_60)] shadow-[0_0_0_6px_color-mix(in_oklab,var(--gold)_22%,transparent),0_0_22px_color-mix(in_oklab,var(--gold)_55%,transparent)]",
              i > idx && "border-border bg-card text-muted-foreground",
            )}
          >
            {i < idx ? <CheckCircle2 className="size-4" /> : i + 1}
          </span>
          {s.label}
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

/** The other services / periods of the same booking (same currency, not cancelled), with whether they are loaded. */
function useGroupSiblings(b: BookingDetail) {
  const ids = (b.group?.members ?? [])
    .map((m) => m.reservation_id)
    .filter((id) => id !== b.reservation_id);
  const qs = useQueries({ queries: ids.map((id) => detailQuery(id)) });
  const list = qs
    .map((q) => q.data)
    .filter((x): x is BookingDetail => Boolean(x))
    .filter((x) => x.currency === b.currency && x.stage !== "cancelled");
  return { list, loading: qs.some((q) => !q.data) };
}

/** «الحجز كله»: every service of the booking with its price, and the booking's total / paid / remaining. */
function GroupMoney({
  b,
  onSwitch,
}: {
  b: BookingDetail;
  onSwitch?: ((id: string) => void) | undefined;
}) {
  const members = b.group?.members ?? [];
  const qs = useQueries({ queries: members.map((m) => detailQuery(m.reservation_id)) });
  const list = qs.map((q) => q.data).filter((x): x is BookingDetail => Boolean(x));
  const by = new Map<string, { due: number; paid: number; outstanding: number }>();
  for (const x of list) {
    const t = by.get(x.currency) ?? { due: 0, paid: 0, outstanding: 0 };
    t.due += x.due;
    t.paid += x.paid;
    t.outstanding += x.outstanding;
    by.set(x.currency, t);
  }
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="text-sm font-semibold">الحجز كله ({members.length} خدمات)</p>
      <ul className="divide-y text-sm">
        {members.map((m, i) => {
          const x = qs[i]?.data;
          const on = m.reservation_id === b.reservation_id;
          return (
            <li key={m.reservation_id}>
              <button
                type="button"
                disabled={on || !onSwitch}
                onClick={() => onSwitch?.(m.reservation_id)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 py-1.5 text-start",
                  !on && onSwitch && "hover:text-primary",
                  on && "font-semibold",
                )}
              >
                <span className="min-w-0 truncate">
                  <bdi>{m.title ?? m.ref}</bdi>
                </span>
                <span className="shrink-0 tabular-nums">
                  {x ? formatMoney(x.due, x.currency) : "…"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {[...by.entries()].map(([c, t]) => (
        <div key={c} className="space-y-2">
          <div className="rounded-lg bg-muted/60 px-3 py-2">
            <p className="text-xs text-muted-foreground">إجمالي الحجز كله</p>
            <p className="text-2xl font-bold tabular-nums">{formatMoney(t.due, c)}</p>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg bg-good/10 px-3 py-2">
              <dt className="text-xs text-muted-foreground">المدفوع</dt>
              <dd className="font-semibold tabular-nums text-good">{formatMoney(t.paid, c)}</dd>
            </div>
            <div
              className={cn(
                "rounded-lg px-3 py-2",
                t.outstanding > 0 ? "bg-bad/10" : "bg-muted/60",
              )}
            >
              <dt className="text-xs text-muted-foreground">المتبقي</dt>
              <dd className={cn("font-semibold tabular-nums", t.outstanding > 0 && "text-bad")}>
                {formatMoney(t.outstanding, c)}
              </dd>
            </div>
          </dl>
        </div>
      ))}
    </div>
  );
}

/** The booking file as a full page (same layout as «إنشاء حجز»: main column + summary). */
export function BookingPage({
  id,
  onBack,
  onOpen,
}: {
  id: string;
  onBack: () => void;
  /** another service of the same booking */
  onOpen?: (id: string) => void;
}) {
  const d = useQuery(detailQuery(id));
  if (d.error) return <ErrorBox error={d.error} />;
  if (!d.data) return <Loading label="جارٍ تحميل الحجز" />;
  return <BookingBody b={d.data} onClose={onBack} page {...(onOpen ? { onSwitch: onOpen } : {})} />;
}

/** One service's tabs (الحجز / الفلوس / المستندات / المتابعة) inside the booking page. */
export function BookingInline({ id }: { id: string }) {
  const d = useQuery(detailQuery(id));
  if (d.error) return <ErrorBox error={d.error} />;
  if (!d.data) return <Loading label="جارٍ تحميل الخدمة" />;
  return <BookingBody b={d.data} onClose={() => {}} inline />;
}

/** The booking file in a side panel beside the sheet: the list stays where it was. */
export function BookingPanel({
  id,
  onClose,
  onOpen,
}: {
  id: string | null;
  onClose: () => void;
  onOpen?: (id: string) => void;
}) {
  const d = useQuery({ ...detailQuery(id ?? ""), enabled: Boolean(id) });
  return (
    <Sheet open={Boolean(id)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="left"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-none md:w-[min(56rem,92vw)]"
      >
        {d.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">الحجز</SheetTitle>
            <ErrorBox error={d.error} />
          </div>
        ) : !d.data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">الحجز</SheetTitle>
            <SheetDescription className="sr-only">جارٍ التحميل</SheetDescription>
            <Loading label="جارٍ تحميل الحجز" />
          </div>
        ) : (
          <BookingBody
            b={d.data}
            onClose={onClose}
            panel
            {...(onOpen ? { onSwitch: onOpen } : {})}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

/** The booking banner: the hotel's cover, or the destination picture for a service. */
function bannerImage(b: BookingDetail) {
  if (b.kind !== "service")
    return (
      coverUrl(b.hotel.cover_path) ??
      PLACES[placeOf({ title: b.hotel.name, subtitle: b.hotel.address })].image
    );
  const d = b.service?.details ?? {};
  return PLACES[
    placeOf({
      title: `${b.service?.title ?? ""} ${d["to"] ?? ""} ${d["country"] ?? ""} ${d["hotel_name"] ?? ""} ${d["city"] ?? ""}`,
      subtitle: d["program"] ?? "",
      service_kind: b.service?.kind ?? null,
    })
  ].image;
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

/** «المحجوز»: what was booked — shown on top of the booking file in every stage. */
function BookedBlock({ b }: { b: BookingDetail }) {
  const x = bookedDetails(b);
  const service = b.kind === "service";
  return (
    <Block
      title="المحجوز"
      icon={service ? <Briefcase className="size-4" /> : <HotelIcon className="size-4" />}
    >
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-3">
        {x.facts.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="font-medium break-words" dir={f.ltr ? "ltr" : undefined}>
              {f.ltr ? <span className="block text-end">{f.value}</span> : f.value}
            </dd>
          </div>
        ))}
      </dl>
      {x.rooms.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t pt-3 text-sm">
          {x.rooms.map((r) => (
            <li key={r.label} className="flex flex-wrap gap-x-2">
              <b className="font-semibold">{r.label}</b>
              <span className="text-muted-foreground">
                {r.names.length ? r.names.join(" · ") : "لسه من غير أسماء"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {service && (
        <p className="mt-3 border-t pt-3 text-sm">
          <span className="text-muted-foreground">الأسماء: </span>
          {x.names.length ? x.names.join(" · ") : "باسم العميل"}
          {x.names.length > 0 && x.empty > 0 && (
            <span className="text-muted-foreground"> + {x.empty} من غير اسم</span>
          )}
        </p>
      )}
    </Block>
  );
}

/** One part of the booking file, shaped like the cards of «إنشاء حجز». */
function FileCard({
  id,
  icon,
  title,
  note,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className="vx-card scroll-mt-24 space-y-3 rounded-2xl border bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          {icon}
        </span>
        <h2 className="font-semibold">{title}</h2>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </section>
  );
}

// the same service tiles as «إنشاء حجز»
const FILE_ICON = NB_ICON as Record<string, typeof Briefcase>;
const FILE_TONE = NB_TONE as Record<string, string>;

function BookingBody({
  b,
  onClose,
  page = false,
  panel = false,
  inline = false,
  onSwitch,
}: {
  b: BookingDetail;
  onClose: () => void;
  /** full page (from «مراحل الحجز») instead of the dialog */
  page?: boolean;
  /** side panel beside the bookings sheet («الحجوزات») */
  panel?: boolean;
  /** tabs only, inside a service card of the booking page */
  inline?: boolean;
  onSwitch?: (id: string) => void;
}) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const canManage = allows("hotel_bookings.manage");
  const canPay = canManage || allows("receipts.create");
  const canRefund = allows("receipts.create");
  // before check-in, or checked in and still running — «قيد التنفيذ» (owner 2026-11-28)
  const editable = canManage && stillEditable(b);
  const refresh = () => void qc.invalidateQueries({ queryKey: hbKeys.all });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [, setCollected] = useState("");
  const [atMorad, setAtMorad] = useState(false);
  const [doc, setDoc] = useState<DocRequest | null>(null);
  const [pack, setPack] = useState(false);
  const service = b.kind === "service";
  const w = kindWords(b.kind);

  const subtitle = b.service ? (
    <>
      {kindLabel(b.service.kind)} · {b.service.title} · {dateAr(b.service.date)}
      {serviceSummary(b.service.kind, b.service.details) &&
        ` · ${serviceSummary(b.service.kind, b.service.details)}`}
    </>
  ) : (
    <>
      {b.hotel.name} · {dateAr(b.check_in)} ← {dateAr(b.check_out)} ({b.nights} ليالٍ) ·{" "}
      {mealLabel(b.meal_plan)}
      {b.rooms.length > 0 && (
        <>
          {" · "}
          <b className="font-semibold">
            {(() => {
              const n = b.rooms.reduce((a, r) => a + r.qty, 0);
              return n === 1 ? "غرفة واحدة" : n === 2 ? "غرفتين" : `${n} غرف`;
            })()}
          </b>{" "}
          ({roomsText(b.rooms)})
        </>
      )}
    </>
  );
  // a hotel that can still change shows the «إنشاء حجز» card itself, editable in place (owner, 2026-11-15)
  const hotelEdit = editable && (b.kind === "hotel" || b.service?.kind === "hotel");
  const hotelCard = (
    <div className="space-y-3">
      <HotelAmendInline d={b} />
      {roomingView(b) && (
        <RoomingListPanel b={roomingView(b)!} canImport={editable} onSaved={refresh} />
      )}
    </div>
  );
  const editor = service ? (
    <>
      {!hotelEdit && b.stage !== "cancelled" && roomingView(b) && (
        <RoomingListPanel b={roomingView(b)!} canImport={false} onSaved={refresh} />
      )}
      <ServiceEditor b={b} editable={editable} onSaved={refresh} />
    </>
  ) : (
    <RoomsEditor b={b} editable={editable} onSaved={refresh} />
  );
  const actions = (
    <StageActions
      b={b}
      canManage={canManage}
      onDone={refresh}
      onCancel={() => setCancelOpen(true)}
      compact={inline}
      onCheckIn={() => {
        const pl = readPlan(b.payment_plan);
        const planned = pl && !pl.hotel_recorded ? pl.hotel_left : 0;
        setCollected(planned > 0 ? String(Math.min(planned, b.outstanding)) : "");
        setCheckInOpen(true);
      }}
    />
  );
  const partyLine = (
    <>
      {w.party}
      {service && b.service ? (
        <>
          {" "}
          (<SupplierLink id={b.service.supplier?.id} name={b.service.supplier?.name ?? "—"} />)
        </>
      ) : (
        ""
      )}
      :{" "}
      <a href={`tel:${b.hotel.phone}`} dir="ltr" className="text-primary hover:underline">
        {b.hotel.phone || "—"}
      </a>
    </>
  );
  const money = (
    <>
      {b.no_show_at && (
        <div className="space-y-1 rounded-lg border-2 border-bad/50 bg-bad/5 p-3 text-sm">
          <p className="flex items-center gap-2 font-semibold text-bad">
            <XCircle className="size-4" /> لم يسكن (No-show) — {dateTimeAr(b.no_show_at)}
          </p>
          {b.no_show_note && <p>{b.no_show_note}</p>}
          <p className="text-xs text-muted-foreground">
            الحجز وفلوسه زي ما هم؛ الحسابات تقرر رد أو غرامة. لو الضيف وصل أكّد التسكين عادي.
          </p>
        </div>
      )}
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
    </>
  );
  const paymentParts = (
    <>
      {b.stage !== "cancelled" && (
        <CustomerDue
          key={`${b.customer_due?.date ?? ""}|${b.customer_due?.way ?? ""}`}
          id={b.reservation_id}
          due={b.customer_due}
          outstanding={b.outstanding}
          debt={readPlan(b.payment_plan)?.debt_left ?? 0}
          extras={extrasOf([{ reservation_id: b.reservation_id, plan: readPlan(b.payment_plan) }])}
          currency={b.currency}
          canEdit={canPay}
          onDone={refresh}
        />
      )}
      <SupplierCollectStrip
        b={b}
        word={b.kind === "service" ? "المورد" : "الفندق"}
        canEdit={canPay}
        onDone={refresh}
      />
      {readPlan(b.payment_plan) && (
        <PlanBlock
          id={b.reservation_id}
          plan={readPlan(b.payment_plan)!}
          stage={b.stage}
          outstanding={b.outstanding}
          canCollect={canPay}
          hotelWord={b.kind === "service" ? "المورد" : "الفندق"}
          onDone={refresh}
        />
      )}

      {allows("customer_credit.apply") &&
        b.customer.mode === "cash" &&
        b.outstanding > 0 &&
        b.stage !== "cancelled" && (
          <BalanceUse
            id={b.reservation_id}
            party={b.customer.id}
            name={b.customer.name}
            currency={b.currency}
            outstanding={b.outstanding}
            onDone={refresh}
          />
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
                    {p.from_balance && (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-normal text-primary">
                        من رصيد العميل
                      </span>
                    )}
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
                <div className="flex items-center gap-2">
                  <p className="text-xs text-muted-foreground">
                    {dateAr(p.date)} · {p.by ?? "—"}
                  </p>
                  <ReceiptButton p={p} onOpen={setDoc} />
                </div>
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
        {canPay && ourShare(b).ours > 0 && b.stage !== "cancelled" && b.stage !== "awaiting" && (
          <div className="mt-3 border-t pt-3">
            <PaymentForm b={b} onDone={refresh} />
          </div>
        )}
      </Block>

      {canRefund && b.stage === "checked_in" && b.outstanding < 0 && (
        <RefundForm b={b} onDone={refresh} />
      )}
    </>
  );
  const sibs = useGroupSiblings(b);
  const labelOf = new Map(
    (b.group?.members ?? []).map((m) => [m.reservation_id, m.title ?? m.ref]),
  );
  const cov = useQuery(coverageQuery(b.reservation_id));
  const pool = cov.data
    ? coverageSummary(cov.data, b.reservation_id)
    : poolCoverage(
        [b, ...sibs.list].map((x) => ({
          id: x.reservation_id,
          day: x.check_in,
          due: x.due,
          paid: x.paid,
          label: labelOf.get(x.reservation_id) ?? x.hotel.name,
        })),
        b.reservation_id,
      );
  // paid at the hotel / supplier («عند مراد»): the system records the period's missing amount itself
  const atMoradAmount = atMorad ? Math.min(pool.shortfall, Math.max(b.outstanding, 0)) : 0;
  const gate = checkInGate({
    loading: sibs.loading,
    outstanding: pool.shortfall,
    mode: b.customer.mode === "credit" ? "credit" : "cash",
    creditOk: !b.payment_block || Boolean(b.credit_approved_at),
    hotelAmount: readPlan(b.payment_plan)?.hotel_recorded
      ? (readPlan(b.payment_plan)?.hotel_amount ?? 0)
      : 0,
    collected: atMoradAmount > 0 ? String(atMoradAmount) : "",
  });
  const modals = (
    <>
      {pack && readDocs(b.docs) && (
        <SupplierPackDialog b={b} docs={readDocs(b.docs)!} onClose={() => setPack(false)} />
      )}
      {doc &&
        (doc.whole &&
        b.group &&
        (doc.kind === "quote" || doc.kind === "invoice" || doc.kind === "voucher") ? (
          <GroupDocDialog
            ids={b.group.members.map((m) => m.reservation_id)}
            kind={doc.kind}
            onClose={() => setDoc(null)}
          />
        ) : (
          <DocumentDialog b={b} doc={doc} onClose={() => setDoc(null)} />
        ))}
      {cancelOpen && <CancelDialog b={b} onDone={refresh} onClose={() => setCancelOpen(false)} />}
      {checkInOpen && (
        <ActionDialog
          title={w.doneAction}
          description={
            service
              ? `تأكيد أن خدمة «${b.hotel.name}» تم تنفيذها للعميل كما اتفقنا. بعد التأكيد لا يمكن تعديل الحجز.`
              : `تأكيد أن الغرف المتفق عليها (${roomsText(b.rooms)}) تم تسكينها في ${b.hotel.name}. بعد التأكيد لا يمكن تعديل الحجز.`
          }
          submitLabel={w.doneAction}
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          submitDisabled={!gate.ok}
          extra={
            b.outstanding > 0 || pool.rest > 0 ? (
              <div className="space-y-2">
                {cov.data && <CoverageRooms id={b.reservation_id} />}
                {pool.shortfall > 0 && !gate.ok && (
                  <p className="rounded-md bg-bad/10 p-2 text-sm text-bad" role="alert">
                    المدفوع على الحجز مش مغطّي الفترة دي: ناقص{" "}
                    {formatMoney(pool.shortfall, b.currency)}. {gate.reason}
                  </p>
                )}
                {pool.shortfall > 0 && !readPlan(b.payment_plan)?.hotel_recorded && (
                  <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={atMorad}
                      onChange={(e) => setAtMorad(e.target.checked)}
                    />
                    <span>
                      العميل دفع الناقص (
                      {formatMoney(
                        Math.min(pool.shortfall, Math.max(b.outstanding, 0)),
                        b.currency,
                      )}
                      ) عند {b.kind === "service" ? "المورد" : "الفندق"}
                      <span className="block text-xs text-muted-foreground">
                        النظام هيسجّل المبلغ ده لوحده على الفترة دي بس.
                      </span>
                    </span>
                  </label>
                )}
                {pool.rest > 0 && (
                  <p className="rounded-md bg-warn/15 p-2 text-sm">
                    لسه متبقي على الحجز كله {formatMoney(pool.rest, b.currency)}
                    {pool.later.length > 0 ? ` — على: ${pool.later.join("، ")}` : ""}. هيتكتب مع
                    التسكين.
                  </p>
                )}
              </div>
            ) : undefined
          }
          onSubmit={async (note) => {
            const left =
              pool.rest > 0
                ? `متبقي على الحجز ${formatMoney(pool.rest, b.currency)}${pool.later.length > 0 ? ` (${pool.later.join("، ")})` : ""}`
                : "";
            await checkIn(
              b.reservation_id,
              [note, left].filter(Boolean).join(" — "),
              atMoradAmount > 0 ? atMoradAmount : null,
            );
            toast.success(`${w.doneDone}`);
            refresh();
          }}
          onClose={() => setCheckInOpen(false)}
        />
      )}
    </>
  );

  const many = Boolean(b.group && b.group.members.length > 1);
  const docs = readDocs(b.docs);
  const tabsBlock = (
    <Tabs defaultValue="booking" dir={getLang() === "ar" ? "rtl" : "ltr"} className="space-y-3">
      <TabsList className="sticky top-0 z-10 grid h-auto w-full grid-cols-4">
        <TabsTrigger value="booking">الحجز</TabsTrigger>
        <TabsTrigger value="money">
          الفلوس
          {b.outstanding > 0 && <span className="ms-1 size-1.5 rounded-full bg-bad" />}
        </TabsTrigger>
        <TabsTrigger value="docs">المستندات</TabsTrigger>
        <TabsTrigger value="log">المتابعة</TabsTrigger>
      </TabsList>
      <TabsContent value="booking" className="mt-0 space-y-4">
        {b.stage !== "cancelled" && (
          <div className="overflow-x-auto rounded-lg border px-2 py-3">
            <Stepper stage={b.stage} settled={b.outstanding === 0} kind={b.kind} />
          </div>
        )}
        {money}
        {actions}
        {hotelEdit ? (
          hotelCard
        ) : (
          <>
            <BookedBlock b={b} />
            {editor}
          </>
        )}
        {b.customer.mode === "credit" && <CreditPanel b={b} />}
        {many && <GroupMoney b={b} onSwitch={onSwitch} />}
      </TabsContent>
      <TabsContent value="money" className="mt-0 space-y-4">
        {paymentParts}
      </TabsContent>
      <TabsContent value="docs" className="mt-0 space-y-4">
        {docs ? (
          <DocsBlock
            id={b.reservation_id}
            docs={docs}
            serviceKind={b.kind === "service" ? (b.service?.kind ?? null) : "hotel"}
            canEdit={canPay && b.stage !== "cancelled"}
            onDone={refresh}
            onSend={
              canManage && (b.stage === "awaiting" || b.stage === "hotel_confirmation")
                ? () => setPack(true)
                : undefined
            }
          />
        ) : (
          <p className="text-sm text-muted-foreground">مفيش مستندات مطلوبة للحجز ده.</p>
        )}
      </TabsContent>
      <TabsContent value="log" className="mt-0 space-y-4">
        <BookingThread reservationId={b.reservation_id} />
        <section className="rounded-lg border">
          <h3 className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2.5 font-semibold">
            <Clock className="size-4" /> سجل الحجز ({b.events.length})
          </h3>
          <ol className="space-y-2 p-4 text-sm">
            {b.events.map((e, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2">
                <span>
                  {EVENT_TEXT[e.event] ?? e.event}
                  {eventNote(e.reason) && (
                    <span className="text-muted-foreground"> — {eventNote(e.reason)}</span>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">
                  {e.by ?? "النظام"} · {dateTimeAr(e.at)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </TabsContent>
    </Tabs>
  );
  if (inline)
    // inside a service card on the booking page («متابعة الحجز»): the tabs only
    return (
      <div className="space-y-3">
        {tabsBlock}
        {modals}
      </div>
    );
  if (panel) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="space-y-3 border-b bg-card/95 p-4 sm:p-5">
          {/* the panel's close button sits at the physical right: keep clear of it */}
          <div className="flex items-start gap-3 pe-0 ltr:pe-8 rtl:ps-8">
            {service ? (
              <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Briefcase className="size-6" />
              </span>
            ) : (
              <HotelCover
                path={b.hotel.cover_path}
                name={b.hotel.name}
                className="size-14 shrink-0 rounded-xl"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-xs">
                <span dir="ltr" className="font-semibold text-primary">
                  {b.ref}
                </span>
                <span className="rounded-full bg-[var(--gold)]/20 px-2 py-0.5 font-medium">
                  {STAGE_LABEL[b.stage] ?? b.stage}
                </span>
                {b.hotel_confirmation_no && (
                  <span className="rounded-full bg-muted px-2 py-0.5">
                    تأكيد <span dir="ltr">{b.hotel_confirmation_no}</span>
                  </span>
                )}
              </p>
              <SheetTitle className="mt-1 truncate text-lg font-bold sm:text-xl">
                <bdi>{service ? (b.service?.title ?? b.hotel.name) : b.hotel.name}</bdi>
              </SheetTitle>
              <SheetDescription className="text-sm text-muted-foreground">
                {subtitle}
              </SheetDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5">
              <User className="size-4 text-muted-foreground" />
              <bdi className="font-medium">
                <CustomerLink id={b.customer.id} name={b.customer.name} />
              </bdi>
              {b.customer.mode === "credit" && (
                <span className="rounded-full bg-primary/10 px-1.5 text-xs text-primary">
                  كريديت
                </span>
              )}
            </span>
            {b.customer.phone && (
              <a
                href={`tel:${b.customer.phone}`}
                dir="ltr"
                className="inline-flex items-center gap-1 tabular-nums text-primary hover:underline"
              >
                <Phone className="size-3.5" /> {b.customer.phone}
              </a>
            )}
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              {service ? <Briefcase className="size-4" /> : <HotelIcon className="size-4" />}
              {partyLine}
            </span>
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              المسؤول: <OwnerAssign b={b} onDone={refresh} />
            </span>
          </div>
          <BookingPeople reservation={b.reservation_id} />
          {many && (
            <nav aria-label="خدمات الحجز" className="flex gap-1.5 overflow-x-auto pb-0.5">
              {b.group!.members.map((m) => {
                const on = m.reservation_id === b.reservation_id;
                const k = m.kind === "hotel" ? "hotel" : (m.service_kind ?? "other");
                return (
                  <button
                    key={m.reservation_id}
                    type="button"
                    aria-current={on ? "page" : undefined}
                    disabled={on || !onSwitch}
                    onClick={() => onSwitch?.(m.reservation_id)}
                    className={cn(
                      "inline-flex max-w-60 shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
                      on
                        ? "border-primary bg-primary-solid text-primary-foreground"
                        : "hover:bg-muted",
                    )}
                  >
                    {k === "hotel" ? (
                      <HotelIcon className="size-3.5 shrink-0" />
                    ) : (
                      <Briefcase className="size-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {typeLabel(k)}: <bdi>{m.title ?? m.ref}</bdi>
                    </span>
                  </button>
                );
              })}
            </nav>
          )}
          <MoneyLine due={b.due} paid={b.paid} outstanding={b.outstanding} currency={b.currency} />
          <DocumentsBar b={b} onOpen={setDoc} />
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">{tabsBlock}</div>
        {modals}
      </div>
    );
  }

  if (page) {
    // same look as «إنشاء حجز»: numbered steps on top, one card per part, the summary beside it —
    // plus what comes after booking (stage and next step, papers, follow-up)
    const travellers = service
      ? (b.service?.guest_names ?? []).filter(Boolean)
      : b.rooms.flatMap((r) => r.guest_names.filter(Boolean));
    const people = service ? (b.service?.persons ?? travellers.length) : travellers.length;
    const after = ["confirmed", "checked_in"].includes(b.stage);
    const members = b.group?.members ?? [];
    return (
      <div className="space-y-4">
        <PageHeader
          title={`حجز ${b.ref}`}
          description={`${b.customer.name} · ${service ? (b.service?.title ?? b.hotel.name) : b.hotel.name} · ${STAGE_LABEL[b.stage] ?? b.stage}`}
          actions={
            <Button variant="outline" onClick={onClose}>
              → رجوع للحجوزات
            </Button>
          }
        />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <StepNav
            className="lg:col-span-2"
            label="أجزاء الحجز"
            steps={[
              { id: "bf-stage", label: "المرحلة", done: b.stage === "checked_in" },
              { id: "bf-service", label: "الخدمة", done: true },
              { id: "bf-customer", label: "العميل", done: true },
              { id: "bf-pax", label: "المسافرين", done: b.names_complete },
              { id: "bf-pay", label: "الدفع", done: b.outstanding <= 0 },
              { id: "bf-docs", label: "المستندات", done: after },
              { id: "bf-follow", label: "المتابعة", done: b.stage === "checked_in" },
            ]}
          />
          <div className="min-w-0 space-y-4">
            <FileCard
              id="bf-stage"
              icon={<BadgeCheck className="size-4" />}
              title="مرحلة الحجز"
              note={STAGE_LABEL[b.stage] ?? b.stage}
            >
              {b.stage !== "cancelled" && (
                <div className="overflow-x-auto pb-1">
                  <Stepper stage={b.stage} settled={b.outstanding === 0} kind={b.kind} />
                </div>
              )}
              {actions}
              {b.customer.mode === "credit" && <CreditPanel b={b} />}
              {money}
            </FileCard>

            <FileCard
              id="bf-service"
              icon={service ? <Briefcase className="size-4" /> : <HotelIcon className="size-4" />}
              title={members.length > 1 ? `الخدمات (${members.length})` : "الخدمة"}
              note={service ? kindLabel(b.service?.kind ?? "other") : "فندق"}
            >
              {members.length > 1 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {members.map((m) => {
                    const on = m.reservation_id === b.reservation_id;
                    const k = (
                      m.kind === "hotel" ? "hotel" : (m.service_kind ?? "other")
                    ) as string;
                    const Icon = FILE_ICON[k] ?? Briefcase;
                    return (
                      <button
                        key={m.reservation_id}
                        type="button"
                        aria-current={on ? "page" : undefined}
                        disabled={on || !onSwitch}
                        onClick={() => onSwitch?.(m.reservation_id)}
                        className={cn(
                          "flex items-start gap-2 rounded-xl border p-3 text-start text-sm transition-all",
                          on
                            ? "border-primary bg-primary/5 ring-1 ring-primary"
                            : "hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md",
                        )}
                      >
                        <span
                          className={cn(
                            "grid size-9 shrink-0 place-items-center rounded-xl",
                            FILE_TONE[k] ?? "bg-muted",
                          )}
                        >
                          <Icon className="size-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            <bdi>{m.title ?? m.ref}</bdi>
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {typeLabel(k)} · {m.stage ? (STAGE_LABEL[m.stage] ?? m.stage) : ""}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {hotelEdit ? (
                hotelCard
              ) : (
                <>
                  <BookedBlock b={b} />
                  {editor}
                </>
              )}
            </FileCard>

            <FileCard
              id="bf-customer"
              icon={<User className="size-4" />}
              title="العميل"
              note={b.customer.mode === "credit" ? "كريديت" : "كاش"}
            >
              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">الاسم</dt>
                  <dd className="font-medium">
                    <bdi>
                      <CustomerLink id={b.customer.id} name={b.customer.name} />
                    </bdi>{" "}
                    <span dir="ltr" className="text-xs text-muted-foreground">
                      {b.customer.code}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">التليفون</dt>
                  <dd dir="ltr" className="text-end tabular-nums sm:text-start">
                    {b.customer.phone ? (
                      <a href={`tel:${b.customer.phone}`} className="text-primary hover:underline">
                        {b.customer.phone}
                      </a>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">المسؤول عن الحجز</dt>
                  <dd>
                    <OwnerAssign b={b} onDone={refresh} />
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-muted-foreground">
                اتعمل {dateTimeAr(b.created_at)} بواسطة {b.created_by_name ?? "—"} · {partyLine}
              </p>
            </FileCard>

            <FileCard
              id="bf-pax"
              icon={<Users className="size-4" />}
              title="المسافرين"
              note={people ? `${people} ${service ? "فرد" : "اسم"}` : ""}
            >
              {travellers.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  لسه مفيش أسماء — اكتبها من {service ? "الخدمة" : "الغرف"} فوق.
                </p>
              ) : service ? (
                <ol className="grid gap-1.5 text-sm sm:grid-cols-2">
                  {travellers.map((n, i) => (
                    <li
                      key={i}
                      className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-1.5"
                    >
                      <span className="w-5 text-center text-xs text-muted-foreground tabular-nums">
                        {i + 1}
                      </span>
                      <bdi>{n}</bdi>
                    </li>
                  ))}
                </ol>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {b.rooms.flatMap((r) =>
                    Array.from({ length: r.qty }, (_, i) => (
                      <li
                        key={`${r.room_type_id}-${i}`}
                        className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 px-3 py-1.5"
                      >
                        <span className="rounded bg-primary/10 px-1.5 text-xs text-primary">
                          {r.name} {i + 1}
                        </span>
                        <bdi className={cn(!r.guest_names[i] && "text-muted-foreground")}>
                          {r.guest_names[i] || "من غير اسم"}
                        </bdi>
                        {r.guest_phones?.[i] && (
                          <span dir="ltr" className="text-xs text-muted-foreground">
                            {r.guest_phones[i]}
                          </span>
                        )}
                        {(r.child_ages?.[i]?.length ?? 0) > 0 && (
                          <span className="text-xs text-muted-foreground">
                            + أطفال ({r.child_ages![i]!.join("، ")} سنة)
                          </span>
                        )}
                      </li>
                    )),
                  )}
                </ul>
              )}
            </FileCard>

            <FileCard
              id="bf-pay"
              icon={<Wallet className="size-4" />}
              title="الدفع"
              note={
                b.outstanding > 0
                  ? `متبقي ${formatMoney(b.outstanding, b.currency)}`
                  : b.outstanding < 0
                    ? "فيه زيادة للعميل"
                    : "خالص"
              }
            >
              {paymentParts}
            </FileCard>

            <FileCard
              id="bf-docs"
              icon={<FileText className="size-4" />}
              title="المستندات"
              note="عرض سعر · بيان حساب · فاوتشر · ورق العميل"
            >
              <DocumentsBar b={b} onOpen={setDoc} />
              {readDocs(b.docs) && (
                <DocsBlock
                  id={b.reservation_id}
                  docs={readDocs(b.docs)!}
                  serviceKind={b.kind === "service" ? (b.service?.kind ?? null) : "hotel"}
                  canEdit={canPay && b.stage !== "cancelled"}
                  onDone={refresh}
                  onSend={
                    canManage && (b.stage === "awaiting" || b.stage === "hotel_confirmation")
                      ? () => setPack(true)
                      : undefined
                  }
                />
              )}
            </FileCard>

            <FileCard
              id="bf-follow"
              icon={<MessagesSquare className="size-4" />}
              title="المتابعة"
              note={`${b.events.length} حركة`}
            >
              <BookingThread reservationId={b.reservation_id} />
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
                        {eventNote(e.reason) && (
                          <span className="text-muted-foreground"> — {eventNote(e.reason)}</span>
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {e.by ?? "النظام"} · {dateTimeAr(e.at)}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            </FileCard>
          </div>

          {/* a summary taller than the screen scrolls by itself (owner 2026-11-23) */}
          <aside className="vx-scroll lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain">
            <div className="vx-card space-y-3 rounded-2xl border bg-card p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold">ملخص الحجز</h2>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                  {STAGE_LABEL[b.stage] ?? b.stage}
                </span>
              </div>
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">رقم الحجز</dt>
                  <dd dir="ltr" className="font-medium">
                    {b.ref}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">العميل</dt>
                  <dd className="truncate font-medium">
                    <bdi>
                      <CustomerLink id={b.customer.id} name={b.customer.name} />
                    </bdi>
                    {b.customer.mode === "credit" && (
                      <span className="ms-1 rounded-full bg-primary/10 px-1.5 text-xs text-primary">
                        كريديت
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">المسافرين</dt>
                  <dd className="tabular-nums">{people || "—"}</dd>
                </div>
                {b.hotel_confirmation_no && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">رقم التأكيد</dt>
                    <dd dir="ltr">{b.hotel_confirmation_no}</dd>
                  </div>
                )}
              </dl>
              <div className="space-y-1 rounded-lg border px-3 py-2.5 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0">
                    <span className="me-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">
                      {service ? kindLabel(b.service?.kind ?? "other") : "فندق"}
                    </span>
                    <b className="font-medium">
                      <bdi>{service ? (b.service?.title ?? b.hotel.name) : b.hotel.name}</bdi>
                    </b>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {formatMoney(b.due, b.currency)}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{subtitle}</p>
              </div>
              {members.length > 1 && <GroupMoney b={b} onSwitch={onSwitch} />}
              {members.length <= 1 && (
                <>
                  <div className="rounded-lg bg-muted/60 px-3 py-2">
                    <p className="text-xs text-muted-foreground">الإجمالي</p>
                    <p className="text-2xl font-bold tabular-nums">
                      {formatMoney(b.due, b.currency)}
                    </p>
                  </div>
                  <dl className="grid grid-cols-2 gap-2 text-sm">
                    <div className="rounded-lg bg-good/10 px-3 py-2">
                      <dt className="text-xs text-muted-foreground">المدفوع</dt>
                      <dd className="font-semibold tabular-nums text-good">
                        {formatMoney(b.paid, b.currency)}
                      </dd>
                    </div>
                    <div
                      className={cn(
                        "rounded-lg px-3 py-2",
                        b.outstanding > 0
                          ? "bg-bad/10"
                          : b.outstanding < 0
                            ? "bg-warn/15"
                            : "bg-muted/60",
                      )}
                    >
                      <dt className="text-xs text-muted-foreground">
                        {b.outstanding < 0
                          ? "زيادة للعميل"
                          : ourShare(b).atSupplier > 0
                            ? "المتبقي عندنا"
                            : "المتبقي"}
                      </dt>
                      <dd
                        className={cn(
                          "font-semibold tabular-nums",
                          ourShare(b).ours > 0 && "text-bad",
                        )}
                      >
                        {formatMoney(
                          b.outstanding < 0 ? Math.abs(b.outstanding) : ourShare(b).ours,
                          b.currency,
                        )}
                      </dd>
                      {ourShare(b).atSupplier > 0 && (
                        <dd className="text-xs text-muted-foreground">
                          + {formatMoney(ourShare(b).atSupplier, b.currency)} عند المورد (بيحصّلها
                          هو من العميل)
                        </dd>
                      )}
                    </div>
                  </dl>
                </>
              )}
              {b.outstanding > 0 && b.stage !== "cancelled" && (
                <p className="flex justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
                  <span className="text-muted-foreground">
                    هيدفع{b.customer_due?.way ? ` (${restWayLabel(b.customer_due.way)})` : ""}
                  </span>
                  <b
                    className={cn(
                      b.customer_due?.date && b.customer_due.date < b.today && "text-bad",
                    )}
                  >
                    {b.customer_due?.date ? shortDay(b.customer_due.date) : "مفيش ميعاد"}
                  </b>
                </p>
              )}
              <Button variant="outline" className="w-full" onClick={onClose}>
                رجوع للحجوزات
              </Button>
            </div>
          </aside>
        </div>
        {modals}
      </div>
    );
  }

  return (
    <>
      <div className="relative">
        {service ? (
          <div className="h-28 w-full bg-gradient-to-l from-primary/70 to-primary" />
        ) : (
          <HotelCover path={b.hotel.cover_path} name={b.hotel.name} className="h-28 w-full" />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 to-black/10" />
        <div className="absolute inset-x-5 bottom-3 flex flex-wrap items-end justify-between gap-2 text-white">
          <div>
            <DialogTitle className="text-xl font-bold text-white">
              <span dir="ltr">{b.ref}</span> ·{" "}
              <CustomerLink id={b.customer.id} name={b.customer.name} />
            </DialogTitle>
            <DialogDescription className="text-sm text-white/85">{subtitle}</DialogDescription>
          </div>
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs backdrop-blur">
            {STAGE_LABEL[b.stage] ?? b.stage}
          </span>
        </div>
      </div>

      <div className="space-y-4 p-5">
        {b.stage !== "cancelled" && (
          <Stepper stage={b.stage} settled={b.outstanding === 0} kind={b.kind} />
        )}
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <p className="flex items-center gap-2">
            <User className="size-4 text-muted-foreground" /> المسؤول:{" "}
            <OwnerAssign b={b} onDone={refresh} />
          </p>
          <p className="flex items-center gap-2">
            <Phone className="size-4 text-muted-foreground" /> العميل:{" "}
            <span dir="ltr">{b.customer.phone ?? "—"}</span>
          </p>
          <p className="flex items-center gap-2">
            {service ? (
              <Briefcase className="size-4 text-muted-foreground" />
            ) : (
              <HotelIcon className="size-4 text-muted-foreground" />
            )}{" "}
            {partyLine}
          </p>
        </div>
        <MoneyLine due={b.due} paid={b.paid} outstanding={b.outstanding} currency={b.currency} />
        {b.customer.mode === "credit" && <CreditPanel b={b} />}
        <DocumentsBar b={b} onOpen={setDoc} />
        {hotelEdit ? hotelCard : <BookedBlock b={b} />}

        {!hotelEdit && b.stage === "awaiting" && editor}
        {actions}
        {!hotelEdit && b.stage !== "awaiting" && editor}
        {money}
        {readDocs(b.docs) && (
          <DocsBlock
            id={b.reservation_id}
            docs={readDocs(b.docs)!}
            serviceKind={b.kind === "service" ? (b.service?.kind ?? null) : "hotel"}
            canEdit={canPay && b.stage !== "cancelled"}
            onDone={refresh}
            onSend={
              canManage && (b.stage === "awaiting" || b.stage === "hotel_confirmation")
                ? () => setPack(true)
                : undefined
            }
          />
        )}

        {paymentParts}
        <BookingThread reservationId={b.reservation_id} />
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
                  {eventNote(e.reason) && (
                    <span className="text-muted-foreground"> — {eventNote(e.reason)}</span>
                  )}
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
      {modals}
    </>
  );
}

function StageActions({
  b,
  canManage,
  onDone,
  onCancel,
  onCheckIn,
  compact = false,
}: {
  b: BookingDetail;
  canManage: boolean;
  onDone: () => void;
  onCancel: () => void;
  onCheckIn: () => void;
  /** on the booking page the card above has the one «تم التأكيد من المورد» button */
  compact?: boolean;
}) {
  const { allows } = useAuth();
  const w = kindWords(b.kind);
  const service = b.kind === "service";
  const credit = b.customer.mode === "credit";
  const [conf, setConf] = useState("");
  const [error, setError] = useState("");
  const [approveOpen, setApproveOpen] = useState(false);
  const send = useMutation({
    mutationFn: () => sendToHotel(b.reservation_id),
    onSuccess: () => {
      toast.success(`تم الإرسال — ${w.confirmStage}`);
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإرسال"),
  });
  const confirm = useMutation({
    mutationFn: () => hotelConfirm(b.reservation_id, conf.trim()),
    onSuccess: () => {
      toast.success(`تم تأكيد الحجز من ${w.party}`);
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التأكيد"),
  });
  const canApprove = allows("receipts.create");
  if (!canManage && b.stage !== "awaiting") return null;

  if (b.stage === "awaiting") {
    const creditOk = credit && !b.payment_block;
    const namesOk = b.names_complete || !!b.is_group;
    const ready = namesOk && !b.payment_block;
    return (
      <div className="rounded-lg border-2 border-primary/30 bg-primary/5 p-4">
        <p className="mb-1 font-semibold">لسه ماتبعتش للمورد</p>
        <p className="mb-3 text-sm text-muted-foreground">
          {credit
            ? `عميل كريديت: يُخصم المبلغ من رصيده ثم حده الائتماني تلقائيًا ويُرسل الحجز ${w.toParty}. لو تجاوز الحد يحتاج موافقة الحسابات.`
            : `للانتقال إلى «${w.confirmStage}»: ${service || b.is_group ? "" : "اكتب اسم مستلم كل غرفة، و"}سجّل دفعة مقدمًا أو المبلغ كاملًا مع مكان الدفع.`}
        </p>
        <ul className="mb-3 space-y-1 text-sm">
          {!service &&
            (b.is_group && !b.names_complete ? (
              <Check ok>حجز مجموعة: الأسماء بشيت المستلمين</Check>
            ) : (
              <Check ok={b.names_complete}>أسماء مستلمي كل الغرف</Check>
            ))}
          {credit ? (
            <Check ok={creditOk}>
              {b.payment_block ??
                (b.credit_approved_at
                  ? "وافقت الحسابات على تجاوز الحد"
                  : "داخل الرصيد/الحد الائتماني")}
            </Check>
          ) : (
            <Check ok={b.paid > 0}>دفعة مسجلة ({formatMoney(b.paid, b.currency)})</Check>
          )}
        </ul>
        {credit && b.payment_block && (
          <div className="mb-3 rounded-md border border-bad/40 bg-bad/5 p-3 text-sm">
            <p className="flex items-center gap-2 font-medium text-bad">
              <AlertTriangle className="size-4" /> {b.payment_block}
            </p>
            {canApprove ? (
              <Button size="sm" className="mt-2" onClick={() => setApproveOpen(true)}>
                <BadgeCheck className="size-4" /> موافقة الحسابات على التجاوز
              </Button>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                الحجز ظاهر للحسابات للموافقة، أو سجّل دفعة من العميل لتقليل المطلوب.
              </p>
            )}
          </div>
        )}
        {canManage && !credit && b.paid <= 0 && <PaymentForm b={b} onDone={onDone} sendAfter />}
        {canManage && (credit || b.paid > 0) && (
          <Button onClick={() => send.mutate()} disabled={send.isPending || !ready}>
            <Send className="size-4" />
            إرسال {w.toParty}
          </Button>
        )}
        {canManage && credit && b.payment_block && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-primary">تسجيل دفعة من العميل</summary>
            <div className="mt-2">
              <PaymentForm b={b} onDone={onDone} />
            </div>
          </details>
        )}
        {approveOpen && (
          <ActionDialog
            title="موافقة على تجاوز الحد الائتماني"
            description={`السماح بحجز ${b.ref} للعميل ${b.customer.name} رغم تجاوز الحد. سيُرسل الحجز ${w.toParty} تلقائيًا إن كان مكتملًا.`}
            submitLabel="موافقة"
            needReason={false}
            reasonLabel="ملاحظة (اختياري)"
            onSubmit={async (note) => {
              const r = await creditApprove(b.reservation_id, note);
              toast.success(
                r.auto_sent ? `تمت الموافقة وأُرسل الحجز ${w.toParty}` : "تمت الموافقة",
              );
              onDone();
            }}
            onClose={() => setApproveOpen(false)}
          />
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
  if (b.stage === "hotel_confirmation" && compact) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-4 py-2.5 text-sm">
        <span className="min-w-0 flex-1 text-muted-foreground">
          مستني تأكيد {w.party} — اضغط «تم التأكيد من المورد» في الكارت فوق.
        </span>
        <Button type="button" size="sm" variant="ghost" className="text-bad" onClick={onCancel}>
          إلغاء الحجز
        </Button>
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
        <p className="mb-1 font-semibold">{w.confirmStage}</p>
        <p className="mb-3 text-sm text-muted-foreground">
          الحجز اتبعت {w.toParty}. اتصل {service ? "بالمورد" : "بالفندق"}{" "}
          <span dir="ltr">{b.hotel.phone}</span> وأول ما يأكد اضغط «تم التأكيد». رقم التأكيد اختياري
          ويتضاف بعدين.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <TextField
            label={`${w.confirmNo} (اختياري)`}
            dir="ltr"
            value={conf}
            onChange={(e) => setConf(e.target.value)}
            maxLength={80}
          />
          <Button type="submit" disabled={confirm.isPending}>
            <CheckCircle2 className="size-4" />
            تم التأكيد من {w.party}
          </Button>
          <Button type="button" variant="ghost" className="text-bad" onClick={onCancel}>
            إلغاء الحجز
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
          {ourShare(b).ours > 0
            ? "حجز مؤكد — مطلوب تحصيل"
            : b.outstanding > 0
              ? "حجز مؤكد — التحصيل عند المورد"
              : "حجز مؤكد"}
          {b.hotel_confirmation_no && (
            <span className="ms-2 text-sm font-normal text-muted-foreground">
              {w.confirmNo} <span dir="ltr">{b.hotel_confirmation_no}</span>
            </span>
          )}
        </p>
        <p className="mb-3 text-sm text-muted-foreground">
          {arrived
            ? service
              ? "اليوم يوم الخدمة أو بعده: أكد أن الخدمة تم تنفيذها للعميل."
              : "اليوم يوم الوصول أو بعده: أكد أن نفس الغرف المتفق عليها تم تسكينها."
            : `${arrivalText(b.today, b.check_in)}. زر «${w.doneStep}» يظهر ${w.dayWord}.`}
        </p>
        {arrived && b.pending_transfers > 0 && (
          <p className="mb-2 flex items-center gap-2 rounded-md bg-warn/15 p-2 text-sm">
            <Clock className="size-4" />
            يوجد {b.pending_transfers === 1 ? "تحويل" : `${b.pending_transfers} تحويلات`} لم تؤكده
            الحسابات بعد؛ {w.doneStep} بعد التأكيد.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {arrived && (
            <Button onClick={onCheckIn} disabled={b.pending_transfers > 0}>
              <KeyRound className="size-4" />
              {w.doneAction}
            </Button>
          )}
          {!b.hotel_confirmation_no && <AddConfirmation b={b} onDone={onDone} />}
          <Button type="button" variant="ghost" className="text-bad" onClick={onCancel}>
            إلغاء الحجز
          </Button>
        </div>
      </div>
    );
  }
  if (b.stage === "checked_in") {
    const running = stillRunning(b);
    return (
      <p className="flex items-center gap-2 rounded-lg border border-good/40 bg-good/5 p-3 text-sm">
        <CheckCircle2 className="size-4 text-good" />
        {w.doneDone} {b.checked_in_at ? `في ${dateTimeAr(b.checked_in_at)}` : ""} —{" "}
        {running
          ? `قيد التنفيذ: التعديل متاح لحد ${dateAr(serviceEnd(b))}.`
          : "الخدمة خلصت (مكتملة) — لا يمكن تعديل الحجز."}
        {b.outstanding < 0 && " مطلوب رد الزيادة للعميل من الحسابات."}
        {b.outstanding > 0 && " متبقي تحصيل من العميل."}
        {b.outstanding === 0 && " الحساب مسدد بالكامل — حجز مكتمل."}
      </p>
    );
  }
  return <p className="rounded-lg border p-3 text-sm text-muted-foreground">الحجز ملغى.</p>;
}

/** The confirmation number, added after confirming without it. */
function AddConfirmation({ b, onDone }: { b: BookingDetail; onDone: () => void }) {
  const w = kindWords(b.kind);
  const [open, setOpen] = useState(false);
  const [no, setNo] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => setConfirmation(b.reservation_id, no.trim()),
    onSuccess: () => {
      toast.success("اتحفظ رقم التأكيد");
      setOpen(false);
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  if (!open)
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        أضف {w.confirmNo}
      </Button>
    );
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      <TextField
        label={w.confirmNo}
        dir="ltr"
        value={no}
        onChange={(e) => setNo(e.target.value)}
        maxLength={80}
        autoFocus
      />
      <Button type="submit" size="sm" disabled={save.isPending || !no.trim()}>
        حفظ
      </Button>
      <FormError message={error} />
    </form>
  );
}

/** Cancelling: the booking team decides what the customer pays and what the hotel / supplier keeps. */
export function CancelDialog({
  b,
  onDone,
  onClose,
}: {
  b: BookingDetail;
  onDone: () => void;
  onClose: () => void;
}) {
  const w = kindWords(b.kind);
  const [reason, setReason] = useState("");
  const [cfee, setCfee] = useState("0");
  const [sfee, setSfee] = useState("0");
  const [error, setError] = useState("");
  const c = parseFee(cfee) ?? 0;
  const s = parseFee(sfee) ?? 0;
  const back = Math.max(0, b.paid - c);
  const owes = Math.max(0, c - b.paid);
  const cost = b.service?.cost ?? null;
  const go = useMutation({
    mutationFn: () => {
      if (!reason.trim()) throw new Error("اكتب سبب الإلغاء");
      if (parseFee(cfee) === null || parseFee(sfee) === null)
        throw new Error("اكتب المبالغ بالأرقام (صفر لو مفيش)");
      return cancelSettle({
        id: b.reservation_id,
        reason: reason.trim(),
        customerFee: c,
        supplierFee: s,
      });
    },
    onSuccess: (r) => {
      toast.success(
        r.back_to_customer > 0
          ? `اتلغى الحجز — ${formatMoney(r.back_to_customer, r.currency)} رجعوا لرصيد العميل، والحسابات هتقرر في «الإلغاء»`
          : "اتلغى الحجز — الفلوس مستنية قرار الحسابات في «الإلغاء»",
      );
      onDone();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإلغاء"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>إلغاء الحجز {b.ref}</DialogTitle>
        <DialogDescription>
          الحجز هيتلغي على طول. اقترح العميل هيدفع كام غرامة و{w.party} هياخد كام — الحسابات أو
          المدير العام بيراجعوا ويقرروا فلوس العميل في «الإلغاء».
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            go.mutate();
          }}
        >
          <dl className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-md bg-muted/60 px-2 py-1.5">
              <dt className="text-muted-foreground">سعر الحجز</dt>
              <dd className="font-semibold tabular-nums">{formatMoney(b.due, b.currency)}</dd>
            </div>
            <div className="rounded-md bg-good/10 px-2 py-1.5">
              <dt className="text-muted-foreground">العميل دفع</dt>
              <dd className="font-semibold tabular-nums">{formatMoney(b.paid, b.currency)}</dd>
            </div>
            <div className="rounded-md bg-muted/60 px-2 py-1.5">
              <dt className="text-muted-foreground">التكلفة</dt>
              <dd className="font-semibold tabular-nums">
                {cost === null ? "—" : formatMoney(cost, b.currency)}
              </dd>
            </div>
          </dl>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={`غرامة على العميل (${b.currency})`}
              hint="صفر = مش هيدفع حاجة"
              inputMode="decimal"
              dir="ltr"
              value={cfee}
              onChange={(e) => setCfee(e.target.value)}
            />
            <TextField
              label={`${w.party} هياخد (${b.currency})`}
              hint="صفر = مش هياخد حاجة"
              inputMode="decimal"
              dir="ltr"
              value={sfee}
              onChange={(e) => setSfee(e.target.value)}
            />
          </div>
          <ul className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
            {back > 0 && (
              <li>
                يرجع للعميل <b className="tabular-nums">{formatMoney(back, b.currency)}</b> — بيتسجل
                رصيد ليه لحد ما الحسابات تقرر: يفضل رصيد ولا يترجعله.
              </li>
            )}
            {owes > 0 && (
              <li>
                العميل لسه عليه <b className="tabular-nums">{formatMoney(owes, b.currency)}</b>{" "}
                غرامة.
              </li>
            )}
            {back === 0 && owes === 0 && <li>حساب العميل مقفول على الحجز ده.</li>}
            <li>
              {w.party} هياخد <b className="tabular-nums">{formatMoney(s, b.currency)}</b>؛ لو
              دفعناله أكتر من كده الفرق بيبقى عليه لينا في كشف حسابه.
            </li>
            {s > c && (
              <li className="text-bad">
                تنبيه: {w.party} هياخد أكتر من غرامة العميل — الفرق خسارة على الشركة.
              </li>
            )}
          </ul>
          <TextField
            label="سبب الإلغاء"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              رجوع
            </Button>
            <Button type="submit" variant="destructive" disabled={go.isPending}>
              إلغاء الحجز
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreditPanel({ b }: { b: BookingDetail }) {
  const c = b.credit;
  const cells: [string, number, string | undefined][] = [
    ["الرصيد", c.balance, c.balance > 0 ? "text-good" : undefined],
    ["الحد الائتماني", c.limit, undefined],
    ["المستخدم", c.used, c.used > 0 ? "text-bad" : undefined],
    ["المتاح للحجز", c.headroom, c.headroom <= 0 ? "text-bad" : "text-good"],
  ];
  return (
    <div className="rounded-lg border border-primary/30 p-3 text-sm">
      <p className="mb-2 flex items-center gap-2 font-semibold">
        <Wallet className="size-4 text-primary" /> عميل كريديت — الرصيد والحد الائتماني
        {b.credit_approved_at && (
          <span className="rounded-full bg-good/10 px-2 text-xs font-normal text-good">
            وافقت الحسابات على التجاوز
          </span>
        )}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cells.map(([label, v, tone]) => (
          <div key={label} className="rounded-md bg-muted/50 p-2">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className={cn("font-semibold tabular-nums", tone)}>{formatMoney(v, c.currency)}</p>
          </div>
        ))}
      </div>
      {c.pending_deposits > 0 && (
        <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="size-3" /> شحن رصيد {formatMoney(c.pending_deposits, c.currency)}{" "}
          بانتظار تأكيد الحسابات (لا يُحتسب قبل التأكيد).
        </p>
      )}
    </div>
  );
}

export function ServiceEditor({
  b,
  editable,
  onSaved,
  inPage = false,
}: {
  b: BookingDetail;
  editable: boolean;
  onSaved: () => void;
  /** on the booking's page: always open, saved by the page's «احفظ التعديلات» (owner 2026-12-05) */
  inPage?: boolean;
}) {
  const sv = b.service;
  const { allows } = useAuth();
  const seeCost = allows("hotel_bookings.manage") || allows("supplier_costs.view");
  const [editingState, setEditing] = useState(false);
  const editing = inPage || editingState;
  const [date, setDate] = useState(sv?.date ?? "");
  // only text values are edited; objects the server keeps there (margin_floor) go back untouched
  const split = splitDetails(sv?.details);
  const savedText = split.text;
  const [details, setDetails] = useState<Record<string, string>>(savedText);
  const [persons, setPersons] = useState(String(sv?.persons ?? 1));
  const [names, setNames] = useState((sv?.guest_names ?? []).join("\n"));
  // extras and both discounts sit on top of the price typed below (owner 2026-12-11); only the booking team sees
  // the cost side, so only they edit them. The fields then show the price BEFORE them, and the server adds them back.
  const canAddons = seeCost && sv?.kind !== "hotel";
  const [stored] = useState<Addons>(() => addonsFromDetail(b));
  const st0 = addonsTotals(stored);
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const baseCost =
    sv?.cost == null ? "" : String(canAddons ? r2(sv.cost - st0.costDelta) : sv.cost);
  const baseSell =
    sv?.sell == null ? "" : String(canAddons ? r2(sv.sell - st0.sellDelta) : sv.sell);
  const [addons, setAddons] = useState<Addons>(stored);
  const [cost, setCost] = useState(baseCost);
  const [sell, setSell] = useState(baseSell);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  // a lower price than what he paid: the money goes back with a refund request, like a hotel (owner 2026-11-28)
  const shared = useSharedReason();
  const [refundNeed, setRefundNeed] = useState<number | null>(null);
  const [refund, setRefund] = useState<RefundInput>(emptyRefund);
  const save = useMutation({
    mutationFn: async () => {
      const c = parseAmount(cost);
      const p = parseAmount(sell);
      const n = Number(persons);
      if (!date) throw new Error("اختر تاريخ الخدمة");
      if (!Number.isInteger(n) || n < 1) throw new Error("عدد الأفراد غير صحيح");
      if (c === null || c < 0) throw new Error("أدخل التكلفة");
      if (p === null || p <= 0) throw new Error("أدخل سعر البيع");
      if (canAddons) {
        const ap = addonsProblem(addons);
        if (ap) throw new Error(ap);
      }
      const at = canAddons ? addonsTotals(addons) : null;
      if (at && (p + at.sellDelta < 0 || c + at.costDelta < 0))
        throw new Error("الخصم أكبر من السعر");
      if (p + (at?.sellDelta ?? 0) < c + (at?.costDelta ?? 0))
        throw new Error("سعر البيع لا يمكن أن يكون أقل من التكلفة");
      const why = reason.trim() || shared?.() || "";
      if (b.stage !== "awaiting" && !why) throw new Error("اكتب سبب التعديل");
      if (refundNeed !== null) {
        const why = refundProblem(refund);
        if (why) throw new Error(why);
      }
      return updateServiceBooking({
        id: b.reservation_id,
        date,
        details: {
          ...split.kept,
          ...details,
          ...(canAddons ? { addons_input: addonsPayload(addons) ?? {} } : {}),
        } as unknown as Record<string, string>,
        persons: n,
        guestNames: names
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean),
        cost: c,
        sell: p,
        reason: why,
        ...(refundNeed !== null ? { refund: refundPayload(refund) } : {}),
      });
    },
    onSuccess: (r) => {
      toast.success("تم حفظ التعديل" + refundOutcomeText(r, b.currency), { duration: 8000 });
      setEditing(false);
      setReason("");
      setRefundNeed(null);
      setRefund(emptyRefund);
      onSaved();
    },
    onError: (e) => {
      const msg = e instanceof Error ? e.message : "تعذر الحفظ";
      // the server says the new price gives money back: ask for the customer's account, then save again
      if (msg.includes("اختار حساب الرد")) {
        const m = /([\d.,]+)\s/.exec(msg.replace(/^[^\d]*/, ""));
        setRefundNeed(m ? Number(m[1]!.replace(/,/g, "")) : 0);
        setError(
          "السعر الجديد أقل من اللي العميل دفعه — اكتب حساب الرد تحت وأكّد التعهد، وبعدين احفظ تاني.",
        );
        return;
      }
      setError(msg);
    },
  });
  // a field typed then emptied is no change (owner's page: one wrong card would block every save)
  const filled = (x: Record<string, string>) =>
    JSON.stringify(
      Object.entries(x)
        .filter(([, v]) => (v ?? "").trim() !== "")
        .sort(([a], [b]) => a.localeCompare(b)),
    );
  const changed =
    date !== (sv?.date ?? "") ||
    filled(details) !== filled(savedText) ||
    persons !== String(sv?.persons ?? 1) ||
    names.trim() !== (sv?.guest_names ?? []).join("\n").trim() ||
    cost !== baseCost ||
    sell !== baseSell ||
    (canAddons &&
      JSON.stringify(addonsPayload(addons) ?? null) !==
        JSON.stringify(addonsPayload(stored) ?? null));
  const discard = () => {
    setDate(sv?.date ?? "");
    setDetails(savedText);
    setPersons(String(sv?.persons ?? 1));
    setNames((sv?.guest_names ?? []).join("\n"));
    setCost(baseCost);
    setSell(baseSell);
    setAddons(stored);
    setReason("");
    setError("");
    setRefundNeed(null);
    setRefund(emptyRefund);
  };
  useEditSlot(
    `service:${b.reservation_id}`,
    {
      label: `${kindLabel(sv?.kind ?? "other")} ${b.ref}`,
      dirty: inPage && editable && changed,
      problem:
        changed && b.stage !== "awaiting" && !reason.trim() && !shared
          ? `اكتب سبب تعديل ${kindLabel(sv?.kind ?? "other")} ${b.ref}`
          : null,
      ...(refundNeed !== null
        ? {
            extra: () => (
              <RefundPanel
                customerId={b.customer.id}
                amount={refundNeed || null}
                currency={b.currency}
                value={refund}
                onChange={setRefund}
              />
            ),
          }
        : {}),
      sig: JSON.stringify([refundNeed, refund]),
      save: async () => {
        setError("");
        try {
          await save.mutateAsync();
          return true;
        } catch {
          return false;
        }
      },
    },
    inPage,
  );
  if (!sv) return null;
  const fields = SERVICE_FIELDS[(sv.kind in SERVICE_FIELDS ? sv.kind : "other") as ServiceKindKey];
  return (
    <Block title="تفاصيل الخدمة" icon={<Briefcase className="size-4" />}>
      {!editing ? (
        <div className="space-y-2 text-sm">
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            <div className="flex gap-2">
              <dt className="text-muted-foreground">النوع:</dt>
              <dd>{kindLabel(sv.kind)}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-muted-foreground">المورد:</dt>
              <dd>
                <SupplierLink id={sv.supplier?.id} name={sv.supplier?.name} />
                {sv.supplier?.phone && (
                  <a href={`tel:${sv.supplier?.phone}`} dir="ltr" className="ms-2 text-primary">
                    {sv.supplier?.phone}
                  </a>
                )}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-muted-foreground">التاريخ:</dt>
              <dd>{dateAr(sv.date)}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-muted-foreground">عدد الأفراد:</dt>
              <dd>{sv.persons}</dd>
            </div>
            {fields
              .filter((f) => savedText[f.key])
              .map((f) => (
                <div key={f.key} className="flex gap-2">
                  <dt className="text-muted-foreground">{f.label}:</dt>
                  <dd dir={f.ltr ? "ltr" : undefined}>
                    {f.type === "date" ? dateAr(savedText[f.key] ?? "") : savedText[f.key]}
                  </dd>
                </div>
              ))}
            <div className="flex gap-2">
              <dt className="text-muted-foreground">سعر البيع:</dt>
              <dd className="font-semibold">{formatMoney(sv.sell, b.currency)}</dd>
            </div>
            {seeCost && sv.cost !== null && (
              <div className="flex gap-2">
                <dt className="text-muted-foreground">التكلفة:</dt>
                <dd>{formatMoney(sv.cost, b.currency)}</dd>
              </div>
            )}
            {sv.kind !== "hotel" && (b.addons?.extras?.length ?? 0) > 0 && (
              <div className="flex gap-2 sm:col-span-2">
                <dt className="text-muted-foreground">إضافات:</dt>
                <dd>
                  {b
                    .addons!.extras!.map(
                      (x) => `${x.name} (${formatMoney(Number(x.sell), b.currency)})`,
                    )
                    .join("، ")}
                </dd>
              </div>
            )}
            {sv.kind !== "hotel" && Number(b.addons?.customer_discount) > 0 && (
              <div className="flex gap-2 sm:col-span-2">
                <dt className="text-muted-foreground">خصم للعميل:</dt>
                <dd>
                  {formatMoney(Number(b.addons!.customer_discount), b.currency)}
                  {b.addons!.customer_discount_reason
                    ? ` — ${b.addons!.customer_discount_reason}`
                    : ""}
                </dd>
              </div>
            )}
            {seeCost && sv.kind !== "hotel" && Number(b.addons_cost?.supplier_discount) > 0 && (
              <div className="flex gap-2 sm:col-span-2">
                <dt className="text-muted-foreground">خصم من المورد:</dt>
                <dd>
                  {formatMoney(Number(b.addons_cost!.supplier_discount), b.currency)}
                  {b.addons_cost!.supplier_discount_reason
                    ? ` — ${b.addons_cost!.supplier_discount_reason}`
                    : ""}
                </dd>
              </div>
            )}
          </dl>
          {sv.guest_names.length > 0 && (
            <p>
              <span className="text-muted-foreground">المسافرون: </span>
              {sv.guest_names.join("، ")}
            </p>
          )}
          {editable && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              تعديل الخدمة
            </Button>
          )}
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="تاريخ الخدمة"
              type="date"
              dir="ltr"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
            <TextField
              label="عدد الأفراد"
              type="number"
              min={1}
              dir="ltr"
              value={persons}
              onChange={(e) => setPersons(e.target.value)}
              required
            />
            {fields.map((f) => (
              <TextField
                key={f.key}
                label={f.label}
                type={f.type ?? "text"}
                dir={f.ltr ? "ltr" : undefined}
                value={details[f.key] ?? ""}
                onChange={(e) => setDetails((d) => ({ ...d, [f.key]: e.target.value }))}
              />
            ))}
            <TextField
              label={`التكلفة (${b.currency})`}
              inputMode="decimal"
              dir="ltr"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              required
            />
            <TextField
              label={`سعر البيع (${b.currency})`}
              inputMode="decimal"
              dir="ltr"
              value={sell}
              onChange={(e) => setSell(e.target.value)}
              required
            />
          </div>
          {canAddons && (
            <AddonsBox value={addons} onChange={setAddons} currency={b.currency} who="المورد" />
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-medium">أسماء المسافرين (اسم في كل سطر)</span>
            <textarea
              aria-label="أسماء المسافرين"
              className="min-h-20 w-full rounded-md border bg-background p-2"
              value={names}
              onChange={(e) => setNames(e.target.value)}
            />
          </label>
          {b.stage !== "awaiting" && (!inPage || changed) && (
            <TextField
              label="سبب التعديل"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
          )}
          {refundNeed !== null && (
            <RefundPanel
              customerId={b.customer.id}
              amount={refundNeed || null}
              currency={b.currency}
              value={refund}
              onChange={setRefund}
            />
          )}
          <FormError message={error} />
          {inPage && changed && (
            <Button type="button" size="sm" variant="outline" onClick={discard}>
              الغي تعديل الخدمة دي
            </Button>
          )}
          {!inPage && (
            <div className="flex gap-2">
              <Button type="submit" disabled={save.isPending}>
                {refundNeed !== null ? "احفظ التعديل واطلب الرد" : "حفظ"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                إلغاء
              </Button>
            </div>
          )}
        </form>
      )}
    </Block>
  );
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
  /** children's ages per room */
  kids: KidAges[];
};
const sizeKids = (kids: KidAges[], qty: number): KidAges[] =>
  Array.from({ length: Math.max(0, qty) }, (_, i) => [...(kids[i] ?? [])]);
const kidsKey = (kids: KidAges[]) => JSON.stringify(readyAges(kids) ?? kids);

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
        kids: sizeKids(r.child_ages ?? [], r.qty),
      })),
    [b.rooms],
  );
  const roomTypes = useQuery({ ...roomTypesQuery, enabled: editable });
  const maxKids = (id: string) =>
    b.rooms.find((r) => r.room_type_id === id)?.max_children ??
    roomTypes.data?.find((t) => t.id === id)?.max_children ??
    2;
  // price note for each booked child (unchanged rooms only)
  const bookedPrice = (code: string, roomNo: number, ages: KidAges): (string | null)[] => {
    const pool = (b.children?.lines ?? []).filter(
      (x) => x.room_code === code && x.room_no === roomNo,
    );
    return ages.map((a) => {
      const i = pool.findIndex((x) => x.age === a);
      if (a === null || i < 0) return null;
      const x = pool.splice(i, 1)[0]!;
      return x.sell === 0 ? "مجاني" : formatMoney(x.sell, b.currency);
    });
  };
  const [lines, setLines] = useState<EditLine[]>(initial);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  useEffect(() => setLines(initial), [initial]);
  // «كل الغرف باسم مستلم واحد»: one receiver typed once for every room
  const roomCount = lines.reduce((a, l) => a + l.qty, 0);
  const allNames = lines.flatMap((l) => l.names.slice(0, l.qty).map((x) => x.trim()));
  const [oneName, setOneName] = useState(
    () => allNames.length > 1 && allNames[0] !== "" && allNames.every((x) => x === allNames[0]),
  );
  const fillAll = (name: string) =>
    setLines((s) => s.map((l) => ({ ...l, names: Array.from({ length: l.qty }, () => name) })));
  const one = oneName ? (allNames[0] ?? "") : "";

  const hotelTypes = roomTypesOf(
    catalog.data?.find((h) => h.id === b.hotel.id) ?? ({ room_types: [] } as never),
  );
  const addable = hotelTypes.filter((t) => !lines.some((l) => l.room_type_id === t.id));
  const qtyChanged = lines.some(
    (l) => l.qty !== (initial.find((i) => i.room_type_id === l.room_type_id)?.qty ?? 0),
  );
  const kidsChanged = lines.some(
    (l) =>
      kidsKey(sizeKids(l.kids, l.qty)) !==
      kidsKey(initial.find((i) => i.room_type_id === l.room_type_id)?.kids ?? []),
  );
  const missingAge = lines.some((l) =>
    l.kids.slice(0, l.qty).some((k) => k.some((a) => a === null)),
  );
  const dirty =
    qtyChanged ||
    kidsChanged ||
    lines.some(
      (l) =>
        l.names.join("|") !==
        (initial.find((i) => i.room_type_id === l.room_type_id)?.names.join("|") ?? ""),
    );
  const preview = lines.reduce((s, l) => s + (l.unit ?? 0) * l.qty, 0);
  const extra = useMemo(
    () =>
      new Map(
        b.rooms.map((r) => [
          r.room_type_id,
          { phones: r.guest_phones ?? [], notes: r.guest_notes ?? [] },
        ]),
      ),
    [b.rooms],
  );
  const unknownPrice = lines.some((l) => l.unit === null && l.qty > 0);

  const save = useMutation({
    mutationFn: () => {
      if (!lines.some((l) => l.qty > 0)) throw new Error("الحجز يحتاج غرفة واحدة على الأقل");
      if (missingAge) throw new Error("اختر سن كل طفل");
      if ((qtyChanged || kidsChanged) && b.stage !== "awaiting" && !reason.trim())
        throw new Error("اكتب سبب تعديل الغرف");
      return setRooms(
        b.reservation_id,
        lines.map((l) => ({
          room_type_id: l.room_type_id,
          qty: l.qty,
          guest_names: fitNames(l.names, l.qty).map((x) => x.trim()),
          ...(kidsChanged ? { children: readyAges(sizeKids(l.kids, l.qty)) ?? [] } : {}),
        })),
        reason.trim(),
      );
    },
    onSuccess: () => {
      toast.success(
        qtyChanged ? "تم تعديل الغرف" : kidsChanged ? "تم تعديل الأطفال وسعرهم" : "تم حفظ الأسماء",
      );
      setReason("");
      onSaved();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  const update = (i: number, patch: Partial<EditLine>) =>
    setLines((s) =>
      s.map((l, j) =>
        j === i
          ? {
              ...l,
              ...patch,
              names: oneName
                ? Array.from({ length: patch.qty ?? l.qty }, () => one)
                : fitNames(patch.names ?? l.names, patch.qty ?? l.qty),
              kids: sizeKids(patch.kids ?? l.kids, patch.qty ?? l.qty),
            }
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
            <AlertTriangle className="size-3.5" /> ناقص أسماء مستلمين (مش لازمة للتسكين)
          </span>
        ) : undefined
      }
    >
      {b.kind === "hotel" && b.stage !== "cancelled" && (
        <RoomingListPanel b={b} canImport={editable} onSaved={onSaved} />
      )}
      {editable && roomCount > 1 && (
        <div className="mb-3 space-y-2 rounded-md border bg-muted/30 p-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-[var(--primary)]"
              checked={oneName}
              onChange={(e) => {
                setOneName(e.target.checked);
                if (e.target.checked) fillAll(allNames.find(Boolean) ?? b.customer.name ?? "");
              }}
            />
            كل الغرف باسم مستلم واحد
          </label>
          {oneName && (
            <Input
              aria-label="اسم المستلم لكل الغرف"
              value={one}
              maxLength={120}
              placeholder="اسم المستلم"
              className={cn("h-9 sm:max-w-sm", !one.trim() && "border-[oklch(0.75_0.12_65)]")}
              onChange={(e) => fillAll(e.target.value)}
            />
          )}
          {oneName && (
            <p className="text-xs text-muted-foreground">
              الاسم ده هيتسجل مستلم لكل الـ{roomCount} غرف. شيل العلامة لو عايز تكتب اسم لكل غرفة.
            </p>
          )}
        </div>
      )}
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
                {l.names.map((v, k) => {
                  const phone = extra.get(l.room_type_id)?.phones[k]?.trim();
                  const note = extra.get(l.room_type_id)?.notes[k]?.trim();
                  const more = (phone || note) && (
                    <p className="mt-0.5 truncate px-1 text-xs text-muted-foreground">
                      {phone && (
                        <span dir="ltr" className="tabular-nums">
                          {phone}
                        </span>
                      )}
                      {phone && note && " · "}
                      {note}
                    </p>
                  );
                  const kids = l.kids[k] ?? [];
                  const kidNotes = kidsChanged ? undefined : bookedPrice(l.code, k + 1, kids);
                  return editable ? (
                    <div key={k} className="space-y-1">
                      <Input
                        value={v}
                        maxLength={120}
                        disabled={oneName}
                        placeholder={`اسم مستلم الغرفة ${k + 1}`}
                        className={cn("h-8 text-sm", !v.trim() && "border-[oklch(0.75_0.12_65)]")}
                        onChange={(e) =>
                          update(i, {
                            names: l.names.map((x, z) => (z === k ? e.target.value : x)),
                          })
                        }
                      />
                      {more}
                      {b.kind === "hotel" && (
                        <ChildrenPicker
                          ages={kids}
                          max={maxKids(l.room_type_id)}
                          prices={kidNotes}
                          onChange={(nv) =>
                            update(i, { kids: l.kids.map((x, z) => (z === k ? nv : x)) })
                          }
                        />
                      )}
                    </div>
                  ) : (
                    <div key={k} className="rounded bg-muted/50 px-2 py-1 text-sm">
                      {k + 1}. {v || "—"}
                      {more}
                      {kids.length > 0 && (
                        <ChildrenPicker
                          ages={kids}
                          max={0}
                          disabled
                          prices={kidNotes}
                          onChange={() => undefined}
                        />
                      )}
                    </div>
                  );
                })}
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
                    kids: [[]],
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
          {kidsChanged && (
            <p className="rounded-md bg-lime/25 p-2 text-sm">
              سعر الأطفال هيتحسب من سياسة الفندق (السن وترتيب الطفل) عند الحفظ.
            </p>
          )}
          {qtyChanged && (
            <p className="rounded-md bg-muted p-2 text-sm">
              الإجمالي بعد التعديل:{" "}
              <b className="tabular-nums">{formatMoney(preview, b.currency)}</b>
              {unknownPrice && " + سعر الغرف الجديدة"} (الحالي {formatMoney(b.due, b.currency)}).
              {preview > b.due && b.stage !== "awaiting" && " الزيادة تنتقل إلى «حجز مؤكد تحصيل»."}
              {preview < b.paid && " العميل دفع أكثر؛ الزيادة تُرد له من الحسابات بعد التسكين."}
            </p>
          )}
          {(qtyChanged || kidsChanged) && b.stage !== "awaiting" && (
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
              {qtyChanged ? "حفظ تعديل الغرف" : kidsChanged ? "حفظ الأطفال" : "حفظ الأسماء"}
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
export function useAccountsFor(currency: string, anyCurrency = false) {
  const accounts = useQuery(accountsQuery);
  const methods = useQuery(methodsQuery);
  return {
    // payments may go into an account in another currency (today's rate); the booking's currency first
    accounts: (accounts.data ?? [])
      .filter((a) => anyCurrency || a.currency === currency)
      .sort((a, b) => Number(b.currency === currency) - Number(a.currency === currency)),
    methods: methods.data ?? [],
    error: accounts.error ?? methods.error,
    loading: !accounts.data || !methods.data,
  };
}

export function PaymentForm({
  b,
  onDone,
  sendAfter,
}: {
  b: BookingDetail;
  onDone: () => void;
  sendAfter?: boolean;
}) {
  const { accounts, methods, error: loadError, loading } = useAccountsFor(b.currency, true);
  const [key, setKey] = useState(newKey);
  const ours = ourShare(b);
  const [amount, setAmount] = useState(String(ours.ours > 0 ? ours.ours : ""));
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [ref, setRef] = useState("");
  const [receiver, setReceiver] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [error, setError] = useState("");
  // «العميل خصم 3%» (owner 2026-11-30): he pays the net, the tax closes the rest of the booking at once
  const custWht = useQuery({
    ...bookingCustWhtQuery(b.reservation_id),
    enabled: b.currency === "EGP",
  });
  const [whtOn, setWhtOn] = useState(false);
  const [whtRate, setWhtRate] = useState<CustRate>(3);
  const [whtKey, setWhtKey] = useState(newKey);
  const whtAllowed =
    b.currency === "EGP" && !!custWht.data?.can_apply && Number(custWht.data?.gross ?? 0) > 0;
  const whtTax = whtOn && whtAllowed ? custTax(custWht.data, whtRate) : 0;
  // «العميل ده بيخصم دايمًا» on his page (owner 2026-12-05): the box starts ticked at his rate, once
  const custSettings = useQuery({
    ...customerWhtDetailQuery(b.customer.id),
    enabled: whtAllowed,
  }).data?.settings;
  const whtPreset = useRef(false);
  const whtTouched = useRef(false);
  useEffect(() => {
    if (whtPreset.current || !whtAllowed || !custSettings) return;
    whtPreset.current = true;
    // never over what the employee already did in the form
    if (!custSettings.applies || whtTouched.current) return;
    const r = (CUST_RATES as number[]).includes(Number(custSettings.rate))
      ? (Number(custSettings.rate) as CustRate)
      : 3;
    setWhtOn(true);
    setWhtRate(r);
    setAmount(
      String(
        Math.round((Math.min(ours.ours, b.outstanding) - custTax(custWht.data, r)) * 100) / 100,
      ),
    );
  }, [whtAllowed, custSettings, custWht.data, ours.ours, b.outstanding]);
  const acc = accounts.find((a) => a.id === account);
  const kind = paymentKind(acc?.kind);
  const transferMethods = methods.filter((m) => m.kind !== "cash" && m.kind !== "hotel_direct");
  const cash = methods.find((m) => m.kind === "cash");
  // money into an account in another currency: typed in that currency, counted at today's rate
  const accCur = acc?.currency ?? b.currency;
  const crossed = accCur !== b.currency;
  const quote = useQuery({ ...quoteQuery(b.currency, accCur), enabled: crossed });
  const rate = crossed ? (quote.data ?? 0) : 1;
  const inBooking = (v: number) => (crossed ? toBooking(v, rate) : v);
  const pickAccount = (id: string) => {
    const next = accounts.find((a) => a.id === id);
    // switching currency: keep the same value in the new currency once its rate is known
    if (next && (next.currency ?? b.currency) !== accCur) setAmount("");
    setAccount(id);
  };

  const pay = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (!acc) throw new Error("اختر الحساب أو الخزينة");
      if (crossed && !(rate > 0))
        throw new Error("مفيش سعر صرف للعملة دي النهارده — اسأل الحسابات");
      if (whtTax > 0 && whtTax > ours.ours)
        throw new Error(
          `الباقي على الحجز أقل من الخصم (${formatMoney(whtTax, b.currency)}) — العميل دافع أكتر من الصافي`,
        );
      // more than what is left (owner 2026-12-07): allowed — the extra becomes the customer's balance
      if (sendAfter && !b.names_complete && !b.is_group)
        throw new Error("اكتب اسم مستلم كل غرفة واحفظ الأسماء أولًا");
      const m = kind === "cash" ? cash?.id : method;
      if (!m) throw new Error("اختر طريقة التحويل");
      if (kind === "transfer" && !ref.trim()) throw new Error("اكتب رقم التحويل");
      if (kind === "cash" && !receiver.trim()) throw new Error("اكتب اسم مستلم المبلغ في الخزينة");
      // the customer's withholding first: it lowers what is left, so the net payment fits
      if (whtTax > 0) await applyCustWht(whtKey, b.reservation_id, whtRate);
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
      const v = parseAmount(amount) ?? 0;
      const extra = Math.round((inBooking(v) - Math.max(b.outstanding, 0)) * 100) / 100;
      toast.success(
        (sendAfter
          ? `تم تسجيل الدفع وإرسال الحجز — ${kindWords(b.kind).confirmStage}`
          : "تم تسجيل الدفعة") +
          (extra > 0.05
            ? ` — ${formatMoney(extra, b.currency)} زيادة اتحطت رصيد لـ${b.customer.name}`
            : ""),
        extra > 0.05 ? { duration: 8000 } : {},
      );
      setKey(newKey());
      setWhtKey(newKey());
      setWhtOn(false);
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
    {
      label: whtTax > 0 ? "الصافي كامل" : "المبلغ كامل",
      v: Math.round((b.outstanding - whtTax) * 100) / 100,
    },
    { label: "مقدم 50%", v: Math.round((b.outstanding / 2) * 100) / 100 },
    { label: "مقدم 25%", v: Math.round((b.outstanding / 4) * 100) / 100 },
  ].map((q) => ({ ...q, v: crossed && rate > 0 ? toAccount(q.v, rate) : q.v }));
  const typed = parseAmount(amount);
  // above what is left (owner 2026-12-07): said right above the button, and again after saving
  const extraNow = typed !== null ? Math.round((inBooking(typed) - b.outstanding) * 100) / 100 : 0;
  const overOurs =
    typed !== null && ours.atSupplier > 0
      ? Math.round((Math.min(inBooking(typed), b.outstanding) - ours.ours) * 100) / 100
      : 0;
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
      {ours.atSupplier > 0 && (
        <p className="rounded-md bg-warn/15 p-2 text-sm">
          {formatMoney(ours.atSupplier, b.currency)} من الحجز ده بيحصّلها المورد من العميل مباشرة —
          سجّل هنا بس اللي بيتدفع عندنا (لحد {formatMoney(ours.ours, b.currency)}).
        </p>
      )}
      {accounts.length === 0 ? (
        <p className="rounded-md bg-bad/10 p-2 text-sm text-bad">
          مفيش حساب أو خزينة للدفع؛ تواصل مع المالية.
        </p>
      ) : (
        <>
          {whtAllowed && (
            <div className="space-y-2 rounded-md border border-sky-500/30 p-2 text-sm">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={whtOn}
                  onChange={(e) => {
                    whtTouched.current = true;
                    setWhtOn(e.target.checked);
                    const t = e.target.checked ? custTax(custWht.data, whtRate) : 0;
                    setAmount(
                      String(Math.round((Math.min(ours.ours, b.outstanding) - t) * 100) / 100),
                    );
                  }}
                />
                العميل خصم ضريبة من المنبع (خصم تحت حساب الضريبة)
              </label>
              {whtOn && (
                <>
                  <div className="flex gap-2">
                    {CUST_RATES.map((r) => (
                      <Button
                        key={r}
                        type="button"
                        size="sm"
                        variant={r === whtRate ? "default" : "outline"}
                        onClick={() => {
                          setWhtRate(r);
                          setAmount(
                            String(
                              Math.round(
                                (Math.min(ours.ours, b.outstanding) - custTax(custWht.data, r)) *
                                  100,
                              ) / 100,
                            ),
                          );
                        }}
                      >
                        {r}%
                      </Button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    الخصم {formatMoney(whtTax, b.currency)} من{" "}
                    {formatMoney(Number(custWht.data?.gross ?? 0), b.currency)} (شامل 14%) — بيقفل
                    الجزء ده من الحجز فورًا ويتسجل «لينا عند الضرايب». اكتب تحت اللي العميل حوّله
                    فعلًا.
                  </p>
                </>
              )}
            </div>
          )}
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
              label={`المبلغ (${accCur})`}
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => {
                whtTouched.current = true;
                setAmount(e.target.value);
              }}
              required
            />
            <SelectField
              label="الدفع تم على"
              value={account}
              onChange={(e) => pickAccount(e.target.value)}
              required
            >
              <option value="">اختر حساب الشركة أو الخزينة</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.kind === "cashbox" ? "خزينة" : a.kind === "wallet" ? "محفظة" : "حساب"}:{" "}
                  {a.name}
                  {a.bank_name ? ` — ${a.bank_name}` : ""} {a.account_number}
                  {a.currency !== b.currency ? ` (${a.currency})` : ""}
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
          {crossed && (
            <p className="rounded-md bg-sky-500/10 px-3 py-2 text-xs text-sky-900">
              {rate > 0 ? (
                <>
                  الحجز بالـ{b.currency} والدفع بالـ{accCur}: سعر النهارده{" "}
                  <b dir="ltr">
                    1 {b.currency} = {rate} {accCur}
                  </b>
                  {typed && typed > 0 ? (
                    <>
                      {" "}
                      — المبلغ ده بيتسجل{" "}
                      <b dir="ltr">{formatMoney(toBooking(typed, rate), b.currency)}</b> على الحجز.
                    </>
                  ) : null}
                </>
              ) : (
                "مفيش سعر صرف للعملة دي النهارده — اسأل الحسابات تسجّله من «أسعار الصرف»."
              )}
            </p>
          )}
          {extraNow > 0.05 ? (
            <p className="rounded-lg border border-warn/50 bg-warn/15 p-3 text-sm font-medium">
              ⚠ المبلغ ده أكبر من الباقي على الحجز ({formatMoney(b.outstanding, b.currency)}) — فيه{" "}
              <b className="tabular-nums">{formatMoney(extraNow, b.currency)}</b> زيادة هتتحط رصيد
              لـ
              {b.customer.name} عندنا (يتصرف له في أي وقت).
            </p>
          ) : (
            overOurs > 0.05 && (
              <p className="rounded-lg border border-warn/50 bg-warn/15 p-3 text-sm">
                المبلغ ده أكتر من اللي علينا نحصّله ({formatMoney(ours.ours, b.currency)}) بـ{" "}
                <b className="tabular-nums">{formatMoney(overOurs, b.currency)}</b> — هيتخصم من اللي
                متفق يتدفع عند المورد. لو العميل دفع عند المورد كمان، اكتب اللي دفعه هناك في خانة
                «دفع كام عند الفندق؟» والزيادة هتتحسب رصيد له.
              </p>
            )
          )}
          <Button type="submit" disabled={pay.isPending}>
            {sendAfter ? <Send className="size-4" /> : <Wallet className="size-4" />}
            {sendAfter ? `تسجيل الدفع والإرسال ${kindWords(b.kind).toParty}` : "تسجيل الدفعة"}
          </Button>
        </>
      )}
      <FormError message={error} />
    </form>
  );
}

function RefundForm({ b, onDone }: { b: BookingDetail; onDone: () => void }) {
  const { accounts, methods, error: loadError, loading } = useAccountsFor(b.currency, true);
  const [paid, setPaid] = useState("");
  const [fee, setFee] = useState("");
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
  const crossed = !!acc && (acc.currency ?? b.currency) !== b.currency;
  const refund = useMutation({
    mutationFn: () => {
      if (!acc) throw new Error("اختر الحساب أو الخزينة");
      const out = parseAmount(paid);
      if (crossed && !(out && out > 0))
        throw new Error(`اكتب المبلغ اللي خرج من الحساب بـ ${acc.currency}`);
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
        paid: crossed ? out : null,
        fee: kind === "transfer" ? (parseAmount(fee) ?? 0) : 0,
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
            onChange={(e) => {
              setAccount(e.target.value);
              setPaid("");
            }}
            required
          >
            <option value="">اختر الحساب أو الخزينة</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.kind === "cashbox" ? "خزينة" : "حساب"}: {a.name}
                {a.currency && a.currency !== b.currency ? ` (${a.currency})` : ""}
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
          {acc && kind === "transfer" && (
            <TextField
              label={`رسوم البنك (اختياري — ${acc.currency ?? b.currency})`}
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
            />
          )}
          {crossed && acc && (
            <CrossAmount
              amount={excess}
              currency={b.currency}
              accountCurrency={acc.currency ?? b.currency}
              value={paid}
              onChange={setPaid}
              direction="out"
            />
          )}
        </div>
        <Button type="submit" disabled={refund.isPending}>
          <Undo2 className="size-4" /> تسجيل رد {formatMoney(excess, b.currency)}
        </Button>
        <FormError message={error} />
      </form>
    </Block>
  );
}
