import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, MapPin, Pencil, Star } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dl, ErrorBox, Loading } from "@/components/app/ui";
import { accommodationsQuery, governoratesQuery } from "@/features/master-data/api";
import { CONTRACT_MODES, label } from "@/features/master-data/model";
import { RecordStatusBadge } from "@/features/master-data/components";
import { todayIso, weekendText } from "@/features/operations/model";
import { SectionCard } from "@/features/operations/components";
import { AccommodationDialog, RoomTypesPanel } from "@/features/hotels/HotelForms";
import { HotelSeasons } from "@/features/hotels/HotelSeasons";
import { HotelCalendar } from "@/features/hotels/HotelCalendar";

const TABS = ["info", "prices", "calendar"] as const;
type Tab = (typeof TABS)[number];
type HotelSearch = { id: string; tab?: Tab; month?: string };

export const Route = createFileRoute("/_authenticated/hotel")({
  validateSearch: (s: Record<string, unknown>): HotelSearch => ({
    id: typeof s["id"] === "string" ? s["id"] : "",
    ...(TABS.includes(s["tab"] as Tab) ? { tab: s["tab"] as Tab } : {}),
    ...(typeof s["month"] === "string" && /^\d{4}-\d{2}$/.test(s["month"])
      ? { month: s["month"] }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "الفندق — Valley X" },
      {
        name: "description",
        content: "بيانات الفندق وأنواع الغرف والأسعار والغرف المتاحة في مكان واحد.",
      },
      { property: "og:title", content: "الفندق — Valley X" },
      {
        property: "og:description",
        content: "بيانات الفندق وأنواع الغرف والأسعار والغرف المتاحة في مكان واحد.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HotelPage,
});

function HotelPage() {
  const { allows } = useAuth();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/hotel" });
  const hotels = useQuery(accommodationsQuery);
  const governorates = useQuery(governoratesQuery);
  const [editing, setEditing] = useState(false);
  if (!search.id) return <p className="py-10 text-muted-foreground">لم يتم تحديد الفندق.</p>;
  if (hotels.error) return <ErrorBox error={hotels.error} />;
  if (!hotels.data) return <Loading label="جارٍ تحميل الفندق" />;
  const h = hotels.data.find((x) => x.id === search.id);
  if (!h) return <p className="py-10 text-muted-foreground">الفندق غير موجود.</p>;
  const tab = search.tab ?? "info";
  const canManage = allows("hotels.manage");
  const canSeePrices = allows("rates.view") || allows("supplier_costs.view");
  const canSeeCalendar = allows("rates.view") || allows("reservations.view");
  const gov = governorates.data?.find((g) => g.id === h.destination?.governorate_id)?.name;
  const rooms = h.room_types.filter((r) => r.is_active && r.room_type);
  return (
    <div className="space-y-4">
      <Link
        to="/accommodations"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronRight className="size-4" />
        الفنادق
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{h.name}</h1>
            {h.stars ? (
              <span className="inline-flex items-center gap-0.5 text-[oklch(0.6_0.13_80)]">
                {Array.from({ length: h.stars }, (_, i) => (
                  <Star key={i} className="size-3.5 fill-current" />
                ))}
              </span>
            ) : null}
            <RecordStatusBadge status={h.status} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
            <span dir="ltr">{h.code}</span>
            <span>·</span>
            <MapPin className="size-3.5" />
            {[h.destination?.name, gov].filter(Boolean).join("، ") || "بدون مدينة"}
            <span>·</span>
            {label(CONTRACT_MODES, h.contract_mode)}
            <span>·</span>
            الويك إند: {weekendText(h.weekend_days)}
          </p>
        </div>
        {canManage && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil className="size-4" />
            تعديل بيانات الفندق
          </Button>
        )}
      </header>

      <Tabs
        dir="rtl"
        value={tab}
        onValueChange={(v) =>
          void navigate({ search: { ...search, tab: v as Tab }, replace: true })
        }
      >
        <TabsList className="mb-3 flex h-auto flex-wrap justify-start">
          <TabsTrigger value="info">البيانات والغرف</TabsTrigger>
          {canSeePrices && <TabsTrigger value="prices">الأسعار</TabsTrigger>}
          {canSeeCalendar && <TabsTrigger value="calendar">التقويم والغرف المتاحة</TabsTrigger>}
        </TabsList>

        <TabsContent value="info" className="space-y-4">
          <SectionCard
            title="أنواع الغرف"
            actions={
              rooms.length > 0 && canSeePrices ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void navigate({ search: { ...search, tab: "prices" } })}
                >
                  الخطوة التالية: الأسعار
                </Button>
              ) : undefined
            }
          >
            <RoomTypesPanel hotel={h} canManage={canManage} />
          </SectionCard>
          <SectionCard title="بيانات الفندق">
            <Dl
              items={[
                ["المدينة", [h.destination?.name, gov].filter(Boolean).join("، ") || "—"],
                ["التعاقد", label(CONTRACT_MODES, h.contract_mode)],
                [
                  "حساب المورد",
                  h.supplier
                    ? `${h.supplier.code} ${h.supplier.name}`
                    : h.supplier_party_id
                      ? "مقيد"
                      : "—",
                ],
                ["عملة التعامل", h.default_currency],
                ["أيام الويك إند", weekendText(h.weekend_days)],
                ["الهاتف", h.phone || "—"],
                ["البريد", h.email || "—"],
                ["العنوان", h.address || "—"],
                ["قواعد خاصة", h.rules || "—"],
                ["ملاحظات", h.notes || "—"],
              ]}
            />
          </SectionCard>
        </TabsContent>

        {canSeePrices && (
          <TabsContent value="prices">
            {rooms.length === 0 ? (
              <p className="rounded-lg border border-dashed py-10 text-center text-muted-foreground">
                أضف أنواع الغرف أولًا من تبويب «البيانات والغرف»، ثم أدخل الأسعار هنا.
              </p>
            ) : (
              <HotelSeasons hotel={h} />
            )}
          </TabsContent>
        )}

        {canSeeCalendar && (
          <TabsContent value="calendar">
            <HotelCalendar
              hotel={h}
              month={search.month ?? todayIso().slice(0, 7)}
              onMonth={(month) => void navigate({ search: { ...search, month }, replace: true })}
            />
          </TabsContent>
        )}
      </Tabs>

      {editing && <AccommodationDialog row={h} onClose={() => setEditing(false)} />}
    </div>
  );
}
