import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Play, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  DataTable,
  Dl,
  ErrorBox,
  Loading,
  NativeSelect,
  PageHeader,
  SelectField,
  TextField,
} from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  accommodationsQuery,
  currenciesQuery,
  destinationsQuery,
  roomTypesQuery,
} from "@/features/master-data/api";
import { FormError, NoAccess, TextAreaField } from "@/features/master-data/components";
import {
  addPricingOffer,
  ensureHotelSupplier,
  createPricingRequest,
  opsKeys,
  pricingOptionsQuery,
  pricingRequestsQuery,
  suppliersQuery,
  transitionPricingRequest,
  type OptionRow,
  type PricingRequestRow,
} from "@/features/operations/api";
import {
  MEAL_PLANS,
  PRICING_REQUEST_STATUS,
  addDays,
  dateAr,
  dateTimeAr,
  formatMoney,
  nights,
  parseNumberMap,
  weekendText,
  childToPrices,
  gridToRooms,
} from "@/features/operations/model";
import {
  RoomPriceGrid,
  type ChildValue,
  type GridValue,
} from "@/features/operations/hotel-components";
import {
  ActionDialog,
  Badge,
  CustomerPicker,
  NumberField,
  SectionCard,
  type PickedCustomer,
} from "@/features/operations/components";

