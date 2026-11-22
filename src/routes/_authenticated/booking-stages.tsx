import { SectionBanner } from "@/features/customers/ProfileArt";
import { useEffect, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { CirclePlus, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { OfferStudio } from "@/features/offers/OfferStudio";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { AssignAllButton } from "@/features/hotel-bookings/AssignAllDialog";
import { NoAccess } from "@/features/master-data/components";
import { BookingFollowPage } from "@/features/new-booking/BookingFollow";
import { PipelineList, sectionCounts, useBoard } from "@/features/hotel-bookings/Pipeline";
import { PROCESS, SECTION_ORDER } from "@/features/hotel-bookings/model";
import { STAGE_TONE } from "@/features/hotel-bookings/BookingSheet";
import { groupBoard, inView, type BookingView } from "@/features/hotel-bookings/sheet";

type SearchParams = { tab?: BookingView; open?: string; offers?: "1" };
// no «حجز مبدئي» any more: every booking goes to the supplier right away (owner's decision 2026-11-12)
const VIEWS: BookingView[] = ["open", ...SECTION_ORDER.filter((k) => k !== "awaiting")];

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
  const go = (next: { tab?: BookingView | undefined; open?: string | undefined }) =>
    void navigate({
      search: (s): SearchParams => {
        const merged = { ...s, ...next };
        return {
          ...(merged.tab ? { tab: merged.tab } : {}),
          ...(merged.open ? { open: merged.open } : {}),
        };
      },
    });

  if (params.open)
    return (
      <BookingFollowPage
        key={params.open}
        id={params.open}
        onBack={() => go({ open: undefined })}
      />
    );
  return (
    <>
      <SectionBanner name="bookings-airport-terminal" className="!mb-2 !h-10 lg:!h-12" />
      <PageHeader
        title="الحجوزات"
        description="اضغط على أي حجز لفتح ملفه والتفاصيل."
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <AssignAllButton />
              <Button type="button" variant="outline" onClick={() => setOffersOpen(true)}>
                <FileText className="size-4" /> إنشاء عروض
              </Button>
              <Link to="/new-booking" className={buttonVariants()}>
                <CirclePlus className="size-4" /> إنشاء حجز
              </Link>
            </div>
          ) : null
        }
      />
      <nav className="mb-2 flex flex-wrap gap-1.5 pb-1" aria-label="مراحل الحجز">
        {VIEWS.map((v) => {
          const active = v === tab;
          const count = v === "open" ? countOf("open") : v === "done" ? countOf("done") : counts[v];
          return (
            <button
              key={v}
              type="button"
              aria-pressed={active}
              onClick={() => go({ tab: v, open: undefined })}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors sm:text-sm",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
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
      />
      <Dialog open={offersOpen} onOpenChange={setOffersOpen}>
        <DialogContent className="h-[96vh] max-h-[96vh] w-[98vw] max-w-[98vw] overflow-y-auto sm:max-w-[98vw]">
          <DialogTitle>إنشاء عروض</DialogTitle>
          <DialogDescription>
            اختار فندق أو برنامج عمرة، حدد تاريخ العرض والأسعار، وصدّره PDF للعملاء.
          </DialogDescription>
          {offersOpen && <OfferStudio />}
        </DialogContent>
      </Dialog>
    </>
  );
}
