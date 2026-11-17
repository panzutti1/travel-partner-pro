// «إدارة الموقع»: what is on the B2B site. Contracting / GM publish, feature, order and name the page link;
// finance / GM write the B2B prices. A hotel or offer goes up only when nothing is missing (photos,
// description, a B2B price) — the server checks it again and drops it from the site by itself when that
// stops being true.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Eye, EyeOff, Hotel, Inbox, Package, Star, Tag } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { coverUrl } from "@/features/hotel-bookings/api";
import { offerPhotoUrl } from "@/features/services/ProgramWebEditor";
import { MEAL_PLANS, type MealPlan } from "@/features/operations/model";
import { num } from "@/lib/format";
import { setListing, webAdminQuery, webKeys } from "./api";
import { HotelB2BDialog, OfferB2BDialog } from "./B2BPrices";
import {
  OFFER_KIND_LABEL,
  cleanSlug,
  type AdminHotel,
  type AdminOffer,
  type Listing,
} from "./model";

type Tab = "hotels" | "offers";

export function WebsitePage() {
  const q = useQuery(webAdminQuery);
  const [tab, setTab] = useState<Tab>("hotels");
  const [demo, setDemo] = useState(false);
  const [b2bHotel, setB2bHotel] = useState<AdminHotel | null>(null);
  const [b2bOffer, setB2bOffer] = useState<string | null>(null);
  const data = q.data;
  const hotels = useMemo(
    () => (data?.hotels ?? []).filter((h) => demo || !h.is_demo),
    [data, demo],
  );
  const live =
    (data?.hotels ?? []).filter((h) => h.listing?.published).length +
    (data?.offers ?? []).filter((o) => o.listing?.published).length;
  return (
    <>
      <PageHeader
        title="إدارة الموقع"
        description="اللي بيظهر للشركات على corporate.alocation.com.eg: انشر الفندق أو العرض، خلّيه مميز، رتّبه، واكتب سعر B2B."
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
            <TabChip
              on={tab === "hotels"}
              onClick={() => setTab("hotels")}
              icon={Hotel}
              label="الفنادق"
              n={hotels.length}
            />
            <TabChip
              on={tab === "offers"}
              onClick={() => setTab("offers")}
              icon={Package}
              label="العروض والبرامج"
              n={data.offers.length}
            />
            <span className="ms-auto text-sm text-muted-foreground">على الموقع دلوقتي: {live}</span>
            {tab === "hotels" && (
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />{" "}
                فنادق التجربة
              </label>
            )}
          </div>
          {tab === "hotels" ? (
            hotels.length === 0 ? (
              <EmptyNote text="مفيش فنادق متعاقدة شغالة." />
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
                    onPrice={() => setB2bHotel(h)}
                    editHref={{ to: "/hotel", search: { id: h.id, tab: "details" } }}
                  />
                ))}
              </div>
            )
          ) : data.offers.length === 0 ? (
            <EmptyNote text="مفيش عروض داخلي شغالة. ضيف عرض من «إضافة خدمة» ← داخلي." />
          ) : (
            <div className="grid gap-3">
              {data.offers.map((o: AdminOffer) => (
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
                  onPrice={() => setB2bOffer(o.id)}
                  editHref={null}
                />
              ))}
            </div>
          )}
        </>
      )}
      <HotelB2BDialog
        hotel={b2bHotel}
        open={Boolean(b2bHotel)}
        onOpenChange={(v) => !v && setB2bHotel(null)}
        canEdit={Boolean(data?.can_price)}
      />
      <OfferB2BDialog
        offerId={b2bOffer}
        open={Boolean(b2bOffer)}
        onOpenChange={(v) => !v && setB2bOffer(null)}
        canEdit={Boolean(data?.can_price)}
      />
    </>
  );
}

function TabChip(p: {
  on: boolean;
  onClick: () => void;
  icon: typeof Hotel;
  label: string;
  n: number;
}) {
  const Icon = p.icon;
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
      <Icon className="size-4" /> {p.label} <span className="tabular-nums">{p.n}</span>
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
  onPrice: () => void;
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
  return (
    <div className="vx-card flex flex-wrap items-start gap-3 rounded-xl border p-3">
      <div className="size-20 shrink-0 overflow-hidden rounded-lg bg-muted">
        {p.image && <img src={p.image} alt="" className="size-full object-cover" loading="lazy" />}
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
          {p.price ?? <span className="text-muted-foreground">مفيش سعر B2B لسه</span>}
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
          <Button type="button" variant="outline" size="sm" onClick={p.onPrice}>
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
                {ready ? <Eye className="size-4" /> : <Check className="size-4 opacity-40" />} انشر
                على الموقع
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
