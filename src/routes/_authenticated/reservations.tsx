import { CustomerLink } from "@/features/customers/CustomerLink";
import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DataTable,
  ErrorBox,
  Loading,
  NativeSelect,
  PageHeader,
  SelectField,
  TextField,
} from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import {
  FormError,
  NoAccess,
  Pager,
  TextAreaField,
  useDebounced,
} from "@/features/master-data/components";
import { partyQuery } from "@/features/master-data/api";
import { createReservation, reservationsQuery } from "@/features/operations/api";
import {
  RESERVATION_SOURCES,
  RESERVATION_STATUS,
  dateAr,
  totalsText,
} from "@/features/operations/model";
import {
  Badge,
  CustomerPicker,
  NumberField,
  type PickedCustomer,
} from "@/features/operations/components";

type Search = {
  new?: string;
  request?: string;
  // From the hotel search: carried to the new reservation to open "add stay" pre-filled.
  hotel?: string;
  ci?: string;
  co?: string;
  meal?: string;
  cur?: string;
  room?: string;
  qty?: number;
};
const pick = (s: Record<string, unknown>, k: string) =>
  typeof s[k] === "string" ? { [k]: s[k] as string } : {};

export const Route = createFileRoute("/_authenticated/reservations")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...pick(s, "new"),
    ...pick(s, "request"),
    ...pick(s, "hotel"),
    ...pick(s, "ci"),
    ...pick(s, "co"),
    ...pick(s, "meal"),
    ...pick(s, "cur"),
    ...pick(s, "room"),
    ...(Number(s["qty"]) > 0 ? { qty: Math.floor(Number(s["qty"])) } : {}),
  }),
  head: () => ({
    meta: [
      { title: "الحجوزات — Valley X" },
      { name: "description", content: "ملفات الحجز متعددة البنود: فنادق ونقل وخدمات." },
      { property: "og:title", content: "الحجوزات — Valley X" },
      { property: "og:description", content: "ملفات الحجز متعددة البنود: فنادق ونقل وخدمات." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Reservations,
});

const statusLabel = (s: string) => RESERVATION_STATUS[s as keyof typeof RESERVATION_STATUS] ?? s;

function Reservations() {
  const { allows } = useAuth();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(search.new !== undefined);
  const debounced = useDebounced(q);
  const list = useQuery({
    ...reservationsQuery({ q: debounced, status, dateFrom, dateTo, page }),
    enabled: allows("reservations.view"),
  });
  if (!allows("reservations.view")) return <NoAccess what="الحجوزات" />;
  const reset = () => setPage(1);
  return (
    <>
      <PageHeader
        title="الحجوزات"
        description="كل حجز ملف واحد يضم إقامات بعدة فنادق ونقل وخدمات. حالة الحجز تشغيلية فقط؛ حالة السداد تُضاف في المرحلة المالية."
        actions={
          allows("reservations.create") && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" />
              حجز جديد
            </Button>
          )
        }
      />
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              reset();
            }}
            placeholder="رقم الحجز، العميل، النزيل، رقم تأكيد الفندق"
            aria-label="بحث"
            className="pe-8"
          />
        </div>
        <NativeSelect
          aria-label="الحالة"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            reset();
          }}
        >
          <option value="all">كل الحالات</option>
          {Object.entries(RESERVATION_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <Input
          type="date"
          dir="ltr"
          aria-label="من تاريخ"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            reset();
          }}
        />
        <Input
          type="date"
          dir="ltr"
          aria-label="إلى تاريخ"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            reset();
          }}
        />
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <DataTable
            rows={list.data.rows}
            empty={
              <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
                {debounced || status !== "all" || dateFrom || dateTo
                  ? "لا توجد حجوزات مطابقة."
                  : "لا توجد حجوزات بعد."}
              </p>
            }
            columns={[
              {
                key: "ref",
                header: "رقم الحجز",
                cell: (r) => (
                  <Link
                    to="/reservation"
                    search={{ id: r.id }}
                    dir="ltr"
                    className="font-medium text-primary hover:underline"
                  >
                    {r.ref}
                  </Link>
                ),
              },
              {
                key: "customer",
                header: "العميل",
                cell: (r) => (
                  <div>
                    <CustomerLink id={r.customer_party_id} name={r.customer_name} />
                    {r.lead_guest && (
                      <div className="text-xs text-muted-foreground">{r.lead_guest}</div>
                    )}
                  </div>
                ),
              },
              {
                key: "dates",
                header: "التواريخ",
                cell: (r) =>
                  r.first_date ? (
                    <span className="whitespace-nowrap">
                      {dateAr(r.first_date)} ← {dateAr(r.last_date)}
                    </span>
                  ) : (
                    "—"
                  ),
              },
              { key: "hotels", header: "الفنادق", cell: (r) => r.hotels || "—" },
              { key: "total", header: "قيمة البيع", cell: (r) => totalsText(r.totals) },
              {
                key: "status",
                header: "الحالة",
                cell: (r) => (
                  <span className="flex flex-col gap-1">
                    <Badge status={r.status} label={statusLabel(r.status)} />
                    {r.status === "pending_confirmation" &&
                      r.requested_lines > 0 &&
                      r.requested_lines < r.open_lines && (
                        <span className="text-xs text-muted-foreground">
                          تأكيد جزئي ({r.open_lines - r.requested_lines}/{r.open_lines})
                        </span>
                      )}
                  </span>
                ),
              },
            ]}
          />
          <Pager page={page} total={list.data.total} onPage={setPage} />
        </>
      )}
      {creating && (
        <CreateReservationDialog
          customerId={search.new || null}
          requestId={search.request ?? null}
          onClose={() => {
            setCreating(false);
            void navigate({ to: "/reservations", search: {}, replace: true });
          }}
          onCreated={(id) =>
            void navigate({
              to: "/reservation",
              search: search.hotel
                ? {
                    id,
                    hotel: search.hotel,
                    ...(search.ci ? { ci: search.ci } : {}),
                    ...(search.co ? { co: search.co } : {}),
                    ...(search.meal !== undefined ? { meal: search.meal } : {}),
                    ...(search.cur ? { cur: search.cur } : {}),
                    ...(search.room ? { room: search.room } : {}),
                    ...(search.qty ? { qty: search.qty } : {}),
                  }
                : { id },
            })
          }
        />
      )}
    </>
  );
}

