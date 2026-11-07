import { describe, expect, it } from "vitest";
import {
  AMENITY_GROUPS,
  AMENITY_LABEL,
  completeness,
  groupAmenities,
  mapOpenUrl,
  movePhoto,
  parseLocation,
  readProfile,
} from "@/features/hotels/profile";
import { AMENITY_ICON } from "@/features/hotels/HotelDetails";

describe("hotel display page — location from what contracting pastes", () => {
  it("reads the common Google Maps link shapes and plain coordinates", () => {
    expect(
      parseLocation(
        "https://www.google.com/maps/place/Steigenberger/@27.2234567,33.8432109,17z/data=!3m1",
      ),
    ).toEqual({ lat: 27.223457, lng: 33.843211 });
    expect(
      parseLocation("https://www.google.com/maps/place/X/data=!4m6!3d27.2579!4d33.8116!16s"),
    ).toEqual({ lat: 27.2579, lng: 33.8116 });
    expect(parseLocation("https://maps.google.com/?q=27.25,33.81")).toEqual({
      lat: 27.25,
      lng: 33.81,
    });
    expect(parseLocation("27.2579, 33.8116")).toEqual({ lat: 27.2579, lng: 33.8116 });
    expect(parseLocation("27.2579 33.8116")).toEqual({ lat: 27.2579, lng: 33.8116 });
  });
  it("short links and nonsense give no coordinates", () => {
    expect(parseLocation("https://maps.app.goo.gl/AbCd123")).toBeNull();
    expect(parseLocation("الغردقة")).toBeNull();
    expect(parseLocation("99, 200")).toBeNull();
    expect(parseLocation("")).toBeNull();
  });
  it("opens the map by coordinates, else by the saved link", () => {
    expect(mapOpenUrl({ latitude: 27.2, longitude: 33.8, map_url: "" })).toMatch(/query=27.2,33.8/);
    expect(
      mapOpenUrl({ latitude: null, longitude: null, map_url: "https://maps.app.goo.gl/x" }),
    ).toBe("https://maps.app.goo.gl/x");
    expect(mapOpenUrl({ latitude: null, longitude: null, map_url: "" })).toBeNull();
  });
});

describe("hotel display page — amenities, photos, completeness", () => {
  it("every amenity has a label and an icon; keys are unique and server-safe", () => {
    const keys = AMENITY_GROUPS.flatMap((g) => g.items.map((i) => i.key));
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) {
      expect(k).toMatch(/^[a-z0-9_]{2,30}$/);
      expect(AMENITY_LABEL[k]).toBeTruthy();
      expect(AMENITY_ICON[k]).toBeTruthy();
    }
  });
  it("groups the hotel's amenities in the list order and drops unknown keys", () => {
    const g = groupAmenities(["pool", "wifi", "old_key", "beach"]);
    expect(g.map((x) => x.key)).toEqual(["popular", "water"]);
    expect(g[1]!.items.map((i) => i.key)).toEqual(["beach", "pool"]);
  });
  it("moves a photo up / down", () => {
    expect(movePhoto(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(movePhoto(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(movePhoto(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
  });
  it("counts what's missing for a good page", () => {
    const p = readProfile({ name: "X", photos: [], amenities: [] });
    expect(completeness(p)).toMatchObject({ done: 0, total: 5 });
    const full = readProfile({
      name: "X",
      description: "فندق على البحر مباشرة فيه حمامات سباحة وأكوا بارك ونادي أطفال",
      amenities: ["wifi", "pool", "beach"],
      latitude: "27.2",
      longitude: "33.8",
      check_in_time: "14:00",
      photos: Array.from({ length: 5 }, (_, i) => ({ id: String(i), path: "h/x.jpg" })),
    });
    expect(full.latitude).toBe(27.2);
    expect(completeness(full).done).toBe(5);
  });
});
