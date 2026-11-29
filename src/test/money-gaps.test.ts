import { describe, expect, it } from "vitest";
import { overdueUnconfirmed } from "@/features/receivables/model";
import { staleUnconfirmed } from "@/features/hotel-bookings/sheet";

describe("overdue bookings still waiting for confirmation (owner 2026-11-29)", () => {
  it("flags a receivable row waiting for confirmation after its start day", () => {
    expect(overdueUnconfirmed("pending_confirmation", "2026-11-24", "2026-11-29")).toBe(true);
    expect(overdueUnconfirmed("pending_confirmation", "2026-11-29", "2026-11-29")).toBe(false);
    expect(overdueUnconfirmed("confirmed", "2026-11-24", "2026-11-29")).toBe(false);
    expect(overdueUnconfirmed("pending_confirmation", null, "2026-11-29")).toBe(false);
  });
  it("counts the services of a booking past their day while awaiting / at the hotel", () => {
    const today = "2026-11-29";
    expect(
      staleUnconfirmed(
        [
          { stage: "hotel_confirmation", start_date: "2026-11-25" },
          { stage: "awaiting", start_date: "2026-11-20" },
          { stage: "confirmed", start_date: "2026-11-20" },
          { stage: "hotel_confirmation", start_date: "2026-12-01" },
        ],
        today,
      ),
    ).toBe(2);
    expect(staleUnconfirmed([], today)).toBe(0);
  });
});
