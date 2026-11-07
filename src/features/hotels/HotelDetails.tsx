// «صفحة الفندق»: what sales show a customer, like a booking site — gallery, location, description,
// amenities, rooms with their photos, check-in / check-out. Read-only; contracting edits it on the hotel page.
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Accessibility,
  AirVent,
  ArrowUpDown,
  Baby,
  Bath,
  BedDouble,
  Car,
  ChevronLeft,
  ChevronRight,
  CigaretteOff,
  Clock3,
  Coffee,
  ConciergeBell,
  Dumbbell,
  Eye,
  Flame,
  Images,
  LockKeyhole,
  MapPin,
  Navigation,
  PartyPopper,
  Plane,
  Presentation,
  Refrigerator,
  Shirt,
  Ship,
  Sparkles,
  Store,
  Sun,
  Trees,
  Tv,
  Umbrella,
  Users,
  UtensilsCrossed,
  Waves,
  Wifi,
  Wine,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading } from "@/components/app/ui";
import { coverUrl } from "@/features/hotel-bookings/api";
import { Stars } from "@/features/hotel-bookings/HotelCatalog";
import { profileQuery } from "./profile-api";
import {
  AMENITY_LABEL,
  groupAmenities,
  mapEmbedUrl,
  mapOpenUrl,
  roomPhotos,
  type HotelPhoto,
  type HotelProfile,
} from "./profile";

export const AMENITY_ICON: Record<string, LucideIcon> = {
  wifi: Wifi,
  ac: AirVent,
  parking: Car,
  elevator: ArrowUpDown,
  reception_24h: ConciergeBell,
  nonsmoking: CigaretteOff,
  accessible: Accessibility,
  beach: Umbrella,
  sea_view: Eye,
  pool: Waves,
  heated_pool: Flame,
  kids_pool: Waves,
  aqua_park: Waves,
  diving: Ship,
  restaurant: UtensilsCrossed,
  buffet: UtensilsCrossed,
  cafe: Coffee,
  bar: Wine,
  room_service: ConciergeBell,
  dry: Coffee,
  family_rooms: Users,
  kids_club: Baby,
  playground: Baby,
  animation: PartyPopper,
  babysitting: Baby,
  gym: Dumbbell,
  spa: Sparkles,
  sauna: Bath,
  garden: Trees,
  sports: Sun,
  airport_shuttle: Plane,
  laundry: Shirt,
  meeting_rooms: Presentation,
  shops: Store,
  excursions: Navigation,
  tv: Tv,
  minibar: Refrigerator,
  safe: LockKeyhole,
  balcony: Sun,
  kettle: Coffee,
  hairdryer: Sparkles,
};

export function AmenityChip({ k, className }: { k: string; className?: string }) {
  const Icon = AMENITY_ICON[k] ?? Sparkles;
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <Icon className="size-4 shrink-0 text-primary" aria-hidden />
      {AMENITY_LABEL[k] ?? k}
    </span>
  );
}

const src = (p: HotelPhoto) => coverUrl(p.path) ?? "";

