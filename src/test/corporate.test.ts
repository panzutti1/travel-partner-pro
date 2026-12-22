import { describe, expect, it } from "vitest";
import {
  bookingMessage,
  bookingProblem,
  duplicatePeriod,
  emptyPeriod,
  importRows,
  overlaps,
  periodProblem,
  periodState,
  periodsForStay,
  readDate,
  sheetDiff,
  sheetProblems,
  uncoveredNights,
  whatsappUrl,
  type BookingForm,
  type Period,
} from "@/features/corporate/model";

const P = (from: string, to: string, extra: Partial<Period> = {}): Period => ({
  ...emptyPeriod(from, to),
  dbl: 9800,
  ...extra,
});

describe("corporate periods", () => {
  it("validates one period like the server", () => {
    expect(periodProblem(P("2026-12-03", "2026-12-20"))).toBeNull();
    expect(periodProblem(P("2026-12-20", "2026-12-03"))).toMatch("قبل");
    expect(periodProblem(P("2026-12-03", "2026-12-20", { dbl: null }))).toMatch("سعر");
    expect(periodProblem(P("2026-12-03", "2026-12-20", { sgl: 0 }))).toMatch("صفر");
  });

  it("finds overlaps only on the same room + meal plan", () => {
    const rows = [
      P("2026-12-03", "2026-12-20", { meal: "Soft AI" }),
      P("2026-12-20", "2026-12-31", { meal: "soft ai " }),
      P("2026-12-10", "2026-12-15", { meal: "Soft AI", room: "Sea View" }),
    ];
    expect(overlaps(rows)).toEqual([[0, 1]]);
    expect(sheetProblems(rows).get(1)).toMatch("السطر 1");
  });

  it("marks expired / current / upcoming", () => {
    expect(periodState(P("2026-12-01", "2026-12-19"), "2026-12-20")).toBe("expired");
    expect(periodState(P("2026-12-01", "2026-12-20"), "2026-12-20")).toBe("current");
    expect(periodState(P("2026-12-21", "2026-12-30"), "2026-12-20")).toBe("upcoming");
  });

  it("sends only changed rows and archived ids", () => {
    const saved = [
      { ...P("2026-12-03", "2026-12-20"), id: "a" },
      { ...P("2026-12-21", "2026-12-31"), id: "b" },
    ];
    const draft = [{ ...saved[0]!, dbl: 9900 }, P("2027-01-01", "2027-01-15")];
    const d = sheetDiff(saved, draft);
    expect(d.rows.map((r) => r.id ?? "new")).toEqual(["a", "new"]);
    expect(d.archive).toEqual(["b"]);
    expect(sheetDiff(saved, saved).dirty).toBe(false);
  });

  it("duplicates after the original, same length, without its id", () => {
    const c = duplicatePeriod({ ...P("2026-12-03", "2026-12-20"), id: "x" });
    expect(c).toMatchObject({ from: "2026-12-21", to: "2027-01-07", dbl: 9800 });
    expect(c.id).toBeUndefined();
  });
});

describe("price by travel dates", () => {
  const rows = [
    P("2026-12-01", "2026-12-19"),
    P("2026-12-20", "2026-12-31", { dbl: 11500 }),
    P("2027-01-01", "2027-01-15", { dbl: 7000 }),
  ];
  it("never returns an expired period", () => {
    expect(periodsForStay(rows, "2026-12-20").map((r) => r.dbl)).toEqual([11500]);
    expect(periodsForStay(rows, "2026-12-20", "2026-12-10", "2026-12-12")).toEqual([]);
  });
  it("a stay over two periods returns both; departure night is not counted", () => {
    expect(
      periodsForStay(rows, "2026-12-20", "2026-12-30", "2027-01-02").map((r) => r.dbl),
    ).toEqual([11500, 7000]);
    expect(
      periodsForStay(rows, "2026-12-20", "2026-12-29", "2027-01-01").map((r) => r.dbl),
    ).toEqual([11500]);
  });
  it("with no current period shows the next one", () => {
    expect(periodsForStay(rows.slice(2), "2026-12-20").map((r) => r.dbl)).toEqual([7000]);
  });
  it("counts nights no period covers", () => {
    expect(uncoveredNights(rows, "2026-12-20", "2027-01-14", "2027-01-18")).toBe(2);
  });
});

