import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS, accountCards, filterAccounts } from "@/features/cash-accounts/model";

const acc = (o: Partial<Record<string, unknown>>) =>
  ({
    id: "x",
    code: "C",
    name: "n",
    kind: "cashbox",
    currency: "EGP",
    bank_name: "",
    account_number: "",
    is_active: true,
    custodian_id: null,
    ...o,
  }) as never as {
    id: string;
    code: string;
    name: string;
    kind: string;
    currency: string;
    bank_name: string;
    account_number: string;
    is_active: boolean;
    custodian_id: string | null;
  };

const rows = [
  acc({ id: "1", code: "Cash-A", name: "الخزينة الرئيسية" }),
  acc({
    id: "2",
    code: "CIB-924",
    name: "سي آي بي",
    kind: "bank",
    bank_name: "CIB",
    account_number: "1002003924",
    custodian_id: "u1",
  }),
  acc({
    id: "3",
    code: "MISR-1",
    name: "مصر",
    kind: "bank",
    bank_name: "بنك مصر",
    currency: "USD",
  }),
  acc({ id: "4", code: "VF", name: "فودافون كاش", kind: "wallet", is_active: false }),
  acc({ id: "5", code: "NET-EGP", name: "مقاصة" }),
];
const keeper = (a: { custodian_id: string | null }) => (a.custodian_id ? "أحمد" : "");

describe("cash accounts page", () => {
  it("hides closed and internal by default", () => {
    expect(filterAccounts(rows, EMPTY_FILTERS, keeper).map((a) => a.id)).toEqual(["1", "2", "3"]);
  });
  it("filters by status, kind, currency, keeper and search", () => {
    expect(
      filterAccounts(rows, { ...EMPTY_FILTERS, status: "closed" }, keeper).map((a) => a.id),
    ).toEqual(["4"]);
    expect(
      filterAccounts(rows, { ...EMPTY_FILTERS, kind: "bank", currency: "USD" }, keeper).map(
        (a) => a.id,
      ),
    ).toEqual(["3"]);
    expect(
      filterAccounts(rows, { ...EMPTY_FILTERS, keeper: "أحمد" }, keeper).map((a) => a.id),
    ).toEqual(["2"]);
    expect(
      filterAccounts(rows, { ...EMPTY_FILTERS, keeper: "-" }, keeper).map((a) => a.id),
    ).toEqual(["1", "3"]);
    expect(filterAccounts(rows, { ...EMPTY_FILTERS, q: "3924" }, keeper).map((a) => a.id)).toEqual([
      "2",
    ]);
    expect(
      filterAccounts(rows, { ...EMPTY_FILTERS, q: "الخزينه" }, keeper).map((a) => a.id),
    ).toEqual(["1"]);
    expect(
      filterAccounts(rows, { ...EMPTY_FILTERS, internal: true, status: "" }, keeper),
    ).toHaveLength(5);
  });
  it("cards count real live accounts and sum balances per currency", () => {
    const c = accountCards(
      rows,
      new Map([
        ["1", 100.5],
        ["2", 200],
        ["3", 50],
        ["4", 999],
        ["5", 1e6],
      ]),
    );
    expect(c).toMatchObject({
      cashboxes: 1,
      banks: 2,
      bankNames: 2,
      wallets: 0,
      active: 3,
      closed: 1,
    });
    expect(c.total).toEqual({ EGP: 300.5, USD: 50 });
  });
});
