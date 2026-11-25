// «حجز جديد» draft: what the employee has typed so far is kept in this browser, so a reload,
// a closed tab or a dropped connection never loses a booking half done. One draft per user;
// cleared when the booking is made, on «ابدأ من جديد» and on sign-out. Gone 20 minutes after the last
// change (owner 2026-11-25: «لو حصل فيها تعديل تفضل، وبعد كده تتشال لوحدها» — 20 minutes, not 3 hours).
import type { CustomerState, Line, Pax } from "./model";
import type { PayState } from "./payment";

export type BookingDraft = {
  v: 2;
  savedAt: number;
  phone: string;
  customer: CustomerState | null;
  mode: "phone" | "name" | "new";
  /** «شركة / هيئة» or «فرد», picked before searching (missing in older drafts) */
  ckind?: "company" | "authority" | "individual" | null;
  newName: string;
  pax: Pax[];
  lines: Line[];
  notes: string;
  pay: PayState;
  payNow: boolean;
  /** the idempotency key, so a booking sent just before a reload is never made twice */
  key: string;
};

const PREFIX = "vx.nb.draft.";
export const DRAFT_TTL = 20 * 60 * 1000;
export const draftKey = (userId: string) => `${PREFIX}${userId}`;

/** Worth keeping: something was typed or picked. */
export function hasContent(d: Omit<BookingDraft, "v" | "savedAt" | "key">) {
  return Boolean(
    d.phone.trim() ||
    d.newName.trim() ||
    d.customer ||
    d.notes.trim() ||
    d.lines.length ||
    d.pax.some((p) => p.name.trim() || p.phone.trim() || p.age.trim()),
  );
}

/** Parses a stored draft; anything broken, old or from another version is ignored. */
export function parseDraft(raw: string | null, now = Date.now()): BookingDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<BookingDraft>;
    if (d?.v !== 2 || typeof d.savedAt !== "number" || now - d.savedAt > DRAFT_TTL) return null;
    if (!Array.isArray(d.pax) || !d.pax.length || !Array.isArray(d.lines)) return null;
    if (typeof d.key !== "string" || !d.pay || typeof d.phone !== "string") return null;
    return d as BookingDraft;
  } catch {
    return null;
  }
}

/** Highest passenger / line key in a draft (new keys must start above it). */
export function maxKey(d: Pick<BookingDraft, "pax" | "lines">) {
  return Math.max(0, ...d.pax.map((p) => p.key), ...d.lines.map((l) => l.key));
}

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadDraft(userId: string) {
  try {
    const s = store();
    const d = parseDraft(s?.getItem(draftKey(userId)) ?? null);
    if (!d) s?.removeItem(draftKey(userId));
    return d;
  } catch {
    return null;
  }
}

export function saveDraft(userId: string, d: BookingDraft) {
  try {
    store()?.setItem(draftKey(userId), JSON.stringify(d));
  } catch {
    /* storage full or blocked: the page still works, only without the safety copy */
  }
}

export function clearDraft(userId: string) {
  try {
    store()?.removeItem(draftKey(userId));
  } catch {
    /* ignore */
  }
}

/** On sign-out: no booking draft stays behind in this browser. */
export function clearAllDrafts() {
  try {
    const s = store();
    if (!s) return;
    for (let i = s.length - 1; i >= 0; i--) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX)) s.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}
