import { useState } from "react";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Images, MapPin, Pencil, Star } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dl, ErrorBox, Loading } from "@/components/app/ui";
import { accommodationsQuery, governoratesQuery } from "@/features/master-data/api";
import { CONTRACT_MODES, label } from "@/features/master-data/model";
import { todayIso, weekendText } from "@/features/operations/model";
import { SectionCard } from "@/features/operations/components";
import { AccommodationDialog, RoomTypesPanel } from "@/features/hotels/HotelForms";
import { HotelSeasons } from "@/features/hotels/HotelSeasons";
import { HotelDocumentsPanel, MissingDocumentsBanner } from "@/features/hotels/HotelDocuments";
import { PayoutAccountsPanel } from "@/features/hotels/PayoutAccounts";
import { ensureHotelSupplier } from "@/features/operations/api";
import { HotelCalendar } from "@/features/hotels/HotelCalendar";
import { HotelChildPolicy } from "@/features/hotels/HotelChildPolicy";
import { HotelProfileEditor } from "@/features/hotels/HotelProfileEditor";
import { HotelWebExtraEditor } from "@/features/hotels/HotelWebExtra";
import { HotelDetailsDialog } from "@/features/hotels/HotelDetails";
import { HotelStatusActions, HotelStatusBadge } from "@/features/hotels/HotelStatusActions";
import { TermsEditor } from "@/features/payments/TermsEditor";
import { KeyContactsCard } from "@/features/customers/KeyContacts";
import { RequirementsEditor } from "@/features/booking-docs/RequirementsEditor";
import { PaymentTermsField } from "@/features/finance-desk/components";

