import { useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { CirclePlus, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { OfferStudio } from "@/features/offers/OfferStudio";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import {
  BookingPage,
  PipelineList,
  sectionCounts,
  useBoard,
} from "@/features/hotel-bookings/Pipeline";
import { PROCESS, SECTION_ORDER, type SectionKey } from "@/features/hotel-bookings/model";

type SearchParams = { tab?: SectionKey; open?: string; offers?: "1" };

// Every booking (hotels and services) by stage of the process: مبدئي ← مستني المورد ← مؤكد ← وصول ← مكتملة.
export const Route = createFileRoute("/_authenticated/booking-stages")({
  validateSearch: (s: Record<string, unknown>): SearchParams => ({
    ...(typeof s["tab"] === "string" && (SECTION_ORDER as string[]).includes(s["tab"])
      ? { tab: s["tab"] as SectionKey }
      : {}),
    ...(typeof s["open"] === "string" && /^[0-9a-f-]{36}$/i.test(s["open"])
      ? { open: s["open"] }
      : {}),
    ...(s["offers"] === "1" || s["offers"] === 1 ? { offers: "1" as const } : {}),
  }),
  head: () => ({
    meta: [
      { title: "الحجوزات — Valley X" },
      { name: "description", content: "كل الحجوزات (فنادق وخدمات) حسب مرحلتها." },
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
  const tab: SectionKey = params.tab ?? (canManage ? "awaiting" : "collect");
  const [search, setSearch] = useState("");
  const board = useBoard("all", "", canSee);
  const counts = sectionCounts(board.data);
  if (!canSee) return <NoAccess what="الحجوزات" />;
  const offersOpen = params.offers === "1";
  const setOffersOpen = (v: boolean) =>
    void navigate({
      search: (s): SearchParams => {
        const { offers: _drop, ...rest } = s;
        return v ? { ...rest, offers: "1" } : rest;
      },
    });
  const go = (next: { tab?: SectionKey | undefined; open?: string | undefined }) =>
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
      <BookingPage
        id={params.open}
        onBack={() => go({ open: undefined })}
        onOpen={(id) => go({ open: id })}
      />
    );

  return (
    <>
      <PageHeader
        title={PROCESS[tab].label}
        description="كل الحجوزات (فنادق وخدمات) ماشية بالترتيب: مبدئي ← مستني المورد ← مؤكد ← وصول / تنفيذ ← مكتملة."
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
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
      <nav
        className="mb-4 flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
        aria-label="مراحل الحجز"
      >
        {SECTION_ORDER.map((t, i) => {
          const active = t === tab;
          const count = counts[t];
          return (
            <button
              key={t}
              type="button"
              onClick={() => go({ tab: t, open: undefined })}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span className="text-xs opacity-70 tabular-nums">{i + 1}</span>
              {PROCESS[t].label}
              {count !== null && count > 0 && (
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                    active
                      ? "bg-primary-foreground/20"
                      : t === "refund" || t === "checkin"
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
