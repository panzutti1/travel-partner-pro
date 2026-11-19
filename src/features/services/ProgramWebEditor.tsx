// «بيانات الموقع» for a hajj / umrah program (owner 2026-11-17): what the B2B website shows beyond the
// booking data — description, photos, departures with seats, day-by-day plan, flights, what's not
// included, visa, supervisor, cancellation, last booking date, and per hotel stay stars / distance to
// the Haram / meals / a photo. Saved inside the program (`program.web`, stay extras) by service_offer_save.
import { useState } from "react";
import { ImagePlus, Loader2, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TextAreaField } from "@/features/master-data/components";
import {
  emptyWeb,
  type ProgramForm,
  type StayExtra,
  type WebForm,
} from "@/features/new-booking/program";

const BUCKET = "offer-photos";
export const offerPhotoUrl = (path: string) =>
  supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;

async function uploadPhoto(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type))
    throw new Error("الصورة لازم تبقى JPG أو PNG أو WebP");
  if (file.size > 8 * 1024 * 1024) throw new Error("الصورة أكبر من 8 ميجا");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${crypto.randomUUID()}/photo.${ext}`;
  const r = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type });
  if (r.error) throw new Error("تعذر رفع الصورة");
  return path;
}

const small = "h-8 text-sm";

function PhotoPick({
  label,
  onPicked,
  multiple = false,
}: {
  label: string;
  onPicked: (paths: string[]) => void;
  multiple?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <label
      className={cn(
        "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs hover:bg-muted",
        busy && "pointer-events-none opacity-60",
      )}
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
      {label}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple={multiple}
        className="sr-only"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!files.length) return;
          setBusy(true);
          try {
            const paths: string[] = [];
            for (const f of files) paths.push(await uploadPhoto(f));
            onPicked(paths);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "تعذر رفع الصورة");
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}

/** Which parts of «بيانات الموقع» each kind uses. */
export type WebKind = "program" | "daytrip" | "transport" | "flight" | "visa" | "other";
const PARTS: Record<WebKind, string[]> = {
  program: ["facts", "departures", "itinerary", "flights", "excludes", "cancellation"],
  daytrip: ["tour", "itinerary", "includes", "excludes", "bring", "faq", "cancellation"],
  transport: ["vehicle", "baggage", "includes", "excludes", "cancellation"],
  flight: ["baggage", "flights", "includes", "excludes", "cancellation"],
  visa: ["duration", "includes", "excludes", "cancellation"],
  other: ["duration", "itinerary", "includes", "excludes", "bring", "cancellation"],
};

export function WebFields({
  w,
  onChange,
  kind,
  extra,
}: {
  w: WebForm;
  onChange: (w: WebForm) => void;
  kind: WebKind;
  extra?: React.ReactNode;
}) {
  const set = (p: Partial<WebForm>) => onChange({ ...w, ...p });
  const has = (k: string) => PARTS[kind].includes(k);
  return (
    <details className="group rounded-lg border p-3" open>
      <summary className="cursor-pointer text-sm font-semibold">
        بيانات الموقع{" "}
        <span className="font-normal text-muted-foreground">
          — اللي بيظهر للشركات على موقع الحجز (كلها اختيارية)
        </span>
      </summary>
      <div className="mt-3 space-y-4">
        <TextAreaField
          label="وصف البرنامج"
          rows={3}
          value={w.description}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="فقرة قصيرة عن البرنامج ومستواه ولمين مناسب"
        />

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">صور البرنامج</p>
            <PhotoPick
              label="ضيف صور"
              multiple
              onPicked={(p) => set({ photos: [...w.photos, ...p].slice(0, 20) })}
            />
            <span className="text-xs text-muted-foreground">أول صورة هي الغلاف · لحد 20</span>
          </div>
          {w.photos.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {w.photos.map((p, i) => (
                <li key={p} className="relative">
                  <img
                    src={offerPhotoUrl(p)}
                    alt={`صورة ${i + 1}`}
                    className="h-20 w-28 rounded-md object-cover"
                  />
                  {i === 0 && (
                    <span className="absolute start-1 top-1 rounded bg-background/90 px-1 text-[10px]">
                      الغلاف
                    </span>
                  )}
                  <div className="absolute bottom-1 end-1 flex gap-1">
                    {i > 0 && (
                      <button
                        type="button"
                        className="rounded bg-background/90 px-1 text-[10px]"
                        onClick={() => set({ photos: [p, ...w.photos.filter((x) => x !== p)] })}
                      >
                        غلاف
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`شيل الصورة ${i + 1}`}
                      className="rounded bg-background/90 p-0.5"
                      onClick={() => set({ photos: w.photos.filter((x) => x !== p) })}
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {has("tour") && (
          <div className="space-y-3 rounded-md bg-muted/40 p-3">
            <p className="text-sm font-medium">صفحة الرحلة على الموقع</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs">
                نوع الرحلة
                <Input
                  className={small}
                  value={w.tour_type}
                  onChange={(e) => set({ tour_type: e.target.value })}
                  placeholder="بحر، غطس، عائلي"
                />
              </label>
              <label className="text-xs">
                المكان
                <Input
                  className={small}
                  value={w.location}
                  onChange={(e) => set({ location: e.target.value })}
                  placeholder="جزيرة الجفتون — الغردقة"
                />
              </label>
              <label className="text-xs">
                أقل سن
                <Input
                  className={small}
                  inputMode="numeric"
                  value={w.min_age}
                  onChange={(e) => set({ min_age: e.target.value.replace(/\D/g, "").slice(0, 2) })}
                  placeholder="مثلًا 6"
                />
              </label>
              <label className="text-xs">
                كلمة على الكارت
                <Input
                  className={small}
                  maxLength={30}
                  value={w.badge}
                  onChange={(e) => set({ badge: e.target.value })}
                  placeholder="خصم 10% أو الأكثر طلبًا"
                />
              </label>
              <label className="text-xs">
                لينك الخريطة (جوجل ماب)
                <Input
                  className={small}
                  dir="ltr"
                  value={w.map_url}
                  onChange={(e) => set({ map_url: e.target.value })}
                  placeholder="https://maps.app.goo.gl/…"
                />
              </label>
              <label className="text-xs">
                لينك فيديو (يوتيوب)
                <Input
                  className={small}
                  dir="ltr"
                  value={w.video_url}
                  onChange={(e) => set({ video_url: e.target.value })}
                  placeholder="https://youtu.be/…"
                />
              </label>
            </div>
            <TextAreaField
              label="مميزات الرحلة (سطر لكل حاجة)"
              rows={3}
              value={w.features}
              onChange={(e) => set({ features: e.target.value })}
              placeholder={"غطس سنوركل\nغدا على اليخت\nمنقذ ومدرب"}
            />
          </div>
        )}

        {(has("facts") || has("vehicle") || has("baggage") || has("duration")) && (
          <div className="grid gap-3 sm:grid-cols-4">
            {has("vehicle") && (
              <label className="text-xs">
                نوع العربية
                <Input
                  className={small}
                  value={w.vehicle}
                  onChange={(e) => set({ vehicle: e.target.value })}
                  placeholder="هاي إس 14 راكب"
                />
              </label>
            )}
            {has("duration") && (
              <label className="text-xs">
                المدة
                <Input
                  className={small}
                  value={w.duration}
                  onChange={(e) => set({ duration: e.target.value })}
                  placeholder={kind === "visa" ? "7 – 10 أيام عمل" : "4 ساعات"}
                />
              </label>
            )}
            {has("facts") && (
              <>
                <label className="text-xs">
                  نوع التأشيرة
                  <Input
                    className={small}
                    value={w.visa}
                    onChange={(e) => set({ visa: e.target.value })}
                    placeholder="عمرة + باركود"
                  />
                </label>
                <label className="text-xs">
                  الإشراف
                  <Input
                    className={small}
                    value={w.supervisor}
                    onChange={(e) => set({ supervisor: e.target.value })}
                    placeholder="مشرف من القاهرة"
                  />
                </label>
              </>
            )}
            {(has("baggage") || has("facts")) && (
              <label className="text-xs">
                وزن الشنط
                <Input
                  className={small}
                  value={w.baggage}
                  onChange={(e) => set({ baggage: e.target.value })}
                  placeholder="2 شنطة × 23 ك"
                />
              </label>
            )}
            {has("facts") && (
              <label className="text-xs">
                آخر ميعاد للحجز
                <Input
                  className={small}
                  type="date"
                  dir="ltr"
                  value={w.book_by}
                  onChange={(e) => set({ book_by: e.target.value })}
                />
              </label>
            )}
          </div>
        )}

        {has("departures") && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">مواعيد السفر والمقاعد</p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() =>
                  set({ departures: [...w.departures, { date: "", seats: "", full: false }] })
                }
              >
                <Plus className="size-3.5" /> ميعاد
              </Button>
            </div>
            {w.departures.map((d, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="تاريخ السفر"
                  type="date"
                  dir="ltr"
                  className={cn(small, "w-40")}
                  value={d.date}
                  onChange={(e) =>
                    set({
                      departures: w.departures.map((x, k) =>
                        k === i ? { ...x, date: e.target.value } : x,
                      ),
                    })
                  }
                />
                <Input
                  aria-label="المقاعد المتاحة"
                  dir="ltr"
                  inputMode="numeric"
                  className={cn(small, "w-28")}
                  placeholder="المقاعد"
                  value={d.seats}
                  onChange={(e) =>
                    set({
                      departures: w.departures.map((x, k) =>
                        k === i ? { ...x, seats: e.target.value } : x,
                      ),
                    })
                  }
                />
                <label className="flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={d.full}
                    onChange={(e) =>
                      set({
                        departures: w.departures.map((x, k) =>
                          k === i ? { ...x, full: e.target.checked } : x,
                        ),
                      })
                    }
                  />
                  كامل العدد
                </label>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label="شيل الميعاد"
                  onClick={() => set({ departures: w.departures.filter((_, k) => k !== i) })}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {extra}
        {has("itinerary") && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">
                {kind === "daytrip" ? "خط سير اليوم (الساعة + اللي بيحصل)" : "البرنامج يوم بيوم"}
              </p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() =>
                  set({
                    itinerary: [
                      ...w.itinerary,
                      { day: String(w.itinerary.length + 1), title: "", text: "" },
                    ],
                  })
                }
              >
                <Plus className="size-3.5" /> يوم
              </Button>
            </div>
            {w.itinerary.map((d, i) => (
              <div
                key={i}
                className="grid grid-cols-[4.5rem_minmax(0,1fr)_2rem] gap-1.5 sm:grid-cols-[4.5rem_12rem_minmax(0,1fr)_2rem]"
              >
                <Input
                  aria-label="اليوم"
                  className={small}
                  placeholder="1 أو 2 – 11"
                  value={d.day}
                  onChange={(e) =>
                    set({
                      itinerary: w.itinerary.map((x, k) =>
                        k === i ? { ...x, day: e.target.value } : x,
                      ),
                    })
                  }
                />
                <Input
                  aria-label="العنوان"
                  className={small}
                  placeholder="مكة المكرمة"
                  value={d.title}
                  onChange={(e) =>
                    set({
                      itinerary: w.itinerary.map((x, k) =>
                        k === i ? { ...x, title: e.target.value } : x,
                      ),
                    })
                  }
                />
                <Input
                  aria-label="التفاصيل"
                  className={cn(small, "col-span-2 sm:col-span-1")}
                  placeholder="اللي بيحصل في اليوم"
                  value={d.text}
                  onChange={(e) =>
                    set({
                      itinerary: w.itinerary.map((x, k) =>
                        k === i ? { ...x, text: e.target.value } : x,
                      ),
                    })
                  }
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label="شيل اليوم"
                  onClick={() => set({ itinerary: w.itinerary.filter((_, k) => k !== i) })}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {has("flights") && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">رحلات الطيران</p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() =>
                  set({
                    flights: [
                      ...w.flights,
                      {
                        leg: w.flights.length ? "back" : "go",
                        from: "",
                        to: "",
                        date: "",
                        time: "",
                        flight_no: "",
                      },
                    ],
                  })
                }
              >
                <Plus className="size-3.5" /> رحلة
              </Button>
            </div>
            {w.flights.map((x, i) => {
              const upd = (p: Partial<WebForm["flights"][number]>) =>
                set({ flights: w.flights.map((y, k) => (k === i ? { ...y, ...p } : y)) });
              return (
                <div key={i} className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="الاتجاه"
                    className="h-8 rounded-md border bg-background px-1 text-sm"
                    value={x.leg}
                    onChange={(e) => upd({ leg: e.target.value === "back" ? "back" : "go" })}
                  >
                    <option value="go">ذهاب</option>
                    <option value="back">عودة</option>
                  </select>
                  <Input
                    aria-label="من"
                    className={cn(small, "w-28")}
                    placeholder="من"
                    value={x.from}
                    onChange={(e) => upd({ from: e.target.value })}
                  />
                  <Input
                    aria-label="إلى"
                    className={cn(small, "w-28")}
                    placeholder="إلى"
                    value={x.to}
                    onChange={(e) => upd({ to: e.target.value })}
                  />
                  <Input
                    aria-label="التاريخ"
                    type="date"
                    dir="ltr"
                    className={cn(small, "w-36")}
                    value={x.date}
                    onChange={(e) => upd({ date: e.target.value })}
                  />
                  <Input
                    aria-label="الميعاد"
                    type="time"
                    dir="ltr"
                    className={cn(small, "w-28")}
                    value={x.time}
                    onChange={(e) => upd({ time: e.target.value })}
                  />
                  <Input
                    aria-label="رقم الرحلة"
                    dir="ltr"
                    className={cn(small, "w-24")}
                    placeholder="MS 671"
                    value={x.flight_no}
                    onChange={(e) => upd({ flight_no: e.target.value })}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label="شيل الرحلة"
                    onClick={() => set({ flights: w.flights.filter((_, k) => k !== i) })}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {has("includes") && (
            <TextAreaField
              label="بيشمل (سطر لكل حاجة)"
              rows={3}
              value={w.includes}
              onChange={(e) => set({ includes: e.target.value })}
            />
          )}
          {has("bring") && (
            <TextAreaField
              label="تاخد معاك إيه"
              rows={3}
              value={w.bring}
              onChange={(e) => set({ bring: e.target.value })}
              placeholder="مايوه، فوطة، واقي شمس"
            />
          )}
          {has("excludes") && (
            <TextAreaField
              label="مش شامل (سطر لكل حاجة)"
              rows={3}
              value={w.excludes}
              onChange={(e) => set({ excludes: e.target.value })}
              placeholder={"الهدي والأضحية\nالمصاريف الشخصية"}
            />
          )}
          {has("faq") && (
            <div className="space-y-2 sm:col-span-2">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium">أسئلة متكررة</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => set({ faq: [...w.faq, { q: "", a: "" }].slice(0, 15) })}
                >
                  <Plus className="h-3.5 w-3.5" /> سؤال
                </Button>
              </div>
              {w.faq.map((f, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                  <Input
                    className={small}
                    value={f.q}
                    placeholder="السؤال"
                    onChange={(e) =>
                      set({ faq: w.faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })
                    }
                  />
                  <Input
                    className={small}
                    value={f.a}
                    placeholder="الإجابة"
                    onChange={(e) =>
                      set({ faq: w.faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="شيل السؤال"
                    onClick={() => set({ faq: w.faq.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          <TextAreaField
            label="سياسة الإلغاء"
            rows={3}
            value={w.cancellation}
            onChange={(e) => set({ cancellation: e.target.value })}
          />
        </div>
      </div>
    </details>
  );
}

/** Umrah / hajj: «بيانات الموقع» kept in program.web, plus the hotels of every option. */
export function ProgramWebEditor({
  f,
  onChange,
}: {
  f: ProgramForm;
  onChange: (f: ProgramForm) => void;
}) {
  const w = f.web ?? emptyWeb();
  const setExtra = (i: number, j: number, p: Partial<StayExtra>) =>
    onChange({
      ...f,
      options: f.options.map((o, oi) =>
        oi !== i
          ? o
          : {
              ...o,
              stays: o.stays.map((st, sj) =>
                sj !== j ? st : { ...st, extra: { ...st.extra, ...p } },
              ),
            },
      ),
    });
  const hotels = (
    <div className="space-y-2">
      <p className="text-sm font-medium">الفنادق على الموقع</p>
      {f.options.map((o, i) =>
        o.stays.map((st, j) =>
          st.city.trim() || st.hotel.trim() ? (
            <div
              key={`${o.key}-${j}`}
              className="flex flex-wrap items-center gap-2 rounded-md bg-muted/40 p-2"
            >
              {st.extra?.photo ? (
                <img
                  src={offerPhotoUrl(st.extra.photo)}
                  alt={st.hotel}
                  className="size-10 rounded object-cover"
                />
              ) : null}
              <span className="min-w-40 flex-1 text-xs">
                <b>{st.hotel || st.city}</b>
                <span className="block text-muted-foreground">
                  {o.name || `اختيار ${i + 1}`} · {st.city}
                </span>
              </span>
              <label className="flex items-center gap-1 text-xs">
                <Star className="size-3.5" />
                <select
                  aria-label="النجوم"
                  className="h-8 rounded-md border bg-background px-1 text-sm"
                  value={st.extra?.stars ?? ""}
                  onChange={(e) =>
                    setExtra(
                      i,
                      j,
                      e.target.value ? { stars: Number(e.target.value) } : { stars: 0 },
                    )
                  }
                >
                  <option value="">—</option>
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <Input
                aria-label="المسافة من الحرم"
                className={cn(small, "w-36")}
                placeholder="المسافة من الحرم"
                value={st.extra?.distance ?? ""}
                onChange={(e) => setExtra(i, j, { distance: e.target.value })}
              />
              <Input
                aria-label="الوجبات"
                className={cn(small, "w-28")}
                placeholder="الوجبات"
                value={st.extra?.meals ?? ""}
                onChange={(e) => setExtra(i, j, { meals: e.target.value })}
              />
              <PhotoPick
                label={st.extra?.photo ? "غيّر الصورة" : "صورة"}
                onPicked={(p) => setExtra(i, j, { photo: p[0] ?? "" })}
              />
            </div>
          ) : null,
        ),
      )}
    </div>
  );
  return (
    <WebFields w={w} onChange={(web) => onChange({ ...f, web })} kind="program" extra={hotels} />
  );
}
