import { useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, FileText, Pencil, Printer, Send, Ticket, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth, TEAM } from "@/lib/auth";
import { useAction, useRows, useRpcQuery } from "@/lib/data";
import { newKey, rpc, storage } from "@/lib/sb";
import type { Booking, Rate } from "@/lib/types";
import { date, dateTime, humanize, money, nightsBetween, PRICING_UNIT, todayISO, unitsFor } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dl, Empty, ErrorBox, Field, Loading, PageHeader, Panel, SelectField, StatusPill, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { BookingTracks } from "@/components/app/BookingStatus";

export const Route = createFileRoute("/_app/bookings/$id")({
  head: () => ({ meta: [
    { title: "Booking — Valley X" },
    { name: "description", content: "Valley X booking workspace for travel operations." },
    { property: "og:title", content: "Booking — Valley X" },
    { property: "og:description", content: "Valley X booking workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: BookingPage,
});

type Money = {
  total_sell: number;
  prepaid_applied: number;
  credit_covered: number;
  verified_paid: number;
  pending_paid: number;
  collected: number;
  due_now: number;
  outstanding: number;
};
type Payment = {
  id: string;
  ref: string;
  method: string;
  amount: number;
  paid_on: string;
  bank_ref: string;
  receipt_path: string | null;
  is_deposit: boolean;
  status: string;
  rejection_reason: string | null;
  created_at: string;
  verified_at: string | null;
  bank?: { bank_name: string; account_name: string } | null;
  recorder?: { full_name: string } | null;
};
type Doc = { id: string; kind: "invoice" | "credit_note"; number: string; issue_date: string; amount: number; description: string };
type ChangeRequest = {
  id: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  old_check_in: string;
  old_check_out: string;
  old_total_sell: number;
  old_total_cost: number;
  new_check_in: string;
  new_check_out: string;
  new_total_sell: number;
  new_total_cost: number;
  decision_note: string | null;
  created_at: string;
  requester?: { full_name: string } | null;
};
type Event = { id: number; action: string; comment: string; created_at: string; actor?: { full_name: string } | null };
type Credit = { client_balance: number; prepaid_available: number; credit_limit: number; credit_in_use: number; credit_after: number; prepaid_ok: boolean; credit_ok: boolean };

const EVENT_LABEL: Record<string, string> = {
  created: "Booking created",
  edited: "Booking edited",
  submitted_to_finance: "Sent to finance",
  price_exception_approved: "Below-minimum price approved",
  price_exception_declined: "Below-minimum price declined",
  credit_override_approved: "Credit limit override approved",
  finance_approved: "Finance approved",
  finance_returned: "Finance returned it to sales",
  finance_rejected: "Finance rejected it",
  payment_recorded: "Payment recorded",
  payment_verified: "Payment verified",
  payment_rejected: "Payment rejected",
  reservation_contacting_hotel: "Reservations contacting the hotel",
  reservation_awaiting_hotel_response: "Waiting for the hotel's reply",
  reservation_unavailable: "Hotel unavailable",
  reservation_alternative_required: "Alternative required",
  hotel_confirmed: "Hotel confirmed",
  date_change_requested: "Date change requested",
  date_change_approved: "Date change approved by finance",
  date_change_rejected: "Date change rejected by finance",
  cancelled: "Booking cancelled",
};

async function openDoc(path: string) {
  try {
    const url = await storage.signedUrl(path);
    window.open(url, "_blank", "noopener");
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Could not open the file.");
  }
}

function BookingPage() {
  const { id } = Route.useParams();
  const { can, session } = useAuth();
  const q = useRows<Booking>(
    "bookings",
    "bookings",
    `select=*,client:clients(name,code,client_type),hotel:hotels(name,destination,phone,email,contact_name),sales:profiles!bookings_sales_employee_id_fkey(full_name,email)&id=eq.${id}`,
  );
  const m = useRpcQuery<Money[]>("bookings", "booking_money", { _booking: id });
  const payments = useRows<Payment>(
    "bookings",
    "payments",
    `select=*,bank:bank_accounts(bank_name,account_name),recorder:profiles!payments_recorded_by_fkey(full_name)&booking_id=eq.${id}&order=created_at`,
  );
  const events = useRows<Event>("bookings", "booking_events", `select=*,actor:profiles(full_name)&booking_id=eq.${id}&order=created_at.desc`);
  const docs = useRows<Doc>("bookings", "customer_documents", `select=id,kind,number,issue_date,amount,description&booking_id=eq.${id}&order=created_at`);
  const changes = useRows<ChangeRequest>(
    "bookings",
    "booking_change_requests",
    `select=*,requester:profiles!booking_change_requests_requested_by_fkey(full_name)&booking_id=eq.${id}&order=created_at.desc`,
  );
  const b = q.data?.[0];
  const creditCheck = useQuery({
    queryKey: ["bookings", "credit", id, b?.updated_at],
    queryFn: () => rpc<Credit[]>("booking_credit_check", { _id: id }).then((r) => r[0] ?? null),
    enabled: !!b && can(...TEAM.finance, ...TEAM.sales),
  });

  const [dialog, setDialog] = useState<null | "return" | "reject" | "cancel" | "pay" | "confirm" | "unavailable" | "alternative" | "exception-decline" | "override" | "change" | "change-reject">(null);
  const [rejecting, setRejecting] = useState<Payment | null>(null);

  const refresh = ["bookings", "rates", "client-balances", "bank"];
  const submit = useAction<{ _id: string }>("submit_booking", { success: "Sent to finance for review", refresh });
  const approveException = useAction<{ _id: string; _approve: boolean; _note: string }>("decide_price_exception", {
    success: "Decision recorded",
    refresh,
    onDone: () => setDialog(null),
  });
  const review = useAction<{ _id: string; _action: string; _comment: string }>("finance_review", {
    success: "Finance decision recorded",
    refresh,
    onDone: () => setDialog(null),
  });
  const verify = useAction<{ _payment: string; _verify: boolean; _reason: string | null }>("verify_payment", {
    success: "Payment updated",
    refresh,
    onDone: () => setRejecting(null),
  });
  const resAction = useAction<{ _id: string; _action: string; _note: string }>("reservation_action", {
    success: "Reservation updated",
    refresh,
    onDone: () => setDialog(null),
  });
  const override = useAction<{ _id: string; _note: string }>("approve_credit_override", {
    success: "Credit override approved",
    refresh,
    onDone: () => setDialog(null),
  });

  const decideChange = useAction<{ _request: string; _approve: boolean; _note: string | null }>("decide_date_change", {
    success: "Date change decided",
    refresh: [...refresh, "documents"],
    onDone: () => setDialog(null),
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!b) return <ErrorBox error={new Error("Booking not found, or it belongs to another salesperson.")} />;

  const money_ = m.data?.[0];
  const mine = b.sales_employee_id === session?.user.id;
  const editableBySales = ["draft", "returned"].includes(b.sales_status) && (mine || can(...TEAM.salesManager));
  const inFinance = b.sales_status === "finance_review";
  const exceptionPending = b.below_min_requested && !b.price_exception_approved_by;
  const resOpen = b.sales_status === "approved" && !["confirmed", "cancelled"].includes(b.reservation_status);
  const closed = ["cancelled", "rejected"].includes(b.sales_status);
  const canCancel = !closed && (can("sales_manager", "finance_manager") || (mine && editableBySales));
  const canPay = !closed && (mine || can("sales_manager", ...TEAM.finance)) && (money_?.outstanding ?? 0) - (money_?.pending_paid ?? 0) > 0;
  const cc = creditCheck.data;
  const pendingChange = changes.data?.find((c) => c.status === "pending");
  const canRequestChange = b.sales_status === "approved" && !pendingChange && (mine || can(...TEAM.salesManager));

  return (
    <>
      <Link to="/bookings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Bookings
      </Link>
      <PageHeader
        title={`${b.ref} · ${b.client?.name ?? ""}`}
        description={`${b.hotel?.name} · ${date(b.check_in)} to ${date(b.check_out)} · ${b.nights} night${b.nights > 1 ? "s" : ""} · sold by ${b.sales?.full_name || "—"}`}
        actions={
          <>
            {editableBySales && (
              <>
                <Button variant="outline" asChild>
                  <Link to="/bookings/new" search={{ edit: b.id }}>
                    <Pencil className="size-4" /> Edit
                  </Link>
                </Button>
                <Button onClick={() => submit.mutate({ _id: b.id })} disabled={submit.isPending}>
                  <Send className="size-4" /> Send to finance
                </Button>
              </>
            )}
            {b.reservation_status === "confirmed" && (
              <Button variant="outline" asChild>
                <Link to="/print/voucher/$id" params={{ id: b.id }}>
                  <Ticket className="size-4" /> Hotel voucher
                </Link>
              </Button>
            )}
            {canRequestChange && (
              <Button variant="outline" onClick={() => setDialog("change")}>
                <CalendarClock className="size-4" /> Change dates
              </Button>
            )}
            {canPay && (
              <Button variant="outline" onClick={() => setDialog("pay")}>
                Record a payment
              </Button>
            )}
            {canCancel && (
              <Button variant="ghost" className="text-bad hover:text-bad" onClick={() => setDialog("cancel")}>
                Cancel booking
              </Button>
            )}
          </>
        }
      />

      <BookingTracks
        sales={b.sales_status}
        payment={b.payment_status}
        reservation={b.sales_status === "approved" || b.reservation_status === "cancelled" ? b.reservation_status : "not_started"}
        paymentDetail={money_ ? `${money(money_.collected, b.currency)} collected of ${money(money_.total_sell, b.currency)}` : undefined}
      />

      {/* Action banners, one per team that has something to do */}
      <div className="mt-4 space-y-3">
        {b.sales_status === "returned" && (
          <Banner tone="warn" title="Finance returned this booking">
            {events.data?.find((e) => e.action === "finance_returned")?.comment || "Check the history below, fix it and send it again."}
          </Banner>
        )}
        {exceptionPending && !closed && (
          <Banner tone="warn" title={`Price below the minimum (${money(Number(b.unit_min_price) * b.units, b.currency)})`}>
            <p>Reason given: {b.price_exception_reason}</p>
            {can("sales_manager") && !mine && b.sales_status !== "draft" && (
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => approveException.mutate({ _id: b.id, _approve: true, _note: "" })}>
                  Approve this price
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDialog("exception-decline")}>
                  Decline
                </Button>
              </div>
            )}
            {!can("sales_manager") && <p className="mt-1 text-xs">A sales manager must approve it before finance can.</p>}
          </Banner>
        )}
        {inFinance && can(...TEAM.finance) && (
          <Banner tone="info" title="Waiting for your finance review">
            {cc && (
              <ul className="tabular mt-1 space-y-0.5 text-sm">
                {Number(b.prepaid_amount) > 0 && (
                  <li className={cc.prepaid_ok ? "" : "text-bad"}>
                    Prepaid: uses {money(b.prepaid_amount)} of {money(cc.prepaid_available)} available {cc.prepaid_ok ? "✓" : "— not enough"}
                  </li>
                )}
                {Number(b.credit_amount) > 0 && (
                  <li className={cc.credit_ok ? "" : "text-bad"}>
                    Credit: {money(cc.credit_in_use)} in use + {money(b.credit_amount)} = {money(cc.credit_after)} of {money(cc.credit_limit)} limit{" "}
                    {cc.credit_ok ? "✓" : "— over the limit"}
                  </li>
                )}
                {(money_?.pending_paid ?? 0) > 0 && <li>Payments waiting for verification: {money(money_?.pending_paid ?? 0)}</li>}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => review.mutate({ _id: b.id, _action: "approve", _comment: "" })} disabled={review.isPending || exceptionPending}>
                Approve
              </Button>
              <Button size="sm" variant="outline" onClick={() => setDialog("return")}>
                Return to sales
              </Button>
              <Button size="sm" variant="ghost" className="text-bad hover:text-bad" onClick={() => setDialog("reject")}>
                Reject
              </Button>
              {cc && !cc.credit_ok && can("finance_manager") && (
                <Button size="sm" variant="outline" onClick={() => setDialog("override")}>
                  Approve credit over the limit
                </Button>
              )}
            </div>
          </Banner>
        )}
        {resOpen && can(...TEAM.reservations) && (
          <Banner tone="info" title="Confirm this reservation with the hotel">
            <p>
              Contact {b.hotel?.contact_name || b.hotel?.name} {b.hotel?.phone && `· ${b.hotel.phone}`} {b.hotel?.email && `· ${b.hotel.email}`}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {b.reservation_status === "awaiting_reservation" && (
                <Button size="sm" variant="outline" onClick={() => resAction.mutate({ _id: b.id, _action: "start", _note: "" })}>
                  I'm contacting the hotel
                </Button>
              )}
              {["awaiting_reservation", "contacting_hotel"].includes(b.reservation_status) && (
                <Button size="sm" variant="outline" onClick={() => resAction.mutate({ _id: b.id, _action: "awaiting_response", _note: "" })}>
                  Waiting for the hotel's reply
                </Button>
              )}
              <Button size="sm" onClick={() => setDialog("confirm")}>
                Hotel confirmed
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDialog("alternative")}>
                Needs an alternative
              </Button>
              <Button size="sm" variant="ghost" className="text-bad hover:text-bad" onClick={() => setDialog("unavailable")}>
                Hotel unavailable
              </Button>
            </div>
          </Banner>
        )}
        {b.reservation_status === "confirmed" && (
          <Banner tone="good" title={`Confirmed by the hotel · ${b.hotel_confirmation_ref}`}>
            Confirmed {dateTime(b.hotel_confirmed_at)}.{" "}
            {b.hotel_confirmation_path && (
              <button type="button" className="text-primary hover:underline" onClick={() => openDoc(b.hotel_confirmation_path!)}>
                Open the hotel's confirmation
              </button>
            )}
          </Banner>
        )}
        {pendingChange && (
          <Banner tone="warn" title={`Date change waiting for finance · requested by ${pendingChange.requester?.full_name || "sales"}`}>
            <p className="tabular">
              {date(pendingChange.old_check_in)} – {date(pendingChange.old_check_out)} → <strong>{date(pendingChange.new_check_in)} – {date(pendingChange.new_check_out)}</strong>
            </p>
            <p className="tabular">
              Total {money(pendingChange.old_total_sell, b.currency)} → <strong>{money(pendingChange.new_total_sell, b.currency)}</strong> (
              {Number(pendingChange.new_total_sell) >= Number(pendingChange.old_total_sell) ? "+" : "−"}
              {money(Math.abs(Number(pendingChange.new_total_sell) - Number(pendingChange.old_total_sell)), b.currency)}) · hotel cost{" "}
              {money(pendingChange.old_total_cost, b.currency)} → {money(pendingChange.new_total_cost, b.currency)}
            </p>
            <p>Reason: {pendingChange.reason}</p>
            {can(...TEAM.finance) && (
              <>
                <p className="mt-1 text-xs">
                  Approving updates the booking, issues an invoice or credit note for the difference
                  {b.reservation_status === "confirmed" ? " and sends it back to reservations to reconfirm with the hotel" : ""}.
                </p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={() => decideChange.mutate({ _request: pendingChange.id, _approve: true, _note: null })} disabled={decideChange.isPending}>
                    Approve change
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setDialog("change-reject")}>
                    Reject
                  </Button>
                </div>
              </>
            )}
          </Banner>
        )}
        {b.sales_status === "cancelled" && (
          <Banner tone="bad" title="Cancelled">
            {b.cancel_reason} · {dateTime(b.cancelled_at)}
          </Banner>
        )}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          <Panel title="Payments">
            {money_ && (
              <div className="tabular mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <Fig k="Total" v={money(money_.total_sell, b.currency)} />
                <Fig k="Collected (verified)" v={money(money_.collected, b.currency)} />
                <Fig k="Awaiting verification" v={money(money_.pending_paid, b.currency)} />
                <Fig k={Number(money_.credit_covered) > 0 ? "Due now (after credit)" : "Still due"} v={money(money_.due_now, b.currency)} strong />
              </div>
            )}
            <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
              {Number(b.prepaid_amount) > 0 && <span>From prepaid: {money(b.prepaid_amount, b.currency)}</span>}
              {Number(b.credit_amount) > 0 && <span>On credit: {money(b.credit_amount, b.currency)}</span>}
              {Number(b.deposit_required) > 0 && <span>Deposit required: {money(b.deposit_required, b.currency)}</span>}
              {b.payment_due_date && <span>Balance due {date(b.payment_due_date)}</span>}
            </div>
            {(payments.data ?? []).length === 0 ? (
              <Empty title="No payments recorded yet" />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50 text-left text-[0.78rem] text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Receipt</th>
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Account</th>
                      <th className="px-3 py-2 text-right font-medium">Amount</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {(payments.data ?? []).map((p) => (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="px-3 py-2">
                          {p.ref}
                          <span className="block text-xs text-muted-foreground">
                            {humanize(p.method)}
                            {p.is_deposit && " · deposit"} · by {p.recorder?.full_name || "—"}
                          </span>
                        </td>
                        <td className="px-3 py-2">{date(p.paid_on)}</td>
                        <td className="px-3 py-2">
                          {p.bank ? `${p.bank.bank_name}` : "—"}
                          {p.bank_ref && <span className="block text-xs text-muted-foreground">Ref {p.bank_ref}</span>}
                        </td>
                        <td className="tabular px-3 py-2 text-right">{money(p.amount, b.currency)}</td>
                        <td className="px-3 py-2">
                          <StatusPill status={p.status} />
                          {p.rejection_reason && <span className="block text-xs text-bad">{p.rejection_reason}</span>}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex justify-end gap-1.5">
                            {p.status === "verified" && (
                              <Button size="sm" variant="ghost" asChild aria-label="Print receipt">
                                <Link to="/print/receipt/$id" params={{ id: p.id }}>
                                  <Printer className="size-4" />
                                </Link>
                              </Button>
                            )}
                            {p.receipt_path && (
                              <Button size="sm" variant="ghost" onClick={() => openDoc(p.receipt_path!)} aria-label="Open receipt">
                                <FileText className="size-4" />
                              </Button>
                            )}
                            {p.status === "pending_verification" && can(...TEAM.finance) && (
                              <>
                                <Button size="sm" variant="outline" onClick={() => setRejecting(p)}>
                                  Reject
                                </Button>
                                <Button size="sm" onClick={() => verify.mutate({ _payment: p.id, _verify: true, _reason: null })} disabled={verify.isPending}>
                                  Verify
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel title="History">
            <ol className="space-y-3">
              {(events.data ?? []).map((e) => (
                <li key={e.id} className="flex gap-3 text-sm">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary/60" aria-hidden />
                  <div>
                    <div>
                      <span className="font-medium">{EVENT_LABEL[e.action] ?? humanize(e.action)}</span>
                      <span className="text-muted-foreground"> · {e.actor?.full_name || "System"} · {dateTime(e.created_at)}</span>
                    </div>
                    {e.comment && <p className="mt-0.5 text-muted-foreground">{e.comment}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Price">
            <dl className="tabular space-y-2 text-sm">
              <Line k={`Selling price ${PRICING_UNIT[b.pricing_unit]}`} v={money(b.unit_sell_price, b.currency)} />
              <Line k="Minimum per unit" v={money(b.unit_min_price, b.currency)} />
              <Line k="Hotel cost per unit" v={money(Number(b.unit_cost) + Number(b.unit_extra), b.currency)} />
              <Line k="Units" v={String(b.units)} />
              {Number(b.discount) > 0 && <Line k="Discount" v={`− ${money(b.discount, b.currency)}`} />}
              <div className="border-t pt-2" />
              <Line k="Total selling" v={money(b.total_sell, b.currency)} strong />
              <Line k="Total hotel cost" v={money(b.total_cost, b.currency)} />
              <Line k="Gross profit" v={money(b.gross_profit, b.currency)} strong tone={Number(b.gross_profit) < 0 ? "bad" : "good"} />
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">These prices were frozen when the booking was saved. Later rate changes don't affect them.</p>
          </Panel>
          {(docs.data ?? []).length > 0 && (
            <Panel title="Invoices and credit notes">
              <ul className="space-y-2 text-sm">
                {(docs.data ?? []).map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3">
                    <Link to="/print/document/$id" params={{ id: d.id }} className="text-primary hover:underline">
                      {d.number}
                      <span className="block text-xs text-muted-foreground">
                        {d.kind === "invoice" ? "Invoice" : "Credit note"} · {date(d.issue_date)}
                      </span>
                    </Link>
                    <span className="tabular">
                      {d.kind === "credit_note" && "− "}
                      {money(d.amount, b.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title="Stay">
            <Dl
              items={[
                ["Hotel", b.hotel?.name],
                ["Room", `${b.rooms} × ${b.room_type}`],
                ["Meal plan", b.meal_plan],
                ["Guests", `${b.adults} adults${b.children ? `, ${b.children} children` : ""}`],
                ["Guest names", b.guest_names || "—"],
                ["Special requests", b.special_requests || "—"],
                ["Internal notes", b.internal_notes || "—"],
                ["Client", b.client ? <Link key="c" to="/clients/$id" params={{ id: b.client_id }} className="text-primary hover:underline">{b.client.name}</Link> : "—"],
              ]}
            />
          </Panel>
        </div>
      </div>

      {(dialog === "return" || dialog === "reject") && (
        <ReasonDialog
          title={dialog === "return" ? "Return to sales for correction" : "Reject this booking"}
          submitLabel={dialog === "return" ? "Return to sales" : "Reject booking"}
          destructive={dialog === "reject"}
          busy={review.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(c) => review.mutate({ _id: b.id, _action: dialog, _comment: c })}
        />
      )}
      {dialog === "exception-decline" && (
        <ReasonDialog
          title="Decline the below-minimum price"
          submitLabel="Decline and return to sales"
          busy={approveException.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(c) => approveException.mutate({ _id: b.id, _approve: false, _note: c })}
        />
      )}
      {dialog === "override" && (
        <ReasonDialog
          title="Approve credit over the client's limit"
          submitLabel="Approve override"
          busy={override.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(c) => override.mutate({ _id: b.id, _note: c })}
        />
      )}
      {(dialog === "unavailable" || dialog === "alternative") && (
        <ReasonDialog
          title={dialog === "unavailable" ? "Hotel can't take this booking" : "An alternative is needed"}
          submitLabel="Notify sales and finance"
          busy={resAction.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(c) => resAction.mutate({ _id: b.id, _action: dialog === "unavailable" ? "unavailable" : "alternative_required", _note: c })}
        />
      )}
      {rejecting && (
        <ReasonDialog
          title={`Reject payment ${rejecting.ref}`}
          submitLabel="Reject payment"
          destructive
          busy={verify.isPending}
          onClose={() => setRejecting(null)}
          onSubmit={(c) => verify.mutate({ _payment: rejecting.id, _verify: false, _reason: c })}
        />
      )}
      {dialog === "change-reject" && pendingChange && (
        <ReasonDialog
          title="Reject the date change"
          submitLabel="Reject change"
          busy={decideChange.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(c) => decideChange.mutate({ _request: pendingChange.id, _approve: false, _note: c })}
        />
      )}
      {dialog === "change" && <DateChangeDialog booking={b} onClose={() => setDialog(null)} />}
      {dialog === "confirm" && <ConfirmDialog booking={b} onClose={() => setDialog(null)} />}
      {dialog === "cancel" && <CancelDialog booking={b} onClose={() => setDialog(null)} />}
      {dialog === "pay" && <PaymentDialog booking={b} maxAmount={(money_?.outstanding ?? 0) - (money_?.pending_paid ?? 0)} onClose={() => setDialog(null)} />}
    </>
  );
}

function Banner({ tone, title, children }: { tone: "info" | "warn" | "good" | "bad"; title: string; children?: ReactNode }) {
  const cls = {
    info: "border-primary/30 bg-primary/[0.05]",
    warn: "border-warn/40 bg-warn/10",
    good: "border-good/30 bg-good/[0.07]",
    bad: "border-bad/30 bg-bad/5",
  }[tone];
  return (
    <div className={`rounded-lg border p-4 text-sm ${cls}`} role={tone === "bad" ? "alert" : undefined}>
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-foreground/80">{children}</div>}
    </div>
  );
}

function Fig({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="rounded-md bg-muted/60 p-3">
      <div className="text-xs text-muted-foreground">{k}</div>
      <div className={strong ? "mt-0.5 font-semibold" : "mt-0.5"}>{v}</div>
    </div>
  );
}

function Line({ k, v, strong, tone }: { k: string; v: string; strong?: boolean; tone?: "good" | "bad" }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={`${strong ? "font-semibold" : ""} ${tone === "bad" ? "text-bad" : tone === "good" ? "text-good" : ""}`}>{v}</dd>
    </div>
  );
}

function ReasonDialog({
  title,
  submitLabel,
  busy,
  destructive,
  onClose,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  busy: boolean;
  destructive?: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [v, setV] = useState("");
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={title} submitLabel={submitLabel} busy={busy} destructive={destructive} onSubmit={() => onSubmit(v)}>
      <Field label="Reason">
        <Textarea rows={3} value={v} onChange={(e) => setV(e.target.value)} required />
      </Field>
    </FormDialog>
  );
}

function ConfirmDialog({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const confirm = useAction<{ _id: string; _confirmation_ref: string; _doc_path: string | null; _note: string }>("confirm_reservation", {
    success: "Reservation confirmed. Sales has been notified.",
    refresh: ["bookings"],
    onDone: onClose,
  });
  async function go() {
    let path: string | null = null;
    if (file) {
      setUploading(true);
      try {
        path = await storage.upload(`confirmations/${booking.id}`, file);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Upload failed");
        setUploading(false);
        return;
      }
      setUploading(false);
    }
    confirm.mutate({ _id: booking.id, _confirmation_ref: ref, _doc_path: path, _note: note });
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Record the hotel's confirmation"
      description="Only confirm once the hotel has actually confirmed. This creates what we owe the hotel."
      submitLabel="Mark as confirmed"
      busy={uploading || confirm.isPending}
      onSubmit={go}
    >
      <TextField label="Hotel confirmation number" value={ref} onChange={(e) => setRef(e.target.value)} required />
      <Field label="Hotel's confirmation document">
        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm hover:border-primary/50">
          <Upload className="size-4 text-muted-foreground" />
          <span className="truncate">{file ? file.name : "Choose a file (PDF or image)"}</span>
          <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </Field>
      <Field label="Note">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Room numbers, confirmed rate, contact name…" />
      </Field>
    </FormDialog>
  );
}

function CancelDialog({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [clientPenalty, setClientPenalty] = useState("0");
  const [hotelPenalty, setHotelPenalty] = useState("0");
  const cancel = useAction<{ _id: string; _reason: string; _client_penalty: number; _supplier_penalty: number }>("cancel_booking", {
    success: "Booking cancelled. The original records are kept.",
    refresh: ["bookings", "client-balances"],
    onDone: onClose,
  });
  const charged = booking.sales_status === "approved";
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Cancel ${booking.ref}`}
      description="The client charge and hotel liability are reversed, keeping any penalties. Nothing is deleted. Refunds of money already received are handled by finance."
      submitLabel="Cancel booking"
      destructive
      busy={cancel.isPending}
      onSubmit={() => cancel.mutate({ _id: booking.id, _reason: reason, _client_penalty: Number(clientPenalty), _supplier_penalty: Number(hotelPenalty) })}
    >
      <Field label="Reason">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required />
      </Field>
      {charged && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Penalty charged to the client" type="number" min={0} step="0.01" value={clientPenalty} onChange={(e) => setClientPenalty(e.target.value)} />
          <TextField
            label="Penalty the hotel charges us"
            type="number"
            min={0}
            step="0.01"
            value={hotelPenalty}
            onChange={(e) => setHotelPenalty(e.target.value)}
            disabled={booking.reservation_status !== "confirmed"}
          />
        </div>
      )}
    </FormDialog>
  );
}

type Account = { id: string; bank_name: string; account_name: string };

function PaymentDialog({ booking, maxAmount, onClose }: { booking: Booking; maxAmount: number; onClose: () => void }) {
  const accounts = useQuery({ queryKey: ["accounts-list"], queryFn: () => rpc<Account[]>("list_receiving_accounts") });
  const [key] = useState(newKey);
  const [f, setF] = useState({ amount: String(maxAmount > 0 ? maxAmount : ""), method: "bank_transfer", bank_account_id: "", paid_on: todayISO(), bank_ref: "" });
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const record = useAction<{ _booking: string; p: Record<string, unknown> }>("record_payment", {
    success: "Payment recorded. Finance will verify it against the bank.",
    refresh: ["bookings"],
    onDone: onClose,
  });
  async function go() {
    let path: string | null = null;
    if (file) {
      setUploading(true);
      try {
        path = await storage.upload(`receipts/${booking.id}`, file);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Upload failed");
        setUploading(false);
        return;
      }
      setUploading(false);
    }
    record.mutate({ _booking: booking.id, p: { ...f, receipt_path: path, idempotency_key: key } });
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Record a payment on ${booking.ref}`}
      description={`Up to ${money(maxAmount, booking.currency)} is still due. It stays pending until finance verifies it; only then does the bank balance change.`}
      submitLabel="Record payment"
      busy={uploading || record.isPending}
      onSubmit={go}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Amount" type="number" min={0.01} step="0.01" max={maxAmount} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
        <SelectField label="Method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
          <option value="bank_transfer">Bank transfer</option>
          <option value="cash">Cash</option>
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Received in account" value={f.bank_account_id} onChange={(e) => setF({ ...f, bank_account_id: e.target.value })} required>
          <option value="">Choose an account</option>
          {(accounts.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.bank_name} — {a.account_name}
            </option>
          ))}
        </SelectField>
        <TextField label="Date received" type="date" value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} required />
      </div>
      <TextField label="Bank reference" value={f.bank_ref} onChange={(e) => setF({ ...f, bank_ref: e.target.value })} />
      <Field label={f.method === "bank_transfer" ? "Transfer receipt (required)" : "Receipt (optional)"}>
        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm hover:border-primary/50">
          <Upload className="size-4 text-muted-foreground" />
          <span className="truncate">{file ? file.name : "Choose a file"}</span>
          <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </Field>
    </FormDialog>
  );
}

function DateChangeDialog({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const [f, setF] = useState({ check_in: booking.check_in, check_out: booking.check_out, rate_id: booking.rate_id, unit_sell_price: String(booking.unit_sell_price), reason: "" });
  const valid = f.check_in && f.check_out && f.check_out > f.check_in;
  const rates = useQuery({
    queryKey: ["rates", "find", booking.hotel_id, f.check_in, f.check_out],
    queryFn: () => rpc<Rate[]>("find_rates", { _hotel: booking.hotel_id, _check_in: f.check_in, _check_out: f.check_out }),
    enabled: !!valid,
  });
  const list = rates.data ?? [];
  const rate = list.find((r) => r.id === f.rate_id) ?? null;
  const nights = nightsBetween(f.check_in, f.check_out);
  const units = rate ? unitsFor(rate.pricing_unit, booking.rooms, booking.adults, booking.children, nights) : 0;
  const total = Number(f.unit_sell_price || 0) * units - Number(booking.discount);
  const diff = total - Number(booking.total_sell);
  const belowMin = rate ? Number(f.unit_sell_price || 0) * units < Number(rate.min_sell_price) * units : false;
  const save = useAction<{ _booking: string; p: Record<string, unknown> }>("request_date_change", {
    success: "Date change sent to finance for approval",
    refresh: ["bookings"],
    onDone: onClose,
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Change the dates of ${booking.ref}`}
      description="Finance approved this booking, so a date change needs their approval too. Nothing changes until they approve."
      submitLabel="Send to finance"
      busy={save.isPending}
      onSubmit={() => save.mutate({ _booking: booking.id, p: { ...f, rate_id: rate?.id ?? "" } })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="New check-in" type="date" min={todayISO()} value={f.check_in} onChange={(e) => setF({ ...f, check_in: e.target.value })} required />
        <TextField label="New check-out" type="date" min={f.check_in} value={f.check_out} onChange={(e) => setF({ ...f, check_out: e.target.value })} required />
      </div>
      <SelectField label="Rate for the new dates" value={rate?.id ?? ""} onChange={(e) => setF({ ...f, rate_id: e.target.value })} required>
        <option value="">{rates.isLoading ? "Looking for rates…" : list.length ? "Choose a rate" : "No active rate covers these dates"}</option>
        {list.map((r) => (
          <option key={r.id} value={r.id}>
            {r.room_type} · {r.meal_plan} · min {money(r.min_sell_price, r.currency)} {PRICING_UNIT[r.pricing_unit]}
          </option>
        ))}
      </SelectField>
      {valid && !rates.isLoading && list.length === 0 && (
        <p className="text-xs text-bad">No active rate covers these dates. Send pricing a special price request for them first.</p>
      )}
      <TextField
        label={`Selling price ${rate ? PRICING_UNIT[rate.pricing_unit] : ""}`}
        type="number"
        min={0}
        step="0.01"
        value={f.unit_sell_price}
        onChange={(e) => setF({ ...f, unit_sell_price: e.target.value })}
        required
      />
      {rate && (
        <div className="tabular rounded-md bg-muted/60 p-3 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">{nights} nights · {units} units</span>
            <span>New total {money(total, booking.currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Was {money(booking.total_sell, booking.currency)}</span>
            <span className={diff < 0 ? "text-good" : ""}>
              {diff >= 0 ? "Client pays " : "Client credited "}
              {money(Math.abs(diff), booking.currency)}
            </span>
          </div>
          {belowMin && <p className="mt-1 text-bad">Below the minimum of {money(rate.min_sell_price, rate.currency)} per unit.</p>}
        </div>
      )}
      <Field label="Reason">
        <Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} required placeholder="e.g. guest extends by one night" />
      </Field>
    </FormDialog>
  );
}
