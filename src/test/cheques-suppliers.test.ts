import { describe, expect, it } from "vitest";
import {
  alive,
  bookRoom,
  covered,
  statementCheques,
  SCQ_STATUS_LABEL,
} from "@/features/cheques/model";
import { toItems } from "@/features/gm/approvals";
import type { Cheque } from "@/features/cheques/api";
import type { SupplierCheque } from "@/features/cheques/supplier-api";
import type { GmInbox } from "@/features/gm/api";

const chq = (p: Partial<Cheque>): Cheque =>
  ({
    id: "c",
    ref: "CHQ26-1",
    batch_id: "b",
    party_id: "p",
    party: "روز",
    currency: "EGP",
    amount: 1000,
    cheque_no: "1",
    bank: "مصر",
    due_date: "2026-12-30",
    status: "in_hand",
    days: 30,
    ...p,
  }) as Cheque;
const scq = (p: Partial<SupplierCheque>): SupplierCheque =>
  ({
    id: "s1",
    ref: "SCQ26-1",
    kind: "own",
    party_id: "sup",
    party: "فندق النيل",
    reservation_id: null,
    booking: null,
    currency: "EGP",
    amount: 5000,
    account: "بنك مصر",
    cheque_no: "000102",
    bank: "بنك مصر",
    due_date: "2026-12-05",
    payee: "فندق النيل",
    note: "",
    status: "pending",
    by: "سارة",
    at: "2026-11-30T08:00:00Z",
    days: 5,
    alert: "to_approve",
    customer: null,
    ...p,
  }) as SupplierCheque;

describe("cheques — phase 2", () => {
  it("an endorsed customer cheque still covers the debt and shows on the statement", () => {
    expect(alive("endorsed")).toBe(true);
    const c = covered([
      chq({ status: "endorsed", amount: 700 }),
      chq({ status: "in_hand", amount: 300 }),
    ]);
    expect(c[0]).toMatchObject({ amount: 1000, count: 2, bounced: 0 });
    expect(
      statementCheques([chq({ id: "e", status: "endorsed" })], "EGP").map((x) => x.id),
    ).toEqual(["e"]);
  });

  it("what a book's account can still pay = balance − our cheques not cleared", () => {
    expect(bookRoom({ balance: 10000, outstanding: 2500.5 })).toBe(7499.5);
    expect(SCQ_STATUS_LABEL.issued).toBe("مع المورد");
  });

  it("puts our cheques and endorsements in the GM's «قرارات الشيكات»", () => {
    const items = toItems({} as GmInbox, [], {
      supplier: [
        scq({}),
        scq({
          id: "s2",
          kind: "endorsed",
          customer: "روز",
          booking: "R26-1",
          reservation_id: "r1",
        }),
      ],
    });
    const sq = items.filter((i) => i.key.startsWith("sq:"));
    expect(sq.map((i) => i.cat)).toEqual(["cheques", "cheques"]);
    expect(sq[0]!.type).toBe("شيك لمورد");
    expect(sq[1]!.type).toBe("تظهير شيك عميل لمورد");
    expect(sq[1]!.reason).toContain("R26-1");
    expect(sq[1]!.reservationId).toBe("r1");
  });
});
