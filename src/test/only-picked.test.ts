import { describe, expect, it } from "vitest";
import { onlyPicked } from "@/features/new-booking/model";

const list = [
  { party_id: "blue", name: "Blue Bus" },
  { party_id: "go", name: "Go Bus" },
  { party_id: "jet", name: "Super Jet" },
];

describe("company cards in «إنشاء حجز»", () => {
  it("shows only the picked company", () => {
    expect(onlyPicked(list, "go").map((c) => c.name)).toEqual(["Go Bus"]);
  });
  it("shows them all again once the pick is removed", () => {
    expect(onlyPicked(list, "")).toHaveLength(3);
  });
  it("shows them all when the picked one isn't in the list (another route)", () => {
    expect(onlyPicked(list, "east")).toHaveLength(3);
  });
});
