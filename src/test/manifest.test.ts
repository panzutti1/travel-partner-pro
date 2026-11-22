import { describe, expect, it } from "vitest";
import {
  byProvider,
  canCheckIn,
  canNoShow,
  detailText,
  agentList,
  emptyFilters,
  filterManifest,
  guestLines,
  statusOf,
  supplierLines,
  hotelLines,
  internalLines,
  kidsAges,
  kidsCount,
  kidsText,
  restWayText,
  cashOnArrival,
  type ManifestRow,
  type ManifestRoom,
} from "@/features/manifest/model";
import { manifestPages } from "@/features/manifest/ManifestSheet";

const base: ManifestRow = {
  reservation_id: "r1",
  ref: "R1",
  group_id: null,
  kind: "hotel",
  stage: "confirmed",
  service_kind: "hotel",
  external: false,
  provider_id: "h1",
  provider: "Tolip",
  provider_phone: "0100",
  supplier: null,
  city: "العلمين",
  title: "Tolip",
  start: "2026-11-05",
  end: "2026-11-08",
  nights: 3,
  meal_plan: "BB",
  details: {},
  persons: null,
  names: null,
  rooms: [
    {
      name: "دبل",
      qty: 2,
      guest_names: ["أحمد سمير", "منى علي"],
      guest_phones: ["0101", null],
      child_ages: [[7], []],
    },
  ],
  confirmation_no: "HC-1",
  notes: "",
  customer: "شركة النيل",
  customer_phone: "0122",
  customer_mode: "cash",
  currency: "EGP",
  due: 20000,
  paid: 10000,
  outstanding: 10000,
  at_hotel: 3000,
  at_hotel_recorded: false,
  on_arrival: 0,
  arrival_account: null,
  checked_in_at: null,
  no_show_at: null,
  no_show_note: "",
  created_by_name: "منى",
};
const bus: ManifestRow = {
  ...base,
  reservation_id: "r2",
  ref: "R2",
  kind: "service",
  service_kind: "transport",
  provider_id: "s1",
  provider: "Go Bus",
  start: "2026-11-06",
  end: "2026-11-06",
  rooms: [],
  names: ["MONA ALI", "AHMED ALI"],
  persons: 2,
  details: { from: "القاهرة", to: "الغردقة", go_place: "رمسيس", go_time: "07:00" },
  at_hotel: 0,
  stage: "hotel_confirmation",
};

