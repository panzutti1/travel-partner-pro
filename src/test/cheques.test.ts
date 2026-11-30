import { describe, expect, it } from "vitest";
import { covered, rowsProblem, rowsTotal, splitCheques } from "@/features/cheques/model";
import { toItems } from "@/features/gm/approvals";
import type { Cheque } from "@/features/cheques/api";
import type { GmInbox } from "@/features/gm/api";

const chq = (p: Partial<Cheque>): Cheque =>
  ({
    id: "c",
    ref: "CHQ26-00001",
    batch_id: "b",
    party_id: "p",
    party: "روز",
    reservation_id: null,
    booking: null,
    currency: "EGP",
    amount: 1000,
    cheque_no: "1",
    bank: "مصر",
    drawer: "",
    due_date: "2026-12-30",
    crossed: false,
    image: null,
    status: "in_hand",
    status_note: null,
    account_id: null,
    account: null,
    deposited_on: null,
    cleared_on: null,
    receipt: null,
    early_status: null,
    early_reason: null,
    early_note: null,
    early_by: null,
    early_at: null,
    bounce_count: 0,
    bounced_on: null,
    bounce_reason: null,
    decision: null,
    decision_note: null,
    decided_at: null,
    replaces: null,
    replaced_by: null,
    by: "سارة",
    at: "2026-11-30T08:00:00Z",
    mine: false,
    plan_status: "made",
    plan_note: "",
    days: 30,
    alert: null,
    ...p,
  }) as Cheque;

describe("cheques", () => {
  it("splits a debt into monthly cheques that add up, numbering on from the first", () => {
    const rows = splitCheques(10000, 3, "2026-12-31", {
      bank: "CIB",
      drawer: "",
      no: "000123",
      crossed: true,
    });
    expect(rows.map((r) => r.date)).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
    expect(rows.map((r) => r.no)).toEqual(["000123", "000124", "000125"]);
    expect(rowsTotal(rows)).toBe(10000);
    expect(rows.every((r) => r.crossed && r.bank === "CIB")).toBe(true);
  });

  it("checks every row and the duplicates", () => {
    const rows = splitCheques(500, 2, "2026-12-01", {
      bank: "x",
      drawer: "",
      no: "7",
      crossed: false,
    });
    expect(rowsProblem(rows, "2026-11-30")).toBeNull();
    expect(rowsProblem([{ ...rows[0]!, no: "" }], "2026-11-30")).toMatch(/رقم الشيك/);
    expect(rowsProblem([rows[0]!, { ...rows[1]!, no: "7" }], "2026-11-30")).toMatch(/متكرر/);
    expect(rowsProblem([{ ...rows[0]!, date: "2026-01-01" }], "2026-11-30")).toMatch(/6 شهور/);
  });

  it("covered = cheques still to come only; bounced shown apart, not covering", () => {
    const c = covered([
      chq({ id: "1", amount: 1000 }),
      chq({ id: "2", amount: 500, status: "bounced" }),
      chq({ id: "3", amount: 700, status: "cleared" }),
      chq({ id: "4", amount: 300, status: "returned" }),
    ]);
    expect(c).toEqual([
      {
        currency: "EGP",
        amount: 1000,
        count: 1,
        bounced: 500,
        next: expect.objectContaining({ id: "1" }),
      },
    ]);
  });

  it("the approval center gets the GM's cheque decisions and finance's cheques to receive (one per handover)", () => {
    const items = toItems({} as GmInbox, [], {
      queue: [
        chq({ id: "e", early_status: "pending", early_at: "2026-11-30T09:00:00Z" }),
        chq({ id: "x", status: "bounced", bounced_on: "2026-11-29" }),
      ],
      registered: [
        chq({ id: "r1", status: "registered", batch_id: "B" }),
        chq({ id: "r2", status: "registered", batch_id: "B", amount: 500 }),
      ],
    });
    expect(items.map((x) => x.cat)).toEqual(["cheques", "cheques", "cheque_in"]);
    expect(items[2]?.amount).toBe(1500);
    expect(items[1]?.status).toBe("disputed");
  });
});
