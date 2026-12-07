import { describe, expect, it } from "vitest";
import { owedAfterCheckIn } from "@/features/suppliers/model";

const b = (
  ref: string,
  cost: number,
  checked_in: boolean | undefined,
  extra: Partial<{ cancelled: boolean; at_supplier: number }> = {},
) => ({
  reservation_id: ref,
  ref,
  currency: "EGP",
  cost,
  cancelled: false,
  checked_in,
  ...extra,
});

describe("owedAfterCheckIn (owner 2026-12-07)", () => {
  it("takes the bookings not checked in out of «مستحق علينا» (روايه ان الغردقه)", () => {
    const r = owedAfterCheckIn({ EGP: 27750 }, [
      b("R26-00027", 27000, false),
      b("R26-00029", 18000, true),
      b("R26-00017", 18000, true),
    ]);
    expect(r.now).toEqual({ EGP: 750 });
    expect(r.future).toEqual({ EGP: 27000 });
    expect(r.refs).toEqual(["R26-00027"]);
  });
  it("paid more than what went in: the rest is paid ahead on the coming bookings", () => {
    const r = owedAfterCheckIn({ EGP: 1000 }, [b("A", 5000, false)]);
    expect(r.now).toEqual({});
    expect(r.ahead).toEqual({ EGP: 4000 });
  });
  it("ignores cancelled bookings, an older server (no flag) and the part the customer pays him directly", () => {
    const r = owedAfterCheckIn({ EGP: 9000 }, [
      b("A", 3000, false, { cancelled: true }),
      b("B", 3000, undefined),
      b("C", 5000, false, { at_supplier: 2000 }),
    ]);
    expect(r.now).toEqual({ EGP: 6000 });
  });
});
