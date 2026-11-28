import { describe, expect, it } from "vitest";
import { kindText, COMPANY_TYPE_TEXT } from "@/features/customers/model";
import { kindForServer, COMPANY_TYPE_LABEL } from "@/features/new-booking/api";

describe("company type under «شركة» (owner 2026-11-28, P4)", () => {
  it("shows the kind with the company's type", () => {
    expect(kindText({ is_individual: false, kind: "company", company_type: "travel_agency" })).toBe(
      "شركة · شركة سياحة",
    );
    expect(kindText({ is_individual: false, kind: "company", company_type: "staff_travel" })).toBe(
      "شركة · شركة لموظفيها",
    );
    expect(kindText({ is_individual: false, kind: "company", company_type: null })).toBe(
      "شركة · لسه ماتحددش نوعها",
    );
    expect(kindText({ is_individual: false, kind: "authority" })).toBe("هيئة");
    expect(kindText({ is_individual: true })).toBe("فرد");
  });

  it("sends a company as its type and leaves the other kinds alone", () => {
    expect(kindForServer("company", "travel_agency")).toBe("travel_agency");
    expect(kindForServer("company", "staff_travel")).toBe("staff_travel");
    expect(kindForServer("company", null)).toBe("company");
    expect(kindForServer("authority", "travel_agency")).toBe("authority");
    expect(kindForServer("individual")).toBe("individual");
  });

  it("uses the same words everywhere", () => {
    expect(COMPANY_TYPE_LABEL).toEqual(COMPANY_TYPE_TEXT);
  });
});