function CreateReservationDialog({
  customerId,
  requestId,
  onClose,
  onCreated,
}: {
  customerId: string | null;
  requestId: string | null;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const preset = useQuery({ ...partyQuery(customerId ?? ""), enabled: Boolean(customerId) });
  useEffect(() => {
    if (preset.data && !customer)
      setCustomer({ id: preset.data.id, code: preset.data.code, name: preset.data.name });
  }, [preset.data, customer]);
  const [f, setF] = useState({
    source: "direct",
    lead: "",
    adults: "",
    children: "0",
    notes: "",
    ops: "",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!customer) throw new Error("اختر العميل");
      return createReservation({
        customer: customer.id,
        source: f.source,
        leadGuest: f.lead.trim(),
        adults: Number(f.adults) || 0,
        children: Number(f.children) || 0,
        notes: f.notes.trim(),
        opsNotes: f.ops.trim(),
        pricingRequest: requestId,
      });
    },
    onSuccess: (r) => {
      toast.success(`تم إنشاء الحجز ${r.ref}`);
      onCreated(r.id);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإنشاء"),
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => {
        if (!o && !save.isPending) onClose();
      }}
      title="حجز جديد"
      description="يُنشأ الحجز كمسودة، ثم تضيف الإقامات والنقل والخدمات وترسله للتأكيد."
      submitLabel="إنشاء الحجز"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <CustomerPicker value={customer} onChange={setCustomer} />
      {requestId && <p className="text-sm text-muted-foreground">مرتبط بطلب تسعير مقبول.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="مصدر الحجز"
          value={f.source}
          onChange={(e) => setF({ ...f, source: e.target.value })}
        >
          {Object.entries(RESERVATION_SOURCES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <TextField
          label="اسم النزيل الرئيسي"
          value={f.lead}
          onChange={(e) => setF({ ...f, lead: e.target.value })}
          maxLength={200}
        />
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
      </div>
      <TextAreaField
        label="ملاحظات للعميل / الحجز"
        value={f.notes}
        onChange={(e) => setF({ ...f, notes: e.target.value })}
        maxLength={2000}
        rows={2}
      />
      <TextAreaField
        label="تعليمات تشغيل داخلية"
        value={f.ops}
        onChange={(e) => setF({ ...f, ops: e.target.value })}
        maxLength={2000}
        rows={2}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
