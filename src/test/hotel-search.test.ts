import { describe, expect, it } from "vitest";
import {
  NO_FILTERS,
  activeFilters,
  channelsById,
  cityCounts,
  filterHotels,
  fold,
  type SearchHotel,
} from "@/features/new-booking/hotel-search";

const h = (p: Partial<SearchHotel> & { id: string; name: string }): SearchHotel => ({
  stars: 4,
  destination: "الغردقة",
  governorate: "البحر الأحمر",
  from_price: 1000,
  meals: ["AI"],
  ...p,
});

const list = [
  h({ id: "1", name: "صن رايز الورا", stars: 5, from_price: 7200 }),
  h({
    id: "2",
    name: "مارينا",
    destination: "شرم الشيخ",
    stars: 3,
    from_price: 3500,
    meals: ["BB"],
  }),
  h({
    id: "3",
    name: "فندق تجربة عن طريق وسيط - شرم",
    destination: "شرم الشيخ",
    stars: 5,
    from_price: 6700,
  }),
  h({ id: "4", name: "الفنار", from_price: null, meals: [] }),
];
const channels = channelsById({
  hotels: [
    {
      id: "3",
      name: "",
      city: "",
      address: "",
      contracted: true,
      channel: "intermediary",
      agent: { id: "a", name: "شركة النيل للفنادق", contact: "أحمد", phone: "0100" },
    },
    { id: "1", name: "", city: "", address: "", contracted: true, channel: "direct", agent: null },
  ],
  companies: [],
});

describe("hotel search in new booking", () => {
  it("folds the Arabic spellings people mix up", () => {
    expect(fold("الإسكندريّة")).toBe(fold("الاسكندريه"));
    expect(fold("مرسى  علم")).toBe("مرسي علم");
  });

  it("matches every typed word, in any order, also by the intermediary company", () => {
    expect(filterHotels(list, { ...NO_FILTERS, q: "الورا صن" }, channels).map((x) => x.id)).toEqual(
      ["1"],
    );
    expect(filterHotels(list, { ...NO_FILTERS, q: "النيل" }, channels).map((x) => x.id)).toEqual([
      "3",
    ]);
    expect(filterHotels(list, { ...NO_FILTERS, q: "شرم" }, channels).map((x) => x.id)).toEqual([
      "2",
      "3",
    ]);
  });

  it("filters by city, stars, channel and meal", () => {
    const ids = (f: Partial<typeof NO_FILTERS>) =>
      filterHotels(list, { ...NO_FILTERS, ...f }, channels).map((x) => x.id);
    expect(ids({ city: "شرم الشيخ", stars: 5 })).toEqual(["3"]);
    expect(ids({ channel: "intermediary" })).toEqual(["3"]);
    // a hotel the sources don't know about counts as direct
    expect(ids({ channel: "direct" })).toEqual(["2", "1", "4"]);
    expect(ids({ meal: "BB" })).toEqual(["2"]);
  });

  it("sorts cheapest first by default, unpriced last; and by price, stars, name", () => {
    const ids = (sort: typeof NO_FILTERS.sort) =>
      filterHotels(list, { ...NO_FILTERS, sort }, channels).map((x) => x.id);
    expect(ids("cheap")).toEqual(["2", "3", "1", "4"]);
    expect(ids("dear")).toEqual(["1", "3", "2", "4"]);
    expect(ids("stars")).toEqual(["3", "1", "4", "2"]);
  });

  it("counts cities and active filters", () => {
    expect(cityCounts(list)).toEqual([
      ["الغردقة", 2],
      ["شرم الشيخ", 2],
    ]);
    expect(activeFilters(NO_FILTERS)).toBe(0);
    expect(activeFilters({ ...NO_FILTERS, q: "x", stars: 4, channel: "direct" })).toBe(2);
  });
});
