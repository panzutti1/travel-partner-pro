import type { ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useRows } from "@/lib/data";
import { date, money, PRICING_UNIT } from "@/lib/format";
import { Party, PrintDoc, PrintState, PrintTable, Totals } from "@/components/print/PrintDoc";

export const Route = createFileRoute("/print/document/$id")({
  head: () => ({ meta: [
    { title: "Invoice — Valley X" },
    { name: "description", content: "Valley X invoice workspace for travel operations." },
    { property: "og:title", content: "Invoice — Valley X" },
    { property: "og:description", content: "Valley X invoice workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: DocumentPrint,
});

type Details = {
  entry_type: "booking_charge" | "adjustment" | "reversal";
  booking_ref: string;
  hotel: string;
  destination: string;
  room_type: string;
  meal_plan: string;
  check_in: string;
  check_out: string;
  nights: number;
  rooms: number;
  adults: number;
  children: number;
  guest_names: string;
  pricing_unit: string;
  units: number;
  unit_price: number;
  discount: number;
  booking_total: number;
  prepaid_applied: number;
  penalty: number | null;
  note: string;
};
type Doc = {
  id: string;
  kind: "invoice" | "credit_note";
  number: string;
  issue_date: string;
  due_date: string | null;
  amount: number;
  currency: string;
  description: string;
  details: Partial<Details>;
  client: { name: string; code: string; tax_id: string; registration_no: string; billing_address: string; email: string; phone: string } | null;
};

function DocumentPrint() {
  const { id } = Route.useParams();
  const q = useRows<Doc>(
    "documents",
    "customer_documents",
    `select=*,client:clients(name,code,tax_id,registration_no,billing_address,email,phone)&id=eq.${id}`,
  );
  const d = q.data?.[0];
  if (!d) return <PrintState loading={q.isLoading} error={q.error} missing />;
  const x = d.details ?? {};
  const cur = d.currency;
  const isInvoice = d.kind === "invoice";
  const stay = x.hotel
    ? `${x.hotel}${x.destination ? `, ${x.destination}` : ""} · ${x.rooms} × ${x.room_type}, ${x.meal_plan} · ${date(x.check_in)} to ${date(x.check_out)} (${x.nights} night${x.nights === 1 ? "" : "s"})`
    : d.description;
  const guests = x.adults != null ? `${x.adults} adult${x.adults === 1 ? "" : "s"}${x.children ? `, ${x.children} children` : ""}` : "";

  let rows: ReactNode[][];
  let totals: { k: string; v: string; strong?: boolean }[];
  if (x.entry_type === "booking_charge") {
    rows = [
      [
        <div key="d">
          <div className="font-medium">Hotel accommodation · booking {x.booking_ref}</div>
          <div className="text-neutral-600">{stay}</div>
          {guests && <div className="text-neutral-600">{guests}{x.guest_names ? ` · ${x.guest_names}` : ""}</div>}
        </div>,
        `${x.units}`,
        <span key="u">
          {money(x.unit_price, cur)}
          <span className="block text-[10.5px] text-neutral-500">{PRICING_UNIT[x.pricing_unit ?? ""] ?? ""}</span>
        </span>,
        money(Number(x.unit_price) * Number(x.units), cur),
      ],
    ];
    totals = [
      { k: "Subtotal", v: money(Number(x.unit_price) * Number(x.units), cur) },
      ...(Number(x.discount) > 0 ? [{ k: "Discount", v: `− ${money(x.discount, cur)}` }] : []),
      { k: "Invoice total", v: money(d.amount, cur), strong: true },
      ...(Number(x.prepaid_applied) > 0
        ? [
            { k: "Paid from prepaid balance", v: `− ${money(x.prepaid_applied, cur)}` },
            { k: "Balance to pay", v: money(Number(d.amount) - Number(x.prepaid_applied), cur) },
          ]
        : []),
    ];
  } else {
    const what =
      x.entry_type === "reversal"
        ? `Cancellation of booking ${x.booking_ref}${Number(x.penalty) > 0 ? ` (cancellation charge of ${money(x.penalty, cur)} retained)` : ""}`
        : `${isInvoice ? "Additional charge" : "Reduction"} for the change to booking ${x.booking_ref}`;
    rows = [
      [
        <div key="d">
          <div className="font-medium">{what}</div>
          <div className="text-neutral-600">{x.entry_type === "adjustment" ? `New stay: ${stay}` : stay}</div>
        </div>,
        "1",
        money(d.amount, cur),
        money(d.amount, cur),
      ],
    ];
    totals = [{ k: isInvoice ? "Invoice total" : "Total credited", v: money(d.amount, cur), strong: true }];
  }

  return (
    <PrintDoc
      title={isInvoice ? "Invoice" : "Credit note"}
      number={d.number}
      meta={[
        ["Date", date(d.issue_date)],
        ...(isInvoice && d.due_date ? ([["Due", date(d.due_date)]] as [string, string][]) : []),
        ["Booking", x.booking_ref ?? "—"],
      ]}
    >
      <div className="mb-6 grid grid-cols-2 gap-6">
        <Party
          label={isInvoice ? "Bill to" : "Credit to"}
          name={d.client?.name ?? "—"}
          lines={[
            d.client?.billing_address,
            d.client?.tax_id && `Tax reg. ${d.client.tax_id}`,
            d.client?.registration_no && `C.R. ${d.client.registration_no}`,
            [d.client?.phone, d.client?.email].filter(Boolean).join(" · "),
            d.client?.code && `Client code ${d.client.code}`,
          ]}
        />
      </div>
      <PrintTable head={[{ label: "Description" }, { label: "Qty", right: true }, { label: "Unit price", right: true }, { label: "Amount", right: true }]} rows={rows} />
      <Totals rows={totals} />
      {!isInvoice && (
        <p className="mt-6 text-[12px] text-neutral-600">
          This amount has been credited to your account and reduces what you owe. Any money already paid stays as a credit balance for future
          bookings or can be refunded on request.
        </p>
      )}
    </PrintDoc>
  );
}