export const Route = createFileRoute("/_authenticated/pricing-requests")({
  head: () => ({
    meta: [
      { title: "طلبات التسعير — Valley X" },
      { name: "description", content: "طلبات تسعير الفنادق والخدمات غير المتعاقد عليها." },
      { property: "og:title", content: "طلبات التسعير — Valley X" },
      { property: "og:description", content: "طلبات تسعير الفنادق والخدمات غير المتعاقد عليها." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PricingRequests,
});

const label = (s: string) => PRICING_REQUEST_STATUS[s as keyof typeof PRICING_REQUEST_STATUS] ?? s;
const roomsText = (rooms: unknown) =>
  Object.entries(parseNumberMap(rooms))
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${k}`)
    .join(" + ") || "—";
const overdue = (r: PricingRequestRow) =>
  Boolean(r.needed_by) &&
  ["new", "in_progress"].includes(r.status) &&
  Date.parse(r.needed_by ?? "") < Date.now();

function PricingRequests() {
  const { allows } = useAuth();
  const [status, setStatus] = useState("open");
  const list = useQuery({
    ...pricingRequestsQuery(status === "open" ? "all" : status),
    enabled: allows("pricing_requests.view"),
  });
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  if (!allows("pricing_requests.view")) return <NoAccess what="طلبات التسعير" />;
  const rows = (list.data ?? []).filter(
    (r) => status !== "open" || ["new", "in_progress", "priced"].includes(r.status),
  );
  const open = rows.find((r) => r.id === openId) ?? (list.data ?? []).find((r) => r.id === openId);
  return (
    <>
      <PageHeader
        title="طلبات التسعير"
        description="للفنادق والخدمات غير المتعاقد عليها: المبيعات ترسل الطلب، وفريق التعاقدات يرد بالتكلفة وسعر البيع المقترح، ويُحفظ السعر لاستخدامه في الحجز."
        actions={
          allows("pricing_requests.create") && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" />
              طلب تسعير
            </Button>
          )
        }
      />
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <DataTable
          rows={rows}
          search={(r) =>
            `${r.ref} ${r.customer?.name ?? ""} ${r.accommodation?.name ?? r.hotel_name}`
          }
          toolbar={
            <NativeSelect
              aria-label="الحالة"
              className="w-auto"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="open">المفتوحة</option>
              <option value="all">الكل</option>
              {Object.entries(PRICING_REQUEST_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          }
          empty={
            <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
              لا توجد طلبات.
            </p>
          }
          columns={[
            {
              key: "ref",
              header: "الرقم",
              cell: (r) => (
                <button
                  type="button"
                  dir="ltr"
                  className="font-medium text-primary hover:underline"
                  onClick={() => setOpenId(r.id)}
                >
                  {r.ref}
                </button>
              ),
            },
            {
              key: "hotel",
              header: "الفندق",
              cell: (r) =>
                r.accommodation?.name ?? (
                  <span>
                    {r.hotel_name} <span className="text-xs text-muted-foreground">(غير مسجل)</span>
                  </span>
                ),
            },
            { key: "customer", header: "العميل", cell: (r) => r.customer?.name ?? "—" },
            {
              key: "dates",
              header: "الإقامة",
              cell: (r) => (
                <span className="whitespace-nowrap">
                  {dateAr(r.check_in)} · {nights(r.check_in, r.check_out)} ليالٍ
                </span>
              ),
            },
            { key: "rooms", header: "الغرف", cell: (r) => roomsText(r.rooms) },
            {
              key: "needed",
              header: "مطلوب الرد قبل",
              cell: (r) =>
                r.needed_by ? (
                  <span className={overdue(r) ? "font-medium text-bad" : ""}>
                    {dateTimeAr(r.needed_by)}
                    {overdue(r) ? " — متأخر" : ""}
                  </span>
                ) : (
                  "—"
                ),
            },
            {
              key: "status",
              header: "الحالة",
              cell: (r) => <Badge status={r.status} label={label(r.status)} />,
            },
          ]}
        />
      )}
      {creating && (
        <CreateRequestDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setOpenId(id);
            setStatus("open");
          }}
        />
      )}
      <Sheet
        open={openId !== null}
        onOpenChange={(o) => {
          if (!o) setOpenId(null);
        }}
      >
        <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetTitle className="sr-only">طلب التسعير</SheetTitle>
          {open && <RequestDetail request={open} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function RequestDetail({ request: r }: { request: PricingRequestRow }) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const options = useQuery(pricingOptionsQuery(r.id));
  const [action, setAction] = useState<null | {
    kind: "decline" | "cancel" | "accept";
    option?: OptionRow;
  }>(null);
  const [adding, setAdding] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["ops", "requests"] });
    void qc.invalidateQueries({ queryKey: opsKeys.request(r.id) });
  };
  const start = useMutation({
    mutationFn: () => transitionPricingRequest(r.id, "start"),
    onSuccess: () => {
      toast.success("بدأ التسعير");
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر"),
  });
  const responder = allows("pricing_requests.respond") && allows("supplier_costs.view");
  const requester = allows("pricing_requests.create");
  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p dir="ltr" className="text-start text-sm text-muted-foreground">
            {r.ref}
          </p>
          <h2 className="text-xl font-semibold">{r.accommodation?.name ?? r.hotel_name}</h2>
        </div>
        <Badge status={r.status} label={label(r.status)} />
      </div>
      <Dl
        items={[
          ["العميل", r.customer?.name ?? "—"],
          ["الوجهة", r.destination?.name ?? "—"],
          ["الوصول", dateAr(r.check_in)],
          ["المغادرة", `${dateAr(r.check_out)} (${nights(r.check_in, r.check_out)} ليالٍ)`],
          ["الغرف", roomsText(r.rooms)],
          ["الأفراد", `${r.adults} بالغ، ${r.children} طفل`],
          [
            "الوجبات",
            MEAL_PLANS[(r.meal_plan in MEAL_PLANS ? r.meal_plan : "") as keyof typeof MEAL_PLANS],
          ],
          ["العملة", r.currency],
          ["مطلوب الرد قبل", r.needed_by ? dateTimeAr(r.needed_by) : "—"],
          ["ملاحظات", r.notes || "—"],
          ...(r.decision_note ? [["ملاحظة القرار", r.decision_note] as [string, string]] : []),
        ]}
      />
      {!r.accommodation_id && (
        <p className="rounded-md border border-warn/40 bg-warn/10 p-3 text-sm">
          الفندق غير مسجل في دليل الفنادق. على فريق التعاقدات إضافته من شاشة الفنادق قبل إضافة
          العرض.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {responder && r.status === "new" && (
          <Button size="sm" onClick={() => start.mutate()} disabled={start.isPending}>
            <Play className="size-4" />
            بدء التسعير
          </Button>
        )}
        {responder && ["new", "in_progress", "priced"].includes(r.status) && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            إضافة عرض
          </Button>
        )}
        {requester && r.status === "priced" && (
          <Button size="sm" variant="outline" onClick={() => setAction({ kind: "decline" })}>
            <X className="size-4" />
            رفض العروض
          </Button>
        )}
        {requester && ["new", "in_progress", "priced"].includes(r.status) && (
          <Button size="sm" variant="ghost" onClick={() => setAction({ kind: "cancel" })}>
            إلغاء الطلب
          </Button>
        )}
        {requester &&
          r.status === "accepted" &&
          r.customer_party_id &&
          allows("reservations.create") && (
            <Button
              size="sm"
              onClick={() =>
                void navigate({
                  to: "/reservations",
                  search: { new: r.customer_party_id ?? "", request: r.id },
                })
              }
            >
              إنشاء حجز من الطلب
            </Button>
          )}
      </div>
      <SectionCard title="العروض">
        {options.error ? (
          <ErrorBox error={options.error} />
        ) : !options.data ? (
          <Loading label="جارٍ التحميل" />
        ) : options.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">لم تُضف عروض بعد.</p>
        ) : (
          <ul className="space-y-3">
            {options.data.map((o) => {
              const sell = o.sell;
              const cost = o.cost;
              const expired = o.offer_valid_until < new Date().toISOString().slice(0, 10);
              return (
                <li
                  key={o.id}
                  className={`rounded-md border p-3 text-sm ${o.is_selected ? "border-good" : ""}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {sell?.accommodation?.name ?? "—"}
                      {cost?.supplier ? (
                        <>
                          {" "}
                          — عبر{" "}
                          <SupplierLink id={cost.supplier_party_id} name={cost.supplier.name} />
                        </>
                      ) : (
                        ""
                      )}
                    </p>
                    <span className={expired ? "text-bad" : "text-muted-foreground"}>
                      صالح حتى {dateAr(o.offer_valid_until)}
                      {expired ? " (منتهي)" : ""}
                    </span>
                  </div>
                  {sell && (
                    <p className="mt-1">
                      سعر البيع لليلة: <OfferPrices rate={sell} />
                    </p>
                  )}
                  {cost && (
                    <p className="text-muted-foreground">
                      التكلفة لليلة: <OfferPrices rate={cost} />
                    </p>
                  )}
                  {o.notes && <p className="text-muted-foreground">{o.notes}</p>}
                  {o.is_selected && <p className="mt-1 font-medium text-good">العرض المختار</p>}
                  {requester && r.status === "priced" && !expired && (
                    <Button
                      className="mt-2"
                      size="sm"
                      onClick={() => setAction({ kind: "accept", option: o })}
                    >
                      <Check className="size-4" />
                      قبول هذا العرض
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {adding && (
        <AddOptionDialog
          request={r}
          onClose={() => {
            setAdding(false);
            refresh();
          }}
        />
      )}
      {action && (
        <ActionDialog
          title={
            action.kind === "accept"
              ? "قبول العرض"
              : action.kind === "decline"
                ? "رفض العروض"
                : "إلغاء الطلب"
          }
          submitLabel="تأكيد"
          destructive={action.kind !== "accept"}
          needReason={action.kind === "cancel"}
          reasonLabel={action.kind === "cancel" ? "سبب الإلغاء" : "ملاحظة"}
          onSubmit={async (note) => {
            await transitionPricingRequest(r.id, action.kind, note, action.option?.id ?? null);
            toast.success("تم");
            refresh();
          }}
          onClose={() => setAction(null)}
        />
      )}
    </div>
  );
}

/** "DBL 1,000 (ويك إند 1,200) · TBL … · طفل …" for an offer's season. */
function OfferPrices({
  rate,
}: {
  rate: Pick<NonNullable<OptionRow["sell"]>, "rooms" | "currency" | "child_price">;
}) {
  const parts = [...rate.rooms]
    .sort((a, b) => (a.room_type?.code ?? "").localeCompare(b.room_type?.code ?? ""))
    .map((x) => {
      const we =
        x.weekend_price !== null && x.weekend_price !== x.weekday_price
          ? ` (ويك إند ${formatMoney(x.weekend_price, rate.currency)})`
          : "";
      return `${x.room_type?.code ?? "?"} ${formatMoney(x.weekday_price, rate.currency)}${we}`;
    });
  if (rate.child_price !== null) parts.push(`طفل ${formatMoney(rate.child_price, rate.currency)}`);
  return <>{parts.join(" · ") || "—"}</>;
}

function CreateRequestDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const hotels = useQuery(accommodationsQuery);
  const destinations = useQuery(destinationsQuery);
  const roomTypes = useQuery(roomTypesQuery);
  const currencies = useQuery(currenciesQuery);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [f, setF] = useState({
    hotel: "",
    hotelName: "",
    destination: "",
    checkIn: "",
    checkOut: "",
    meal: "",
    currency: "EGP",
    adults: "",
    children: "0",
    neededBy: "",
    notes: "",
  });
  const [rooms, setRooms] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!f.hotel && !f.hotelName.trim()) throw new Error("اختر الفندق أو اكتب اسمه");
      if (!f.checkIn || !f.checkOut || f.checkOut <= f.checkIn)
        throw new Error("حدد تاريخ وصول ومغادرة صحيحين");
      const r: Record<string, number> = {};
      for (const [k, v] of Object.entries(rooms)) {
        const n = Number(v);
        if (n > 0) r[k] = Math.floor(n);
      }
      if (Object.keys(r).length === 0) throw new Error("حدد عدد الغرف المطلوبة");
      return createPricingRequest({
        customer_party_id: customer?.id ?? null,
        accommodation_id: f.hotel || null,
        hotel_name: f.hotel ? "" : f.hotelName.trim(),
        destination_id: f.destination || null,
        check_in: f.checkIn,
        check_out: f.checkOut,
        meal_plan: f.meal,
        currency: f.currency,
        rooms: r,
        adults: Number(f.adults) || 0,
        children: Number(f.children) || 0,
        needed_by: f.neededBy ? new Date(f.neededBy).toISOString() : null,
        notes: f.notes.trim(),
      });
    },
    onSuccess: (id) => {
      toast.success("تم إرسال طلب التسعير");
      onCreated(id);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإرسال"),
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="طلب تسعير جديد"
      submitLabel="إرسال للتعاقدات"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <CustomerPicker
        value={customer}
        onChange={setCustomer}
        label="العميل (يُحفظ السعر خاصًا به)"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="الفندق"
          value={f.hotel}
          onChange={(e) => setF({ ...f, hotel: e.target.value })}
        >
          <option value="">فندق غير مسجل</option>
          {(hotels.data ?? [])
            .filter((h) => h.status === "active")
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
        </SelectField>
        {!f.hotel && (
          <TextField
            label="اسم الفندق"
            value={f.hotelName}
            onChange={(e) => setF({ ...f, hotelName: e.target.value })}
            maxLength={200}
          />
        )}
        <SelectField
          label="الوجهة"
          value={f.destination}
          onChange={(e) => setF({ ...f, destination: e.target.value })}
        >
          <option value="">غير محددة</option>
          {(destinations.data ?? [])
            .filter((d) => d.is_active)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </SelectField>
        <TextField
          label="الوصول"
          type="date"
          dir="ltr"
          value={f.checkIn}
          onChange={(e) => setF({ ...f, checkIn: e.target.value })}
          required
        />
        <TextField
          label="المغادرة"
          type="date"
          dir="ltr"
          value={f.checkOut}
          onChange={(e) => setF({ ...f, checkOut: e.target.value })}
          required
          hint={
            f.checkIn && f.checkOut > f.checkIn
              ? `${nights(f.checkIn, f.checkOut)} ليالٍ`
              : undefined
          }
        />
        <SelectField
          label="الوجبات"
          value={f.meal}
          onChange={(e) => setF({ ...f, meal: e.target.value })}
        >
          {Object.entries(MEAL_PLANS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="العملة"
          value={f.currency}
          onChange={(e) => setF({ ...f, currency: e.target.value })}
        >
          {(currencies.data ?? [])
            .filter((c) => c.is_active)
            .map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
        </SelectField>
        {(roomTypes.data ?? [])
          .filter((t) => t.is_active)
          .map((t) => (
            <NumberField
              key={t.id}
              label={`عدد غرف ${t.code} — ${t.name_ar}`}
              step="1"
              value={rooms[t.code] ?? ""}
              onChange={(v) => setRooms({ ...rooms, [t.code]: v })}
            />
          ))}
        <NumberField
          label="عدد البالغين"
          step="1"
          value={f.adults}
          onChange={(v) => setF({ ...f, adults: v })}
        />
        <NumberField
          label="عدد الأطفال"
          step="1"
          value={f.children}
          onChange={(v) => setF({ ...f, children: v })}
        />
        <TextField
          label="مطلوب الرد قبل"
          type="datetime-local"
          dir="ltr"
          value={f.neededBy}
          onChange={(e) => setF({ ...f, neededBy: e.target.value })}
        />
      </div>
      <TextAreaField
        label="ملاحظات وطلبات خاصة"
        value={f.notes}
        onChange={(e) => setF({ ...f, notes: e.target.value })}
        maxLength={2000}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

function AddOptionDialog({
  request: r,
  onClose,
}: {
  request: PricingRequestRow;
  onClose: () => void;
}) {
  const hotels = useQuery(accommodationsQuery);
  const roomTypes = useQuery(roomTypesQuery);
  const suppliers = useQuery(suppliersQuery(["hotel", "agency"]));
  const lastNight = addDays(r.check_out, -1);
  const [f, setF] = useState({
    hotel: r.accommodation_id ?? "",
    supplier: "",
    from: r.check_in,
    to: lastNight,
    until: "",
    notes: "",
  });
  const [cost, setCost] = useState<GridValue>({});
  const [costChild, setCostChild] = useState<ChildValue>({ weekday: "", weekend: "" });
  const [sell, setSell] = useState<GridValue>({});
  const [sellChild, setSellChild] = useState<ChildValue>({ weekday: "", weekend: "" });
  const [error, setError] = useState("");
  const hotel = (hotels.data ?? []).find((h) => h.id === f.hotel);
  // Room types: what the request asked for plus what the hotel offers.
  const rooms = useMemo(() => {
    const wanted = new Set(Object.keys(parseNumberMap(r.rooms)));
    const ids = new Set(
      (hotel?.room_types ?? []).filter((t) => t.is_active).map((t) => t.room_type_id),
    );
    return (roomTypes.data ?? [])
      .filter((t) => t.is_active && (ids.has(t.id) || wanted.has(t.code)))
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((t) => ({ id: t.id, code: t.code, name: t.name_ar }));
  }, [r.rooms, hotel, roomTypes.data]);
  const toOffer = (grid: GridValue) =>
    Object.fromEntries(
      gridToRooms(rooms, grid).map((x) => [x.code, { weekday: x.weekday, weekend: x.weekend }]),
    );
  const save = useMutation({
    mutationFn: async () => {
      if (!f.hotel) throw new Error("اختر الفندق (أضفه لدليل الفنادق إن لم يكن موجودًا)");
      const supplier = f.supplier || (await ensureHotelSupplier(f.hotel));
      if (!f.until) throw new Error("حدد تاريخ صلاحية العرض");
      const costRooms = toOffer(cost);
      const sellRooms = toOffer(sell);
      if (!Object.keys(sellRooms).length)
        throw new Error("أدخل سعر البيع لنوع غرفة واحد على الأقل");
      for (const code of Object.keys(sellRooms))
        if (!costRooms[code]) throw new Error(`أدخل تكلفة الغرفة ${code}`);
      const cc = childToPrices(costChild);
      const sc = childToPrices(sellChild);
      if ((cc.weekend ?? cc.weekday) !== cc.weekday || (sc.weekend ?? sc.weekday) !== sc.weekday)
        throw new Error("سعر الطفل في العرض واحد لكل الليالي؛ اترك خانة الويك إند للطفل فارغة");
      await addPricingOffer({
        request: r.id,
        accommodation: f.hotel,
        supplier,
        currency: r.currency,
        mealPlan: r.meal_plan,
        validFrom: f.from,
        validTo: f.to,
        offerValidUntil: f.until,
        costRooms,
        costChild: cc.weekday ?? 0,
        sellRooms,
        sellChild: sc.weekday ?? 0,
        notes: f.notes.trim(),
      });
    },
    onSuccess: () => {
      toast.success("تمت إضافة العرض وحفظ الأسعار");
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title={`عرض سعر — ${r.ref}`}
      description="يُحفظ كسعر تكلفة وسعر بيع خاص بهذا العميل للفترة، ويُستخدم تلقائيًا عند الحجز."
      submitLabel="حفظ العرض"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="الفندق"
          value={f.hotel}
          onChange={(e) => setF({ ...f, hotel: e.target.value })}
        >
          <option value="">اختر</option>
          {(hotels.data ?? [])
            .filter((h) => h.status === "active")
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
        </SelectField>
        <SelectField
          label="نشتري من"
          value={f.supplier}
          onChange={(e) => setF({ ...f, supplier: e.target.value })}
          hint="الافتراضي: الفندق نفسه. اختر وكالة لو بنشتري عن طريق وسيط."
        >
          <option value="">الفندق نفسه</option>
          {(suppliers.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="السعر صالح من ليلة"
          type="date"
          dir="ltr"
          value={f.from}
          onChange={(e) => setF({ ...f, from: e.target.value })}
        />
        <TextField
          label="حتى ليلة"
          type="date"
          dir="ltr"
          value={f.to}
          onChange={(e) => setF({ ...f, to: e.target.value })}
          hint="يجب أن تغطي ليالي الطلب"
        />
        <TextField
          label="العرض صالح للعميل حتى"
          type="date"
          dir="ltr"
          value={f.until}
          onChange={(e) => setF({ ...f, until: e.target.value })}
          required
        />
      </div>
      {hotel && (
        <p className="text-xs text-muted-foreground">
          الويك إند في هذا الفندق: {weekendText(hotel.weekend_days)}.
        </p>
      )}
      <SectionCard title={`التكلفة لليلة (${r.currency})`}>
        <RoomPriceGrid
          rooms={rooms}
          value={cost}
          onChange={setCost}
          child={costChild}
          onChildChange={setCostChild}
          currency={r.currency}
        />
      </SectionCard>
      <SectionCard title={`سعر البيع للعميل لليلة (${r.currency})`}>
        <RoomPriceGrid
          rooms={rooms}
          value={sell}
          onChange={setSell}
          child={sellChild}
          onChildChange={setSellChild}
          currency={r.currency}
          compare={{ rooms: cost, child: costChild }}
        />
      </SectionCard>
      <TextAreaField
        label="ملاحظات العرض"
        value={f.notes}
        onChange={(e) => setF({ ...f, notes: e.target.value })}
        maxLength={1000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
