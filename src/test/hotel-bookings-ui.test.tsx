import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const hotel = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Palm Resort",
  stars: 5,
  destination: "الغردقة",
  governorate: "البحر الأحمر",
  governorate_id: "g1",
  destination_id: "d1",
  address: "الكورنيش",
  phone: "0653000000",
  cover_path: "",
  from_price: 1000,
  from_currency: "EGP",
  offers: [{ meal_plan: "", currency: "EGP" }],
  room_types: [
    { id: "r-dbl", code: "DBL", name: "دبل", occupancy: 2 },
    { id: "r-tbl", code: "TBL", name: "تربل", occupancy: 3 },
  ],
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) } },
}));
vi.mock("@/features/master-data/api", () => ({
  governoratesQuery: { queryKey: ["gov"], queryFn: async () => [] },
  destinationsQuery: { queryKey: ["dest"], queryFn: async () => [] },
  roomTypesQuery: { queryKey: ["rt"], queryFn: async () => [] },
}));
vi.mock("@/features/operations/components", () => ({
  CustomerPicker: () => <div>customer-picker</div>,
}));
vi.mock("@/features/hotel-bookings/api", async (orig) => {
  const real = await orig<typeof import("@/features/hotel-bookings/api")>();
  return {
    ...real,
    catalogQuery: { queryKey: ["hb", "catalog"], queryFn: async () => [hotel] },
    quoteHotel: async () => ({
      nights: 2,
      sell: {
        DBL: { total: 2000, avg: 1000, min_total: 1800, complete: true, nights: [] },
        TBL: { total: 3000, avg: 1500, min_total: 2600, complete: true, nights: [] },
        _child: { total: null, complete: false },
        _seasons: [],
        _scopes: [],
        _uncovered: 0,
      },
      cost: null,
      cost_found: false,
      cost_complete: {},
      availability: {},
      issues: [],
    }),
  };
});

import { HotelCatalog } from "@/features/hotel-bookings/HotelCatalog";

describe("hotel booking cards", () => {
  it("shows prices for a hotel priced without a meal plan and books rooms with a live total", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <HotelCatalog onBooked={() => undefined} />
      </QueryClientProvider>,
    );
    const card = await screen.findByText("Palm Resort");
    expect(screen.getByText("يبدأ من")).toBeTruthy();
    fireEvent.click(card);
    await screen.findByText("الغرف والأسعار");
    // every meal plan is listed; only the priced one can be picked
    const meal = screen.getByLabelText("الوجبات") as HTMLSelectElement;
    expect(meal.disabled).toBe(false);
    expect(meal.options.length).toBeGreaterThan(1);
    expect([...meal.options].filter((o) => !o.disabled).map((o) => o.value)).toEqual([""]);
    const plus = await screen.findAllByLabelText("أكثر");
    fireEvent.click(plus[0]!);
    fireEvent.click(plus[0]!);
    fireEvent.click(plus[1]!);
    // 2 × 2000 + 1 × 3000
    expect((await screen.findAllByText(/7,000/)).length).toBeGreaterThan(0);
    expect(screen.getByText("3 غرفة · 2 ليالٍ")).toBeTruthy();
    expect(screen.getAllByPlaceholderText(/مستلم دبل/).length).toBe(2);
    // agreed price: minimum 2×1800 + 2600 = 6200
    expect(screen.getByText("الحد الأدنى للبيع")).toBeTruthy();
    expect(screen.getAllByText(/6,200/).length).toBeGreaterThan(0);
    const price = screen.getByLabelText(/السعر المتفق عليه/) as HTMLInputElement;
    const book = screen.getByRole("button", { name: "احجز — انتظار التأكيد" }) as HTMLButtonElement;
    fireEvent.change(price, { target: { value: "6000" } });
    expect(await screen.findByText(/لا يمكن الحجز/)).toBeTruthy();
    expect(book.disabled).toBe(true);
    fireEvent.change(price, { target: { value: "6500" } });
    expect(await screen.findByText(/خصم/)).toBeTruthy();
    expect(book.disabled).toBe(false);
    expect(screen.getAllByText(/6,500/).length).toBeGreaterThan(0);
  });
});
