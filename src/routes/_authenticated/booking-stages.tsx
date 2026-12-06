import { useEffect, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  CalendarClock,
  CirclePlus,
  FileText,
  LayoutPanelLeft,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { OfferStudio } from "@/features/offers/OfferStudio";
import { useAuth } from "@/lib/auth";
import { todayCairo } from "@/features/finance/model";
import { AssignAllButton } from "@/features/hotel-bookings/AssignAllDialog";
import { NoAccess } from "@/features/master-data/components";
import { BookingFollowPage } from "@/features/new-booking/BookingFollow";
import { PipelineList, sectionCounts, useBoard } from "@/features/hotel-bookings/Pipeline";
import { PROCESS, SECTION_ORDER } from "@/features/hotel-bookings/model";
import { STAGE_TONE } from "@/features/hotel-bookings/BookingSheet";
import { BookingsWorkspace } from "@/features/bookings-workspace/BookingsWorkspace";
import type { StatusView } from "@/features/bookings-workspace/model";
import {
  groupBoard,
  hasOutstanding,
  inView,
  isUpcoming,
  type BookingPriority,
  type BookingView,
} from "@/features/hotel-bookings/sheet";

type SearchParams = {
  tab?: BookingView;
  open?: string;
  offers?: "1";
  priority?: BookingPriority;
  /** «تعديل سريع»: the booking open beside the list */
  quick?: string;
  /** the workspace's status view */
  st?: StatusView;
  /** the older sheet («الشيت») instead of the workspace */
  view?: "sheet";
};
const ST_VIEWS: StatusView[] = ["open", "all", "cancelled", ...SECTION_ORDER];
// «مكتملة» has its own page (/completed), so it is not a chip here
// no «حجز مبدئي» any more: every booking goes to the supplier right away (owner's decision 2026-11-12)
const VIEWS: BookingView[] = [
  "open",
  ...SECTION_ORDER.filter((k) => k !== "awaiting" && k !== "done"),
];
const PRIORITIES: BookingPriority[] = ["all", "newest", "upcoming", "due_soon", "unpaid"];

// «الحجوزات»: every booking (hotels and services) on one sheet. «الشغالة» shows every booking not
// finished yet with its stage as a column; a stage chip narrows it. A row opens the booking file as its
// own page (`?open=`): «إنشاء حجز» itself on the saved booking, plus what comes after booking — the
// services as cards, «تم التأكيد من المورد», hotel photos, add another hotel / service (2026-11-14).
export const Route = createFileRoute("/_authenticated/booking-stages")({
  validateSearch: (s: Record<string, unknown>): SearchParams => ({
    ...(typeof s["tab"] === "string" && (VIEWS as string[]).includes(s["tab"])
      ? { tab: s["tab"] as BookingView }
      : {}),
    ...(typeof s["open"] === "string" && /^[0-9a-f-]{36}$/i.test(s["open"])
      ? { open: s["open"] }
      : {}),
    ...(s["offers"] === "1" || s["offers"] === 1 ? { offers: "1" as const } : {}),
    ...(typeof s["priority"] === "string" && (PRIORITIES as string[]).includes(s["priority"])
      ? { priority: s["priority"] as BookingPriority }
      : {}),
    ...(typeof s["quick"] === "string" && /^[0-9a-f-]{36}$/i.test(s["quick"])
      ? { quick: s["quick"] }
      : {}),
    ...(typeof s["st"] === "string" && (ST_VIEWS as string[]).includes(s["st"])
      ? { st: s["st"] as StatusView }
      : {}),
    ...(s["view"] === "sheet" ? { view: "sheet" as const } : {}),
  }),
  head: () => ({
    meta: [
      { title: "الحجوزات — Valley X" },
      { name: "description", content: "كل الحجوزات (فنادق وخدمات) في شيت واحد." },
    ],
  }),
  component: BookingsPage,
});

function BookingsPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = useNavigate({ from: "/booking-stages" });
  const canManage = allows("hotel_bookings.manage");
  const canSee = canManage || allows("receipts.create") || allows("finance.view");
  const tab: BookingView = params.tab ?? (canManage ? "open" : "collect");
  const [search, setSearch] = useState("");
  const board = useBoard("all", "", canSee);
  const counts = sectionCounts(board.data);
  const groups = groupBoard(board.data ?? []);
  const today = todayCairo();
  const openGroups = groups.filter((g) => inView(g, "open"));
  const dueSoonCount = board.data
    ? openGroups.filter((g) => hasOutstanding(g) && isUpcoming(g, today)).length
    : null;
  const upcomingCount = board.data ? openGroups.filter((g) => isUpcoming(g, today)).length : null;
  const unpaidCount = board.data ? openGroups.filter(hasOutstanding).length : null;
  const priority: BookingPriority = params.priority ?? "all";
  const countOf = (v: BookingView) =>
    board.data ? groups.filter((g) => inView(g, v)).length : null;
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [params.open]);
  if (!canSee) return <NoAccess what="الحجوزات" />;
  const offersOpen = params.offers === "1";
  const setOffersOpen = (v: boolean) =>
    void navigate({
      search: (s): SearchParams => {
        const { offers: _drop, ...rest } = s;
        return v ? { ...rest, offers: "1" } : rest;
      },
    });
  const go = (next: {
    tab?: BookingView | undefined;
    open?: string | undefined;
    priority?: BookingPriority | undefined;
    quick?: string | undefined;
    st?: StatusView | undefined;
    view?: "sheet" | undefined;
  }) =>
    void navigate({
      search: (s): SearchParams => {
        const merged = { ...s, ...next };
        return {
          ...(merged.tab ? { tab: merged.tab } : {}),
          ...(merged.open ? { open: merged.open } : {}),
          ...(merged.priority && merged.priority !== "all" ? { priority: merged.priority } : {}),
          ...(merged.quick ? { quick: merged.quick } : {}),
          ...(merged.st && merged.st !== "open" ? { st: merged.st } : {}),
          ...(merged.view ? { view: merged.view } : {}),
        };
      },
    });
  const offersDialog = (
    <Dialog open={offersOpen} onOpenChange={setOffersOpen}>
      <DialogContent className="h-[96vh] max-h-[96vh] w-[98vw] max-w-[98vw] overflow-y-auto sm:max-w-[98vw]">
        <DialogTitle>إنشاء عروض</DialogTitle>
        <DialogDescription>
          اختار فندق أو برنامج عمرة، حدد تاريخ العرض والأسعار، وصدّره PDF للعملاء.
        </DialogDescription>
        {offersOpen && <OfferStudio />}
      </DialogContent>
    </Dialog>
  );

  if (params.open)
    return (
      <BookingFollowPage
        key={params.open}
        id={params.open}
        onBack={() => go({ open: undefined })}
      />
    );
  // «كل الحجوزات» as a workspace: the list + «تعديل سريع» beside it (owner 2026-12-06)
  if (params.view !== "sheet")
    return (
      <>
        <BookingsWorkspace
          status={params.st ?? "open"}
          priority={priority}
          quick={params.quick}
          onStatus={(v) => go({ st: v })}
          onPriority={(v) => go({ priority: v })}
          onQuick={(id) => go({ quick: id })}
          onFull={(id) => go({ open: id, quick: undefined })}
          onSheet={() => go({ view: "sheet", quick: undefined })}
          onOffers={() => setOffersOpen(true)}
          assign={canManage ? <AssignAllButton /> : null}
        />
        {offersDialog}
      </>
    );
  return (
    <>
      <section
        aria-label="ملخص إدارة الحجوزات"
        className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <h1 className="text-lg font-bold tracking-tight">إدارة الحجوزات</h1>
        <div className="flex flex-wrap items-center gap-2" aria-label="تنبيهات وأولويات الحجوزات">
          <button
            type="button"
            onClick={() => go({ tab: "open", open: undefined, priority: "due_soon" })}
            aria-pressed={tab === "open" && priority === "due_soon"}
            className={cn(
              "inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs transition-colors hover:bg-muted",
              tab === "open" && priority === "due_soon"
                ? "border-bad/70 ring-1 ring-bad/20"
                : "border-border/60",
            )}
          >
            <AlertTriangle className="size-3.5 text-bad" aria-hidden="true" />
            <span className="text-muted-foreground">وصول ≤ 7 أيام وعليه تحصيل</span>
            <b className="text-sm tabular-nums">{dueSoonCount ?? "—"}</b>
          </button>
          <button
            type="button"
            onClick={() => go({ tab: "open", open: undefined, priority: "upcoming" })}
            aria-pressed={tab === "open" && priority === "upcoming"}
            className={cn(
              "inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs transition-colors hover:bg-muted",
              tab === "open" && priority === "upcoming"
                ? "border-primary/70 ring-1 ring-primary/20"
                : "border-border/60",
            )}
          >
            <CalendarClock className="size-3.5 text-primary" aria-hidden="true" />
            <span className="text-muted-foreground">وصول خلال 7 أيام</span>
            <b className="text-sm tabular-nums">{upcomingCount ?? "—"}</b>
          </button>
          <button
            type="button"
            onClick={() => go({ tab: "open", open: undefined, priority: "unpaid" })}
            aria-pressed={tab === "open" && priority === "unpaid"}
            className={cn(
              "inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs transition-colors hover:bg-muted",
              tab === "open" && priority === "unpaid"
                ? "border-warn/70 ring-1 ring-warn/20"
                : "border-border/60",
            )}
          >
            <Wallet className="size-3.5 text-warn" aria-hidden="true" />
            <span className="text-muted-foreground">عليها مبالغ لم تُحصّل</span>
            <b className="text-sm tabular-nums">{unpaidCount ?? "—"}</b>
          </button>
        </div>
        {canManage && (
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => go({ view: undefined })}
            >
              <LayoutPanelLeft className="size-4" /> مساحة العمل
            </Button>
            <Link to="/new-booking" className={buttonVariants({ size: "sm" })}>
              <CirclePlus className="size-4" /> إنشاء حجز
            </Link>
            <Button type="button" size="sm" variant="outline" onClick={() => setOffersOpen(true)}>
              <FileText className="size-4" /> إنشاء عروض
            </Button>
            <AssignAllButton />
          </div>
        )}
      </section>
      <nav className="mb-2 flex flex-wrap gap-1.5 pb-1" aria-label="مراحل الحجز">
        {VIEWS.map((v) => {
          const active = v === tab;
          const count = v === "open" ? countOf("open") : v === "done" ? countOf("done") : counts[v];
          return (
            <button
              key={v}
              type="button"
              aria-pressed={active}
              onClick={() => go({ tab: v, open: undefined, priority: "all" })}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors sm:text-sm",
                active
                  ? "border-primary bg-primary-solid text-primary-foreground shadow-sm"
                  : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                v === "open" && !active && "text-foreground",
              )}
            >
              {v !== "open" && (
                <span
                  aria-hidden
                  className={cn("size-2 rounded-full", STAGE_TONE[v], "bg-current opacity-80")}
                />
              )}
              {v === "open" ? "الحجوزات الشغالة" : PROCESS[v].label}
              {count !== null && count > 0 && (
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                    active
                      ? "bg-primary-foreground/20"
                      : v === "refund" || v === "checkin"
                        ? "bg-bad/15 text-bad"
                        : "bg-muted",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <PipelineList
        kind="all"
        tab={tab}
        search={search}
        onSearch={setSearch}
        onOpen={(id) => go({ open: id })}
        selected={params.open}
        priority={priority}
        onPriority={(value) => go({ tab: "open", open: undefined, priority: value })}
      />
      {offersDialog}
    </>
  );
}
