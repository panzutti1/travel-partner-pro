import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ViewRegRow } from "@/features/statements/supplier-paper";
import {
  attachmentPath,
  expiryAt,
  filterBookings,
  linkState,
  NO_FILTER,
  pageOf,
  portalBookings,
  portalSnapshot,
  type PortalSnapshot,
} from "@/features/supplier-portal/model";

// Supplier portal (owner 2026-12-08): the link keeps the PDF's own view; the server refuses any key outside its
// whitelist, so every key the view can carry must be on it.
const row = (p: Partial<ViewRegRow>): ViewRegRow => ({
  n: 1,
  ref: "R26-1",
  start: true,
  name: "",
  title: "فندق",
  service: "فندق",
  checkIn: "2026-12-04",
  checkOut: "2026-12-07",
  roomType: "دبل",
  meal: "",
  rooms: 1,
  countWord: "غرفة",
  nights: 3,
  total: 100,
  paid: 100,
  remaining: 0,
  ...p,
});
const snap: PortalSnapshot = portalSnapshot(
  {
    v: 1,
    key: "k",
    number: "ST-1",
    party: { name: "x", code: "HTL-1" },
    kind: "فندق",
    place: "الغردقة",
    currency: "EGP",
    period: { from: "2026-12-01", to: "2026-12-07" },
    issued: "2026-12-07",
    standing: { insurance: 1, net: -2, owesUs: 0, weOwe: 2, coming: 0, comingRefs: ["R26-9"] },
    bookings: 1,
    register: [row({ under: "تم السداد لدى المورد" })],
    totals: { total: 100, paid: 100, remaining: 0 },
    payments: [{ date: "2026-12-01", ref: "PY-1", type: "دفعة", desc: "x", amount: 100, refund: false }],
    recon: { opening: 0, charged: 100, openingDue: 0, additions: 0, paid: 100, discounts: 0, wht: 0, closing: 0 },
  },
  { name: "c", name_en: "C", logo_path: null },
);

describe("supplier portal", () => {
  it("every key of the snapshot is on the server's whitelist (nothing else can leave)", () => {
    const sql = readFileSync("supabase/migrations/20261207225950_supplier_portal.sql", "utf8");
    const allowed = new Set([...sql.match(/allowed text\[\] := ARRAY\[([\s\S]*?)\];/)![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]));
    const keys = new Set<string>();
    const walk = (x: unknown) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object")
        for (const [k, y] of Object.entries(x)) {
          keys.add(k);
          walk(y);
        }
    };
    walk(snap);
    expect([...keys].filter((k) => !allowed.has(k))).toEqual([]);
    for (const k of ["sell", "profit", "customer", "cost_night", "notes"]) expect(allowed.has(k)).toBe(false);
  });

  it("expiry: presets from now, a custom day, never under an hour or over 90 days", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(expiryAt("24h", "", now)?.toISOString()).toBe("2026-12-09T10:00:00.000Z");
    expect(expiryAt("15d", "", now)?.toISOString()).toBe("2026-12-23T10:00:00.000Z");
    expect(expiryAt("custom", "2026-12-20", now)?.toISOString()).toBe("2026-12-20T21:59:00.000Z");
    expect(expiryAt("custom", "2027-06-01", now)).toBeNull();
    expect(expiryAt("custom", "2026-12-08", now)).not.toBeNull();
    expect(expiryAt("custom", "2026-12-07", now)).toBeNull();
    expect(expiryAt("custom", "bad", now)).toBeNull();
  });

  it("a booking with several rooms is one entry; filters and pages", () => {
    const rows = [
      row({ n: 1, ref: "R26-1", total: 50, paid: 50, remaining: 0 }),
      row({ n: 2, ref: "R26-1", start: false, total: 50, paid: 20, remaining: 30 }),
      row({ n: 3, ref: "R26-2", name: "محمد", service: "نقل", checkIn: "2026-12-10" }),
    ];
    const b = portalBookings(rows);
    expect(b.map((x) => [x.ref, x.rows.length, x.total, x.remaining])).toEqual([
      ["R26-1", 2, 100, 30],
      ["R26-2", 1, 100, 0],
    ]);
    expect(filterBookings(b, { ...NO_FILTER, status: "open" }).map((x) => x.ref)).toEqual(["R26-1"]);
    expect(filterBookings(b, { ...NO_FILTER, status: "paid" }).map((x) => x.ref)).toEqual(["R26-2"]);
    expect(filterBookings(b, { ...NO_FILTER, q: "محمد" }).map((x) => x.ref)).toEqual(["R26-2"]);
    expect(filterBookings(b, { ...NO_FILTER, service: "نقل" }).map((x) => x.ref)).toEqual(["R26-2"]);
    expect(filterBookings(b, { ...NO_FILTER, from: "2026-12-05" }).map((x) => x.ref)).toEqual(["R26-2"]);
    expect(pageOf([1, 2, 3, 4, 5], 9, 2)).toEqual({ rows: [5], page: 3, pages: 3 });
  });

  it("attachments go under the token's folder (the upload policy checks it)", () => {
    const p = attachmentPath("ABCDEF", "إيصال.PDF", 1);
    expect(p.startsWith("p/abcdef/1-")).toBe(true);
    expect(p.endsWith(".pdf")).toBe(true);
  });

  it("link state", () => {
    const now = Date.parse("2026-12-08T10:00:00Z");
    expect(linkState({ revoked_at: null, expires_at: "2026-12-09T00:00:00Z" }, now)).toBe("active");
    expect(linkState({ revoked_at: null, expires_at: "2026-12-08T09:00:00Z" }, now)).toBe("expired");
    expect(linkState({ revoked_at: "2026-12-08T08:00:00Z", expires_at: "2026-12-09T00:00:00Z" }, now)).toBe("revoked");
  });
});
