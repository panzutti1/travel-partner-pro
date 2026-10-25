import { createFileRoute } from "@tanstack/react-router";
import { useRows } from "@/lib/data";
import { date, humanize, money } from "@/lib/format";
import { Party, PrintDoc, PrintState, PrintTable, Totals } from "@/components/print/PrintDoc";

export const Route = createFileRoute("/print/receipt/$id")({
  head: () => ({ meta: [
    { title: "Receipt — Valley X" },
    { name: "description", content: "Valley X receipt workspace for travel operations." },
    { property: "og:title", content: "Receipt — Valley X" },
    { property: "og:description", content: "Valley X receipt workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ReceiptPrint,
});

type Payment = {
  id: string;
  ref: string;
  method: string;
  amount: number;
  paid_on: string;
  bank_ref: string;
  is_deposit: boolean;
  status: string;
  verified_at: string | null;
  bank: { bank_name: string; account_name: string } | null;
  client: { name: string; code: string; billing_address: string; tax_id: string } | null;
  booking: { ref: string; currency: string; check_in: string; check_out: string; total_sell: number; hotel: { name: string } | null } | null;
  verifier: { full_name: string } | null;
};

function ReceiptPrint() {
  const { id } = Route.useParams();
  const q = useRows<Payment>(
    "bookings",
    "payments",
    `select=*,bank:bank_accounts(bank_name,account_name),client:clients(name,code,billing_address,tax_id),booking:bookings(ref,currency,check_in,check_out,total_sell,hotel:hotels(name)),verifier:profiles!payments_verified_by_fkey(full_name)&id=eq.${id}`,
  );
  const p = q.data?.[0];
  if (!p) return <PrintState loading={q.isLoading} error={q.error} missing />;
  const cur = p.booking?.currency ?? "EGP";
  const verified = p.status === "verified";
  return (
    <PrintDoc
      title="Receipt"
      number={p.ref}
      meta={[
        ["Received", date(p.paid_on)],
        ["Booking", p.booking?.ref ?? "—"],
      ]}
      watermark={verified ? undefined : p.status === "rejected" ? "REJECTED" : "NOT YET VERIFIED"}
    >
      <div className="mb-6 grid grid-cols-2 gap-6">
        <Party
          label="Received from"
          name={p.client?.name ?? "—"}
          lines={[p.client?.billing_address, p.client?.tax_id && `Tax reg. ${p.client.tax_id}`, p.client?.code && `Client code ${p.client.code}`]}
        />
        <Party
          label="Paid by"
          name={humanize(p.method)}
          lines={[p.bank && `Into ${p.bank.bank_name} — ${p.bank.account_name}`, p.bank_ref && `Bank reference ${p.bank_ref}`]}
        />
      </div>
      <PrintTable
        head={[{ label: "For" }, { label: "Amount", right: true }]}
        rows={[
          [
            <div key="f">
              <div className="font-medium">
                {p.is_deposit ? "Deposit" : "Payment"} for booking {p.booking?.ref}
              </div>
              {p.booking && (
                <div className="text-neutral-600">
                  {p.booking.hotel?.name} · {date(p.booking.check_in)} to {date(p.booking.check_out)} · booking total {money(p.booking.total_sell, cur)}
                </div>
              )}
            </div>,
            money(p.amount, cur),
          ],
        ]}
      />
      <Totals rows={[{ k: "Amount received", v: money(p.amount, cur), strong: true }]} />
      <p className="mt-8 text-[12px] text-neutral-600">
        {verified
          ? `Verified against our bank records${p.verifier?.full_name ? ` by ${p.verifier.full_name}` : ""}${p.verified_at ? ` on ${date(p.verified_at)}` : ""}.`
          : "This payment has not yet been verified against our bank records. The receipt is valid only after verification."}
      </p>
    </PrintDoc>
  );
}
