import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Plus } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { accommodationsQuery, governoratesQuery } from "@/features/master-data/api";
import { CONTRACT_MODES, RECORD_STATUS, label, nameKey } from "@/features/master-data/model";
import { RecordStatusBadge } from "@/features/master-data/components";
import { DestinationOptions } from "@/features/operations/hotel-components";
import { weekendText } from "@/features/operations/model";
import { AccommodationDialog } from "@/features/hotels/HotelForms";

export const Route = createFileRoute("/_authenticated/accommodations")({
  head: () => ({
    meta: [
      { title: "الفنادق — Valley X" },
      { name: "description", content: "الفنادق: البيانات والغرف والأسعار والغرف المتاحة." },
      { property: "og:title", content: "الفنادق — Valley X" },
      { property: "og:description", content: "الفنادق: البيانات والغرف والأسعار والغرف المتاحة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Accommodations,
});

function Accommodations() {
  const { allows } = useAuth();
  const canManage = allows("hotels.manage");
  const list = useQuery(accommodationsQuery);
  const governorates = useQuery(governoratesQuery);
  const [mode, setMode] = useState("");
  const [governorate, setGovernorate] = useState("");
  const [destination, setDestination] = useState("");
  const [status, setStatus] = useState("active");
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const open = (id: string) => void navigate({ to: "/hotel", search: { id } });
  const rows = useMemo(
    () =>
      (list.data ?? []).filter(
        (h) =>
          (!mode || h.contract_mode === mode) &&
          (!governorate || h.destination?.governorate_id === governorate) &&
          (!destination || h.destination_id === destination) &&
          (status === "all" || h.status === status),
      ),
    [list.data, mode, governorate, destination, status],
  );
  return (
    <>
      <PageHeader
        title="الفنادق"
        description="اضغط على أي فندق لتفتح صفحته: البيانات وأنواع الغرف والأسعار (وسط الأسبوع، الويك إند، الأيام الخاصة) والغرف المتاحة، كلها في مكان واحد."
        actions={
          canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" />
              إضافة فندق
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
          search={(h) => `${h.code} ${h.name} ${nameKey(h.name)} ${h.destination?.name ?? ""}`}
          toolbar={
            <>
              <NativeSelect
                aria-label="التعاقد"
                className="w-auto"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="">كل الفنادق</option>
                {Object.entries(CONTRACT_MODES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="المحافظة"
                className="w-auto"
                value={governorate}
                onChange={(e) => {
                  setGovernorate(e.target.value);
                  setDestination("");
                }}
              >
                <option value="">كل المحافظات</option>
                {governorates.data?.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="المدينة"
                className="w-auto"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
              >
                <option value="">كل المدن</option>
                <DestinationOptions selected={destination} />
              </NativeSelect>
              <NativeSelect
                aria-label="الحالة"
                className="w-auto"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="all">كل الحالات</option>
                {Object.entries(RECORD_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
            </>
          }
          empty={
            <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
              {list.data.length ? "لا توجد فنادق مطابقة." : "لم تتم إضافة فنادق بعد."}
            </p>
          }
          columns={[
            {
              key: "code",
              header: "الكود",
              cell: (h) => <span dir="ltr">{h.code}</span>,
              sortValue: (h) => h.code,
            },
            {
              key: "name",
              header: "الفندق",
              cell: (h) => (
                <div>
                  <Link
                    to="/hotel"
                    search={{ id: h.id }}
                    className="font-medium text-primary hover:underline"
                  >
                    {h.name}
                  </Link>
                  {h.stars ? (
                    <span className="ms-1 text-xs text-muted-foreground">
                      {"★".repeat(h.stars)}
                    </span>
                  ) : null}
                </div>
              ),
              sortValue: (h) => h.name,
            },
            {
              key: "destination",
              header: "المدينة",
              cell: (h) => h.destination?.name ?? "—",
              sortValue: (h) => h.destination?.name ?? "",
            },
            { key: "mode", header: "التعاقد", cell: (h) => label(CONTRACT_MODES, h.contract_mode) },
            {
              key: "supplier",
              header: "حساب المورد",
              cell: (h) =>
                h.supplier ? (
                  <span>
                    <span dir="ltr">{h.supplier.code}</span> {h.supplier.name}
                  </span>
                ) : h.supplier_party_id ? (
                  "مقيد"
                ) : (
                  "—"
                ),
            },
            {
              key: "rooms",
              header: "الغرف",
              cell: (h) =>
                h.room_types
                  .filter((r) => r.is_active)
                  .map((r) => r.room_type?.code)
                  .filter(Boolean)
                  .join(" · ") || "—",
            },
            {
              key: "weekend",
              header: "الويك إند",
              cell: (h) => <span className="text-xs">{weekendText(h.weekend_days)}</span>,
            },
            {
              key: "status",
              header: "الحالة",
              cell: (h) => <RecordStatusBadge status={h.status} />,
            },
            {
              key: "actions",
              header: "",
              cell: (h) => (
                <Button variant="ghost" size="sm" onClick={() => open(h.id)}>
                  فتح
                  <ChevronLeft className="size-4" />
                </Button>
              ),
            },
          ]}
        />
      )}
      {adding && (
        <AccommodationDialog row={undefined} onClose={() => setAdding(false)} onSaved={open} />
      )}
    </>
  );
}
