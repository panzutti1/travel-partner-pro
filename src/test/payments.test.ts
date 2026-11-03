import { describe, expect, it } from "vitest";
import type { PaymentTerms, TermsLookup } from "@/features/payments/api";
import {
  dueBeforeSend,
  planProblem,
  ruleFrom,
  scheduleProblem,
  scheduleText,
  termsLimits,
  termsText,
  whenOf,
} from "@/features/payments/model";
import {
  emptyPay,
  linePays,
  payPayload,
  payProblem,
  paySummary,
} from "@/features/new-booking/payment";
import { buildPayload, newPax, type ServiceLine } from "@/features/new-booking/model";

const terms: PaymentTerms = {
  id: "t1",
  accommodation_id: null,
  party_id: "s1",
  min_prepay_pct: 20,
  arrival_account_id: "box",
  arrival_account_name: "خزنة الغردقة",
  hotel_pay: "part",
  hotel_max_pct: 50,
  notes: "",
  supplier_schedule: [],
};

describe("payment terms", () => {
  it("reads in plain words", () => {
    expect(termsText(terms)).toBe(
      "مقدم 20% قبل الإرسال · الباقي ممكن عند الوصول (خزنة الغردقة) · لحد 50% في الفندق",
    );
    expect(termsText(null)).toBe("");
  });
  it("limits the later parts to what the minimum leaves", () => {
    expect(termsLimits(terms, 2000)).toEqual({
      prepayMin: 400,
      later: 1600,
      hotelMax: 1000,
      arrival: true,
      hotel: true,
    });
    expect(planProblem(terms, 2000, 900, 700)).toBeNull();
    expect(planProblem(terms, 2000, 1000, 700)).toMatch(/20%/);
    expect(planProblem(terms, 2000, 0, 1100)).toMatch(/أقصى مبلغ في الفندق/);
    expect(planProblem(null, 2000, 100, 0)).toMatch(/مش متاح/);
    expect(planProblem({ ...terms, arrival_account_id: null }, 2000, 100, 0)).toMatch(/الوصول/);
  });
  it("what must reach us before sending", () => {
    expect(dueBeforeSend(terms, 2000, 900, 700)).toBe(400);
    expect(dueBeforeSend({ ...terms, min_prepay_pct: 0 }, 2000, 1000, 1000)).toBe(0);
    expect(dueBeforeSend(null, 2000, 0, 0)).toBe(2000);
  });
});

