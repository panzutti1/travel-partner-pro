// «الموقع» department (owner 2026-11-18: its own rail section, one page per kind — hotels, umrah / hajj,
// day trips, transport, other services): what is on the B2B site. Contracting / GM publish, feature, order and
// name the page link; finance / GM write the B2B price right under the row («سعر B2B» opens it inline). A
// hotel or offer goes up only when nothing is missing (photos, description, a B2B price) — the server checks
// it again and drops it from the site by itself when that stops being true.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Eye, EyeOff, Inbox, Star, Tag } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { coverUrl } from "@/features/hotel-bookings/api";
import { offerPhotoUrl } from "@/features/services/ProgramWebEditor";
import { MEAL_PLANS, type MealPlan } from "@/features/operations/model";
import { offersQuery } from "@/features/new-booking/api";
import { num } from "@/lib/format";
import { setListing, webAdminQuery, webKeys } from "./api";
import { OfferB2BForm } from "./B2BPrices";
import { HotelPricingPanel } from "./SitePricing";
import {
  OFFER_KIND_LABEL,
  WEB_SECTIONS,
  cleanSlug,
  webSectionOf,
  type AdminOffer,
  type Listing,
  type WebSection,
} from "./model";

type Show = "all" | "live" | "unpriced";

const isLive = (l: Listing | null, missing: string[]) =>
  Boolean(l?.published) && missing.length === 0;

