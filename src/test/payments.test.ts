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
  restorePay,
  REST_WAYS,
  restWays,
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
  it("the supplier may collect up to the price on any booking (owner 2026-11-22)", () => {
    expect(termsLimits(terms, 2000)).toEqual({
      prepayMin: 400,
      later: 2000,
      hotelMax: 2000,
      arrival: true,
      hotel: true,
    });
    expect(termsLimits(null, 2000)).toEqual({
      prepayMin: 0,
      later: 2000,
      hotelMax: 2000,
      arrival: true, // on arrival into any cashbox, terms or not (owner 2026-12-05)
      hotel: true,
    });
    expect(planProblem(terms, 2000, 900, 700)).toBeNull();
    expect(planProblem(terms, 2000, 1000, 1100)).toMatch(/أكبر من سعر الحجز/);
    expect(planProblem(terms, 2000, 0, 2100)).toMatch(/أقصى مبلغ عند المورد/);
    expect(planProblem(null, 2000, 0, 2000)).toBeNull();
    expect(planProblem(null, 2000, 100, 0)).toBeNull();
    expect(planProblem({ ...terms, arrival_account_id: null }, 2000, 100, 0)).toBeNull();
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

  it("any amount now; the rest on arrival on a date", () => {
    const pay = {
      ...emptyPay(),
      now: true,
      transfer: { amount: "100", account: "bank", method: "m", ref: "TRX1" },
      restWay: "arrival" as const,
      dueDate: "2027-01-01",
      arrivalBox: "cairo",
    };
    const rows = linePays([line], pax, lookup);
    expect(payProblem(rows, { ...pay, arrivalBox: "" }, "EGP", 0, undefined, "2026-11-12")).toMatch(
      /أنهي خزنة|اختار الخزنة/,
    );
    expect(rows[0]).toMatchObject({ total: 2000, arrivalOk: true, hotelCap: 2000 });
    const s = paySummary(rows, pay, "EGP", 0);
    expect(s).toMatchObject({ now: 100, rest: 1900, arrival: 1900, hotel: 0, later: 0 });
    expect(payProblem(rows, pay, "EGP", 0, undefined, "2026-11-12")).toBeNull();
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer: { mode: "existing", id: "c1", name: "منى", phone: "01001112233" },
      pax,
      lines: [line],
      pay: payPayload(rows, pay, "EGP", 0, { transfer: 1, cash: 1 }, "cash"),
    }) as Record<string, unknown>;
    expect((p["lines"] as Record<string, unknown>[])[0]!["payment"]).toEqual({
      arrival: 1900,
      hotel: 0,
      box: "cairo",
    });
    expect(p["payment"]).toEqual({
      payments: [{ account_id: "bank", method_id: "m", amount: 100, transfer_ref: "TRX1" }],
      due_date: "2027-01-01",
      rest_way: "arrival",
    });
  });

  it("the rest may all be collected at the supplier (owner 2026-11-22)", () => {
    const pay = {
      ...emptyPay(),
      now: true,
      cash: { amount: "500", account: "box", receiver: "أحمد" },
      restWay: "hotel" as const,
      dueDate: "2027-01-01",
    };
    const s = paySummary(linePays([line], pax, lookup), pay, "EGP", 0);
    expect(s).toMatchObject({ rest: 1500, hotel: 1500, later: 0 });
  });

  it("pay later: only a date", () => {
    const rows = linePays([line], pax, lookup);
    const later = { ...emptyPay(), transfer: { amount: "100", account: "", method: "", ref: "" } };
    expect(payProblem(rows, later, "EGP", 0)).toMatch(/هيدفع إمتى/);
    const dated = { ...later, dueDate: "2026-11-01" };
    expect(payProblem(rows, dated, "EGP", 0, undefined, "2026-11-12")).toMatch(/النهارده/);
    const ok = { ...later, dueDate: "2026-11-20" };
    expect(payProblem(rows, ok, "EGP", 0, undefined, "2026-11-12")).toBeNull();
    expect(payPayload(rows, ok, "EGP", 0, { transfer: 1, cash: 1 }, "cash")).toEqual({
      lines: {},
      group: { payments: [], due_date: "2026-11-20", rest_way: "" },
    });
  });

  it("checks the payment before booking", () => {
    const rows = linePays([line], pax, lookup);
    const nothing = { ...emptyPay(), now: true };
    expect(payProblem(rows, nothing, "EGP", 0)).toMatch(/أي مبلغ/);
    const noRef = {
      ...emptyPay(),
      now: true,
      transfer: { amount: "100", account: "bank", method: "m", ref: "" },
    };
    expect(payProblem(rows, noRef, "EGP", 0)).toMatch(/رقم التحويل/);
    const tooMuch = { ...emptyPay(), now: true, balance: "500" };
    expect(payProblem(rows, tooMuch, "EGP", 300)).toMatch(/رصيد العميل/);
    const cash = {
      ...emptyPay(),
      now: true,
      cash: { amount: "1400", account: "box", receiver: "" },
    };
    expect(payProblem(rows, cash, "EGP", 0)).toMatch(/مستلم/);
    const named = { ...cash, cash: { ...cash.cash, receiver: "أحمد" } };
    expect(payProblem(rows, named, "EGP", 0)).toMatch(/إزاي/);
    const way = { ...named, restWay: "transfer" as const };
    expect(payProblem(rows, way, "EGP", 0)).toMatch(/تاريخ دفع الباقي/);
    // more than the booking is fine now (owner 2026-12-08): the extra is his balance
    const over = { ...named, cash: { ...named.cash, amount: "2500" } };
    expect(payProblem(rows, over, "EGP", 0)).toBeNull();
    expect(paySummary(rows, over, "EGP", 0)).toMatchObject({ now: 2500, rest: 0, extra: 500 });
    const full = { ...named, cash: { ...named.cash, amount: "2000" } };
    expect(payProblem(rows, full, "EGP", 0)).toBeNull();
  });

  it("arrival and the supplier on every service, terms or not (owner 2026-12-05)", () => {
    const none: TermsLookup = { hotels: {}, parties: {}, cashboxes: [] };
    expect(restWays(linePays([line], pax, none), "EGP").map((w) => w.key)).toEqual([
      "transfer",
      "cash",
      "arrival",
      "hotel",
    ]);
    expect(restWays(linePays([line], pax, lookup), "EGP").map((w) => w.key)).toEqual([
      "transfer",
      "cash",
      "arrival",
      "hotel",
    ]);
  });

  it("«عند المورد» shows before the price is typed too (owner 2026-11-27)", () => {
    const none: TermsLookup = { hotels: {}, parties: {}, cashboxes: [] };
    const rows = linePays([line], pax, none).map((r) => ({ ...r, total: 0, hotelCap: 0 }));
    expect(restWays(rows, "EGP").map((w) => w.key)).toContain("hotel");
    // the booking's older debt alone (adding services) is not paid at a new supplier
    const before = [
      { key: -1, total: 500, currency: "EGP", terms: null, arrivalOk: false, hotelCap: 0 },
    ];
    expect(restWays(before, "EGP").map((w) => w.key)).not.toContain("hotel");
  });

  it("an old draft keeps working", () => {
    expect(restorePay({ balance: "5" } as never)).toMatchObject({
      now: false,
      balance: "5",
      dueDate: "",
      restWay: "",
    });
  });
  it("«عند المورد» paid now (owner 2026-12-08)", () => {
    const rows = linePays([line], pax, lookup);
    const atSup = { ...emptyPay(), now: true, supplier: { amount: "2500" } };
    // the whole booking (2,000) paid there + 500 more = his balance; nothing left, no date needed
    expect(payProblem(rows, atSup, "EGP", 0)).toBeNull();
    expect(paySummary(rows, atSup, "EGP", 0)).toMatchObject({
      supplier: 2500,
      rest: 0,
      extra: 500,
    });
    const pp = payPayload(rows, atSup, "EGP", 0, { transfer: 1, cash: 1 }, "cash");
    expect(pp.lines[line.key]).toEqual({ arrival: 0, hotel: 2000, supplier_now: 2500 });
    expect(pp.group).toEqual({ payments: [], due_date: "", rest_way: "" });
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer: { mode: "existing", id: "c1", name: "منى", phone: "01001112233" },
      pax,
      lines: [line],
      pay: pp,
    }) as Record<string, unknown>;
    expect((p["lines"] as Record<string, unknown>[])[0]!["payment"]).toEqual({
      arrival: 0,
      hotel: 2000,
      supplier_now: 2500,
    });

    // part there now + cash, the rest at the supplier later (owner 2026-12-08: «اعمل»)
    const part = {
      ...emptyPay(),
      now: true,
      supplier: { amount: "500" },
      cash: { amount: "500", account: "box", receiver: "أحمد" },
      restWay: "hotel" as const,
      dueDate: "2027-01-01",
    };
    expect(payProblem(rows, part, "EGP", 0)).toBeNull();
    expect(paySummary(rows, part, "EGP", 0)).toMatchObject({ now: 1000, rest: 1000, hotel: 1000 });
    expect(
      payPayload(rows, part, "EGP", 0, { transfer: 1, cash: 1 }, "cash").lines[line.key],
    ).toEqual({
      arrival: 0,
      hotel: 1500,
      supplier_now: 500,
    });
    const byTransfer = { ...part, restWay: "transfer" as const };
    expect(
      payPayload(rows, byTransfer, "EGP", 0, { transfer: 1, cash: 1 }, "cash").lines[line.key],
    ).toEqual({
      arrival: 0,
      hotel: 500,
      supplier_now: 500,
    });
  });

  it("«كاش» is called «كاش» (owner 2026-12-08)", () => {
    expect(REST_WAYS.find((w) => w.key === "cash")?.label).toBe("كاش");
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
      "الباقي بعد المغادرة بيومين",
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
