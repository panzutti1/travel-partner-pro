import { describe, expect, it } from "vitest";
import {
  HOTEL_STATUS,
  hotelStatusLabel,
  visibleHotelStatuses,
} from "@/features/hotels/HotelStatusActions";

describe("hotel hide / delete", () => {
  it("labels the three states in plain words", () => {
    expect(HOTEL_STATUS).toEqual({ active: "ظاهر", inactive: "مخفي", archived: "محذوف" });
    expect(hotelStatusLabel("archived")).toBe("محذوف");
    expect(hotelStatusLabel("weird")).toBe("weird");
  });
  it("lists deleted hotels only for the general manager", () => {
    expect(visibleHotelStatuses(false)).toEqual(["active", "inactive"]);
    expect(visibleHotelStatuses(true)).toContain("archived");
  });
});