export function WebsitePage({ section = "hotels" }: { section?: WebSection }) {
  const q = useQuery(webAdminQuery);
  const [demo, setDemo] = useState(false);
  const [show, setShow] = useState<Show>("all");
  const data = q.data;
  const meta = WEB_SECTIONS.find((x) => x.key === section) ?? WEB_SECTIONS[0]!;
  const hotelsAll = useMemo(
    () => (data?.hotels ?? []).filter((h) => demo || !h.is_demo),
    [data, demo],
  );
  const offersAll = useMemo(
    () => (data?.offers ?? []).filter((o) => webSectionOf(o.kind) === section),
    [data, section],
  );
  const keep = (l: Listing | null, missing: string[], priced: boolean) =>
    show === "all" ? true : show === "live" ? isLive(l, missing) : !priced;
  const hotels = hotelsAll.filter((h) => keep(h.listing, h.missing, Boolean(h.from)));
  const offers = offersAll.filter((o) => keep(o.listing, o.missing, o.from_price !== null));
  const rows =
    section === "hotels"
      ? hotelsAll.map((h) => ({ l: h.listing, m: h.missing, p: Boolean(h.from) }))
      : offersAll.map((o) => ({ l: o.listing, m: o.missing, p: o.from_price !== null }));
  const total = rows.length;
  const live = rows.filter((r) => isLive(r.l, r.m)).length;
  const unpriced = rows.filter((r) => !r.p).length;
  return (
    <>
      <PageHeader
        title={`الموقع — ${meta.label}`}
        description="اللي بيظهر للشركات على corporate.alocation.com.eg: اكتب سعر B2B، انشر، خلّيه مميز ورتّبه."
        actions={
          <Button asChild variant="outline">
            <Link to="/web-requests">
              <Inbox className="size-4" /> طلبات الموقع
              {data?.requests_new ? (
                <span className="rounded-full bg-gold px-1.5 text-xs font-bold text-black">
                  {data.requests_new}
                </span>
              ) : null}
            </Link>
          </Button>
        }
      />
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <TabChip on={show === "all"} onClick={() => setShow("all")} label="الكل" n={total} />
            <TabChip
              on={show === "live"}
              onClick={() => setShow("live")}
              label="على الموقع"
              n={live}
            />
            <TabChip
              on={show === "unpriced"}
              onClick={() => setShow("unpriced")}
              label="من غير سعر B2B"
              n={unpriced}
            />
            {section === "hotels" && (
              <label className="ms-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />{" "}
                فنادق التجربة
              </label>
            )}
          </div>
          {section === "hotels" ? (
            hotels.length === 0 ? (
              <EmptyNote text={total ? "مفيش فنادق هنا." : "مفيش فنادق شغالة."} />
            ) : (
              <div className="grid gap-3">
                {hotels.map((h) => (
                  <ItemRow
                    key={h.id}
                    kind="hotel"
                    id={h.id}
                    title={h.name}
                    sub={[h.city, h.stars ? `${h.stars} نجوم` : ""].filter(Boolean).join(" · ")}
                    image={coverUrl(h.cover_path)}
                    price={
                      h.from
                        ? `من ${num(h.from.price)} ${h.from.currency} لليلة · ${MEAL_PLANS[h.from.meal_plan as MealPlan] ?? h.from.meal_plan}`
                        : null
                    }
                    listing={h.listing}
                    missing={h.missing}
                    canPublish={data.can_publish}
                    canPrice={data.can_price}
                    priceEditor={<HotelPricingPanel hotelId={h.id} canEdit={data.can_price} />}
                    editHref={{ to: "/hotel", search: { id: h.id, tab: "details" } }}
                  />
                ))}
              </div>
            )
          ) : offers.length === 0 ? (
            <EmptyNote
              text={
                total
                  ? "مفيش حاجة هنا."
                  : `مفيش ${meta.label} داخلي شغالة. ضيفها من «التعاقدات» ← «إضافة خدمة» ← داخلي.`
              }
            />
          ) : (
            <div className="grid gap-3">
              {offers.map((o: AdminOffer) => (
                <ItemRow
                  key={o.id}
                  kind="offer"
                  id={o.id}
                  title={o.title}
                  sub={OFFER_KIND_LABEL[o.kind] ?? o.kind}
                  image={o.cover ? offerPhotoUrl(o.cover) : null}
                  price={o.from_price !== null ? `من ${num(o.from_price)} ${o.currency}` : null}
                  listing={o.listing}
                  missing={o.missing}
                  canPublish={data.can_publish}
                  canPrice={data.can_price}
                  priceEditor={<OfferPriceEditor id={o.id} canEdit={data.can_price} />}
                  editHref={null}
                />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

function OfferPriceEditor({ id, canEdit }: { id: string; canEdit: boolean }) {
  const offers = useQuery(offersQuery({ kind: "", on: "", all: true }));
  const offer = offers.data?.find((o) => o.id === id);
  if (offers.error) return <ErrorBox error={offers.error} />;
  if (!offer) return <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>;
  return <OfferB2BForm key={offer.id} offer={offer} canEdit={canEdit} onDone={() => undefined} />;
}

function TabChip(p: { on: boolean; onClick: () => void; label: string; n: number }) {
  return (
    <button
      type="button"
      onClick={p.onClick}
      aria-pressed={p.on}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm",
        p.on ? "border-primary bg-primary/10 font-semibold" : "text-muted-foreground",
      )}
    >
      {p.label} <span className="tabular-nums">{p.n}</span>
    </button>
  );
}

const EmptyNote = ({ text }: { text: string }) => (
  <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
    {text}
  </p>
);

function ItemRow(p: {
  kind: "hotel" | "offer";
  id: string;
  title: string;
  sub: string;
  image: string | null;
  price: string | null;
  listing: Listing | null;
  missing: string[];
  canPublish: boolean;
  canPrice: boolean;
  priceEditor: ReactNode;
  editHref: { to: "/hotel"; search: { id: string; tab: "details" } } | null;
}) {
  const qc = useQueryClient();
  const l = p.listing;
  const [slug, setSlug] = useState(l?.slug ?? "");
  const [sort, setSort] = useState(String(l?.sort_no ?? 0));
  const ready = p.missing.length === 0;
  const set = useMutation({
    mutationFn: (v: Record<string, unknown>) => setListing(p.kind, p.id, v),
    onSuccess: () => void qc.invalidateQueries({ queryKey: webKeys.admin }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const live = Boolean(l?.published) && ready;
  const [pricing, setPricing] = useState(false);
  return (
    <div className="vx-card overflow-hidden rounded-xl border">
      <div className="flex flex-wrap items-start gap-3 p-3">
        <div className="size-20 shrink-0 overflow-hidden rounded-lg bg-muted">
          {p.image && (
            <img src={p.image} alt="" className="size-full object-cover" loading="lazy" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{p.title}</p>
            {live ? (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-300">
                على الموقع
              </span>
            ) : l?.published ? (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-300">
                منشور بس مستخبي — ناقصه حاجة
              </span>
            ) : (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                مش منشور
              </span>
            )}
            {l?.featured && <Star className="size-4 fill-gold text-gold" aria-label="مميز" />}
          </div>
          <p className="text-xs text-muted-foreground">{p.sub}</p>
          <p className="text-sm">
            {p.price ?? (
              <span className="text-muted-foreground">مفيش سعر B2B لسه — اضغط «سعر B2B»</span>
            )}
          </p>
          {!ready && (
            <div className="flex flex-wrap gap-1">
              {p.missing.map((m) => (
                <span
                  key={m}
                  className="rounded-full border border-amber-500/40 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-300"
                >
                  {m}
                </span>
              ))}
            </div>
          )}
          {p.canPublish && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">لينك الصفحة</span>
                <Input
                  dir="ltr"
                  className="h-8 w-56 text-xs"
                  placeholder="hotel-name"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  onBlur={() => {
                    const s = cleanSlug(slug);
                    if (s && s !== l?.slug) set.mutate({ slug: s });
                    setSlug(s || (l?.slug ?? ""));
                  }}
                />
              </label>
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">الترتيب</span>
                <Input
                  dir="ltr"
                  inputMode="numeric"
                  className="h-8 w-16 text-xs"
                  value={sort}
                  onChange={(e) => setSort(e.target.value.replace(/[^\d-]/g, ""))}
                  onBlur={() => {
                    if (Number(sort) !== (l?.sort_no ?? 0))
                      set.mutate({ sort_no: Number(sort) || 0 });
                  }}
                />
              </label>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {p.canPrice && (
            <Button
              type="button"
              variant={pricing ? "default" : "outline"}
              size="sm"
              aria-expanded={pricing}
              onClick={() => setPricing((v) => !v)}
            >
              <Tag className="size-4" /> سعر B2B
            </Button>
          )}
          {p.editHref && (
            <Button asChild variant="ghost" size="sm">
              <Link to={p.editHref.to} search={p.editHref.search as never}>
                الصور والوصف
              </Link>
            </Button>
          )}
          {p.canPublish && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={set.isPending || !l}
                onClick={() => set.mutate({ featured: !l?.featured })}
                title={l ? "مميز في أول الصفحة" : "انشره الأول"}
              >
                <Star className={cn("size-4", l?.featured && "fill-gold text-gold")} /> مميز
              </Button>
              {l?.published ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={set.isPending}
                  onClick={() => set.mutate({ published: false })}
                >
                  <EyeOff className="size-4" /> شيله من الموقع
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  disabled={set.isPending || !ready}
                  title={ready ? "" : `ناقص: ${p.missing.join("، ")}`}
                  onClick={() => set.mutate({ published: true })}
                >
                  {ready ? <Eye className="size-4" /> : <Check className="size-4 opacity-40" />}{" "}
                  انشر على الموقع
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {pricing && <div className="border-t bg-muted/20 p-3">{p.priceEditor}</div>}
    </div>
  );
}