describe("manifest", () => {
  it("one line per room with its receiver, phone and children; services list their names", () => {
    expect(guestLines(base)).toEqual([
      { room: "دبل", names: "أحمد سمير", phone: "0101", kids: "طفل 7 سنة", note: "" },
      { room: "دبل", names: "منى علي", phone: "", kids: "", note: "" },
    ]);
    expect(guestLines(bus)[0]!.names).toBe("MONA ALI، AHMED ALI");
    expect(detailText(bus)).toBe("القاهرة ← الغردقة · التجمع: رمسيس 07:00");
    expect(detailText(base)).toBe("3 ليالي · إفطار");
  });
  it("filters by date (arrival / staying / departure), hotel, type and any text", () => {
    const rows = [base, bus];
    const f = emptyFilters();
    const today = "2026-11-06";
    const refs = (x: ManifestRow[]) => x.map((r) => r.ref);
    expect(refs(filterManifest(rows, f, "2026-11-06", "2026-11-06", today))).toEqual(["R2"]);
    expect(
      refs(filterManifest(rows, { ...f, mode: "stay" }, "2026-11-06", "2026-11-06", today)),
    ).toEqual(["R1", "R2"]);
    expect(
      refs(filterManifest(rows, { ...f, mode: "departure" }, "2026-11-08", "2026-11-08", today)),
    ).toEqual(["R1"]);
    expect(
      refs(filterManifest(rows, { ...f, q: "منى علي" }, "2026-11-01", "2026-11-30", today)),
    ).toEqual(["R1"]);
    expect(
      refs(filterManifest(rows, { ...f, type: "transport" }, "2026-11-01", "2026-11-30", today)),
    ).toEqual(["R2"]);
    expect(
      refs(filterManifest(rows, { ...f, provider: "h1" }, "2026-11-01", "2026-11-30", today)),
    ).toEqual(["R1"]);
  });
  it("filters internal / external hotels and direct / intermediary customers (by company)", () => {
    const ext = { ...base, ref: "R3", external: true, customer_individual: true };
    const viaCo = { ...base, ref: "R4", customer: "شركة النيل", customer_individual: false };
    const viaCo2 = { ...base, ref: "R5", customer: "روز ترافيل", customer_individual: false };
    const direct = { ...base, ref: "R6", customer_individual: true };
    const rows = [ext, viaCo, viaCo2, direct];
    const t = "2026-11-06";
    const refs = (f: Partial<ReturnType<typeof emptyFilters>>) =>
      filterManifest(
        rows,
        { ...emptyFilters(), mode: "stay", ...f },
        "2026-11-01",
        "2026-11-30",
        t,
      ).map((r) => r.ref);
    expect(refs({ source: "external" })).toEqual(["R3"]);
    expect(refs({ source: "internal" })).toEqual(["R4", "R5", "R6"]);
    expect(refs({ channel: "direct" })).toEqual(["R3", "R6"]);
    expect(refs({ channel: "agent" })).toEqual(["R4", "R5"]);
    expect(refs({ channel: "agent", agent: "روز ترافيل" })).toEqual(["R5"]);
    expect(agentList(rows).map((a) => a.name)).toEqual(["روز ترافيل", "شركة النيل"]);
  });
  it("status and actions from the arrival day", () => {
    expect(statusOf(base, "2026-11-04")).toBe("coming");
    expect(statusOf(base, "2026-11-05")).toBe("today");
    expect(statusOf(base, "2026-11-06")).toBe("late");
    expect(statusOf({ ...base, no_show_at: "x" }, "2026-11-06")).toBe("no_show");
    expect(canCheckIn(base, "2026-11-04")).toBe(false);
    expect(canCheckIn(base, "2026-11-05")).toBe(true);
    expect(canNoShow(bus, "2026-11-06")).toBe(true);
    expect(canNoShow({ ...base, no_show_at: "x" }, "2026-11-06")).toBe(false);
  });
  it("the hotel's sheet: grouped by hotel, what is paid at the hotel, never our prices", () => {
    const g = byProvider([base, bus]);
    expect(g.map((x) => [x.provider, x.rooms])).toEqual([
      ["Go Bus", 2],
      ["Tolip", 2],
    ]);
    expect(g[1]!.atHotel).toEqual({ EGP: 3000 });
    const lines = supplierLines(base);
    expect(lines).toHaveLength(2);
    expect(lines[0]![10]).toBe("3000 EGP");
    expect(lines[1]![10]).toBe("");
    expect(lines.flat().join(" ")).not.toContain("20000");
  });
  it("the hotel sheet: one row per booking in the owner's order, no prices but what is paid there", () => {
    const one = {
      ...base,
      rooms: (base.rooms as ManifestRoom[]).map((rm) => ({
        ...rm,
        guest_names: (rm.guest_names ?? []).map(() => "أحمد سمير"),
      })),
    };
    const lines = hotelLines(one);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveLength(10);
    const [name, start, end, nights, rooms, types, , , pay] = lines[0]!;
    expect([start, end, nights]).toEqual([base.start, base.end, String(base.nights)]);
    expect(name).toBe("أحمد سمير");
    expect(Number(rooms)).toBeGreaterThan(0);
    expect(types).toMatch(/\d /);
    expect(pay).toBe("3,000 EGP");
    expect(lines.flat().join(" ")).not.toContain("20000");
  });
  it("rooms under different names: one row per room, the money on the first (owner 2026-11-18)", () => {
    const lines = hotelLines(base);
    const total = (base.rooms as ManifestRoom[]).reduce((a, rm) => a + rm.qty, 0);
    expect(lines).toHaveLength(total);
    expect(lines.map((l) => l[0]).slice(0, 2)).toEqual(["أحمد سمير", "منى علي"]);
    expect(lines.every((l) => l[4] === "1")).toBe(true);
    expect(lines[0]![8]).toBe("3,000 EGP");
    expect(lines.slice(1).every((l) => l[8] === "")).toBe(true);
    // an outside hotel with a filled rooming sheet reads the same way
    const ext = { ...base, kind: "service" as const, external: true };
    expect(hotelLines(ext)).toHaveLength(total);
    expect(hotelLines({ ...ext, external: false, rooms: "2 دبل" })).toHaveLength(1);
  });
  it("the same hotel booked contracted and outside is one hotel", () => {
    const ext = { ...base, kind: "service" as const, external: true, reservation_id: "x2" };
    const g = byProvider([ext, base]);
    expect(g).toHaveLength(1);
    expect(g[0]!.type).toBe("hotel");
  });
  it("the internal sheet: guest, customer kind, paid / unpaid and how the rest comes", () => {
    const r = {
      ...base,
      customer_individual: false,
      paid: 5000,
      outstanding: 15000,
      at_hotel: 3000,
      pay_way: "transfer",
    };
    const [line] = internalLines(r);
    expect(line).toHaveLength(14);
    expect(line![1]).toBe("شركة");
    expect(line![2]).toBe(base.customer);
    expect(line![10]).toBe("5,000 EGP");
    expect(line![11]).toBe("15,000 EGP");
    expect(line![12]).toBe("في الفندق 3,000 EGP + تحويل بنكي 12,000 EGP");
    expect(restWayText({ ...r, outstanding: 0 })).toBe("خالص");
    expect(restWayText({ ...r, at_hotel: 0, pay_way: "" })).toBe("لسه ماتحددش");
    expect(internalLines({ ...r, customer_individual: true })[0]![1]).toBe("فرد");
  });
  it("cash on arrival is capped by what is still due", () => {
    expect(cashOnArrival({ ...base, on_arrival: 500, outstanding: 300 })).toBe(300);
    expect(cashOnArrival({ ...base, on_arrival: 500, outstanding: 0 })).toBe(0);
  });
  it("children: count and ages for every kind of booking", () => {
    const hotel = {
      ...base,
      kids: null,
      rooms: [{ name: "دبل", qty: 2, child_ages: [[5, 8], [1]] }],
    } as ManifestRow;
    expect(kidsCount(hotel)).toBe(3);
    expect(kidsAges(hotel)).toBe("5، 8، رضيع");
    expect(kidsText(hotel)).toBe("3 أطفال (5، 8، رضيع)");
    const trip = {
      ...base,
      kind: "service",
      rooms: null,
      kids: { count: 3, ages: [7] },
    } as ManifestRow;
    expect(kidsAges(trip)).toBe("7 (+2 من غير سن)");
    expect(hotelLines(trip)[0]!.slice(6, 8)).toEqual(["3", "7 (+2 من غير سن)"]);
    expect(kidsText({ ...base, kids: { count: 0, ages: [] } })).toBe("");
  });
});

