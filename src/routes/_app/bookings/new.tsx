import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert, ArrowLeft, LoaderCircle, MessageSquareQuote, Upload } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useRows } from "@/lib/data";
import { newKey, rpc, select, storage } from "@/lib/sb";
import type { Booking, Client, Rate } from "@/lib/types";
import { addDays, date, money, nightsBetween, num, PRICING_UNIT, todayISO, unitsFor } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox, Field, Loading, PageHeader, Panel, SelectField, TextField } from "@/components/app/ui";
import { NewPriceRequestDialog } from "@/components/forms/price-request";

type Search = { hotel?: string; in?: string; out?: string; client?: string; edit?: string };

export const Route = createFileRoute("/_app/bookings/new")({
  head: () => ({ meta: [
    { title: "New booking — Valley X" },
    { name: "description", content: "Valley X new booking workspace for travel operations." },
    { property: "og:title", content: "New booking — Valley X" },
    { property: "og:description", content: "Valley X new booking workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s['hotel'] === "string" ? { hotel: s['hotel'] } : {}),
    ...(typeof s['in'] === "string" ? { in: s['in'] } : {}),
    ...(typeof s['out'] === "string" ? { out: s['out'] } : {}),
    ...(typeof s['client'] === "string" ? { client: s['client'] } : {}),
    ...(typeof s['edit'] === "string" ? { edit: s['edit'] } : {}),
  }),
  component: NewBookingPage,
});

type Summary = { prepaid_available: number; receivable: number; credit_limit: number; credit_available: number; payment_terms_days: number };
type Account = { id: string; code: string; bank_name: string; account_name: string };

function Step({ n, title, children, done }: { n: number; title: string; children: ReactNode; done?: boolean }) {
  return (
    <Panel
      className={cn(done === false && "opacity-60")}
      bodyClassName="p-5"
    >
      <div className="mb-4 flex items-center gap-3">
        <span
          className={cn(
            "tabular flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
            done ? "bg-primary-solid text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {n}
        </span>
        <h2 className="text-base font-semibold">{title}</h2>
      </div>
      {children}
    </Panel>
  );
}

function NewBookingPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const clients = useRows<Client>("clients", "clients", "select=*&status=eq.active&order=name");
  const hotels = useRows<{ id: string; name: string; destination: string; is_contracted: boolean }>(
    "hotels",
    "hotels",
    "select=id,name,destination,is_contracted&status=eq.active&order=name",
  );
  const accounts = useQuery({ queryKey: ["accounts-list"], queryFn: () => rpc<Account[]>("list_receiving_accounts") });
  const editing = useQuery({
    queryKey: ["bookings", "edit", search.edit],
    queryFn: () => select<Booking>("bookings", `select=*&id=eq.${search.edit}`).then((r) => r[0] ?? null),
    enabled: !!search.edit,
  });

  const [clientId, setClientId] = useState(search.client ?? "");
  const [hotelId, setHotelId] = useState(search.hotel ?? "");
  const [checkIn, setCheckIn] = useState(search.in ?? addDays(todayISO(), 7));
  const [checkOut, setCheckOut] = useState(search.out ?? addDays(todayISO(), 10));
  const [rooms, setRooms] = useState(1);
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [rateId, setRateId] = useState("");
  const [sell, setSell] = useState("");
  const [discount, setDiscount] = useState("0");
  const [wantException, setWantException] = useState(false);
  const [exceptionReason, setExceptionReason] = useState("");
  const [arrangement, setArrangement] = useState<"pay" | "prepaid" | "credit" | "mixed">("pay");
  const [prepaid, setPrepaid] = useState("0");
  const [credit, setCredit] = useState("0");
  const [deposit, setDeposit] = useState("0");
  const [dueDate, setDueDate] = useState("");
  const [method, setMethod] = useState<"bank_transfer" | "cash">("bank_transfer");
  const [guests, setGuests] = useState("");
  const [requests, setRequests] = useState("");
  const [notes, setNotes] = useState("");
  const [paidNow, setPaidNow] = useState(false);
  const [pay, setPay] = useState({ amount: "", bank_account_id: "", paid_on: todayISO(), bank_ref: "" });
  const [receipt, setReceipt] = useState<File | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<"" | "draft" | "submit">("");
  const [error, setError] = useState("");
  const [payKey] = useState(newKey);
  const [savedId, setSavedId] = useState<string | null>(null);

  // Load an existing draft for editing
  useEffect(() => {
    const b = editing.data;
    if (!b) return;
    setClientId(b.client_id);
    setHotelId(b.hotel_id);
    setCheckIn(b.check_in);
    setCheckOut(b.check_out);
    setRooms(b.rooms);
    setAdults(b.adults);
    setChildren(b.children);
    setRateId(b.rate_id);
    setSell(String(b.unit_sell_price));
    setDiscount(String(b.discount));
    setWantException(b.below_min_requested);
    setExceptionReason(b.price_exception_reason);
    setPrepaid(String(b.prepaid_amount));
    setCredit(String(b.credit_amount));
    setArrangement(Number(b.prepaid_amount) > 0 && Number(b.credit_amount) > 0 ? "mixed" : Number(b.prepaid_amount) > 0 ? "prepaid" : Number(b.credit_amount) > 0 ? "credit" : "pay");
    setDeposit(String(b.deposit_required));
    setDueDate(b.payment_due_date ?? "");
    setMethod((b.expected_payment_method as "bank_transfer" | "cash") ?? "bank_transfer");
    setGuests(b.guest_names);
    setRequests(b.special_requests);
    setNotes(b.internal_notes);
  }, [editing.data]);

  const client = clients.data?.find((c) => c.id === clientId);
  const summary = useQuery({
    queryKey: ["client-balances", "summary", clientId],
    queryFn: () => rpc<Summary[]>("client_account_summary", { _client: clientId }).then((r) => r[0] ?? null),
    enabled: !!clientId,
  });
  const nights = nightsBetween(checkIn, checkOut);
  const datesOk = nights > 0 && checkIn >= todayISO();
  const rates = useQuery({
    queryKey: ["rates", "find", hotelId, checkIn, checkOut],
    queryFn: () => rpc<Rate[]>("find_rates", { _hotel: hotelId, _check_in: checkIn, _check_out: checkOut }),
    enabled: !!hotelId && datesOk,
  });
  const rate = rates.data?.find((r) => r.id === rateId) ?? null;
  useEffect(() => {
    if (rates.data && rateId && !rates.data.some((r) => r.id === rateId)) setRateId("");
  }, [rates.data, rateId]);

  const calc = useMemo(() => {
    if (!rate) return null;
    const units = unitsFor(rate.pricing_unit, rooms, adults, children, nights);
    const unitCost = Number(rate.supplier_cost) + Number(rate.extra_charges);
    const totalCost = unitCost * units;
    const s = Number(sell || 0);
    const totalSell = s * units - Number(discount || 0);
    const minTotal = Number(rate.min_sell_price) * units;
    const profit = totalSell - totalCost;
    return {
      units,
      unitCost,
      totalCost,
      totalSell,
      minTotal,
      profit,
      margin: totalSell > 0 ? (profit / totalSell) * 100 : 0,
      belowMin: !!sell && totalSell < minTotal,
    };
  }, [rate, rooms, adults, children, nights, sell, discount]);

  const prepaidN = arrangement === "prepaid" || arrangement === "mixed" ? Number(prepaid || 0) : 0;
  const creditN = arrangement === "credit" || arrangement === "mixed" ? Number(credit || 0) : 0;
  const toCollect = calc ? Math.max(calc.totalSell - prepaidN - creditN, 0) : 0;

  function payload() {
    return {
      id: search.edit ?? savedId,
      client_id: clientId,
      rate_id: rateId,
      check_in: checkIn,
      check_out: checkOut,
      rooms,
      adults,
      children,
      unit_sell_price: sell,
      discount,
      request_price_exception: calc?.belowMin && wantException,
      price_exception_reason: exceptionReason,
      prepaid_amount: prepaidN,
      credit_amount: creditN,
      deposit_required: deposit,
      payment_due_date: dueDate || null,
      expected_payment_method: toCollect > 0 ? method : null,
      guest_names: guests,
      special_requests: requests,
      internal_notes: notes,
    };
  }

  async function save(submit: boolean) {
    setError("");
    if (!clientId || !rateId || !sell) {
      setError("Choose the client, a rate and enter the selling price.");
      return;
    }
    if (calc?.belowMin && !(wantException && exceptionReason.trim())) {
      setError(`The price is below the minimum (${money(calc.minTotal, rate?.currency)}). Raise it, or request a manager exception with a reason.`);
      return;
    }
    if (paidNow && (!pay.amount || !pay.bank_account_id || (method === "bank_transfer" && !receipt))) {
      setError("For a payment already received: enter the amount, the account it went to, and attach the transfer receipt.");
      return;
    }
    setBusy(submit ? "submit" : "draft");
    try {
      const id = await rpc<string>("save_booking", { p: payload() });
      setSavedId(id); // a retry after a later failure updates this booking instead of creating another
      if (paidNow) {
        const path = receipt ? await storage.upload(`receipts/${id}`, receipt) : null;
        await rpc("record_payment", {
          _booking: id,
          p: { ...pay, method, receipt_path: path, idempotency_key: payKey, is_deposit: true },
        });
      }
      if (submit) await rpc("submit_booking", { _id: id });
      qc.invalidateQueries({ queryKey: ["bookings"] });
      toast.success(submit ? "Booking sent to finance for review" : "Draft saved");
      navigate({ to: "/bookings/$id", params: { id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the booking.");
    } finally {
      setBusy("");
    }
  }

  if (search.edit && editing.isLoading) return <Loading />;
  if (editing.error) return <ErrorBox error={editing.error} />;

  const hotel = hotels.data?.find((h) => h.id === hotelId);
  const corporate = client?.client_type === "corporate";
  const hasPrepaid = Number(summary.data?.prepaid_available ?? 0) > 0;
  const hasCredit = corporate && Number(summary.data?.credit_limit ?? 0) > 0;

  return (
    <>
      <Link to="/bookings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Bookings
      </Link>
      <PageHeader
        title={search.edit ? `Edit ${editing.data?.ref ?? "booking"}` : "New booking"}
        description="Prices come from the approved hotel rate. You can sell at or above the minimum; the server checks it again."
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <Step n={1} title="Client" done={!!clientId}>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Client" value={clientId} onChange={(e) => setClientId(e.target.value)} required>
                <option value="">Choose a client</option>
                {(clients.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.client_type === "corporate" ? "corporate" : "individual"})
                  </option>
                ))}
              </SelectField>
              <div className="flex items-end text-sm">
                <Link to="/clients" className="text-primary hover:underline">
                  Client not listed? Add them first
                </Link>
              </div>
            </div>
            {summary.data && (
              <div className="tabular mt-4 grid grid-cols-2 gap-3 rounded-md bg-muted/60 p-3 text-sm sm:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">Prepaid available</div>
                  {money(summary.data.prepaid_available)}
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Owes us</div>
                  {money(summary.data.receivable)}
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Credit limit</div>
                  {Number(summary.data.credit_limit) > 0 ? money(summary.data.credit_limit) : "No credit"}
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Credit available</div>
                  {Number(summary.data.credit_limit) > 0 ? money(summary.data.credit_available) : "—"}
                </div>
              </div>
            )}
          </Step>

          <Step n={2} title="Hotel and stay" done={!!rateId}>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)} required>
                <option value="">Choose a hotel</option>
                {(hotels.data ?? []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} — {h.destination}
                  </option>
                ))}
              </SelectField>
              <div className="grid grid-cols-3 gap-3">
                <TextField label="Rooms" type="number" min={1} value={rooms} onChange={(e) => setRooms(Math.max(1, Number(e.target.value)))} />
                <TextField label="Adults" type="number" min={0} value={adults} onChange={(e) => setAdults(Math.max(0, Number(e.target.value)))} />
                <TextField label="Children" type="number" min={0} value={children} onChange={(e) => setChildren(Math.max(0, Number(e.target.value)))} />
              </div>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <TextField label="Check-in" type="date" min={todayISO()} value={checkIn} onChange={(e) => setCheckIn(e.target.value)} required />
              <TextField label="Check-out" type="date" min={checkIn} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} required />
              <Field label="Nights">
                <div className="tabular flex h-9 items-center text-sm">{nights > 0 ? nights : "Check the dates"}</div>
              </Field>
            </div>

            {hotelId && datesOk && (
              <div className="mt-5">
                <div className="mb-2 text-[0.8rem] font-medium text-foreground/80">Rates covering every night</div>
                {rates.isLoading ? (
                  <Loading label="Finding rates" />
                ) : rates.error ? (
                  <ErrorBox error={rates.error} />
                ) : (rates.data ?? []).length === 0 ? (
                  <div className="rounded-md border border-warn/40 bg-warn/10 p-4 text-sm">
                    <p className="font-medium">No active rate covers {hotel?.name} for these dates.</p>
                    <p className="mt-1 text-muted-foreground">Ask the pricing team for a special price. You'll be notified when it's ready.</p>
                    <Button className="mt-3" variant="outline" size="sm" onClick={() => setAsking(true)}>
                      <MessageSquareQuote className="size-4" /> Request a special price
                    </Button>
                  </div>
                ) : (
                  <div className="grid gap-2" role="radiogroup" aria-label="Rate">
                    {(rates.data ?? []).map((r) => (
                      <label
                        key={r.id}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm hover:border-primary/50",
                          rateId === r.id && "border-primary bg-primary/[0.04] ring-1 ring-primary",
                        )}
                      >
                        <input type="radio" name="rate" className="mt-1 accent-[var(--color-primary)]" checked={rateId === r.id} onChange={() => setRateId(r.id)} />
                        <span className="flex-1">
                          <span className="font-medium">
                            {r.room_type} · {r.meal_plan} · up to {r.occupancy} guests
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            Valid {date(r.valid_from)} – {date(r.valid_to)} · {PRICING_UNIT[r.pricing_unit]}
                            {r.cancellation_terms && ` · ${r.cancellation_terms}`}
                          </span>
                        </span>
                        <span className="tabular text-right">
                          <span className="block text-xs text-muted-foreground">Minimum</span>
                          {money(r.min_sell_price, r.currency)}
                        </span>
                      </label>
                    ))}
                    <button type="button" onClick={() => setAsking(true)} className="mt-1 self-start text-sm text-primary hover:underline">
                      Need a different room or price? Request a special price
                    </button>
                  </div>
                )}
              </div>
            )}
          </Step>

          <Step n={3} title="Selling price" done={!!calc && !!sell && !calc.belowMin}>
            {!rate ? (
              <p className="text-sm text-muted-foreground">Choose a rate first.</p>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <TextField
                    label={`Your price (${PRICING_UNIT[rate.pricing_unit]})`}
                    type="number"
                    min={0}
                    step="0.01"
                    value={sell}
                    onChange={(e) => setSell(e.target.value)}
                    hint={`Minimum ${num(rate.min_sell_price)} ${rate.currency}`}
                    required
                  />
                  <TextField label="Discount on the total" type="number" min={0} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                  <Field label="Units">
                    <div className="tabular flex h-9 items-center text-sm">
                      {calc?.units} × {PRICING_UNIT[rate.pricing_unit]?.replace("per ", "") ?? rate.pricing_unit}
                    </div>
                  </Field>
                </div>
                {calc?.belowMin && (
                  <div className="mt-4 rounded-md border border-bad/30 bg-bad/5 p-3 text-sm">
                    <p className="flex items-center gap-1.5 font-medium text-bad">
                      <TriangleAlert className="size-4" /> Below the minimum of {money(calc.minTotal, rate.currency)} for this stay.
                    </p>
                    <label className="mt-2 flex items-center gap-2">
                      <input type="checkbox" checked={wantException} onChange={(e) => setWantException(e.target.checked)} className="accent-[var(--color-primary)]" />
                      Ask a sales manager to approve this price
                    </label>
                    {wantException && (
                      <TextField
                        className="mt-2"
                        label="Reason for the exception"
                        value={exceptionReason}
                        onChange={(e) => setExceptionReason(e.target.value)}
                        placeholder="e.g. matching a competitor for a 40-room contract"
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </Step>

          <Step n={4} title="Payment" done={!!calc && !!sell}>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["pay", "Client pays (transfer or cash)", true],
                  ["prepaid", "Use the client's prepaid balance", hasPrepaid],
                  ["credit", "On the client's approved credit", hasCredit],
                  ["mixed", "Combination", hasPrepaid || hasCredit],
                ] as const
              ).map(([k, l, ok]) => (
                <label
                  key={k}
                  className={cn(
                    "flex items-center gap-2 rounded-md border p-3 text-sm",
                    ok ? "cursor-pointer hover:border-primary/50" : "cursor-not-allowed opacity-50",
                    arrangement === k && "border-primary ring-1 ring-primary",
                  )}
                >
                  <input type="radio" name="arr" disabled={!ok} checked={arrangement === k} onChange={() => setArrangement(k)} className="accent-[var(--color-primary)]" />
                  {l}
                </label>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {(arrangement === "prepaid" || arrangement === "mixed") && (
                <TextField
                  label="From prepaid balance"
                  type="number"
                  min={0}
                  step="0.01"
                  value={prepaid}
                  onChange={(e) => setPrepaid(e.target.value)}
                  hint={`Available ${money(summary.data?.prepaid_available ?? 0)}`}
                />
              )}
              {(arrangement === "credit" || arrangement === "mixed") && (
                <TextField
                  label="On credit"
                  type="number"
                  min={0}
                  step="0.01"
                  value={credit}
                  onChange={(e) => setCredit(e.target.value)}
                  hint={`Credit available ${money(summary.data?.credit_available ?? 0)}. Above this needs finance manager approval.`}
                />
              )}
              {arrangement === "prepaid" && calc && (
                <div className="flex items-end">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPrepaid(String(calc.totalSell))}>
                    Use prepaid for the full amount
                  </Button>
                </div>
              )}
              {arrangement === "credit" && calc && (
                <div className="flex items-end">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setCredit(String(calc.totalSell))}>
                    Put the full amount on credit
                  </Button>
                </div>
              )}
            </div>
            {toCollect > 0 && (
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <SelectField label="Client will pay by" value={method} onChange={(e) => setMethod(e.target.value as "bank_transfer" | "cash")}>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="cash">Cash</option>
                </SelectField>
                <TextField label="Deposit required" type="number" min={0} step="0.01" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
                <TextField label="Balance due by" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            )}
            {toCollect > 0 && (
              <div className="mt-4 rounded-md border p-3">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} className="accent-[var(--color-primary)]" />
                  The client has already paid something
                </label>
                {paidNow && (
                  <div className="mt-3 space-y-4">
                    <p className="text-xs text-muted-foreground">
                      Recorded as pending until finance checks it against the bank. Choosing the account does not change its balance.
                    </p>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <TextField label="Amount received" type="number" min={0.01} step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
                      <SelectField label="Into account" value={pay.bank_account_id} onChange={(e) => setPay({ ...pay, bank_account_id: e.target.value })}>
                        <option value="">Choose an account</option>
                        {(accounts.data ?? []).map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.bank_name} — {a.account_name}
                          </option>
                        ))}
                      </SelectField>
                      <TextField label="Date" type="date" value={pay.paid_on} onChange={(e) => setPay({ ...pay, paid_on: e.target.value })} />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <TextField label="Bank reference" value={pay.bank_ref} onChange={(e) => setPay({ ...pay, bank_ref: e.target.value })} />
                      <Field label={method === "bank_transfer" ? "Transfer receipt" : "Receipt (optional)"}>
                        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm hover:border-primary/50">
                          <Upload className="size-4 text-muted-foreground" />
                          <span className="truncate">{receipt ? receipt.name : "Choose a file"}</span>
                          <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />
                        </label>
                      </Field>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Step>

          <Step n={5} title="Guests and notes">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Guest names">
                <Textarea rows={2} value={guests} onChange={(e) => setGuests(e.target.value)} />
              </Field>
              <Field label="Special requests for the hotel">
                <Textarea rows={2} value={requests} onChange={(e) => setRequests(e.target.value)} />
              </Field>
            </div>
            <Field label="Internal notes" className="mt-4">
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </Step>
        </div>

        <aside className="xl:sticky xl:top-20 xl:self-start">
          <Panel title="Summary">
            {!calc || !sell ? (
              <p className="text-sm text-muted-foreground">Totals appear once you pick a rate and enter your price.</p>
            ) : (
              <dl className="tabular space-y-2 text-sm">
                <Row k="Hotel cost" v={money(calc.totalCost, rate?.currency)} />
                <Row k="Minimum total" v={money(calc.minTotal, rate?.currency)} />
                <Row k="Selling total" v={money(calc.totalSell, rate?.currency)} strong />
                <div className="my-2 border-t" />
                <Row k="Gross profit" v={money(calc.profit, rate?.currency)} tone={calc.profit < 0 ? "bad" : "good"} strong />
                <Row k="Margin" v={`${calc.margin.toFixed(1)}%`} />
                <div className="my-2 border-t" />
                {prepaidN > 0 && <Row k="From prepaid" v={money(prepaidN)} />}
                {creditN > 0 && <Row k="On credit" v={money(creditN)} />}
                <Row k="To collect" v={money(toCollect)} />
              </dl>
            )}
            {error && <p className="mt-4 rounded-md bg-bad/10 p-3 text-sm text-bad">{error}</p>}
            <div className="mt-5 grid gap-2">
              <Button onClick={() => save(true)} disabled={!!busy}>
                {busy === "submit" && <LoaderCircle className="size-4 animate-spin" />}
                Save and send to finance
              </Button>
              <Button variant="outline" onClick={() => save(false)} disabled={!!busy}>
                {busy === "draft" && <LoaderCircle className="size-4 animate-spin" />}
                Save draft
              </Button>
            </div>
          </Panel>
        </aside>
      </div>
      {asking && (
        <NewPriceRequestDialog
          initial={{
            hotel_id: hotelId,
            destination: hotel?.destination ?? "",
            check_in: checkIn,
            check_out: checkOut,
            rooms,
            adults,
            children,
            client_id: clientId,
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

function Row({ k, v, strong, tone }: { k: string; v: string; strong?: boolean; tone?: "good" | "bad" }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={cn(strong && "font-semibold", tone === "bad" && "text-bad", tone === "good" && "text-good")}>{v}</dd>
    </div>
  );
}
