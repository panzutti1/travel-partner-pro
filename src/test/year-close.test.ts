import { describe, expect, it } from "vitest";
import {
  daysToYearEnd,
  defaultYear,
  latestClosed,
  yearState,
  type YearHistory,
} from "@/features/year-close/model";

const h = (year: number, status: YearHistory["status"]): YearHistory => ({
  id: `${year}${status}`,
  year,
  status,
  profit: 0,
  entry_ref: null,
  notes: "",
  warnings: [],
  closed_at: "2026-01-05T10:00:00Z",
  closed_by: null,
  reopened_at: null,
  reopened_by: null,
  reopen_reason: "",
});

describe("year close model", () => {
  const today = "2026-11-05";
  it("tells closed, finished and running years apart", () => {
    const hist = [h(2024, "closed"), h(2025, "reopened")];
    expect(yearState(2024, today, hist)).toBe("closed");
    expect(yearState(2025, today, hist)).toBe("ready");
    expect(yearState(2026, today, hist)).toBe("running");
  });
  it("opens on the oldest finished year still open", () => {
    expect(defaultYear({ years: [2026, 2025, 2024], today, history: [h(2024, "closed")] })).toBe(
      2025,
    );
    expect(defaultYear({ years: [2026], today, history: [] })).toBe(2026);
  });
  it("only the latest closed year can be reopened", () => {
    expect(latestClosed([h(2023, "closed"), h(2024, "closed"), h(2025, "reopened")])).toBe(2024);
    expect(latestClosed([])).toBeNull();
  });
  it("counts days to 31 December", () => {
    expect(daysToYearEnd("2026-12-31")).toBe(0);
    expect(daysToYearEnd("2026-12-01")).toBe(30);
  });
});
