import { describe, expect, it } from "vitest";
import { emptyWeb, webForm, webPayload } from "@/features/new-booking/program";
import { programForm, programPayload } from "@/features/new-booking/ProgramEditor";

describe("program web data (B2B website)", () => {
  it("drops empty parts and sorts departures", () => {
    expect(webPayload(emptyWeb())).toBeUndefined();
    const w = webPayload({
      ...emptyWeb(),
      description: " وصف ",
      excludes: "هدي\n\nمصاريف شخصية",
      departures: [
        { date: "2027-02-01", seats: "20", full: false },
        { date: "2027-01-03", seats: "", full: true },
        { date: "bad", seats: "5", full: false },
      ],
      itinerary: [
        { day: "1", title: "السفر", text: "" },
        { day: "2", title: "", text: "" },
      ],
    });
    expect(w).toEqual({
      description: "وصف",
      excludes: ["هدي", "مصاريف شخصية"],
      departures: [
        { date: "2027-01-03", seats: null, full: true },
        { date: "2027-02-01", seats: 20, full: false },
      ],
      itinerary: [{ day: "1", title: "السفر", text: "" }],
    });
    expect(webForm(w).departures[0]).toEqual({ date: "2027-01-03", seats: "", full: true });
  });

  it("keeps hotel extras and web data through the program form", () => {
    const f = programForm(null, null);
    f.days = "15";
    f.options[0]!.price.quad = "45600";
    f.options[0]!.cost.quad = "40000";
    f.options[0]!.stays[0]!.hotel = "منازل العين";
    f.options[0]!.stays[0]!.extra = { stars: 3, distance: "600 م", photo: "a/p.jpg" };
    f.web = { ...emptyWeb(), visa: "عمرة + باركود" };
    const { program } = programPayload(f);
    expect(program.options[0]!.stays[0]).toMatchObject({
      hotel: "منازل العين",
      stars: 3,
      distance: "600 م",
      photo: "a/p.jpg",
    });
    expect(program.web).toEqual({ visa: "عمرة + باركود" });
    const back = programForm(program, null);
    expect(back.web?.visa).toBe("عمرة + باركود");
    expect(back.options[0]!.stays[0]!.extra).toMatchObject({ stars: 3, distance: "600 م" });
  });
});

describe("offer web data (transport / visa / day trips …)", () => {
  it("keeps the offer-only fields and round-trips them", () => {
    const w = webPayload({
      ...emptyWeb(),
      vehicle: " باص 50 راكب ",
      duration: "",
      bring: "باسبور",
      includes: "مياه\n\nواي فاي",
    });
    expect(w).toEqual({ vehicle: "باص 50 راكب", bring: "باسبور", includes: ["مياه", "واي فاي"] });
    expect(webPayload(webForm(w))).toEqual(w);
  });
});

describe("day-trip page fields (2026-11-19)", () => {
  it("keeps valid links, age, features and questions; drops bad ones", () => {
    const w = webPayload({
      ...emptyWeb(),
      tour_type: " بحر، غطس ",
      location: "الجفتون",
      map_url: "http://not-https",
      video_url: "https://youtu.be/abc123",
      badge: "خصم 10%",
      min_age: "8",
      features: "سنوركل\n\nغدا",
      faq: [
        { q: "فيه أكل؟", a: "غدا" },
        { q: " ", a: "x" },
      ],
    });
    expect(w).toEqual({
      tour_type: "بحر، غطس",
      location: "الجفتون",
      video_url: "https://youtu.be/abc123",
      badge: "خصم 10%",
      min_age: 8,
      features: ["سنوركل", "غدا"],
      faq: [{ q: "فيه أكل؟", a: "غدا" }],
    });
    expect(webForm(w).min_age).toBe("8");
    expect(webForm(w).features).toBe("سنوركل\nغدا");
  });
});
