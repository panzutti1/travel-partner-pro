// «صفحة الفندق للعرض» — what contracting fills once so sales can show the hotel like a booking site:
// photos (many at once, per room type, order, cover), a one-line highlight, a description, amenities
// (tap to pick), the location (paste a Google Maps link) and check-in / check-out times.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  EyeOff,
  ImagePlus,
  MapPin,
  Star,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { coverUrl } from "@/features/hotel-bookings/api";
import {
  PHOTO_ACCEPT,
  addPhoto,
  orderPhotos,
  profileKeys,
  profileQuery,
  saveProfile,
  setPhoto,
} from "./profile-api";
import {
  AMENITY_GROUPS,
  completeness,
  mapEmbedUrl,
  movePhoto,
  parseLocation,
  type HotelProfile,
} from "./profile";
import { AMENITY_ICON, HotelDetailsDialog } from "./HotelDetails";

type Form = {
  highlights: string;
  description: string;
  amenities: string[];
  location: string;
  check_in_time: string;
  check_out_time: string;
};
const toForm = (p: HotelProfile): Form => ({
  highlights: p.highlights,
  description: p.description,
  amenities: p.amenities,
  location:
    p.map_url ||
    (p.latitude !== null && p.longitude !== null ? `${p.latitude}, ${p.longitude}` : ""),
  check_in_time: p.check_in_time,
  check_out_time: p.check_out_time,
});

