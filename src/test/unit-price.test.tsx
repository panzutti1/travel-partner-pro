// «سعر بيعك في الليلة»: the field is per night, the stay total is labelled as a total (not as a nightly price),
// and the minimum warning speaks per night too.
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { UnitPrice } from "@/features/new-booking/UnitPrice";

const base = { onChange: () => undefined, name: "دبل", n: 2, avg: 6900, currency: "EGP" };

describe("UnitPrice", () => {
  it("labels the stay figure as a total for N nights", () => {
    render(<UnitPrice {...base} value="7000" min={13200} />);
    expect(screen.getByText(/إجمالي 14,000.00.*لـ 2 ليالٍ للغرفة/)).toBeInTheDocument();
    expect(screen.queryByText(/سعر الليلة · /)).toBeNull();
  });

  it("warns per night when the price is under the minimum", () => {
    render(<UnitPrice {...base} value="6000" min={13200} />);
    expect(screen.getByText(/أقل من الحد الأدنى \(6,600.00.* في الليلة\)/)).toBeInTheDocument();
  });

  it("one night reads «لـ 1 ليلة»", () => {
    render(<UnitPrice {...base} n={1} value="7000" min={6600} />);
    expect(screen.getByText(/لـ 1 ليلة للغرفة/)).toBeInTheDocument();
  });
});
