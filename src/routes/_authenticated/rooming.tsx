import { ArrowRight, BedDouble } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Link, createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/ui";
import { useAuth } from "@/lib/auth";
import { NoAccess } from "@/features/master-data/components";
import { RoomingPage } from "@/features/manifest/RoomingPage";

// «التسكين الفعلي»: the page a manifest row opens (`?id=<reservation>`).
export const Route = createFileRoute("/_authenticated/rooming")({
  validateSearch: (s: Record<string, unknown>): { id?: string; leg?: "go" | "return" } =>
    typeof s["id"] === "string" && /^[0-9a-f-]{36}$/i.test(s["id"])
      ? { id: s["id"], ...(s["leg"] === "go" || s["leg"] === "return" ? { leg: s["leg"] } : {}) }
      : {},
  head: () => ({
    meta: [
      { title: "التسكين الفعلي — Valley X" },
      { name: "description", content: "تسجيل توزيع الغرف الفعلي للنزلاء على الحجز." },
      { property: "og:title", content: "التسكين الفعلي — Valley X" },
      { property: "og:description", content: "توزيع الغرف ومتابعة وصول النزلاء ومدفوعات الحجز." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RoomingRoute,
});

function RoomingRoute() {
  const { allows } = useAuth();
  const { id, leg } = Route.useSearch();
  if (!allows("hotel_bookings.manage")) return <NoAccess what="التسكين الفعلي" />;
  return (
    <>
      <div className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <BedDouble className="hidden size-7 shrink-0 text-primary sm:block" />
          <PageHeader title="التسكين الفعلي" description="توزيع الغرف ومتابعة وصول النزلاء" />
        </div>
        <Link to="/manifest" className={buttonVariants({ variant: "outline", size: "sm" })}>
          <ArrowRight className="size-4" />
          <span className="hidden sm:inline">رجوع لكشف الوصول</span>
          <span className="sm:hidden">رجوع</span>
        </Link>
      </div>
      {id ? (
        <RoomingPage id={id} {...(leg ? { leg } : {})} />
      ) : (
        <p className="text-sm text-muted-foreground">افتح حجز من كشف الوصول.</p>
      )}
    </>
  );
}
