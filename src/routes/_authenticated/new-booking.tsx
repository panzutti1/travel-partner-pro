import { SectionBanner } from "@/features/customers/ProfileArt";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { NewBookingPage, type WebStart } from "@/features/new-booking/NewBookingPage";
import { StartOverSlot } from "@/features/new-booking/StartOver";
import { customerProfileQuery } from "@/features/customers/api";
import { newPax, nextKey } from "@/features/new-booking/model";
import { emptyHotel } from "@/features/new-booking/HotelLineCard";
import { roomTypesQuery } from "@/features/master-data/api";
import { webRequestsQuery } from "@/features/website/api";
import { requestPrefill, requestSummary } from "@/features/website/model";

// ?web=<request id>: a booking request from the B2B site («طلبات الموقع» → «حوّله لحجز»).
// ?customer=<party id>: «حجز جديد ليه» from the customer page (the customer is picked already).
type Search = { web?: string; customer?: string };

export const Route = createFileRoute("/_authenticated/new-booking")({
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s["web"] === "string" && s["web"]
      ? { web: s["web"] }
      : typeof s["customer"] === "string" && s["customer"]
        ? { customer: s["customer"] }
        : {},
  head: () => ({
    meta: [
      { title: "حجز جديد — Valley X" },
      {
        name: "description",
        content: "احجز فندق ونقل وطيران وتأشيرة وحج وعمرة لعميل واحد ومسافرينه من صفحة واحدة.",
      },
    ],
  }),
  component: NewBookingRoute,
});

function NewBookingRoute() {
  const { allows } = useAuth();
  const { web, customer } = Route.useSearch();
  if (!allows("hotel_bookings.manage")) return <NoAccess what="حجز جديد" />;
  return (
    <>
      <SectionBanner name="booking-banner-wing" />
      <PageHeader
        title="حجز جديد"
        description="اختار الخدمة ← العميل ← المسافرين ← احجز. كل خدمة بتنزل حجز في المتابعة والحسابات."
        actions={<StartOverSlot />}
      />
      {web ? (
        <FromWebRequest id={web} />
      ) : customer ? (
        <ForCustomer id={customer} />
      ) : (
        <NewBookingPage />
      )}
    </>
  );
}

function FromWebRequest({ id }: { id: string }) {
  const reqs = useQuery(webRequestsQuery(""));
  const types = useQuery(roomTypesQuery);
  if (reqs.isLoading || types.isLoading) return <Loading label="جارٍ تحميل الطلب" />;
  const r = reqs.data?.rows.find((x) => x.id === id);
  if (!r) return <NewBookingPage />;
  const p = requestPrefill(
    r,
    (types.data ?? []).map((t) => ({
      id: t.id,
      name: t.name_ar,
      code: t.code,
      occupancy: t.base_occupancy,
    })),
    { pax: newPax, hotel: emptyHotel, key: nextKey },
  );
  const start: WebStart = {
    id: r.id,
    ref: r.ref,
    company: r.company_name,
    phone: r.phone,
    pax: p.pax,
    line: p.line,
    notes: p.notes,
    summary: [r.item_title, requestSummary(r)].filter(Boolean).join(" · "),
  };
  return <NewBookingPage key={r.id} web={start} />;
}

function ForCustomer({ id }: { id: string }) {
  const q = useQuery(customerProfileQuery(id));
  if (q.isLoading) return <Loading label="جارٍ تحميل العميل" />;
  const p = q.data?.party;
  if (!p) return <NewBookingPage />;
  const phone = q.data?.contacts.find((c) => c.phone)?.phone ?? "";
  return (
    <NewBookingPage
      key={p.id}
      forCustomer={{
        id: p.id,
        name: p.name,
        phone,
        individual: p.is_individual,
        ...(p.kind ? { kind: p.kind } : {}),
      }}
    />
  );
}
