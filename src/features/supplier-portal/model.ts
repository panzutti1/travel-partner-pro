// Supplier portal — pure helpers (no React, no Supabase) so they can be tested.
import type { ViewPayment, ViewRegRow } from "@/features/statements/supplier-paper";
import {
  customerSideBalance,
  type CustomerView,
  type PartyView,
} from "@/features/statements/customer-paper";
import { supplierSideBalance, type SupplierView } from "@/features/statements/supplier-paper";

export type PortalCompany = { name: string; name_en: string; logo_path: string | null };
/** what the link keeps: the statement exactly as the PDF draws it + the company's name / logo — a supplier's
 *  (old links have no `side`) or, since 2026-12-08, a customer's (`side: "customer"`) */
export type PortalSnapshot =
  (SupplierView & { company: PortalCompany }) | (CustomerView & { company: PortalCompany });
/** whose link it is: the reader is a supplier or a customer */
export type PortalSide = "supplier" | "customer";
export const snapSide = (s: { side?: string }): PortalSide =>
  s.side === "customer" ? "customer" : "supplier";

/** the net balance as the link's reader reads it — a supplier's (minus = we owe him) or a customer's (plus = he
 *  owes us); no sign on screen, the words say which way */
export function readerBalance(snap: PortalSnapshot, company: string) {
  return snap.side === "customer"
    ? customerSideBalance(snap.standing.net, company)
    : supplierSideBalance(snap.standing.net, company);
}
/** the reconciliation's last line the same way (a supplier's closing ≥ 0 = we owe him, a customer's = he owes us) */
export function readerClosing(snap: PortalSnapshot, company: string) {
  return snap.side === "customer"
    ? customerSideBalance(snap.recon.closing, company)
    : supplierSideBalance(-snap.recon.closing, company);
}
/** the summary's figures beside the net: due to the reader / due from him / the fourth one */
export function readerCells(snap: PortalSnapshot): {
  toHim: number;
  fromHim: number;
  fourth: number;
} {
  return snap.side === "customer"
    ? { toHim: snap.standing.credit, fromHim: snap.standing.owes, fourth: snap.standing.paid }
    : {
        toHim: snap.standing.weOwe,
        fromHim: snap.standing.owesUs,
        fourth: snap.standing.insurance,
      };
}

export const EXPIRY = [
  { key: "24h", label: "24 ساعة", hours: 24 },
  { key: "3d", label: "3 أيام", hours: 72 },
  { key: "7d", label: "7 أيام", hours: 168 },
  { key: "15d", label: "15 يوم", hours: 360 },
] as const;
export type ExpiryKey = (typeof EXPIRY)[number]["key"] | "custom";

/** when the link stops: a preset from now, or a custom day (end of that day, Cairo) — null when not allowed */
export function expiryAt(key: ExpiryKey, custom: string, now = new Date()): Date | null {
  const preset = EXPIRY.find((e) => e.key === key);
  const at = preset
    ? new Date(now.getTime() + preset.hours * 3_600_000)
    : /^\d{4}-\d{2}-\d{2}$/.test(custom)
      ? new Date(`${custom}T23:59:00+02:00`)
      : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  const min = now.getTime() + 3_600_000;
  const max = now.getTime() + 90 * 86_400_000;
  return at.getTime() < min || at.getTime() > max ? null : at;
}

export const portalUrl = (origin: string, token: string) =>
  `${origin.replace(/\/$/, "")}/p/${token}`;

export function portalSnapshot(view: PartyView, company: PortalCompany): PortalSnapshot {
  return {
    ...view,
    company: {
      name: company.name,
      name_en: company.name_en || company.name,
      logo_path: company.logo_path ?? null,
    },
  } as PortalSnapshot;
}

// ------------------------------------------------------------ the public page's filters

export type RegFilter = {
  q: string;
  service: string;
  status: "" | "open" | "paid";
  from: string;
  to: string;
};
export const NO_FILTER: RegFilter = { q: "", service: "", status: "", from: "", to: "" };

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ً-ْ]/g, "")
    .trim();

/** a booking = its rows (a booking with several rooms is one entry in the cards and the filters) */
export type PortalBooking = {
  ref: string;
  rows: ViewRegRow[];
  total: number;
  paid: number;
  remaining: number;
};
export function portalBookings(rows: readonly ViewRegRow[]): PortalBooking[] {
  const out: PortalBooking[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (r.start || !last || last.ref !== r.ref)
      out.push({ ref: r.ref, rows: [r], total: 0, paid: 0, remaining: 0 });
    else last.rows.push(r);
    const b = out[out.length - 1]!;
    b.total += r.total;
    b.paid += r.paid;
    b.remaining += r.remaining;
  }
  return out.map((b) => ({
    ...b,
    total: r2(b.total),
    paid: r2(b.paid),
    remaining: r2(b.remaining),
  }));
}
const r2 = (n: number) => Math.round(n * 100) / 100;

export function filterBookings(list: readonly PortalBooking[], f: RegFilter): PortalBooking[] {
  const q = fold(f.q);
  return list.filter((b) => {
    const first = b.rows[0]!;
    if (q && !b.rows.some((r) => fold(`${r.ref} ${r.name} ${r.title} ${r.roomType}`).includes(q)))
      return false;
    if (f.service && first.service !== f.service) return false;
    if (f.status === "open" && !(b.remaining > 0.005)) return false;
    if (f.status === "paid" && b.remaining > 0.005) return false;
    if (f.from && first.checkIn && first.checkIn < f.from) return false;
    if (f.to && first.checkIn && first.checkIn > f.to) return false;
    return true;
  });
}

export const services = (rows: readonly ViewRegRow[]) =>
  Array.from(
    new Set(
      rows
        .filter((r) => r.start)
        .map((r) => r.service)
        .filter(Boolean),
    ),
  );

export function pageOf<T>(list: readonly T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { rows: list.slice((p - 1) * size, p * size), page: p, pages };
}

export const paymentsIn = (list: readonly ViewPayment[]) =>
  r2(list.filter((p) => !p.refund).reduce((s, p) => s + p.amount, 0));

// ------------------------------------------------------------ comments

export type CommentStatus = "new" | "review" | "replied" | "resolved" | "closed";
export const STATUS_WORD: Record<CommentStatus, { ar: string; en: string }> = {
  new: { ar: "جديدة", en: "New" },
  review: { ar: "قيد المراجعة", en: "In review" },
  replied: { ar: "تم الرد", en: "Replied" },
  resolved: { ar: "اتحلت", en: "Resolved" },
  closed: { ar: "مقفولة", en: "Closed" },
};
export type CommentScope = "statement" | "booking" | "payment";

/** a link's state for the staff list */
export function linkState(l: { revoked_at: string | null; expires_at: string }, now = Date.now()) {
  if (l.revoked_at) return "revoked" as const;
  return new Date(l.expires_at).getTime() <= now ? ("expired" as const) : ("active" as const);
}

/** storage path for a supplier's attachment (the policy checks the token in the second part) */
export function attachmentPath(token: string, name: string, stamp = Date.now()) {
  const ext = (name.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? "bin").toLowerCase();
  return `p/${token.toLowerCase()}/${stamp}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
}
export const ALLOWED_FILES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const MAX_FILE = 10 * 1024 * 1024;
