import { describe, expect, it } from "vitest";
import {
  batchItems,
  openText,
  pickable,
  spreadTotal,
  type BatchRow,
} from "@/features/transfer-requests/batch";
import { lateOn, withLateRule } from "@/features/finance-desk/model";

const row = (id: string, late: string, room: number, open: BatchRow["open"] = null): BatchRow => ({
  reservation_id: id,
  ref: `R-${id}`,
  title: "فندق",
  customer: "عميل",
  late_on: late,
  room,
  open,
});

describe("one transfer request for a supplier's bookings (owner 2026-12-05)", () => {
  const rows = [
    row("b", "2026-12-10", 500),
    row("a", "2026-12-08", 800),
    row("c", "2026-12-09", 300, { ref: "TQ26-1", status: "pending", by: "هاجر" }),
    row("d", "2026-12-12", 0),
  ];

  it("only bookings with something owed and no open request can be picked", () => {
    expect(rows.filter(pickable).map((r) => r.reservation_id)).toEqual(["b", "a"]);
  });

  it("spreads a total over the picked bookings, earliest late day first, each up to what it owes", () => {
    const picked = new Set(["a", "b", "c"]);
    expect(spreadTotal(rows, picked, 1000)).toEqual({ amounts: { a: "800", b: "200" }, left: 0 });
    expect(spreadTotal(rows, picked, 2000)).toEqual({ amounts: { a: "800", b: "500" }, left: 700 });
    expect(spreadTotal(rows, picked, 300).amounts).toEqual({ a: "300", b: "" });
  });

  it("builds the request or names the first problem", () => {
    expect(batchItems(rows, new Set(["a", "b"]), { a: "800", b: "١٠٠" }, "EGP")).toEqual({
      items: [
        { reservation_id: "b", amount: 100 },
        { reservation_id: "a", amount: 800 },
      ],
      total: 900,
    });
    expect(batchItems(rows, new Set(), {}, "EGP")).toBe("اختار حجز واحد على الأقل");
    expect(batchItems(rows, new Set(["a"]), { a: "900" }, "EGP")).toMatch(/أكبر من المستحق/);
    expect(batchItems(rows, new Set(["b"]), { b: "" }, "EGP")).toMatch(/اكتب مبلغ الحجز R-b/);
    expect(batchItems(rows, new Set(["c"]), { c: "10" }, "EGP")).toMatch(/طلب مفتوح/);
  });

  it("says who made the open request, its state and its last day", () => {
    expect(
      openText({ ref: "TQ26-9", status: "pending", by: "هاجر", batch_ref: "TB26-1" }, "10 ديسمبر"),
    ).toBe("TB26-1 / TQ26-9 من هاجر · مستني موافقة المدير · آخر ميعاد 10 ديسمبر");
    expect(openText({ ref: "TQ26-9", status: "approved", by: "" }, "")).toBe(
      "TQ26-9 · مستني التحويل من الحسابات",
    );
  });
});

describe("when a supplier payable is late (owner 2026-12-05)", () => {
  const p = { start_date: "2026-12-20", due_date: "2026-12-17", reservation_id: "x" };
  it("no request: only from the service day", () => {
    expect(lateOn(p)).toBe("2026-12-20");
  });
  it("with a request: from its last day, else the service day", () => {
    expect(lateOn(p, { pay_by: "2026-12-11" })).toBe("2026-12-11");
    expect(lateOn(p, { pay_by: null })).toBe("2026-12-20");
  });
  it("keeps the supplier's own day apart", () => {
    const [r] = withLateRule([p], new Map([["x", { pay_by: "2026-12-11" }]]));
    expect(r).toMatchObject({ due_date: "2026-12-11", sup_due: "2026-12-17" });
  });
});
