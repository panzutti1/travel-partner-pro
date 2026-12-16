import { describe, expect, it } from "vitest";
import { paidHow, paidRows, paidState } from "@/features/new-booking/paid-list";
import { dueProblem } from "@/features/new-booking/PaidAndDue";
import type { BookingDetail, DetailPayment } from "@/features/hotel-bookings/api";

const pay = (p: Partial<DetailPayment>): DetailPayment => ({
  ref: "RC1",
  date: "2026-12-01",
  amount: 1000,
  currency: "EGP",
  account: "بنك مصر",
  account_kind: "bank",
  method: "تحويل بنكي",
  transfer_ref: "ft924",
  receiver: "",
  by: "هاجر",
  created_at: "2026-12-01T10:00:00Z",
  check: "confirmed",
  checked_by: null,
  checked_at: null,
  from_balance: false,
  ...p,
});
const member = (id: string, payments: DetailPayment[]) =>
  ({
    reservation_id: id,
    ref: id,
    payments,
    kind: "hotel",
    hotel: { name: id },
  }) as unknown as BookingDetail;

describe("«اللي اتدفع»", () => {
  it("one transfer spread over two services is ONE payment, with each service's share", () => {
    const rows = paidRows([
      member("A", [pay({ ref: "RC1", amount: 12000 })]),
      member("B", [pay({ ref: "RC2", amount: 6500 })]),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.amount).toBe(18500);
    expect(rows[0]!.parts.map((x) => x.amount)).toEqual([12000, 6500]);
  });

  it("two payments stay two, oldest first", () => {
    const rows = paidRows([
      member("A", [
        pay({
          ref: "RC2",
          date: "2026-12-03",
          transfer_ref: "",
          method: "كاش",
          account: "خزنة المكتب",
          account_kind: "cashbox",
          receiver: "أحمد",
          check: null,
        }),
        pay({ ref: "RC1", date: "2026-12-01" }),
      ]),
    ]);
    expect(rows.map((r) => r.date)).toEqual(["2026-12-01", "2026-12-03"]);
    expect(paidHow(rows[0]!)).toBe("تحويل بنكي · بنك مصر · رقم ft924");
    expect(paidHow(rows[1]!)).toBe("كاش · خزنة المكتب · استلمها أحمد");
  });

  it("says when a transfer / cash still waits for its confirmation", () => {
    const [t] = paidRows([member("A", [pay({ check: "pending" })])]);
    expect(paidState(t!)).toEqual({ label: "مستني تأكيد الحسابات", tone: "warn" });
    const [c] = paidRows([
      member("A", [pay({ check: "pending", account_kind: "cashbox", transfer_ref: "" })]),
    ]);
    expect(paidState(c!)?.label).toBe("مستني تأكيد الخزنة");
    const [b] = paidRows([member("A", [pay({ from_balance: true, check: null })])]);
    expect(paidHow(b!)).toBe("من رصيده عندنا");
  });
});

describe("«اللي لسه»", () => {
  const today = "2026-12-05";
  const row = (key: number, date: string, amount: string) => ({
    key,
    date,
    amount,
    way: "transfer" as const,
  });
  it("one payment needs a date that hasn't passed", () => {
    expect(dueProblem([row(1, "", "16000")], 16000, today)).toBe("حدد العميل هيدفع إمتى");
    expect(dueProblem([row(1, "2026-12-04", "16000")], 16000, today)).toMatch(/فات/);
    expect(dueProblem([row(1, "2026-12-10", "16000")], 16000, today)).toBeNull();
  });
  it("several payments: less than what is left is fine, the rest is debt (owner 2026-12-16)", () => {
    expect(
      dueProblem([row(1, "2026-12-10", "6000"), row(2, "2026-12-16", "5000")], 16000, today),
    ).toBeNull();
    expect(
      dueProblem([row(1, "2026-12-10", "11000"), row(2, "2026-12-16", "5000")], 16000, today),
    ).toBeNull();
  });
  it("nothing left is refused", () => {
    expect(dueProblem([], 16000, today)).toMatch(/دفعة واحدة/);
  });
});
