import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RoomSheetProvider, SheetSummary, usePublishRooms } from "@/features/rooming-grid/RoomGrid";

const item = (id: string, type: string, checkIn: string, checkOut: string, room: number) => ({
  id,
  no: 0,
  periodKey: 1,
  period: 1,
  room,
  checkIn,
  checkOut,
  type,
  name: "",
  phone: "",
  kids: 0,
  total: null,
});

function Pub() {
  usePublishRooms(1, [
    item("a", "دبل", "2026-11-24", "2026-11-26", 1),
    item("b", "دبل", "2026-11-24", "2026-11-27", 2),
    item("c", "سنجل", "2026-11-24", "2026-11-26", 3),
  ]);
  return null;
}

describe("SheetSummary", () => {
  it("counts rooms, nights and rooms per type", () => {
    render(
      <RoomSheetProvider>
        <Pub />
        <SheetSummary />
      </RoomSheetProvider>,
    );
    const box = screen.getByTestId("sheet-summary");
    expect(box.textContent).toContain("إجمالي الغرف3");
    expect(box.textContent).toContain("إجمالي الليالي7");
    expect(box.textContent).toContain("2 غرفة · 5 ليلة");
    expect(box.textContent).toContain("1 غرفة · 2 ليلة");
  });
});
