// What the system already knows about the hotel (read from the hotel record, never copied). Edited on the hotel page.
import { Link } from "@tanstack/react-router";
import { BedDouble, ExternalLink, MapPin } from "lucide-react";
import { AMENITY_LABEL } from "@/features/hotels/profile";
import { STARS, type HotelInfo } from "./model";

export function HotelFacts({ hotel: h, full = false }: { hotel: HotelInfo; full?: boolean }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {h.name} <span className="text-base text-amber-500">{STARS(h.stars)}</span>
          </h2>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin className="size-4" /> {h.destination || "—"} · {h.code}
            {h.status !== "active" && (
              <span className="ms-2 rounded bg-red-500/15 px-1.5 text-xs text-red-700">
                مش نشط في السيستم
              </span>
            )}
          </p>
        </div>
        <Link
          to="/hotel"
          search={{ id: h.id, tab: "info" } as never}
          className="flex items-center gap-1 text-sm text-primary underline"
        >
          تعديل بيانات الفندق في السيستم <ExternalLink className="size-3.5" />
        </Link>
      </div>
      {h.description ? (
        <p
          className={
            full
              ? "whitespace-pre-line text-sm leading-7"
              : "line-clamp-4 text-sm leading-7 text-muted-foreground"
          }
        >
          {h.description}
        </p>
      ) : (
        <p className="text-sm text-amber-600">
          الفندق مالوش وصف في السيستم — هيظهر من غير وصف على الموقع.
        </p>
      )}
      {!!h.amenities.length && (
        <div className="flex flex-wrap gap-1.5">
          {h.amenities.slice(0, full ? 60 : 14).map((a) => (
            <span key={a} className="rounded-full bg-muted px-2.5 py-1 text-xs">
              {AMENITY_LABEL[a] ?? a}
            </span>
          ))}
        </div>
      )}
      {!!h.rooms.length && (
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          <BedDouble className="size-4" />
          {h.rooms.map((r) => (
            <span key={r.id} className="rounded border px-2 py-0.5">
              {r.name || r.code}
              {r.max_adults ? ` · ${r.max_adults} بالغ` : ""}
            </span>
          ))}
        </div>
      )}
      {full && (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Check-in</dt>
            <dd>{h.check_in || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Check-out</dt>
            <dd>{h.check_out || "—"}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted-foreground">العنوان</dt>
            <dd>{h.address || "—"}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}
