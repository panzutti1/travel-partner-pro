import { describe, expect, it } from "vitest";
import { defaultPayBy, depositButton, quickAmount } from "@/features/transfer-requests/quick-deposit";
import type { DepositStatus } from "@/features/transfer-requests/api";

const base: DepositStatus = {
  reservation_id: "r",
  ref: "R26-00009",
  supplier_id: "s",
  supplier: "فندق",
  currency: "EGP",
  status: "ok",
  room: 14400,
  due: "2026-12-10",
  open: null,
};

describe("«طلب تحويل» from the bookings sheet", () => {
  it("the button: ask, waiting, paid, or nothing", () => {
    expect(depositButton(base)).toMatchObject({ label: "طلب تحويل", can: true });
    expect(
      depositButton({ ...base, open: { id: "q", ref: "TQ26-00007", status: "pending", amount: 5, pay_by: null, mine: true } }),
    ).toMatchObject({ label: "TQ26-00007 مستني المدير", can: false, tone: "wait" });
    expect(
      depositButton({ ...base, open: { id: "q", ref: "TQ26-00007", status: "approved", amount: 5, pay_by: null, mine: false } }).label,
    ).toBe("TQ26-00007 مستني التحويل");
    expect(depositButton({ ...base, room: 0 })).toMatchObject({ label: "مدفوع كامل", can: false });
    expect(depositButton({ ...base, status: "no_cost" }).can).toBe(false);
    expect(depositButton({ ...base, status: "cancelled" }).label).toBe("");
    expect(depositButton(undefined).can).toBe(false);
  });
  it("the amount: all of it, or a part never above what is owed", () => {
    expect(quickAmount("full", 14400, "")).toBe(14400);
    expect(quickAmount("part", 14400, "5000")).toBe(5000);
    expect(quickAmount("part", 14400, "٥٠٠٠")).toBe(5000);
    expect(quickAmount("part", 14400, "1,000.5")).toBe(1000.5);
    expect(quickAmount("part", 14400, "")).toBe("اكتب المبلغ");
    expect(quickAmount("part", 14400, "14401")).toMatch(/أكبر من المستحق/);
  });
  it("the deadline starts at the supplier's day, never before today", () => {
    expect(defaultPayBy("2026-12-10", "2026-12-05")).toBe("2026-12-10");
    expect(defaultPayBy("2026-12-01", "2026-12-05")).toBe("2026-12-05");
    expect(defaultPayBy(null, "2026-12-05")).toBe("");
  });
});
