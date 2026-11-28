// «قيد التنفيذ» (owner 2026-11-28: «أقدر أعمل تعديل حتى وهو في قيد التنفيذ لحد ما يروح مكتملة»): a booking that
// was checked in stays editable until its service ends (end ≥ today, Cairo) — the same rule as the server's
// `ops_private.hb_lock_live`. «المكتملة» (end < today) stays read-only.
import { todayCairo } from "@/features/finance/model";

type Booked = {
  stage: string;
  kind: string;
  check_out: string;
  service?: { date?: string; details?: Record<string, unknown> } | null;
};

/** The last day of the service: a hotel's check-out, an outside hotel / trip's own end, else its date. */
export function serviceEnd(b: Booked): string {
  if (b.kind === "hotel") return b.check_out;
  const d = (b.service?.details ?? {}) as Record<string, unknown>;
  return (
    String(d["check_out"] ?? "") ||
    String(d["return_date"] ?? "") ||
    String(b.service?.date ?? "") ||
    b.check_out
  );
}

/** Checked in and still running (not «مكتملة» yet). */
export function stillRunning(b: Booked, today = todayCairo()): boolean {
  return b.stage === "checked_in" && !!serviceEnd(b) && serviceEnd(b) >= today;
}

const OPEN = ["awaiting", "hotel_confirmation", "confirmed"];
/** May still be changed: before check-in, or checked in and still running. */
export function stillEditable(b: Booked, today = todayCairo()): boolean {
  return OPEN.includes(b.stage) || stillRunning(b, today);
}
