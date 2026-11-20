// Decorative travel imagery for the customer page (owner 2026-11-20).
// Presentation only: every image is aria-hidden, non-interactive, lazy and simply disappears if it fails to load.
// `PartyCover` is written for any party, so the supplier page can reuse it later without changes here.
import { useState } from "react";
import { cn } from "@/lib/utils";

const BASE = "/customer-profile/";

export type ArtName =
  | "cover-airplane"
  | "overview-luggage"
  | "overview-destination-city"
  | "overview-flight-routes"
  | "overview-teal-wave"
  | "bookings-passport-boarding-pass"
  | "money-topographic"
  | "money-globe"
  | "data-luggage"
  | "activity-network-map"
  | "bookings-airport-terminal"
  | "bookings-hotel-room"
  | "bookings-resort-pool"
  | "data-passport"
  | "booking-banner-wing"
  | "booking-banner-egypt"
  | "booking-luggage-passport"
  | "booking-resort-dusk"
  | "booking-summary-header"
  | "booking-empty-rooms"
  | "booking-empty-installments"
  | "booking-banner-resort"
  | "customers-banner"
  | "customers-banner-alt";

const src = (name: ArtName) => `${BASE}${name}.webp`;

/** a faint picture laid in a corner of a `relative overflow-hidden` parent; the content above it stays readable */
export function DecorArt({ name, className }: { name: ArtName; className?: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <img
      src={src(name)}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setOk(false)}
      className={cn("pointer-events-none absolute select-none object-cover", className)}
    />
  );
}

/** a small picture above an empty-state message */
export function EmptyArt({ name, className }: { name: ArtName; className?: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <img
      src={src(name)}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setOk(false)}
      className={cn(
        "pointer-events-none mx-auto mb-3 h-24 w-44 select-none rounded-xl object-cover opacity-80",
        className,
      )}
    />
  );
}

/** the one cover every profile starts with, on the visual (end) side of the header */
export function PartyCover({ className }: { className?: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative hidden w-56 shrink-0 self-stretch overflow-hidden rounded-xl sm:block lg:w-80",
        className,
      )}
    >
      <img
        src={src("cover-airplane")}
        alt=""
        decoding="async"
        draggable={false}
        onError={() => setOk(false)}
        className="absolute inset-0 size-full select-none object-cover object-[65%_50%]"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-primary/30 via-transparent to-transparent" />
      <div className="absolute inset-y-0 start-0 w-1 bg-primary/80" />
    </div>
  );
}

/** a slim decorative travel strip above a page header; purely visual, hidden on small screens or if the image fails */
export function SectionBanner({
  name,
  className,
  focus = "50% 45%",
}: {
  name: ArtName;
  className?: string;
  focus?: string;
}) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative mb-4 hidden h-20 overflow-hidden rounded-xl border sm:block lg:h-24",
        className,
      )}
    >
      <img
        src={src(name)}
        alt=""
        decoding="async"
        draggable={false}
        onError={() => setOk(false)}
        style={{ objectPosition: focus }}
        className="absolute inset-0 size-full select-none object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-l from-background/10 via-background/30 to-background/70" />
    </div>
  );
}
