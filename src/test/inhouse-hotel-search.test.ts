import { describe, expect, it } from "vitest";
import { searchHotels } from "@/features/inhouse/HotelPicker";

const hotels = [
  { id: "1", name: "إيكوتيل دهب باي فيو ريزورت", city: "دهب" },
  { id: "2", name: "بيلاجيو بيتش ريزورت", city: "الغردقة" },
  { id: "3", name: "تيوليب الجلالة", city: "العين السخنة" },
];

describe("hotel search on «الإقامة الحالية»", () => {
  it("empty = every hotel", () => expect(searchHotels(hotels, "  ")).toHaveLength(3));
  it("finds by part of the name, Arabic-tolerant", () => {
    expect(searchHotels(hotels, "ايكوتيل").map((h) => h.id)).toEqual(["1"]);
    expect(searchHotels(hotels, "الجلاله").map((h) => h.id)).toEqual(["3"]);
  });
  it("finds by city and words in any order", () => {
    expect(searchHotels(hotels, "الغردقة").map((h) => h.id)).toEqual(["2"]);
    expect(searchHotels(hotels, "ريزورت دهب").map((h) => h.id)).toEqual(["1"]);
  });
});
