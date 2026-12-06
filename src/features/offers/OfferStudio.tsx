// «إنشاء عروض»: pick one or several hotels (or an Umrah / Hajj program), set the offer dates and the
// selling prices, choose the design and whether the sheet carries prices and the company brand, and
// export one PDF (one page per hotel).
import { EmptyArt } from "@/features/customers/ProfileArt";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Download, FileText, Hotel as HotelIcon, MoonStar, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, Loading } from "@/components/app/ui";
import { catalogQuery, coverUrl } from "@/features/hotel-bookings/api";
import { profileQuery } from "@/features/hotels/profile-api";
import { offersQuery } from "@/features/new-booking/api";
import { MEAL_PLANS, type MealPlan } from "@/features/operations/model";
import { useCompany } from "@/features/company/api";
import { AMENITY_LABEL } from "@/features/hotels/profile";
import { downloadBlob } from "@/features/documents/pdf";
import { todayCairo } from "@/features/finance/model";
import { ROOM_KINDS, type RoomKind } from "@/features/new-booking/program";
import { nodesToPdf } from "./pdf";
import {
  DESIGNS,
  HotelOfferSheet,
  ProgramOfferSheet,
  type HotelDesign,
  type HotelOffer,
  type OfferOptions,
  type ProgramOffer,
} from "./OfferSheet";
import { OffscreenStage } from "@/components/app/OffscreenStage";

type Kind = "hotel" | "program";

const num = (v: string): number | null => {
  const n = Number(v.replace(/,/g, "").trim());
  return v.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
};

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
      {label}
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 accent-[var(--primary)]"
      />
    </label>
  );
}

type HotelCfg = {
  meal: MealPlan;
  prices: Record<string, string>;
  hero?: string | undefined;
  /** pictures left out of the offer */
  hidden?: string[];
  /** typed over the hotel's own text, for this offer only */
  highlights?: string | undefined;
  description?: string | undefined;
  /** amenity keys left out */
  noAmenity?: string[];
};

/** The hotel's pictures: cover first, then the gallery (no duplicates). */
const picsOf = (p: { cover_path: string | null; photos: { path: string; room_type_id: string | null }[] }) =>
  [p.cover_path, ...p.photos.filter((x) => !x.room_type_id).map((x) => x.path)]
    .map((x) => coverUrl(x))
    .filter((x, k, a): x is string => Boolean(x) && a.indexOf(x) === k);