const TABS = ["info", "calendar", "details"] as const;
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
  const [showing, setShowing] = useState(false);
  if (!search.id) return <p className="py-10 text-muted-foreground">لم يتم تحديد الفندق.</p>;
  if (hotels.error) return <ErrorBox error={hotels.error} />;
  if (!hotels.data) return <Loading label="جارٍ تحميل الفندق" />;
  const h = hotels.data.find((x) => x.id === search.id);
  if (!h || (h.status === "archived" && !allows("hotels.delete")))
    return <p className="py-10 text-muted-foreground">الفندق غير موجود.</p>;
  const tab = search.tab ?? "info";
  const canManage = allows("hotels.manage");
  const canSeeCost = allows("supplier_costs.view");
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
            <HotelStatusBadge status={h.status} />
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
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowing(true)}>
            <Images className="size-4" />
            صفحة الفندق
          </Button>
          {canManage && (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <Pencil className="size-4" />
              تعديل بيانات الفندق
            </Button>
          )}
          <HotelStatusActions hotel={h} status={h.status} afterDelete />
        </div>
      </header>
      {h.status !== "active" && (
        <p className="rounded-md border border-warn/40 bg-warn/10 p-3 text-sm">
          {h.status === "archived"
            ? "الفندق ده محذوف: مش ظاهر لأي حد غير المدير العام، ولا بيظهر في الحجز ولا على الموقع. الحجوزات القديمة عليه زي ما هي."
            : "الفندق ده مخفي: مش بيظهر في «إنشاء حجز» ولا البحث ولا على الموقع. صفحته وأسعاره زي ما هي."}
        </p>
      )}
      {showing && <HotelDetailsDialog hotelId={h.id} onClose={() => setShowing(false)} />}

      <Tabs
        dir="rtl"
        value={tab}
        onValueChange={(v) =>
          void navigate({ search: { ...search, tab: v as Tab }, replace: true })
        }
      >
        <TabsList className="mb-3 flex h-auto flex-wrap justify-start">
          <TabsTrigger value="info">{canSeeCost ? "الغرف وأسعار التكلفة" : "الغرف"}</TabsTrigger>
          {canSeeCalendar && <TabsTrigger value="calendar">التقويم والغرف المتاحة</TabsTrigger>}
          <TabsTrigger value="details">البيانات والحسابات والمستندات</TabsTrigger>
        </TabsList>

        <TabsContent value="info" className="space-y-4">
          <MissingDocumentsBanner hotelId={h.id} />
          {(!h.tax_id || !h.commercial_registration) && (
            <p className="rounded-md border border-bad/40 bg-bad/5 p-3 text-sm text-bad">
              الرقم الضريبي أو السجل التجاري غير مسجل لهذا الفندق. اضغط «تعديل بيانات الفندق»
              وأكملهم.
            </p>
          )}
          {canManage && (
            <SectionCard title="صفحة الفندق للعرض (صور، وصف، مميزات، موقع)">
              <HotelProfileEditor hotelId={h.id} />
            </SectionCard>
          )}
          {canManage && (
            <SectionCard title="صفحة الفندق على موقع الشركات (زي بوكينج: الغرف، القواعد، المنطقة، الأسئلة)">
              <HotelWebExtraEditor hotelId={h.id} />
            </SectionCard>
          )}
          <SectionCard title="أنواع الغرف">
            <RoomTypesPanel hotel={h} canManage={canManage} />
          </SectionCard>
          {canSeeCost && (
            <SectionCard title="أسعار التكلفة (من الفندق)">
              {rooms.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  أضف أنواع الغرف أولًا، ثم أدخل سعر التكلفة لكل نوع بالفترة.
                </p>
              ) : (
                <HotelSeasons hotel={h} />
              )}
            </SectionCard>
          )}
          <SectionCard title="سياسة الأطفال">
            <HotelChildPolicy
              hotelId={h.id}
              canEdit={
                allows("hotels.manage") || allows("rates.manage") || allows("sell_prices.manage")
              }
              showCost={canSeeCost}
            />
          </SectionCard>
          <SectionCard title="المطلوب من العميل (زيادة لهذا الفندق)">
            <RequirementsEditor
              scope={{ kind: "hotel", accommodation_id: h.id }}
              canEdit={
                allows("hotels.manage") || allows("rates.manage") || allows("suppliers.edit")
              }
            />
          </SectionCard>
          <SectionCard title="شروط التعامل والدفع">
            <TermsEditor
              accommodationId={h.id}
              canEdit={
                allows("hotels.manage") || allows("rates.manage") || allows("suppliers.edit")
              }
            />
          </SectionCard>
        </TabsContent>

        <TabsContent value="details" className="space-y-4">
          {/* «المدير العام · مسؤول الحجوزات · المحاسب» of the hotel (owner 2026-11-30) */}
          <KeyContactsCard
            hotel={h.id}
            canEdit={allows("hotels.manage") || allows("suppliers.edit")}
          />
          {(allows("finance.view") ||
            allows("suppliers.edit") ||
            allows("hotels.manage") ||
            canSeeCost) && (
            <SectionCard title="حسابات التحويل للفندق">
              <PayoutAccountsPanel
                partyId={h.supplier_party_id}
                ensureParty={() => ensureHotelSupplier(h.id)}
                defaultCurrency={h.default_currency}
              />
            </SectionCard>
          )}
          {(allows("hotels.manage") || canSeeCost) && (
            <SectionCard title="مستندات الفندق">
              <HotelDocumentsPanel hotelId={h.id} />
            </SectionCard>
          )}
          <SectionCard title="بيانات الفندق">
            <Dl
              items={[
                ["المدينة", [h.destination?.name, gov].filter(Boolean).join("، ") || "—"],
                ["التعاقد", label(CONTRACT_MODES, h.contract_mode)],
                [
                  "حساب المورد",
                  h.supplier ? (
                    <SupplierLink
                      id={h.supplier_party_id}
                      name={`${h.supplier.code} ${h.supplier.name}`}
                    />
                  ) : h.supplier_party_id ? (
                    "مقيد"
                  ) : (
                    "—"
                  ),
                ],
                [
                  "مدة الدفع للفندق",
                  h.supplier_party_id ? (
                    <PaymentTermsField
                      party={h.supplier_party_id}
                      canEdit={
                        allows("suppliers.edit") ||
                        allows("hotels.manage") ||
                        allows("transfer_requests.execute")
                      }
                    />
                  ) : (
                    "—"
                  ),
                ],
                ["عملة التعامل", h.default_currency],
                ["أيام الويك إند", weekendText(h.weekend_days)],
                ["الهاتف", h.phone || "—"],
                ["البريد", h.email || "—"],
                ["الرقم الضريبي", h.tax_id || "غير مسجل"],
                ["السجل التجاري", h.commercial_registration || "غير مسجل"],
                ["العنوان", h.address || "—"],
                ["قواعد خاصة", h.rules || "—"],
                ["ملاحظات", h.notes || "—"],
              ]}
            />
          </SectionCard>
        </TabsContent>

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
