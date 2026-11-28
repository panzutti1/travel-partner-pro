import { describe, expect, it } from "vitest";
import { bookingCount, bookingNo, partNo } from "@/features/bookings/number";

describe("booking number", () => {
  it("reads the booking number and the part of a service", () => {
    expect(bookingNo("R26-00771-2")).toBe("R26-00771");
    expect(partNo("R26-00771-2")).toBe(2);
    expect(bookingNo("R26-00774")).toBe("R26-00774");
    expect(partNo("R26-00774")).toBeNull();
    expect(bookingNo(" R26-00771-12 ")).toBe("R26-00771");
  });
  it("counts the services of one booking once", () => {
    expect(bookingCount(["R26-00771-1", "R26-00771-2", "R26-00771-3", "R26-00774"])).toBe(2);
    expect(bookingCount([])).toBe(0);
  });
});
