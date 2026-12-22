import { useEffect, useRef, useState, Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Eye, Hotel, MapPin, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { corpHotelQuery, photoUrl } from "./api";
import { dayLabel, livePeriods, money, OCC, OCC_LABEL, STARS, type DashRow } from "./model";
import { RateSheet } from "./RateSheet";
import { PreviewDialog } from "./PreviewDialog";

export function CorporateRateCard({
  hotel, editing, onToggle, onDirty,
}: {
  hotel: DashRow;
  editing: boolean;
  onToggle: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const card = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const [photo, setPhoto] = useState(0);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (near || !card.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setNear(true);
        observer.disconnect();
      }
    }, { rootMargin: "180px" });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [near]);

  const q = useQuery({
    ...corpHotelQuery(hotel.id),
    enabled: near || editing,
    refetchOnWindowFocus: !editing,
  });
  const data = q.data;
  const config = data?.config;
  const periods = data ? livePeriods(data.periods, data.today) : [];
  const columns = OCC.filter((k) => periods.some((p) => p[k] != null));
  const photos = [...new Set([hotel.photo, config?.card, config?.hero, ...(config?.gallery ?? []), config?.beach].filter(Boolean))];
  const selected = photos.length ? photo % photos.length : 0;
  const picture = photoUrl(photos[selected]);
  const thumbStart = Math.min(Math.max(0, selected - 1), Math.max(0, photos.length - 3));

  return (
    <article ref={card} className="grid min-w-0 gap-3 rounded-xl border bg-card p-3 shadow-sm xl:grid-cols-[minmax(8rem,17%)_minmax(10rem,20%)_minmax(0,1fr)]">
      <div className="relative grid h-32 place-items-center overflow-hidden rounded-lg bg-muted">
        {picture
          ? <img src={picture} alt={hotel.name} loading="lazy" className="size-full object-cover" />
          : <Hotel className="size-6 text-muted-foreground" aria-hidden />}
        {photos.length > 1 && (
          <>
            <button type="button" aria-label="الصورة السابقة"
              className="absolute inset-y-0 start-1 my-auto grid size-7 place-items-center rounded-md bg-slate-950/75 text-white"
              onClick={() => setPhoto((selected + photos.length - 1) % photos.length)}>
              <ChevronRight className="size-4 rtl:rotate-0 ltr:rotate-180" aria-hidden />
            </button>
            <button type="button" aria-label="الصورة التالية"
              className="absolute inset-y-0 end-1 my-auto grid size-7 place-items-center rounded-md bg-slate-950/75 text-white"
              onClick={() => setPhoto((selected + 1) % photos.length)}>
              <ChevronLeft className="size-4 rtl:rotate-0 ltr:rotate-180" aria-hidden />
            </button>
            <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1 bg-gradient-to-t from-black/75 px-1 py-1.5">
              {photos.slice(thumbStart, thumbStart + 3).map((path, i) => (
                <button type="button" key={path} onClick={() => setPhoto(thumbStart + i)}
                  aria-label={`الصورة ${thumbStart + i + 1}`} aria-pressed={selected === thumbStart + i}
                  className="size-7 overflow-hidden rounded border border-white/60 aria-pressed:ring-2 aria-pressed:ring-teal-300">
                  <img alt="" src={photoUrl(path)} loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="min-w-0 space-y-1.5">
        <h3 className="text-lg font-bold">{hotel.name}</h3>
        <div className="text-sm text-amber-500">{STARS(hotel.stars)}</div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="size-3.5" aria-hidden /> {hotel.destination || "—"}
        </div>
        {config?.meal_plan && <span className="inline-block rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">{config.meal_plan}</span>}
        <div className="text-xs text-muted-foreground">
          {hotel.live ? "على الموقع" : hotel.published ? "منشور — مخفي" : hotel.expired ? "أسعار منتهية" : "مسودة"}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant={editing ? "ghost" : "outline"} onClick={onToggle} aria-expanded={editing}>
            {editing ? <X className="size-4" /> : <Pencil className="size-4" />}
            {editing ? "إغلاق التعديل" : "تعديل الأسعار"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPreview(true)}>
            <Eye className="size-4" /> معاينة
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link to="/corporate-b2b-hotel" search={{ id: hotel.id, tab: "info" }}>تفاصيل الفندق</Link>
          </Button>
        </div>
      </div>

      <div className="min-w-0 self-center">
        {q.isError && (
          <Button size="sm" variant="ghost" onClick={() => void q.refetch()}>تعذّر تحميل الأسعار · جرّب تاني</Button>
        )}
        {!q.isError && !data && <p className="text-sm text-muted-foreground">جاري تحميل الأسعار…</p>}
        {data && !periods.length && <p className="text-sm text-muted-foreground">مفيش فترات أسعار سارية أو قادمة.</p>}
        {periods.length > 0 && (
          <div className="max-h-56 overflow-auto rounded-lg border" tabIndex={0} role="region" aria-label={`أسعار ${hotel.name}`}>
            <table className="w-full min-w-max text-center text-xs">
              <thead className="sticky top-0 bg-muted text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-1.5">الفترة</th>
                  {columns.map((k) => <th key={k} scope="col" className="px-2 py-1.5">{OCC_LABEL[k]}</th>)}
                </tr>
              </thead>
              <tbody>
                {periods.map((p, i) => (
                  <Fragment key={p.id ?? i}>
                    <tr className="border-t">
                      <th scope="row" className="px-3 py-1.5 font-medium">
                        <bdi className="tabular-nums">{dayLabel(p.from)} – {dayLabel(p.to)}</bdi>
                        <div className="text-[11px] text-muted-foreground">
                          {[p.room, p.meal !== config?.meal_plan ? p.meal : "", p.currency].filter(Boolean).join(" · ")}
                        </div>
                      </th>
                      {columns.map((k) => <td key={k} className="px-2 py-1.5 font-semibold tabular-nums text-teal-700 dark:text-teal-300">{money(p[k])}</td>)}
                    </tr>
                    {p.notes?.trim() && (
                      <tr className="border-t bg-muted/30">
                        <td colSpan={columns.length + 1} className="whitespace-pre-line px-3 py-1 text-start">{p.notes}</td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && data && (
        <div className="min-w-0 border-t pt-3 xl:col-span-3">
          <RateSheet inline hotelId={hotel.id} hotelName={hotel.name} defaultMeal={config?.meal_plan ?? ""}
            saved={data.periods} today={data.today} onDirty={onDirty} />
        </div>
      )}
      {preview && <PreviewDialog hotelId={hotel.id} onClose={() => setPreview(false)} />}
    </article>
  );
}
