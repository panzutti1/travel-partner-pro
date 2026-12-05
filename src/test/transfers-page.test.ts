import { describe, expect, it } from "vitest";
import {
  NO_TRANSFER_FILTERS,
  dueBack,
  filterTransfers,
  sortTransfers,
  sourceOf,
  transferKpis,
  transferState,
} from "@/features/transfers/model";

const t = (o: Record<string, unknown>) =>
  ({
    id: "x",
    ref: "TQ26-0001",
    status: "approved",
    purpose: "supplier_deposit",
    amount: 100,
    currency: "EGP",
    available: null,
    refund_due: false,
    created_at: "2026-12-01T10:00:00Z",
    executed_at: null,
    approved_account_name: null,
    source_account_name: null,
    payee_name: "",
    party_name: "",
    ...o,
  }) as never;

describe("transfers page", () => {
  it("cards: waiting, value, paid today, due back", () => {
    const todo = [
      t({ id: "1", amount: 1000 }),
      t({ id: "2", amount: 250.5 }),
      t({ id: "3", amount: 10, currency: "USD" }),
    ];
    const refunds = [
      t({ id: "r", refund_due: true, amount: 500, available: 300, status: "executed" }),
    ];
    const all = [
      t({ id: "e1", status: "executed", amount: 700, executed_at: "2026-12-05T08:00:00Z" }),
      t({ id: "e2", status: "executed", amount: 50, executed_at: "2026-12-04T23:30:00Z" }), // 01:30 Cairo on the 5th
      t({ id: "e3", status: "executed", amount: 60, executed_at: "2026-12-03T08:00:00Z" }),
    ];
    const k = transferKpis(todo, refunds, all, "2026-12-05");
    expect(k).toMatchObject({ todo: 3, doneToday: 2, refunds: 1 });
    expect(k.value).toEqual({ EGP: 1250.5, USD: 10 });
    expect(k.todayValue).toEqual({ EGP: 750 });
    expect(k.back).toEqual({ EGP: 300 });
  });
  it("due back = the server's available on a refund row", () => {
    expect(dueBack(t({ refund_due: true, amount: 500, available: 300 }))).toBe(300);
    expect(dueBack(t({ amount: 500 }))).toBe(500);
  });
  it("source, filters and late deadlines", () => {
    expect(sourceOf(t({}))).toBe("البنك");
    expect(sourceOf(t({ source_account_name: "خزنة", approved_account_name: "CIB" }))).toBe("CIB");
    const rows = [
      t({ id: "1", purpose: "other" }),
      t({ id: "2", source_account_name: "خزنة" }),
      t({ id: "3", created_at: "2026-11-20T10:00:00Z" }),
    ];
    const by = new Map([
      ["2", "2026-12-01"],
      ["1", "2026-12-09"],
    ]);
    const ids = (f: object) =>
      filterTransfers(rows, { ...NO_TRANSFER_FILTERS, ...f }, by, "2026-12-05").map(
        (x: { id: string }) => x.id,
      );
    expect(ids({ purpose: "other" })).toEqual(["1"]);
    expect(ids({ source: "خزنة" })).toEqual(["2"]);
    expect(ids({ from: "2026-11-25" })).toEqual(["1", "2"]);
    expect(ids({ late: true })).toEqual(["2"]);
  });
  it("sorts by deadline with no deadline last", () => {
    const rows = [t({ id: "a" }), t({ id: "b" }), t({ id: "c" })];
    const by = new Map([
      ["b", "2026-12-09"],
      ["c", "2026-12-01"],
    ]);
    const ids = (dir: "asc" | "desc") =>
      sortTransfers(rows, { key: "payBy", dir }, by).map((x: { id: string }) => x.id);
    expect(ids("asc")).toEqual(["c", "b", "a"]);
    expect(ids("desc")).toEqual(["b", "c", "a"]);
  });
  it("state words", () => {
    expect(transferState(t({})).label).toBe("معتمد — مستني التحويل");
    expect(transferState(t({ status: "executed" })).tone).toBe("ok");
    expect(transferState(t({ status: "executed", refund_due: true })).label).toBe("مستحق يرجع");
  });
});