describe("«الدفع» in new booking", () => {
  const line: ServiceLine = {
    key: 7,
    type: "service",
    kind: "transport",
    source: "manual",
    offerId: "",
    supplierId: "s1",
    title: "نقل",
    date: "2027-01-01",
    currency: "EGP",
    cost: "1400",
    sell: "2000",
    details: {},
    pax: null,
    offer: null,
  };
  const lookup: TermsLookup = { hotels: {}, parties: { s1: terms }, cashboxes: [] };
  const pax = [newPax({ name: "منى", phone: "01001112233" })];

  it("splits the booking: now, on arrival, at the supplier", () => {
    const pay = {
      ...emptyPay(),
      parts: { 7: { arrival: "900", hotel: "700" } },
      transfer: { amount: "400", account: "bank", method: "m", ref: "TRX1" },
    };
    const rows = linePays([line], pax, pay, lookup);
    expect(rows[0]).toMatchObject({ total: 2000, arrival: 900, hotel: 700, beforeSend: 400 });
    const s = paySummary(rows, pay, "EGP", 0);
    expect(s).toMatchObject({ now: 400, short: 0, toUs: 400 });
    expect(payProblem(rows, pay, "EGP", 0)).toBeNull();
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer: { mode: "existing", id: "c1", name: "منى", phone: "01001112233" },
      pax,
      lines: [line],
      pay: payPayload(rows, pay, "EGP", "cash"),
    }) as Record<string, unknown>;
    expect((p["lines"] as Record<string, unknown>[])[0]!["payment"]).toEqual({
      arrival: 900,
      hotel: 700,
    });
    expect(p["payment"]).toEqual({
      payments: [{ account_id: "bank", method_id: "m", amount: 400, transfer_ref: "TRX1" }],
    });
  });

  it("checks the payment before booking", () => {
    const base = { ...emptyPay(), parts: { 7: { arrival: "1000", hotel: "700" } } };
    expect(payProblem(linePays([line], pax, base, lookup), base, "EGP", 0)).toMatch(/20%/);
    const noRef = {
      ...emptyPay(),
      transfer: { amount: "100", account: "bank", method: "m", ref: "" },
    };
    expect(payProblem(linePays([line], pax, noRef, lookup), noRef, "EGP", 0)).toMatch(
      /رقم التحويل/,
    );
    const tooMuch = { ...emptyPay(), balance: "500" };
    expect(payProblem(linePays([line], pax, tooMuch, lookup), tooMuch, "EGP", 300)).toMatch(
      /رصيد العميل/,
    );
    const cash = {
      ...emptyPay(),
      parts: { 7: { arrival: "0", hotel: "700" } },
      cash: { amount: "1400", account: "box", receiver: "" },
    };
    expect(payProblem(linePays([line], pax, cash, lookup), cash, "EGP", 0)).toMatch(/مستلم/);
    const over = { ...cash, cash: { ...cash.cash, amount: "1500", receiver: "أحمد" } };
    expect(payProblem(linePays([line], pax, over, lookup), over, "EGP", 0)).toMatch(
      /أكبر من المطلوب/,
    );
  });

  it("no terms: nothing fixed before sending, but any payment is needed", () => {
    const none: TermsLookup = { hotels: {}, parties: {}, cashboxes: [] };
    const rows = linePays([line], pax, emptyPay(), none);
    expect(rows[0]).toMatchObject({ beforeSend: 0, terms: null });
    expect(paySummary(rows, emptyPay(), "EGP", 0)).toMatchObject({ needsAny: true, now: 0 });
  });
});

describe("supplier schedule (جدول الدفع للمورد)", () => {
  it("reads as plain Arabic", () => {
    expect(
      scheduleText([
        { anchor: "sent", days: 0, kind: "pct", value: 30 },
        { anchor: "start", days: -7, kind: "rest", value: 0 },
      ]),
    ).toBe("30% عند الإرسال · الباقي قبل الوصول بـ7 أيام");
    expect(scheduleText([{ anchor: "month", days: 10, kind: "rest", value: 0 }])).toBe(
      "الباقي آجل: يوم 10 من الشهر اللي بعد الخدمة",
    );
    expect(scheduleText([{ anchor: "end", days: 2, kind: "rest", value: 0 }])).toBe(
      "الباقي بعد المغادرة بـيومين",
    );
  });
  it("maps the form's choices to anchors and back", () => {
    expect(ruleFrom("before", 7)).toEqual({ anchor: "start", days: -7 });
    expect(ruleFrom("on", 5)).toEqual({ anchor: "start", days: 0 });
    expect(ruleFrom("month", 40)).toEqual({ anchor: "month", days: 28 });
    expect(whenOf({ anchor: "start", days: -3 })).toBe("before");
    expect(whenOf({ anchor: "start", days: 2 })).toBe("after");
  });
  it("checks the schedule like the server", () => {
    expect(scheduleProblem([])).toBeNull();
    expect(scheduleProblem([{ anchor: "sent", days: 0, kind: "pct", value: 30 }])).toMatch(
      /الباقي/,
    );
    expect(
      scheduleProblem([
        { anchor: "sent", days: 0, kind: "pct", value: 60 },
        { anchor: "start", days: 0, kind: "pct", value: 50 },
      ]),
    ).toMatch(/100/);
    expect(
      scheduleProblem([
        { anchor: "sent", days: 0, kind: "pct", value: 50 },
        { anchor: "start", days: 0, kind: "pct", value: 50 },
      ]),
    ).toBeNull();
  });
});