function Step({
  n,
  title,
  hint,
  children,
}: {
  n: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2.5 rounded-lg border p-3 sm:p-4">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <span className="grid size-6 place-items-center rounded-full bg-primary/10 text-xs text-primary tabular-nums">
            {n}
          </span>
          {title}
        </h3>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function HotelProfileEditor({ hotelId }: { hotelId: string }) {
  const q = useQuery(profileQuery(hotelId));
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  return <Editor p={q.data} />;
}

function Editor({ p }: { p: HotelProfile }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(() => toForm(p));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  useEffect(() => setF(toForm(p)), [p]);
  const set = (x: Partial<Form>) => setF((s) => ({ ...s, ...x }));
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: profileKeys.one(p.id) });
    void qc.invalidateQueries({ queryKey: ["hb", "catalog"] });
    void qc.invalidateQueries({ queryKey: ["md"] });
  };
  const loc = parseLocation(f.location);
  const isLink = /^https?:\/\//i.test(f.location.trim());
  const dirty = JSON.stringify(toForm(p)) !== JSON.stringify(f);
  const c = completeness({
    ...p,
    description: f.description,
    amenities: f.amenities,
    latitude: loc?.lat ?? (f.location ? 0 : null),
    map_url: isLink ? f.location : "",
    check_in_time: f.check_in_time,
  });

  const save = async () => {
    setError("");
    if (f.location.trim() && !loc && !isLink)
      return setError("الموقع: الصق لينك جوجل ماب أو اكتب الإحداثيات «27.25, 33.81»");
    setBusy(true);
    try {
      await saveProfile(p.id, {
        highlights: f.highlights,
        description: f.description,
        amenities: f.amenities,
        latitude: loc?.lat ?? null,
        longitude: loc?.lng ?? null,
        map_url: isLink ? f.location.trim() : "",
        check_in_time: f.check_in_time,
        check_out_time: f.check_out_time,
      });
      toast.success("اتحفظت صفحة الفندق");
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
        <div className="space-y-1.5">
          <p className="text-sm font-medium">
            الصفحة كاملة {c.done} من {c.total}
          </p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {c.items.map((i) => (
              <li
                key={i.key}
                className={cn(
                  "flex items-center gap-1",
                  i.done ? "text-good" : "text-muted-foreground",
                )}
              >
                {i.done ? <CheckCircle2 className="size-3.5" /> : <Circle className="size-3.5" />}
                {i.label}
              </li>
            ))}
          </ul>
        </div>
        <Button type="button" variant="outline" onClick={() => setPreview(true)}>
          شوفها زي المبيعات
        </Button>
      </div>

      <Step
        n={1}
        title="الصور"
        hint="ارفع كذا صورة مرة واحدة. أول صورة هي الغلاف — رتّبهم بالأسهم، واختار صور كل نوع غرفة."
      >
        <Photos p={p} onChange={refresh} />
      </Step>

      <Step n={2} title="الوصف" hint="سطر مميز يظهر تحت الاسم، وبعده كلام عن الفندق.">
        <Input
          aria-label="أهم ما يميز الفندق"
          placeholder="مثلًا: على البحر مباشرة · 10 دقايق من المطار"
          maxLength={500}
          value={f.highlights}
          onChange={(e) => set({ highlights: e.target.value })}
        />
        <textarea
          aria-label="وصف الفندق"
          rows={5}
          maxLength={5000}
          value={f.description}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="فندق 5 نجوم على شاطئ رملي خاص في الغردقة، فيه 4 حمامات سباحة وأكوا بارك ونادي أطفال…"
          className="w-full rounded-md border bg-background px-3 py-2 text-sm leading-6 focus-visible:outline-2 focus-visible:outline-primary"
        />
      </Step>

      <Step n={3} title="المميزات والخدمات" hint="دوس على اللي موجود في الفندق.">
        <div className="space-y-3">
          {AMENITY_GROUPS.map((g) => (
            <div key={g.key}>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">{g.label}</p>
              <div className="flex flex-wrap gap-1.5">
                {g.items.map((a) => {
                  const on = f.amenities.includes(a.key);
                  const Icon = AMENITY_ICON[a.key] ?? Check;
                  return (
                    <button
                      key={a.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        set({
                          amenities: on
                            ? f.amenities.filter((x) => x !== a.key)
                            : [...f.amenities, a.key],
                        })
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
                        on
                          ? "border-primary bg-primary-solid text-primary-foreground"
                          : "hover:bg-muted",
                      )}
                    >
                      <Icon className="size-3.5" />
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Step>

      <Step
        n={4}
        title="الموقع"
        hint="افتح الفندق على جوجل ماب من الكمبيوتر وانسخ اللينك من فوق، أو دوس مطوّل على مكانه وانسخ الأرقام."
      >
        <label className="relative block">
          <MapPin className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            dir="ltr"
            aria-label="لينك جوجل ماب أو الإحداثيات"
            placeholder="https://www.google.com/maps/place/…  أو  27.2579, 33.8116"
            className="ps-9"
            value={f.location}
            onChange={(e) => set({ location: e.target.value })}
          />
        </label>
        {f.location.trim() &&
          (loc ? (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1 text-xs text-good">
                <CheckCircle2 className="size-3.5" /> لقينا المكان على الخريطة
              </p>
              <iframe
                title="معاينة الموقع"
                src={mapEmbedUrl(loc.lat, loc.lng)}
                className="h-56 w-full rounded-md border"
                loading="lazy"
              />
            </div>
          ) : isLink ? (
            <p className="text-xs text-muted-foreground">
              اللينك هيتحفظ وهيفتح الخريطة، بس اللينك المختصر مفيهوش مكان نعرضه جوه الصفحة. لو عايز
              الخريطة تظهر: دوس مطوّل على الفندق في جوجل ماب وانسخ الأرقام هنا.
            </p>
          ) : (
            <p className="text-xs text-bad">
              مش قادرين نقرا المكان — الصق لينك جوجل ماب أو الإحداثيات.
            </p>
          ))}
      </Step>

      <Step n={5} title="ميعاد الدخول والخروج">
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">الدخول من الساعة</span>
            <Input
              type="time"
              dir="ltr"
              className="w-36"
              value={f.check_in_time}
              onChange={(e) => set({ check_in_time: e.target.value })}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">الخروج لحد الساعة</span>
            <Input
              type="time"
              dir="ltr"
              className="w-36"
              value={f.check_out_time}
              onChange={(e) => set({ check_out_time: e.target.value })}
            />
          </label>
        </div>
      </Step>

      <FormError message={error} />
      <div className="sticky bottom-2 z-10 flex justify-end">
        <Button
          type="button"
          onClick={() => void save()}
          disabled={busy || !dirty}
          className="shadow-md"
        >
          <Check className="size-4" />{" "}
          {busy ? "جارٍ الحفظ…" : dirty ? "حفظ الوصف والمميزات والموقع" : "محفوظ"}
        </Button>
      </div>
      {preview && <HotelDetailsDialog hotelId={p.id} onClose={() => setPreview(false)} />}
    </div>
  );
}

function Photos({ p, onChange }: { p: HotelProfile; onChange: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [room, setRoom] = useState("");
  const [up, setUp] = useState<{ done: number; total: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const ids = p.photos.map((x) => x.id);

  const upload = async (files: File[]) => {
    if (files.length === 0) return;
    setUp({ done: 0, total: files.length });
    const failed: string[] = [];
    for (const [i, file] of files.entries()) {
      try {
        await addPhoto(p.id, file, room || null);
      } catch (e) {
        failed.push(e instanceof Error ? e.message : file.name);
      }
      setUp({ done: i + 1, total: files.length });
    }
    setUp(null);
    if (failed.length) toast.error(failed.join("\n"));
    else toast.success(files.length === 1 ? "اتضافت الصورة" : `اتضافت ${files.length} صور`);
    onChange();
  };
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    }
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void upload([...e.dataTransfer.files]);
        }}
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-lg border-2 border-dashed p-4",
          drag ? "border-primary bg-primary/5" : "border-muted-foreground/25",
        )}
      >
        <ImagePlus className="size-8 text-muted-foreground" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">اسحب الصور هنا أو اختارها من الجهاز</p>
          <p className="text-xs text-muted-foreground">
            JPG / PNG / WEBP، لحد 8 ميجا للصورة، 60 صورة للفندق.
          </p>
        </div>
        <NativeSelect
          aria-label="الصور دي لـ"
          className="h-9 w-auto"
          value={room}
          onChange={(e) => setRoom(e.target.value)}
        >
          <option value="">صور الفندق</option>
          {p.rooms.map((r) => (
            <option key={r.room_type_id} value={r.room_type_id}>
              غرفة {r.name}
            </option>
          ))}
        </NativeSelect>
        <Button type="button" onClick={() => input.current?.click()} disabled={up !== null}>
          <Upload className="size-4" />
          {up ? `بنرفع ${up.done}/${up.total}…` : "اختار صور"}
        </Button>
        <input
          ref={input}
          type="file"
          accept={PHOTO_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            void upload([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>

      {p.photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {p.photos.map((x, i) => {
            const cover = p.cover_path === x.path;
            return (
              <li key={x.id} className="overflow-hidden rounded-lg border bg-card">
                <div className="relative aspect-[4/3] bg-muted">
                  <img
                    src={coverUrl(x.path) ?? ""}
                    alt={x.caption}
                    className="size-full object-cover"
                    loading="lazy"
                  />
                  {cover && (
                    <span className="absolute start-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-primary px-1.5 py-0.5 text-[11px] text-primary-foreground">
                      <Star className="size-3" /> الغلاف
                    </span>
                  )}
                  <span className="absolute end-1.5 top-1.5 rounded bg-black/55 px-1.5 text-[11px] text-white tabular-nums">
                    {i + 1}
                  </span>
                </div>
                <div className="space-y-1.5 p-2">
                  <Input
                    aria-label={`وصف الصورة ${i + 1}`}
                    placeholder="وصف (اختياري)"
                    defaultValue={x.caption}
                    maxLength={200}
                    className="h-8 text-xs"
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v !== x.caption) void run(() => setPhoto(x.id, { caption: v }));
                    }}
                  />
                  <NativeSelect
                    aria-label={`الصورة ${i + 1} لـ`}
                    className="h-8 text-xs"
                    value={x.room_type_id ?? ""}
                    onChange={(e) =>
                      void run(() => setPhoto(x.id, { room_type_id: e.target.value || null }))
                    }
                  >
                    <option value="">الفندق</option>
                    {p.rooms.map((r) => (
                      <option key={r.room_type_id} value={r.room_type_id}>
                        غرفة {r.name}
                      </option>
                    ))}
                  </NativeSelect>
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        aria-label="قدّم الصورة"
                        disabled={i === 0}
                        onClick={() => void run(() => orderPhotos(p.id, movePhoto(ids, x.id, -1)))}
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        aria-label="أخّر الصورة"
                        disabled={i === p.photos.length - 1}
                        onClick={() => void run(() => orderPhotos(p.id, movePhoto(ids, x.id, 1)))}
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                    </div>
                    <div className="flex">
                      {!cover && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => void run(() => setPhoto(x.id, { cover: true }))}
                        >
                          <Star className="size-3.5" /> غلاف
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs text-bad"
                        onClick={() => void run(() => setPhoto(x.id, { active: false }))}
                      >
                        <EyeOff className="size-3.5" /> شيلها
                      </Button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
