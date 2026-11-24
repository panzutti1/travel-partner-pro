/**
 * Booking number (owner 2026-11-24): every service of a booking shares the first service's number, with its
 * part after it — «R26-00771-1», «R26-00771-2» (the server writes it in `reservations.ref`; a booking with one
 * service keeps «R26-00771»). These helpers read the booking number and the part back from a service's ref.
 */
const PART = /^(.+-\d{5})-(\d+)$/;

/** «R26-00771-2» → «R26-00771»; any other ref is its own booking number. */
export function bookingNo(ref: string): string {
  const m = PART.exec(ref.trim());
  return m?.[1] ?? ref.trim();
}

/** «R26-00771-2» → 2; null for a booking with one service. */
export function partNo(ref: string): number | null {
  const m = PART.exec(ref.trim());
  return m?.[2] ? Number(m[2]) : null;
}

/** How many bookings these services make (services of one booking count once). */
export function bookingCount(refs: string[]): number {
  return new Set(refs.map(bookingNo)).size;
}
