import { useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { CirclePlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import {
  BookingDialog,
  PipelineList,
  sectionCounts,
  useBoard,
} from "@/features/hotel-bookings/Pipeline";
import { SECTION_ORDER, sectionLabel, type SectionKey } from "@/features/hotel-bookings/model";

type Tab = "services" | SectionKey;
type SearchParams = { tab?: Tab; open?: string };
const TABS: Tab[] = ["services", ...SECTION_ORDER];

export const Route = createFileRoute("/_authenticated/service-bookings")({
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
      { title: "حجوزات أخرى — Valley X" },
      {
        name: "description",
        content:
          "حجز الطيران والحج والعمرة والتأشيرات والنقل للعملاء ومتابعة الحجز حتى تنفيذ الخدمة.",
      },
    ],
  }),
  component: ServiceBookingsPage,
});

function ServiceBookingsPage() {
  const { allows } = useAuth();
  const params = Route.useSearch();
  const navigate = useNavigate({ from: "/service-bookings" });
  const canManage = allows("hotel_bookings.manage");
  const canSee = canManage || allows("receipts.create") || allows("finance.view");
  // «services» was the old booking tab; new bookings are made on /new-booking
  const tab: SectionKey =
    !params.tab || params.tab === "services" ? (canManage ? "awaiting" : "refund") : params.tab;
  const [search, setSearch] = useState("");
  const board = useBoard("service", "", canSee);
  const counts = sectionCounts(board.data);
  if (!canSee) return <NoAccess what="الحجوزات الأخرى" />;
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
  const tabs: SectionKey[] = SECTION_ORDER;

  return (
    <>
      <PageHeader
        title="حجوزات أخرى"
        description="تابع حجوزات الطيران والحج والعمرة والتأشيرات والنقل: انتظار التأكيد ← تأكيد من المورد ← حجز مؤكد ← تنفيذ الخدمة. الحجز الجديد من «حجز جديد»."
        actions={
          canManage ? (
            <Link to="/new-booking" className={buttonVariants()}>
              <CirclePlus className="size-4" /> حجز جديد
            </Link>
          ) : null
        }
      />
      <nav
        className="mb-4 flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
        aria-label="أقسام الحجوزات الأخرى"
      >
        {tabs.map((t) => {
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
                  ? "bg-primary-solid text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {sectionLabel(t, "service")}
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
        kind="service"
        tab={tab}
        search={search}
        onSearch={setSearch}
        onOpen={(id) => go({ open: id })}
      />

      {params.open && <BookingDialog id={params.open} onClose={() => go({ open: undefined })} />}
    </>
  );
}