export function OfferStudio() {
  const company = useCompany();
  const [kind, setKind] = useState<Kind>("hotel");
  const [opts, setOpts] = useState<OfferOptions>({ prices: true, brand: true });
  const [design, setDesign] = useState<HotelDesign>("luxe");
  const [from, setFrom] = useState(todayCairo());
  const [to, setTo] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const pages = useRef<(HTMLDivElement | null)[]>([]);
  // The preview sheet shrinks to the width of its column (never above 100%).
  const previewBox = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.8);
  useEffect(() => {
    const el = previewBox.current;
    if (!el) return;
    const fit = () => setScale(Math.max(0.3, Math.min(1, (el.clientWidth - 32) / 794)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const progSheet = useRef<HTMLDivElement>(null);

  // hotels
  const catalog = useQuery(catalogQuery);
  const [ids, setIds] = useState<string[]>([]);
  const [cfg, setCfg] = useState<Record<string, HotelCfg>>({});
  const [active, setActive] = useState(0);
  const profiles = useQueries({ queries: ids.map((id) => profileQuery(id)) });
  const setCfgOf = (id: string, patch: Partial<HotelCfg>) =>
    setCfg((m) => ({ ...m, [id]: { meal: "", prices: {}, ...m[id], ...patch } }));

  const hotelOffers: HotelOffer[] = useMemo(
    () =>
      ids.flatMap((id, i) => {
        const p = profiles[i]?.data;
        if (!p) return [];
        const c = cfg[id];
        const all = picsOf(p);
        // the picture chosen as the offer's hero goes first
        const shown = all.filter((x) => !(c?.hidden ?? []).includes(x));
        const pics = c?.hero && shown.includes(c.hero) ? [c.hero, ...shown.filter((x) => x !== c.hero)] : shown;
        return [
          {
            name: p.name,
            stars: p.stars,
            place: [p.destination, p.governorate].filter(Boolean).join("، "),
            highlights: c?.highlights ?? p.highlights,
            description: c?.description ?? p.description,
            amenities: p.amenities.filter((k) => !(c?.noAmenity ?? []).includes(k)),
            photos: pics,
            from,
            to,
            currency: "EGP",
            mealPlan: c?.meal ? MEAL_PLANS[c.meal] : "",
            rows: p.rooms.map((r) => ({
              label: r.name,
              price: num(c?.prices[r.room_type_id] ?? ""),
              photo: coverUrl(p.photos.find((x) => x.room_type_id === r.room_type_id)?.path),
            })),
            notes,
          },
        ];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids, profiles.map((q) => q.dataUpdatedAt).join("|"), cfg, from, to, notes],
  );

  // program
  const offers = useQuery(offersQuery({ kind: "", on: "", all: false }));
  const programs = useMemo(
    () => (offers.data ?? []).filter((o) => o.program && (o.kind === "umrah" || o.kind === "hajj")),
    [offers.data],
  );
  const [programId, setProgramId] = useState("");
  const [progPrice, setProgPrice] = useState<Record<string, string>>({});
  const program = programs.find((p) => p.id === programId) ?? null;
  const programOffer: ProgramOffer | null = useMemo(() => {
    const pr = program?.program;
    if (!program || !pr) return null;
    return {
      title: program.title,
      route: pr.route,
      airline: pr.airline,
      days: pr.days,
      nights: pr.nights,
      from,
      to,
      currency: program.currency,
      includes: pr.includes,
      notes: notes || pr.notes,
      childPrice: pr.child_price,
      photo: null,
      options: pr.options.map((o, i) => ({
        name: o.name,
        stays: o.stays.map((s) => ({ city: s.city, nights: s.nights, hotel: s.hotel })),
        prices: Object.fromEntries(
          ROOM_KINDS.map((k) => [k, num(progPrice[`${i}:${k}`] ?? "") ?? o.prices[k as RoomKind]]).filter(
            ([, v]) => v !== undefined,
          ),
        ) as Partial<Record<RoomKind, number>>,
      })),
    };
  }, [program, from, to, notes, progPrice]);

  const ready = kind === "hotel" ? hotelOffers.length > 0 : programOffer !== null;
  const exportPdf = async () => {
    const nodes =
      kind === "hotel"
        ? (pages.current.slice(0, hotelOffers.length).filter(Boolean) as HTMLElement[])
        : progSheet.current
          ? [progSheet.current]
          : [];
    if (nodes.length === 0) return;
    setBusy(true);
    try {
      const name = kind === "hotel" ? (hotelOffers.length === 1 ? hotelOffers[0]!.name : "عروض فنادق") : (programOffer?.title ?? "");
      downloadBlob(await nodesToPdf(nodes), `عرض - ${name}.pdf`);
      toast.success(nodes.length > 1 ? `اتحمّل ملف العروض (${nodes.length} صفحات)` : "اتحمّل ملف العرض");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy(false);
    }
  };

  const current = hotelOffers[Math.min(active, Math.max(0, hotelOffers.length - 1))];
  const addable = (catalog.data ?? []).filter((h) => !ids.includes(h.id));

  return (
    <div className="grid gap-5 lg:grid-cols-[24rem_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm" role="group">
          {(
            [
              ["hotel", "فنادق", HotelIcon],
              ["program", "عمرة / حج", MoonStar],
            ] as const
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 font-medium transition-colors",
                kind === k ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </div>

        {kind === "hotel" && (
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">التصميم</p>
            <div className="grid grid-cols-3 gap-2">
              {DESIGNS.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  aria-pressed={design === d.key}
                  onClick={() => setDesign(d.key)}
                  title={d.hint}
                  className={cn(
                    "rounded-lg border px-2 py-2 text-center text-xs font-semibold transition-colors",
                    design === d.key ? "border-primary bg-primary/10 text-primary" : "hover:border-primary/40",
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {kind === "hotel" ? (
          <div className="space-y-3">
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">ضيف فندق ({ids.length} في الملف)</span>
              <NativeSelect
                value=""
                onChange={(e) => {
                  const id = e.target.value;
                  if (!id) return;
                  setIds((a) => [...a, id]);
                  setActive(ids.length);
                }}
              >
                <option value="">+ اختار فندق…</option>
                {addable.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            {ids.map((id, i) => {
              const q = profiles[i];
              const p = q?.data;
              const c = cfg[id];
              return (
                <div
                  key={id}
                  className={cn("space-y-2 rounded-xl border p-3", i === active && "border-primary/50 bg-primary/5")}
                >
                  <div className="flex items-center gap-2">
                    <button type="button" className="min-w-0 flex-1 truncate text-start text-sm font-semibold" onClick={() => setActive(i)}>
                      {i + 1}. {p?.name ?? "…"}
                    </button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 text-muted-foreground hover:text-bad"
                      aria-label="شيل الفندق"
                      onClick={() => {
                        setIds((a) => a.filter((x) => x !== id));
                        setActive(0);
                      }}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                  {q?.isLoading && <Loading label="جارٍ التحميل" />}
                  {p && (
                    <>
                      <NativeSelect
                        aria-label="نظام الوجبات"
                        value={c?.meal ?? ""}
                        onChange={(e) => setCfgOf(id, { meal: e.target.value as MealPlan })}
                      >
                        {Object.entries(MEAL_PLANS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </NativeSelect>
                      {picsOf(p).length > 0 && (
                        <div className="space-y-1">
                          <p className="text-xs text-muted-foreground">
                            الصور في العرض: اضغط للإظهار / الإخفاء، والنجمة للصورة الكبيرة
                          </p>
                          <div className="flex gap-1.5 overflow-x-auto pb-1">
                            {picsOf(p).map((u, k) => {
                              const off = (c?.hidden ?? []).includes(u);
                              const hero = (c?.hero && !(c.hidden ?? []).includes(c.hero) ? c.hero : picsOf(p).find((x) => !(c?.hidden ?? []).includes(x))) === u;
                              return (
                                <div key={u} className="relative shrink-0">
                                  <button
                                    type="button"
                                    aria-pressed={!off}
                                    aria-label={`صورة ${k + 1}`}
                                    onClick={() =>
                                      setCfgOf(id, {
                                        hidden: off ? (c?.hidden ?? []).filter((x) => x !== u) : [...(c?.hidden ?? []), u],
                                      })
                                    }
                                    className={cn(
                                      "size-16 overflow-hidden rounded-md border-2",
                                      hero ? "border-primary" : off ? "border-transparent opacity-30" : "border-border",
                                    )}
                                  >
                                    <img src={u} alt="" className="size-full object-cover" />
                                  </button>
                                  {!off && (
                                    <button
                                      type="button"
                                      aria-label="خليها الصورة الكبيرة"
                                      onClick={() => setCfgOf(id, { hero: u })}
                                      className={cn(
                                        "absolute start-0.5 top-0.5 grid size-5 place-items-center rounded-full text-[11px]",
                                        hero ? "bg-primary-solid text-primary-foreground" : "bg-black/50 text-white",
                                      )}
                                    >
                                      ★
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <details className="rounded-lg border bg-background/50 p-2 text-sm">
                        <summary className="cursor-pointer font-medium">تعديل كلام العرض</summary>
                        <div className="mt-2 space-y-2">
                          <label className="block space-y-1 text-xs">
                            <span className="text-muted-foreground">جملة تحت اسم الفندق</span>
                            <Input
                              value={c?.highlights ?? p.highlights}
                              maxLength={140}
                              onChange={(e) => setCfgOf(id, { highlights: e.target.value })}
                            />
                          </label>
                          <label className="block space-y-1 text-xs">
                            <span className="text-muted-foreground">الوصف</span>
                            <textarea
                              rows={4}
                              maxLength={600}
                              value={c?.description ?? p.description}
                              onChange={(e) => setCfgOf(id, { description: e.target.value })}
                              className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          </label>
                          {p.amenities.length > 0 && (
                            <div className="space-y-1 text-xs">
                              <span className="text-muted-foreground">المميزات اللي تظهر</span>
                              <div className="flex flex-wrap gap-1.5">
                                {p.amenities.map((k) => {
                                  const off = (c?.noAmenity ?? []).includes(k);
                                  return (
                                    <button
                                      key={k}
                                      type="button"
                                      aria-pressed={!off}
                                      onClick={() =>
                                        setCfgOf(id, {
                                          noAmenity: off
                                            ? (c?.noAmenity ?? []).filter((x) => x !== k)
                                            : [...(c?.noAmenity ?? []), k],
                                        })
                                      }
                                      className={cn(
                                        "rounded-full border px-2.5 py-0.5",
                                        off ? "text-muted-foreground line-through" : "border-primary/40 bg-primary/10 text-primary",
                                      )}
                                    >
                                      {AMENITY_LABEL[k] ?? k}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                          <button
                            type="button"
                            className="text-xs text-primary hover:underline"
                            onClick={() =>
                              setCfgOf(id, { highlights: undefined, description: undefined, noAmenity: [], hidden: [], hero: undefined })
                            }
                          >
                            رجّع كلام وصور الفندق الأصلية
                          </button>
                        </div>
                      </details>
                      {opts.prices && (
                        <div className="space-y-1.5">
                          {p.rooms.length === 0 && (
                            <p className="text-xs text-muted-foreground">الفندق ملوش أنواع غرف متسجلة.</p>
                          )}
                          {p.rooms.map((r) => (
                            <label key={r.room_type_id} className="flex items-center gap-2 text-sm">
                              <span className="w-20 shrink-0 text-xs">{r.name}</span>
                              <Input
                                inputMode="decimal"
                                dir="ltr"
                                placeholder="سعر الليلة"
                                className="h-8"
                                value={c?.prices[r.room_type_id] ?? ""}
                                onChange={(e) =>
                                  setCfgOf(id, { prices: { ...(c?.prices ?? {}), [r.room_type_id]: e.target.value } })
                                }
                              />
                            </label>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">البرنامج</span>
              <NativeSelect value={programId} onChange={(e) => setProgramId(e.target.value)}>
                <option value="">اختار برنامج…</option>
                {programs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} — {p.supplier_name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            {opts.prices && program?.program && (
              <fieldset className="space-y-3">
                <legend className="mb-1 text-sm font-semibold">سعر البيع للفرد ({program.currency})</legend>
                {program.program.options.map((o, i) => (
                  <div key={i} className="space-y-1.5 rounded-lg border p-2">
                    <p className="text-sm font-medium">{o.name || `الاختيار ${i + 1}`}</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {ROOM_KINDS.map((k) => (
                        <Input
                          key={k}
                          inputMode="decimal"
                          dir="ltr"
                          aria-label={`${o.name} ${k}`}
                          placeholder={o.prices[k] ? String(o.prices[k]) : "—"}
                          value={progPrice[`${i}:${k}`] ?? ""}
                          onChange={(e) => setProgPrice((m) => ({ ...m, [`${i}:${k}`]: e.target.value }))}
                        />
                      ))}
                    </div>
                    <p className="text-[11px] text-muted-foreground">ثنائي · ثلاثي · رباعي (سيبه فاضي لسعر البرنامج)</p>
                  </div>
                ))}
              </fieldset>
            )}
          </>
        )}

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">العرض من</span>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">إلى</span>
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="text-muted-foreground">ملاحظة تظهر في العرض (اختياري)</span>
          <Input value={notes} maxLength={160} onChange={(e) => setNotes(e.target.value)} />
        </label>

        <div className="space-y-2">
          <Switch on={opts.prices} onChange={(v) => setOpts((o) => ({ ...o, prices: v }))} label="إظهار الأسعار" />
          <Switch
            on={opts.brand}
            onChange={(v) => setOpts((o) => ({ ...o, brand: v }))}
            label="إظهار اللوجو وبيانات التواصل"
          />
        </div>

        <Button type="button" className="h-11 w-full" disabled={!ready || busy} onClick={() => void exportPdf()}>
          <Download className="size-4" />
          {busy
            ? "جارٍ تجهيز الملف…"
            : kind === "hotel" && hotelOffers.length > 1
              ? `تصدير PDF (${hotelOffers.length} صفحات)`
              : "تصدير PDF"}
        </Button>
      </div>

      <div className="min-w-0 space-y-3 lg:sticky lg:top-0 lg:self-start">
        {kind === "hotel" && hotelOffers.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {hotelOffers.map((o, i) => (
              <button
                key={o.name + i}
                type="button"
                onClick={() => setActive(i)}
                aria-pressed={i === active}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs",
                  i === active ? "border-primary bg-primary-solid text-primary-foreground" : "text-muted-foreground",
                )}
              >
                {i + 1}. {o.name}
              </button>
            ))}
          </div>
        )}
        <div ref={previewBox} className="overflow-hidden rounded-2xl border bg-muted/30 p-4">
          {ready ? (
            <div style={{ width: 794 * scale, height: 1123 * scale, direction: "ltr" }} className="mx-auto">
              <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: 794 }}>
                {kind === "hotel" && current ? (
                  <HotelOfferSheet offer={current} company={company} opts={opts} design={design} />
                ) : programOffer ? (
                  <ProgramOfferSheet ref={progSheet} offer={programOffer} company={company} opts={opts} />
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex min-h-64 flex-col items-center justify-center py-6 text-center">
              <EmptyArt
                name={kind === "hotel" ? "bookings-resort-pool" : "overview-destination-city"}
              />
              <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <FileText className="size-4" />
                {kind === "hotel" ? "ضيف فندق عشان يظهر العرض" : "اختار برنامج عشان يظهر العرض"}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* every hotel page, off screen, for the PDF */}
      {kind === "hotel" && (
        <OffscreenStage width={794}>
          {hotelOffers.map((o, i) => (
            <HotelOfferSheet
              key={o.name + i}
              ref={(el) => {
                pages.current[i] = el;
              }}
              offer={o}
              company={company}
              opts={opts}
              design={design}
            />
          ))}
        </OffscreenStage>
      )}
    </div>
  );
}