/** Full-screen photo viewer with arrows / keyboard and a thumbnail strip. */
function Lightbox({
  photos,
  start,
  onClose,
}: {
  photos: HotelPhoto[];
  start: number;
  onClose: () => void;
}) {
  const [i, setI] = useState(start);
  const n = photos.length;
  const go = (d: number) => setI((x) => (x + d + n) % n);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // RTL: the left arrow moves forward
      if (e.key === "ArrowLeft") go(1);
      if (e.key === "ArrowRight") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const p = photos[i]!;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl gap-3 border-0 bg-black p-3 text-white sm:p-4 [&>button]:text-white">
        <DialogTitle className="sr-only">صور الفندق</DialogTitle>
        <DialogDescription className="sr-only">
          صورة {i + 1} من {n}
        </DialogDescription>
        <div className="relative flex aspect-[3/2] items-center justify-center overflow-hidden rounded-md bg-black">
          <img
            src={src(p)}
            alt={p.caption || p.room || "صورة الفندق"}
            className="max-h-full max-w-full object-contain"
          />
          {n > 1 && (
            <>
              <button
                type="button"
                aria-label="الصورة اللي قبلها"
                onClick={() => go(-1)}
                className="absolute start-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 hover:bg-white/30"
              >
                <ChevronRight className="size-6" />
              </button>
              <button
                type="button"
                aria-label="الصورة اللي بعدها"
                onClick={() => go(1)}
                className="absolute end-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 hover:bg-white/30"
              >
                <ChevronLeft className="size-6" />
              </button>
            </>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>
            {p.caption || p.room || ""}
            {p.room && p.caption ? <span className="text-white/60"> · {p.room}</span> : null}
          </span>
          <span className="tabular-nums text-white/70">
            {i + 1} / {n}
          </span>
        </div>
        {n > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {photos.map((x, j) => (
              <button
                key={x.id}
                type="button"
                onClick={() => setI(j)}
                aria-label={`صورة ${j + 1}`}
                className={cn(
                  "h-14 w-20 shrink-0 overflow-hidden rounded opacity-60 hover:opacity-100",
                  j === i && "opacity-100 ring-2 ring-white",
                )}
              >
                <img src={src(x)} alt="" className="size-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** One big photo and four small ones; the last shows how many more. */
export function Gallery({
  photos,
  fallback,
  name,
}: {
  photos: HotelPhoto[];
  fallback: string | null;
  name: string;
}) {
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) {
    const f = coverUrl(fallback);
    return f ? (
      <img src={f} alt={name} className="aspect-[16/7] w-full rounded-xl object-cover" />
    ) : (
      <div className="grid aspect-[16/7] w-full place-items-center rounded-xl bg-muted text-sm text-muted-foreground">
        <span className="flex items-center gap-2">
          <Images className="size-5" /> لسه مفيش صور للفندق
        </span>
      </div>
    );
  }
  const shown = photos.slice(0, 5);
  const more = photos.length - shown.length;
  return (
    <>
      <div
        className={cn(
          "grid gap-1.5 overflow-hidden rounded-xl",
          shown.length === 1 ? "grid-cols-1" : "grid-cols-4 grid-rows-2",
        )}
      >
        {shown.map((p, i) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setOpen(i)}
            aria-label={p.caption || `صورة ${i + 1}`}
            className={cn(
              "group relative overflow-hidden bg-muted focus-visible:outline-2 focus-visible:outline-primary",
              shown.length === 1
                ? "aspect-[16/7]"
                : i === 0
                  ? "col-span-2 row-span-2 aspect-[4/3] sm:aspect-auto"
                  : "aspect-[4/3]",
              shown.length > 1 && i > 0 && "max-sm:hidden",
            )}
          >
            <img
              src={src(p)}
              alt={p.caption || name}
              loading={i === 0 ? "eager" : "lazy"}
              className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
            {i === shown.length - 1 && more > 0 && (
              <span className="absolute inset-0 grid place-items-center bg-black/55 text-lg font-semibold text-white">
                +{more} صور
              </span>
            )}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setOpen(0)}
        className="mt-1.5 inline-flex items-center gap-1 text-sm text-primary hover:underline"
      >
        <Images className="size-4" /> كل الصور ({photos.length})
      </button>
      {open !== null && <Lightbox photos={photos} start={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="text-base font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const people = (a: number | null, c: number | null) =>
  [
    a ? `لحد ${a} ${a === 1 ? "بالغ" : "بالغين"}` : "",
    c ? `+ ${c} ${c === 1 ? "طفل" : "أطفال"}` : "",
  ]
    .filter(Boolean)
    .join(" ");

export function HotelDetailsBody({ p }: { p: HotelProfile }) {
  const [roomView, setRoomView] = useState<{ photos: HotelPhoto[]; i: number } | null>(null);
  const groups = groupAmenities(p.amenities);
  const top = groups.flatMap((g) => g.items).slice(0, 8);
  const place = [p.address, p.destination, p.governorate].filter(Boolean).join("، ");
  const open = mapOpenUrl(p);
  const hotelPhotos = p.photos;
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-bold">{p.name}</h2>
          <Stars n={p.stars} />
        </div>
        {p.highlights && <p className="text-sm font-medium text-primary">{p.highlights}</p>}
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <MapPin className="size-4" />
          {place || "العنوان مش متسجل"}
          {open && (
            <a
              href={open}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
            >
              افتح على الخريطة
            </a>
          )}
        </p>
      </header>

      <Gallery photos={hotelPhotos} fallback={p.cover_path} name={p.name} />

      {top.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="أهم المميزات">
          {top.map((a) => (
            <li key={a.key} className="rounded-lg border px-3 py-1.5 text-sm">
              <AmenityChip k={a.key} />
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-6">
          {p.description && (
            <Part title="عن الفندق">
              <p className="whitespace-pre-line leading-7">{p.description}</p>
            </Part>
          )}

          {p.rooms.length > 0 && (
            <Part title="الغرف">
              <ul className="space-y-2">
                {p.rooms.map((r) => {
                  const ph = roomPhotos(p.photos, r.room_type_id);
                  return (
                    <li key={r.room_type_id} className="flex gap-3 rounded-lg border p-2.5">
                      {ph[0] ? (
                        <button
                          type="button"
                          onClick={() => setRoomView({ photos: ph, i: 0 })}
                          className="relative h-20 w-28 shrink-0 overflow-hidden rounded-md bg-muted"
                          aria-label={`صور ${r.name}`}
                        >
                          <img
                            src={src(ph[0])}
                            alt={r.name}
                            className="size-full object-cover"
                            loading="lazy"
                          />
                          {ph.length > 1 && (
                            <span className="absolute bottom-1 end-1 rounded bg-black/60 px-1 text-[11px] text-white">
                              {ph.length} صور
                            </span>
                          )}
                        </button>
                      ) : (
                        <span className="grid h-20 w-28 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                          <BedDouble className="size-6" />
                        </span>
                      )}
                      <div className="min-w-0 text-sm">
                        <p className="font-semibold">{r.name}</p>
                        {people(r.max_adults, r.max_children) && (
                          <p className="flex items-center gap-1 text-muted-foreground">
                            <Users className="size-3.5" /> {people(r.max_adults, r.max_children)}
                          </p>
                        )}
                        {r.notes && <p className="mt-0.5 text-muted-foreground">{r.notes}</p>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Part>
          )}

          {groups.length > 0 && (
            <Part title="المميزات والخدمات">
              <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                {groups.map((g) => (
                  <div key={g.key}>
                    <p className="mb-1.5 text-sm font-medium">{g.label}</p>
                    <ul className="space-y-1 text-sm">
                      {g.items.map((a) => (
                        <li key={a.key}>
                          <AmenityChip k={a.key} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Part>
          )}
        </div>

        <aside className="space-y-4">
          {p.latitude !== null && p.longitude !== null ? (
            <div className="overflow-hidden rounded-lg border">
              <iframe
                title={`موقع ${p.name}`}
                src={mapEmbedUrl(p.latitude, p.longitude)}
                className="aspect-square w-full"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
              {open && (
                <a
                  href={open}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-1 border-t py-2 text-sm text-primary hover:bg-muted"
                >
                  <Navigation className="size-4" /> الاتجاهات على جوجل ماب
                </a>
              )}
            </div>
          ) : open ? (
            <a
              href={open}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-lg border py-6 text-sm text-primary hover:bg-muted"
            >
              <MapPin className="size-5" /> افتح الموقع على الخريطة
            </a>
          ) : null}
          {(p.check_in_time || p.check_out_time || p.rules) && (
            <div className="space-y-2 rounded-lg border p-3 text-sm">
              <p className="font-semibold">سياسات الفندق</p>
              {(p.check_in_time || p.check_out_time) && (
                <dl className="grid grid-cols-2 gap-2">
                  {p.check_in_time && (
                    <div>
                      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock3 className="size-3.5" /> الدخول من
                      </dt>
                      <dd dir="ltr" className="text-end font-semibold tabular-nums rtl:text-start">
                        {p.check_in_time}
                      </dd>
                    </div>
                  )}
                  {p.check_out_time && (
                    <div>
                      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock3 className="size-3.5" /> الخروج لحد
                      </dt>
                      <dd dir="ltr" className="text-end font-semibold tabular-nums rtl:text-start">
                        {p.check_out_time}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
              {p.rules && <p className="whitespace-pre-line text-muted-foreground">{p.rules}</p>}
            </div>
          )}
        </aside>
      </div>
      {roomView && (
        <Lightbox photos={roomView.photos} start={roomView.i} onClose={() => setRoomView(null)} />
      )}
    </div>
  );
}

/** The hotel page in a dialog; `footer` (e.g. «احجز الفندق ده») sits at the bottom. */
export function HotelDetailsDialog({
  hotelId,
  onClose,
  footer,
}: {
  hotelId: string;
  onClose: () => void;
  footer?: ReactNode;
}) {
  const q = useQuery(profileQuery(hotelId));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-5xl overflow-y-auto p-4 sm:p-6">
        <DialogTitle className="sr-only">{q.data?.name ?? "الفندق"}</DialogTitle>
        <DialogDescription className="sr-only">صور وتفاصيل الفندق</DialogDescription>
        {q.error ? (
          <ErrorBox error={q.error} />
        ) : !q.data ? (
          <Loading label="جارٍ تحميل الفندق" />
        ) : (
          <HotelDetailsBody p={q.data} />
        )}
        {footer && q.data && (
          <div className="sticky -bottom-4 -mx-4 -mb-4 flex justify-end gap-2 border-t bg-background px-4 pb-4 pt-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
            {footer}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
