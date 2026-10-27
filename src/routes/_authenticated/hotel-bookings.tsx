import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Hotel } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { HotelCatalog } from "@/features/hotel-bookings/HotelCatalog";
import {
  BookingDialog,
  PipelineList,
  sectionCounts,
  useBoard,
} from "@/features/hotel-bookings/Pipeline";
import { SECTION_ORDER, sectionLabel, type SectionKey } from "@/features/hotel-bookings/model";

type Tab = "hotels" | SectionKey;
type SearchParams = { tab?: Tab; open?: string };
const TABS: Tab[] = ["hotels", ...SECTION_ORDER];

export const Route = createFileRoute("/_authenticated/hotel-bookings")({
  validateSearch: (s: Record<string, unknown>): SearchParams => ({
    ...(typeof s["tab"] === "string" && (TABS as string[]).includes(s["tab"])
      ? { tab: s["tab"] as Tab }
      : {}),
    ...(typeof s["open"] === "string" && /^[0-9a-f-]{36}$/i.test(s["open"])
      ? { open: s["open"] }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "حجز فنادق — Valley X" },
      {
        name: "description",
        content: "احجز الفنادق للعملاء وتابع الحجز من انتظار التأكيد حتى التسكين.",
      },
    ],
  }),
  component: HotelBookingsPage,
});

function HotelBookingsPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = useNavigate({ from: "/hotel-bookings" });
  const canManage = allows("hotel_bookings.manage");
  const canSee = canManage || allows("receipts.create") || allows("finance.view");
  const tab: Tab = params.tab ?? (canManage ? "hotels" : "refund");
  const [search, setSearch] = useState("");
  const board = useBoard("hotel", "", canSee);
  const counts = sectionCounts(board.data);
  if (!canSee) return <NoAccess what="حجز الفنادق" />;
  const go = (next: { tab?: Tab | undefined; open?: string | undefined }) =>
    void navigate({
      search: (s): SearchParams => {
        const merged = { ...s, ...next };
        return {
          ...(merged.tab ? { tab: merged.tab } : {}),
          ...(merged.open ? { open: merged.open } : {}),
        };
      },
    });
  const tabs: Tab[] = canManage ? TABS : SECTION_ORDER;

  return (
    <>
      <PageHeader
        title="حجز فنادق"
        description="اختر الفندق، حدد التاريخ والغرف واحجز للعميل، ثم تابع الحجز: انتظار التأكيد ← تأكيد من الفندق ← حجز مؤكد ← تسكين."
      />
      <nav
        className="mb-4 flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
        aria-label="أقسام حجز الفنادق"
      >
        {tabs.map((t) => {
          const active = t === tab;
          const count = t === "hotels" ? null : counts[t];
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
              {t === "hotels" && <Hotel className="size-4" />}
              {t === "hotels" ? "الفنادق" : sectionLabel(t, "hotel")}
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

      {tab === "hotels" ? (
        <HotelCatalog onBooked={(id) => go({ tab: "awaiting", open: id })} />
      ) : (
        <PipelineList
          kind="hotel"
          tab={tab}
          search={search}
          onSearch={setSearch}
          onOpen={(id) => go({ open: id })}
        />
      )}

      {params.open && <BookingDialog id={params.open} onClose={() => go({ open: undefined })} />}
    </>
  );
}
