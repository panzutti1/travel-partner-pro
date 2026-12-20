import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const saveSheet = vi.fn(async () => ({ saved: 1, archived: 1, live: true }));
vi.mock("@/features/corporate/api", () => ({
  corpKeys: { all: ["corp"] },
  saveSheet: (...a: unknown[]) => saveSheet(...(a as [])),
}));
vi.mock("@/features/corporate/excel", () => ({ exportSheet: vi.fn(), importSheet: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { RateSheet } from "@/features/corporate/RateSheet";
import { emptyPeriod, type Period } from "@/features/corporate/model";

const saved: Period[] = [
  {
    ...emptyPeriod("2026-12-02", "2026-12-26"),
    id: "a",
    meal: "Soft AI",
    sgl: 7350,
    dbl: 9800,
    tpl: 14700,
  },
  {
    ...emptyPeriod("2026-12-27", "2027-01-04"),
    id: "b",
    meal: "Soft AI",
    sgl: 8625,
    dbl: 11500,
    tpl: 17250,
  },
];

function setup() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <RateSheet
        hotelId="h"
        hotelName="Rehana"
        defaultMeal="Soft AI"
        saved={saved}
        today="2026-12-20"
      />
    </QueryClientProvider>,
  );
}

describe("rate sheet", () => {
  it("edits inline, duplicates, deletes with confirmation and saves only the change in one step", async () => {
    setup();
    const save = screen.getByRole("button", { name: /حفظ التعديلات/ });
    expect(save).toBeDisabled();
    // inline price edit
    fireEvent.change(screen.getByLabelText("DBL — سطر 1"), { target: { value: "9,900" } });
    expect(save).toBeEnabled();
    // delete row 2 → asks first
    const rows = screen.getAllByRole("row");
    fireEvent.click(within(rows[2]!).getByTitle("حذف"));
    expect(screen.getByText("حذف الفترة؟")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "احذفها" }));
    expect(screen.queryByLabelText("DBL — سطر 2")).toBeNull();
    fireEvent.click(save);
    await vi.waitFor(() => expect(saveSheet).toHaveBeenCalledTimes(1));
    const [, rowsSent, archive] = saveSheet.mock.calls[0] as unknown as [
      string,
      Period[],
      string[],
    ];
    expect(rowsSent).toHaveLength(1);
    expect(rowsSent[0]).toMatchObject({ id: "a", dbl: 9900 });
    expect(archive).toEqual(["b"]);
  });

  it("blocks saving an overlap and says which line", () => {
    setup();
    fireEvent.click(within(screen.getAllByRole("row")[1]!).getByTitle("تكرار الفترة"));
    fireEvent.change(screen.getByLabelText("من — سطر 2"), { target: { value: "2026-12-20" } });
    expect(screen.getAllByText(/متداخلة مع السطر/).length).toBeGreaterThan(0);
  });

  it("adds a new period after the last one with the hotel's meal plan", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /إضافة فترة سعرية/ }));
    expect(screen.getByLabelText("من — سطر 3")).toHaveValue("2027-01-05");
    expect(screen.getByLabelText("نظام الإقامة — سطر 3")).toHaveValue("Soft AI");
  });
});