describe("manifest PDF pages (owner 2026-11-18)", () => {
  it("a 46-room rooming list goes on several pages, each run under its group head", () => {
    const names = Array.from({ length: 46 }, (_, i) => `ضيف ${i + 1}`);
    const big = {
      ...base,
      rooms: [
        { ...(base.rooms as ManifestRoom[])[0]!, qty: 46, guest_names: names, child_ages: [] },
      ],
    };
    const pages = manifestPages(byProvider([big]));
    expect(pages.length).toBe(2);
    const rows = pages.flat().filter((p) => p.kind === "row");
    expect(rows).toHaveLength(46);
    expect(pages[1]![0]).toMatchObject({ kind: "head", more: true });
    expect(pages.every((pg) => pg[0]!.kind === "head")).toBe(true);
  });
});

describe("manifest quick actions (owner 2026-11-21)", () => {
  it("check-in needs a note; a collection date can't be in the past", async () => {
    const { checkInProblem, canCancel } = await import("@/features/manifest/model");
    expect(checkInProblem({ outstanding: 0 }, "", "", "2026-11-21")).toBe("اكتب ملاحظة التسكين");
    expect(checkInProblem({ outstanding: 0 }, "سكن تمام", "", "2026-11-21")).toBeNull();
    expect(checkInProblem({ outstanding: 500 }, "سكن تمام", "2026-11-20", "2026-11-21")).toMatch(
      /النهارده/,
    );
    expect(checkInProblem({ outstanding: 500 }, "سكن تمام", "2026-11-22", "2026-11-21")).toBeNull();
    expect(canCancel({ stage: "confirmed" })).toBe(true);
    expect(canCancel({ stage: "checked_in" })).toBe(false);
  });
});
