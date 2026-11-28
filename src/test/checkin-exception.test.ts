import { describe, expect, it } from "vitest";
import { tabCount, type GmInbox } from "@/features/gm/api";

describe("check-in exception requests on the GM desk", () => {
  it("count in «الحجوزات»", () => {
    const d = { checkin_ex: [{ id: "a" }, { id: "b" }] } as unknown as GmInbox;
    expect(tabCount(d, "bookings")).toBe(2);
    expect(tabCount(d, "")).toBe(2);
  });
});
