import { describe, expect, it } from "vitest";
import {
  accountRail,
  accountsOf,
  checkItems,
  checkKpis,
  filterChecks,
  sortChecks,
  totalsBy,
  type CheckFilters,
} from "@/features/transfer-checks/checks";
import type { TransferCheck } from "@/features/hotel-bookings/api";

const row = (over: Partial<TransferCheck>): TransferCheck =>
  ({
    document_id: "d1",
    ref: "RC26-00001",
    doc_date: "2026-11-30",
    amount: 3000,
    currency: "EGP",
    account_name: "بنك CIB",
    bank_name: "CIB",
    account_number: "1234",
    method: "تحويل بنكي",
    transfer_ref: "TR-1",
    recorded_by: "Booker",
    recorded_at: "2026-11-30T08:00:00Z",
    own: false,
    reservation_id: "r1",
    booking_ref: "R26-00001",
    customer_name: "روز ترافيل",
    customer_phone: "0100",
    hotel_name: "Palm",
    cover_path: "",
    check_in: "2026-12-03",
    check_out: "2026-12-05",
    status: "pending",
    reviewed_by: null,
    reviewed_at: null,
    note: "",
    reversal_ref: null,
    ...over,
  }) as TransferCheck;

const base: CheckFilters = {
  status: "",
  account: "",
  period: "",
  custom: { from: "", to: "" },
  q: "",
};
const today = "2026-11-30";

describe("transfer checks in the transfer-requests look", () => {
  const rows = [
    row({}),
    row({ document_id: "d2", reservation_id: "r2", booking_ref: "R26-00002", amount: 2000 }),
    row({
      document_id: "d3",
      transfer_ref: "TR-2",
      reservation_id: "r3",
      customer_name: "أحمد",
      amount: 500,
      account_name: "بنك مصر",
    }),
    row({
      document_id: "d4",
      transfer_ref: "TR-3",
      status: "confirmed",
      reviewed_at: "2026-11-30T09:00:00Z",
    }),
    row({
      document_id: "d5",
      transfer_ref: "TR-4",
      status: "rejected",
      reviewed_at: "2026-11-29T09:00:00Z",
    }),
    row({
      document_id: "d6",
      transfer_ref: "",
      reservation_id: null as never,
      amount: 100,
      currency: "USD",
    }),
  ];
  const items = checkItems(rows);

  it("one transfer that paid several bookings is one item", () => {
    expect(items.length).toBe(5);
    const one = items.find((x) => x.transfer_ref === "TR-1")!;
    expect(one.rows.length).toBe(2);
    expect(one.amount).toBe(5000);
    expect(one.bookings.map((b) => b.ref)).toEqual(["R26-00001", "R26-00002"]);
    expect(items.find((x) => x.currency === "USD")!.bookings).toEqual([]);
  });

  it("cards: waiting count and money per currency, confirmed / not arrived today", () => {
    const k = checkKpis(items, today);
    expect(k.pending).toBe(3);
    expect(k.value).toEqual({ EGP: 5500, USD: 100 });
    expect(k.confirmedToday).toBe(1);
    expect(k.rejectedToday).toBe(0);
  });

  it("filters by status, account, search (Arabic folded) and period", () => {
    expect(filterChecks(items, { ...base, status: "pending" }, today).length).toBe(3);
    expect(filterChecks(items, { ...base, status: "confirmed_today" }, today).length).toBe(1);
    expect(filterChecks(items, { ...base, account: "بنك مصر" }, today).length).toBe(1);
    expect(filterChecks(items, { ...base, q: "R26-00002" }, today)[0]!.transfer_ref).toBe("TR-1");
    expect(filterChecks(items, { ...base, q: "احمد" }, today).length).toBe(1);
    expect(
      filterChecks(
        items,
        { ...base, period: "custom", custom: { from: "2026-12-01", to: "" } },
        today,
      ).length,
    ).toBe(0);
  });

  it("sorts, totals and lists accounts", () => {
    expect(sortChecks(items, "amount", "desc")[0]!.amount).toBe(5000);
    expect(sortChecks(items, "amount", "asc")[0]!.amount).toBe(100);
    expect(totalsBy(items.filter((x) => x.status === "pending"))).toEqual({ EGP: 5500, USD: 100 });
    expect(accountsOf(items)).toEqual(
      ["بنك CIB", "بنك مصر"].sort((a, b) => a.localeCompare(b, "ar")),
    );
  });
});

describe("accounts rail (owner 2026-12-05)", () => {
  it("every bank and wallet, waiting counts and money, cashboxes and NET only when used", () => {
    const items = checkItems([
      row({ document_id: "a", account_name: "بنك مصر", amount: 1000 }),
      row({ document_id: "b", account_name: "بنك مصر", amount: 500, transfer_ref: "TR-2" }),
      row({ document_id: "c", account_name: "فودافون", status: "confirmed" }),
    ]);
    const rail = accountRail(
      [
        { code: "CIB-1", name: "بنك CIB", kind: "bank" },
        { code: "MISR-1", name: "بنك مصر", kind: "bank" },
        { code: "VOD-1", name: "فودافون", kind: "wallet" },
        { code: "CASH-1", name: "الخزينة", kind: "cashbox" },
        { code: "NET-EGP", name: "مقاصة", kind: "bank" },
      ],
      items,
    );
    expect(rail.map((a) => [a.name, a.kind, a.pending])).toEqual([
      ["بنك مصر", "bank", 2],
      ["بنك CIB", "bank", 0],
      ["فودافون", "wallet", 0],
    ]);
    expect(rail[0]!.value).toEqual({ EGP: 1500 });
  });
});
