// Picks the hero / beach / card / gallery pictures among the hotel's OWN photos (cover + gallery of the hotel record).
// New photos are added on the hotel's page (/hotel?id=…&tab=info), never here — nothing is duplicated.
import { Check, ImageOff } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { photoUrl } from "./api";

export type Picks = { hero: string; beach: string; card: string; gallery: string[] };
type Slot = "hero" | "beach" | "card";

const SLOTS: { key: Slot; label: string; hint: string }[] = [
  { key: "hero", label: "صورة العرض (Hero)", hint: "الصورة الكبيرة في صفحة الفندق" },
  { key: "card", label: "صورة الكارت", hint: "الصورة الصغيرة في نتائج البحث" },
  { key: "beach", label: "صورة البحر / الشاطئ", hint: "اختياري" },
];

export function ImagePicker({
  hotelId,
  photos,
  value,
  onChange,
}: {
  hotelId: string;
  photos: readonly string[];
  value: Picks;
  onChange: (v: Picks) => void;
}) {
  if (!photos.length)
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        <ImageOff className="size-6" />
        الفندق مالوش صور في السيستم.
        <Link
          to="/hotel"
          search={{ id: hotelId, tab: "info" } as never}
          className="text-primary underline"
        >
          ضيف صور من صفحة الفندق
        </Link>
      </div>
    );
  const toggleGallery = (p: string) =>
    onChange({
      ...value,
      gallery: value.gallery.includes(p)
        ? value.gallery.filter((x) => x !== p)
        : [...value.gallery, p],
    });
  return (
    <div className="space-y-6">
      {SLOTS.map((s) => (
        <div key={s.key} className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">{s.label}</h3>
            <span className="text-xs text-muted-foreground">{s.hint}</span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
            {photos.map((p) => {
              const on = value[s.key] === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${s.label} ${photos.indexOf(p) + 1}`}
                  onClick={() => onChange({ ...value, [s.key]: on && s.key === "beach" ? "" : p })}
                  className={cn(
                    "relative aspect-[4/3] overflow-hidden rounded-lg border-2 transition",
                    on
                      ? "border-primary ring-2 ring-primary/30"
                      : "border-transparent opacity-80 hover:opacity-100",
                  )}
                >
                  <img src={photoUrl(p)} alt="" loading="lazy" className="size-full object-cover" />
                  {on && (
                    <span className="absolute end-1 top-1 grid size-5 place-items-center rounded-full bg-primary-solid text-white">
                      <Check className="size-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">معرض الصور على الموقع</h3>
          <span className="text-xs text-muted-foreground">
            {value.gallery.length} مختارة — اضغط لإضافة / شيل، والترتيب بترتيب الاختيار
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
          {photos.map((p) => {
            const n = value.gallery.indexOf(p);
            return (
              <button
                key={p}
                type="button"
                aria-pressed={n >= 0}
                onClick={() => toggleGallery(p)}
                className={cn(
                  "relative aspect-[4/3] overflow-hidden rounded-lg border-2 transition",
                  n >= 0 ? "border-primary" : "border-transparent opacity-70 hover:opacity-100",
                )}
              >
                <img src={photoUrl(p)} alt="" loading="lazy" className="size-full object-cover" />
                {n >= 0 && (
                  <span className="absolute end-1 top-1 grid size-5 place-items-center rounded-full bg-primary-solid text-[11px] font-bold text-white">
                    {n + 1}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex gap-3 text-xs">
          <button
            type="button"
            className="text-primary underline"
            onClick={() => onChange({ ...value, gallery: [...photos] })}
          >
            اختار الكل
          </button>
          <button
            type="button"
            className="text-muted-foreground underline"
            onClick={() => onChange({ ...value, gallery: [] })}
          >
            شيل الكل
          </button>
        </div>
      </div>
    </div>
  );
}
