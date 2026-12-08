import { describe, expect, it } from "vitest";
import { allExcelRows } from "@/features/party-net/all-excel";
import type { AllBooking } from "@/features/party-net/all";

const row = (o: Partial<AllBooking>): AllBooking => ({
  side: "customer",
  reservation_id: "r1",
  ref: "R26-00001",
  kind: "hotel",
  title: "فندق",
  who: "أحمد",
  start: "2026-12-10",
  end: "2026-12-12",
  stage: "confirmed",
  cancelled: false,
  currency: "EGP",
  amount: 1000,
  paid: 400,
  left: 600,
  ...o,
});

describe("«الكل» bookings Excel (owner 2026-12-08)", () => {
  it("tags each side and sorts by start", () => {
    const rows = allExcelRows([
      row({}),
      row({ side: "supplier", ref: "R26-00002", start: "2026-12-01", cancelled: true }),
    ]);
    expect(rows.map((r) => [r.ref, r.side, r.status])).toEqual([
      ["R26-00002", "خدنا منه", "ملغى"],
      ["R26-00001", "خد مننا", expect.any(String)],
    ]);
    expect(rows[1]!.kind).toBe("فنادق");
  });
});
