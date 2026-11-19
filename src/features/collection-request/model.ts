// «مطالبة تحصيل»: what a customer owes us (some bookings or the whole account) or what a supplier owes us back.
export type RequestLine = {
  reservation_id: string;
  ref: string;
  currency: string;
  title: string;
  start: string | null;
  end: string | null;
  total: number;
  paid: number;
  pending: number;
  remaining: number;
  due_date: string | null;
  cancelled: boolean;
};
export type RequestGroup = {
  currency: string;
  lines: RequestLine[];
  owed: number;
  pending: number;
  credit: number;
};
export type CollectionRequest = {
  side: "customer" | "supplier";
  today: string;
  party: { id: string; name: string; code: string; phone: string | null };
  groups: RequestGroup[];
};

const n = (v: unknown) => Number(v) || 0;
const s = (v: unknown) => (typeof v === "string" && v ? v : null);

export function readRequest(raw: unknown): CollectionRequest {
  const o = (raw ?? {}) as Record<string, unknown>;
  const p = (o["party"] ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    side: o["side"] === "supplier" ? "supplier" : "customer",
    today: String(o["today"] ?? ""),
    party: {
      id: String(p["id"] ?? ""),
      name: String(p["name"] ?? ""),
      code: String(p["code"] ?? ""),
      phone: s(p["phone"]),
    },
    groups: arr(o["groups"]).map((g) => ({
      currency: String(g["currency"] ?? "EGP"),
      owed: n(g["owed"]),
      pending: n(g["pending"]),
      credit: n(g["credit"]),
      lines: arr(g["lines"]).map((l) => ({
        reservation_id: String(l["reservation_id"] ?? ""),
        ref: String(l["ref"] ?? ""),
        currency: String(l["currency"] ?? "EGP"),
        title: String(l["title"] ?? ""),
        start: s(l["start"]),
        end: s(l["end"]),
        total: n(l["total"]),
        paid: n(l["paid"]),
        pending: n(l["pending"]),
        remaining: n(l["remaining"]),
        due_date: s(l["due_date"]),
        cancelled: l["cancelled"] === true,
      })),
    })),
  };
}

/** What is asked for in a currency: what is left on the bookings less the balance he has with us. */
export const groupDue = (g: RequestGroup) =>
  Math.max(0, Math.round((g.owed - g.credit) * 100) / 100);

export const totalDue = (r: CollectionRequest) => r.groups.filter((g) => groupDue(g) > 0);

/** «MT-CRP0008-261119» */
export function requestNumber(r: CollectionRequest) {
  return `MT-${r.party.code.replace(/[^A-Za-z0-9]/g, "")}-${r.today.replace(/-/g, "").slice(2)}`;
}

/** The pay-by date: the earliest due date still to come, else today when something is already late. */
export function payBy(r: CollectionRequest): { date: string | null; late: boolean } {
  const dates = r.groups.flatMap((g) => g.lines.map((l) => l.due_date)).filter(Boolean) as string[];
  if (!dates.length) return { date: null, late: false };
  const late = dates.some((d) => d < r.today);
  const coming = dates.filter((d) => d >= r.today).sort();
  return { date: late ? r.today : (coming[0] ?? null), late };
}
