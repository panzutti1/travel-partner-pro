import { createFileRoute } from "@tanstack/react-router";
import { useRows } from "@/lib/data";
import { date } from "@/lib/format";
import { Party, PrintDoc, PrintState } from "@/components/print/PrintDoc";

export const Route = createFileRoute("/print/voucher/$id")({
  head: () => ({ meta: [
    { title: "Hotel voucher — Valley X" },
    { name: "description", content: "Valley X hotel voucher workspace for travel operations." },
    { property: "og:title", content: "Hotel voucher — Valley X" },
    { property: "og:description", content: "Valley X hotel voucher workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: VoucherPrint,
});

type B = {
  id: string;
  ref: string;
  check_in: string;
  check_out: string;
  nights: number;
  room_type: string;
  meal_plan: string;
  rooms: number;
  adults: number;
  children: number;
  guest_names: string;
  special_requests: string;
  reservation_status: string;
  sales_status: string;
  hotel_confirmation_ref: string | null;
  hotel_confirmed_at: string | null;
  client: { name: string } | null;
  hotel: { name: string; destination: string; address: string; phone: string; email: string } | null;
};

function VoucherPrint() {
  const { id } = Route.useParams();
  const q = useRows<B>(
    "bookings",
    "bookings",
    `select=id,ref,check_in,check_out,nights,room_type,meal_plan,rooms,adults,children,guest_names,special_requests,reservation_status,sales_status,hotel_confirmation_ref,hotel_confirmed_at,client:clients(name),hotel:hotels(name,destination,address,phone,email)&id=eq.${id}`,
  );
  const b = q.data?.[0];
  if (!b) return <PrintState loading={q.isLoading} error={q.error} missing />;
  const valid = b.reservation_status === "confirmed" && b.sales_status === "approved";
  return (
    <PrintDoc
      title="Hotel voucher"
      number={b.ref}
      meta={[
        ["Hotel confirmation", b.hotel_confirmation_ref ?? "—"],
        ["Issued", date(b.hotel_confirmed_at)],
      ]}
      watermark={valid ? undefined : b.sales_status === "cancelled" ? "CANCELLED" : "NOT CONFIRMED"}
    >
      <div className="mb-6 grid grid-cols-2 gap-6">
        <Party
          label="Hotel"
          name={b.hotel?.name ?? "—"}
          lines={[b.hotel?.address || b.hotel?.destination, [b.hotel?.phone, b.hotel?.email].filter(Boolean).join(" · ")]}
        />
        <Party label="Booked for" name={b.client?.name ?? "—"} lines={[]} />
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-md border border-neutral-300 p-5 sm:grid-cols-3">
        <Item k="Check-in" v={date(b.check_in)} big />
        <Item k="Check-out" v={date(b.check_out)} big />
        <Item k="Nights" v={String(b.nights)} big />
        <Item k="Rooms" v={`${b.rooms} × ${b.room_type}`} />
        <Item k="Meal plan" v={b.meal_plan} />
        <Item k="Guests" v={`${b.adults} adult${b.adults === 1 ? "" : "s"}${b.children ? `, ${b.children} children` : ""}`} />
      </dl>

      <div className="mt-5">
        <div className="text-[11px] uppercase tracking-wide text-neutral-500">Guest names</div>
        <p className="mt-1 whitespace-pre-line">{b.guest_names || "—"}</p>
      </div>
      {b.special_requests && (
        <div className="mt-4">
          <div className="text-[11px] uppercase tracking-wide text-neutral-500">Special requests</div>
          <p className="mt-1 whitespace-pre-line">{b.special_requests}</p>
        </div>
      )}

      <div className="mt-8 rounded-md bg-neutral-50 p-4 text-[12px] text-neutral-700">
        <p className="font-medium">To the hotel</p>
        <p className="mt-1">
          Please accommodate the guests above as confirmed under reference {b.hotel_confirmation_ref ?? "—"}. The accommodation and meal plan
          listed are settled by us under our agreement. Extras not listed on this voucher are paid by the guests directly at the hotel.
        </p>
      </div>
      <p className="mt-4 text-[12px] text-neutral-600">Guests: please present this voucher with your ID or passport at check-in.</p>
    </PrintDoc>
  );
}

function Item({ k, v, big }: { k: string; v: string; big?: boolean }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-neutral-500">{k}</dt>
      <dd className={big ? "mt-0.5 text-[16px] font-semibold" : "mt-0.5"}>{v}</dd>
    </div>
  );
}
