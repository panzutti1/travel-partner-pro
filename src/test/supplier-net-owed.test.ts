import { describe, expect, it } from "vitest";
import { netAfterDirect } from "@/features/suppliers/model";

describe("netAfterDirect", () => {
  it("takes the planned direct-collection difference off what we owe", () => {
    expect(netAfterDirect({ EGP: 24000 }, [{ currency: "EGP", planned_extra: 5900 }])).toEqual({ EGP: 18100 });
  });
  it("never goes below zero and ignores currencies without a difference", () => {
    expect(netAfterDirect({ EGP: 1000 }, [{ currency: "EGP", planned_extra: 5900 }])).toEqual({ EGP: 0 });
    expect(netAfterDirect({ EGP: 1000 }, [{ currency: "USD", planned_extra: 0 }])).toEqual({});
    expect(netAfterDirect({ EGP: 1000 }, undefined)).toEqual({});
  });
});
