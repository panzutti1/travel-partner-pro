import { useMemo, useState } from "react";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, LayoutGrid, MapPin, Plus, Table2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { HotelCover } from "@/features/hotel-bookings/HotelCatalog";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { DataTable, ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { accommodationsQuery, governoratesQuery } from "@/features/master-data/api";
import { CONTRACT_MODES, label, nameKey } from "@/features/master-data/model";
import {
  HOTEL_STATUS,
  HotelStatusActions,
  HotelStatusBadge,
  visibleHotelStatuses,
} from "@/features/hotels/HotelStatusActions";
import { DestinationOptions } from "@/features/operations/hotel-components";
import { weekendText } from "@/features/operations/model";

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
  const statuses = visibleHotelStatuses(allows("hotels.delete"));
  const list = useQuery(accommodationsQuery);
  const governorates = useQuery(governoratesQuery);
  const [mode, setMode] = useState("");
  const [governorate, setGovernorate] = useState("");
  const [destination, setDestination] = useState("");
  const [status, setStatus] = useState("active");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  const open = (id: string) => void navigate({ to: "/hotel", search: { id } });
  const rows = useMemo(
    () =>
      (list.data ?? []).filter(
        (h) =>
          (!mode || h.contract_mode === mode) &&
          (!governorate || h.destination?.governorate_id === governorate) &&
          (!destination || h.destination_id === destination) &&
          (status === "all" ? h.status !== "archived" : h.status === status),
      ),
    [list.data, mode, governorate, destination, status],
  );
  const filters = (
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
        <option value="all">الظاهرة والمخفية</option>
        {statuses.map((k) => (
          <option key={k} value={k}>
            {k === "archived" ? "المحذوفة" : HOTEL_STATUS[k]}
          </option>
        ))}
      </NativeSelect>
    </>
  );
  const shown = rows.filter((h) =>
    `${h.code} ${h.name} ${nameKey(h.name)} ${h.destination?.name ?? ""}`
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <PageHeader
        title="الفنادق"
        description="اضغط على أي فندق لتفتح صفحته: البيانات وأنواع الغرف والأسعار (وسط الأسبوع، الويك إند، الأيام الخاصة) والغرف المتاحة، كلها في مكان واحد."
        actions={
          canManage && (
            <Button
              onClick={() => void navigate({ to: "/add-supplier", search: { type: "hotel" } })}
            >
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
      ) : view === "cards" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="ابحث باسم الفندق أو الكود أو المدينة"
              aria-label="بحث"
              className="h-10 w-full sm:w-72"
            />
            {filters}
            <ViewToggle view={view} onView={setView} />
          </div>
          {shown.length === 0 ? (
            <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
              {list.data.length ? "لا توجد فنادق مطابقة." : "لم تتم إضافة فنادق بعد."}
            </p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((h) => (
                <li key={h.id} className="relative">
                  <div className="absolute start-2 top-2 z-10 flex gap-1 [&_button]:bg-card/90 [&_button]:backdrop-blur">
                    <HotelStatusActions hotel={h} status={h.status} size="icon" />
                  </div>
                  <Link
                    to="/hotel"
                    search={{ id: h.id }}
                    className="vx-card group block overflow-hidden rounded-2xl border transition-shadow hover:shadow-lg"
                  >
                    <HotelCover path={h.cover_path} name={h.name} className="h-44 w-full" />
                    <div className="space-y-1.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-base font-semibold leading-snug">
                          {h.name}
                        </h3>
                        <HotelStatusBadge status={h.status} />
                      </div>
                      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        <MapPin className="size-3.5" />
                        {h.destination?.name ?? "—"}
                        {h.stars ? (
                          <span className="ms-auto text-gold">{"★".repeat(h.stars)}</span>
                        ) : null}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span dir="ltr">{h.code}</span>
                        <span>{label(CONTRACT_MODES, h.contract_mode)}</span>
                        <span>
                          {h.room_types
                            .filter((r) => r.is_active)
                            .map((r) => r.room_type?.code)
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </span>
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <DataTable
          rows={rows}
          search={(h) => `${h.code} ${h.name} ${nameKey(h.name)} ${h.destination?.name ?? ""}`}
          toolbar={
            <>
              {filters}
              <ViewToggle view={view} onView={setView} />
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
                  <SupplierLink id={h.supplier_party_id}>
                    <span dir="ltr">{h.supplier.code}</span> {h.supplier.name}
                  </SupplierLink>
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
              cell: (h) => <HotelStatusBadge status={h.status} />,
            },
            {
              key: "actions",
              header: "",
              cell: (h) => (
                <div className="flex items-center justify-end gap-1">
                  <HotelStatusActions hotel={h} status={h.status} size="icon" />
                  <Button variant="ghost" size="sm" onClick={() => open(h.id)}>
                    فتح
                    <ChevronLeft className="size-4" />
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}
    </>
  );
}

function ViewToggle({
  view,
  onView,
}: {
  view: "cards" | "table";
  onView: (v: "cards" | "table") => void;
}) {
  return (
    <div
      className="inline-flex rounded-lg border bg-card p-0.5"
      role="group"
      aria-label="طريقة العرض"
    >
      {(
        [
          ["cards", "كروت", LayoutGrid],
          ["table", "جدول", Table2],
        ] as const
      ).map(([k, text, Icon]) => (
        <button
          key={k}
          type="button"
          aria-pressed={view === k}
          onClick={() => onView(k)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors",
            view === k
              ? "bg-primary-solid text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" />
          {text}
        </button>
      ))}
    </div>
  );
}