describe("Excel import", () => {
  it("reads the reference sheet's shapes", () => {
    expect(readDate("03 Dec", 2026)).toBe("2026-12-03");
    expect(readDate("3/12/2026")).toBe("2026-12-03");
    expect(readDate("٠٣-١٢-٢٠٢٦")).toBe("2026-12-03");
    expect(readDate("2026-12-03")).toBe("2026-12-03");
    expect(readDate("46359")).toBe("2026-12-03");
    expect(readDate("31/02/2026")).toBeNull();
  });
  it("guesses columns, rolls Dec → Jan into next year, skips bad rows", () => {
    const t = [
      ["Rate sheet"],
      ["From", "To", "SGL", "DBL", "TPL", "Meal Plan", "Total"],
      ["03 Dec", "20 Dec", "7,350", "9800", "14700", "Soft AI", "x"],
      ["27 Dec", "04 Jan", "8625", "11500", "17250", "Soft AI", ""],
      ["", "", "", "", "", "", ""],
      ["bad", "20 Dec", "1", "", "", "", ""],
    ];
    const r = importRows(t, "2026-12-01");
    expect(r.head).toBe(1);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({
      from: "2026-12-03",
      to: "2026-12-20",
      sgl: 7350,
      meal: "Soft AI",
    });
    expect(r.rows[1]).toMatchObject({ from: "2026-12-27", to: "2027-01-04" });
    expect(r.skipped).toEqual([{ line: 6, reason: "تاريخ مش مفهوم" }]);
  });
});

describe("WhatsApp request", () => {
  const f: BookingForm = {
    agency: "شركة الأفق للسياحة",
    contact: "أحمد محمد",
    mobile: "+20 100 123 4567",
    hotel: "Rehana Royal Resort",
    destination: "شرم الشيخ",
    arrival: "2026-12-02",
    departure: "2026-12-06",
    rooms: 1,
    adults: 2,
    children: 0,
    roomType: "DBL",
    meal: "Soft All Inclusive",
    price: "9,800 EGP",
    notes: "",
  };
  it("checks the form", () => {
    expect(bookingProblem(f)).toBeNull();
    expect(bookingProblem({ ...f, departure: "2026-12-02" })).toMatch("بعد");
  });
  it("builds a prefilled click-to-chat link, nothing sent by us", () => {
    const msg = bookingMessage(f);
    expect(msg).toContain("اسم الشركة: شركة الأفق للسياحة");
    expect(msg).toContain("عدد الليالي: 4");
    expect(msg).not.toContain("ملاحظات:");
    const url = whatsappUrl("+20 100 123 4567", msg);
    expect(url.startsWith("https://wa.me/201001234567?text=")).toBe(true);
    expect(decodeURIComponent(url.split("text=")[1]!)).toBe(msg);
  });
});

describe("link previews (corporate/prerender.mjs)", () => {
  it("puts the hotel's name, prices and photo in the og tags of its own page", async () => {
    // @ts-expect-error plain .mjs build script
    const { hotelMeta, withMeta } = await import("../../corporate/prerender.mjs");
    const m = hotelMeta(
      {
        slug: "h-0108",
        name: "ريحانه رويال",
        destination: "شرم الشيخ",
        stars: 5,
        meal_plan: "Soft All Inclusive",
        hero: "a b/x.jpg",
        card: "",
        periods: [{ currency: "EGP", dbl: 9800, sgl: 7350, tpl: null }],
      },
      "https://x.test/corporate",
      "https://s.test/hotel-photos",
    );
    expect(m.image).toBe("https://s.test/hotel-photos/a%20b/x.jpg");
    expect(m.desc).toContain("DBL 9,800 · SGL 7,350 ج.م");
    const shell =
      '<title>t</title><meta property="og:title" content="old" /><meta property="og:image" content="d" />' +
      '<meta property="og:image:width" content="1200" />' +
      '<meta\n      property="og:description"\n      content="general text"\n    />';
    const html = withMeta(shell, { ...m, title: 'A "&" <b>' });
    expect(html).toContain("<title>A &quot;&amp;&quot; &lt;b&gt;</title>");
    expect(html).toContain('og:image" content="https://s.test/hotel-photos/a%20b/x.jpg"');
    expect(html).not.toContain("og:image:width");
    expect(html).not.toContain("general text"); // a tag formatted over several lines is replaced too
  });
});
