import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { HotelAmendInline } from "@/features/new-booking/HotelAmend";
import type { ExternalHotelLine } from "@/features/new-booking/model";

const amend = vi.hoisted(() =>
  vi.fn(async (_id: string, _line: Record<string, unknown>, _reason: string) => ({
    changed: true,
    stage: "checked_in",
  })),
);
vi.mock("@/features/new-booking/api", async (original) => ({
  ...(await original<typeof import("@/features/new-booking/api")>()),
  amendExternalHotel: amend,
}));
vi.mock("@/features/new-booking/HotelLineCard", () => ({
  HotelLineCard: ({
    line,
    onChange,
  }: {
    line: ExternalHotelLine;
    onChange: (l: ExternalHotelLine) => void;
  }) => <button onClick={() => onChange({ ...line, checkOut: "2026-12-25" })}>3 nights</button>,
}));

it.each(["checked_in", "confirmed"])(
  "keeps an excess hotel payment as credit at stage %s",
  async (stage) => {
    const details = {
      channel: "intermediary",
      hotel_name: "Lagoon",
      city: "الغردقة",
      check_in: "2026-12-22",
      check_out: "2026-12-26",
      meal_plan: "AI",
      room_lines: [{ room: "دبل", qty: 1, cost_night: 800, sell_night: 1000 }],
    };
    const booking = {
      kind: "service",
      stage: "checked_in",
      reservation_id: "r1",
      events: [],
      customer: { id: "c1", name: "Ahmed" },
      currency: "EGP",
      due: 4000,
      paid: 4000,
      service: {
        kind: "hotel",
        details,
        supplier: { id: "s1", name: "Agent" },
        guest_names: ["Ahmed", "Mona"],
        persons: 2,
        sell: 4000,
        cost: 3200,
      },
      rooms: [],
      hotel: { id: "" },
      check_in: details.check_in,
      check_out: details.check_out,
    } as unknown as BookingDetail;
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    render(
      <QueryClientProvider client={client}>
        <HotelAmendInline d={booking} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("3 nights"));
    expect(screen.queryByText(/يتحوّل على/)).toBeNull();
    expect(screen.getByText(/هترجع لرصيد العميل/)).toHaveTextContent("1,000.00");
    fireEvent.change(screen.getByPlaceholderText("مثلًا: العميل مد ليلة"), {
      target: { value: "مغادرة مبكرة" },
    });
    fireEvent.click(screen.getByText("احفظ التعديل"));
    await waitFor(() =>
      expect(amend).toHaveBeenCalledWith(
        "r1",
        expect.objectContaining({ check_out: "2026-12-25" }),
        "مغادرة مبكرة",
      ),
    );
    expect(amend.mock.calls[0]![1]).not.toHaveProperty("refund");
  },
);
