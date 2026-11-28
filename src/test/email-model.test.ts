import { describe, expect, it } from "vitest";
import {
  KIND_LABEL,
  KIND_SIDE,
  attachmentName,
  emailText,
  greeting,
  readEmails,
  withWord,
  type EmailKind,
} from "@/features/email/model";

const ALL = Object.keys(KIND_SIDE) as EmailKind[];
const co = { name: "روز ترافيل" };

describe("greeting (owner 2026-11-25)", () => {
  it("company: السادة الأفاضل / شركة …, keeping a name that already says it", () => {
    expect(greeting({ name: "جي بي اس" }, "ar")).toBe("السادة الأفاضل / شركة جي بي اس");
    expect(greeting({ name: "شركة السويس للزيت", orgKind: "company" }, "ar")).toBe(
      "السادة الأفاضل / شركة السويس للزيت",
    );
  });
  it("authority: السادة الأفاضل / هيئة …", () => {
    expect(greeting({ name: "الرقابة المالية", orgKind: "authority" }, "ar")).toBe(
      "السادة الأفاضل / هيئة الرقابة المالية",
    );
    expect(greeting({ name: "وزارة الاسكان", orgKind: "authority" }, "ar")).toBe(
      "السادة الأفاضل / وزارة الاسكان",
    );
  });
  it("individual: السيد الفاضل / …", () => {
    expect(greeting({ name: "معاذ وائل", individual: true }, "ar")).toBe("السيد الفاضل / معاذ وائل");
  });
  it("a hotel is greeted by the hotel's name", () => {
    expect(greeting({ name: "x", supplier: true, hotel: "ستيلا دي ماري" }, "ar")).toBe(
      "السادة الأفاضل / فندق ستيلا دي ماري",
    );
    expect(withWord("Hotel Stella", "فندق")).toBe("Hotel Stella");
  });
});

describe("email texts", () => {
  it("every case has a subject, a greeting and a closing in both languages", () => {
    for (const kind of ALL)
      for (const lang of ["ar", "en"] as const) {
        const t = emailText({ kind, lang, company: "LOCATION TRAVEL", to: co, ref: "R26-00779" });
        expect(t.subject.length, `${kind} ${lang}`).toBeGreaterThan(5);
        expect(t.body).toContain("روز ترافيل");
        expect(t.body).toContain("LOCATION TRAVEL");
        expect(t.body).not.toMatch(/undefined|null/);
        expect(KIND_LABEL[kind]).toBeTruthy();
      }
  });

  it("several papers in one email are named together", () => {
    const t = emailText({
      kind: "documents",
      lang: "ar",
      company: "لوكيشن",
      to: { name: "جي بي اس" },
      ref: "R26-00779",
      receiver: "أحمد علي",
      service: "فندق ستيلا، من 3 ديسمبر 2026 إلى 6 ديسمبر 2026",
      docs: ["quote", "voucher", "invoice"],
      dueDate: "1 ديسمبر 2026",
      docNo: "V26-00012",
    });
    expect(t.body).toContain("السادة الأفاضل / شركة جي بي اس");
    expect(t.body).toContain("قسيمة الخدمة (الفاوتشر)، بيان الحساب وعرض السعر");
    expect(t.body).toContain("باسم مستلم الخدمة: أحمد علي");
    expect(t.body).toContain("رقم V26-00012");
    expect(t.body).toContain("في موعد أقصاه 1 ديسمبر 2026");
    expect(t.subject).toContain("R26-00779");
  });

  it("the supplier's request carries the whole booking", () => {
    const t = emailText({
      kind: "supplier_request",
      lang: "ar",
      company: "C",
      to: { name: "شركة الوسيط", supplier: true },
      ref: "R26-1",
      details: "رقم الحجز: R26-1\nالدخول: 3 ديسمبر\nالغرف:\n• 2 × دبل — أحمد",
      link: "https://x/s/tok",
    });
    expect(t.body).toContain("نرجو التكرم بتأكيد الحجز التالي");
    expect(t.body).toContain("• 2 × دبل — أحمد");
    expect(t.body).toContain("https://x/s/tok");
  });

  it("a payment advice gives the amount and the transfer number, no picture", () => {
    const t = emailText({
      kind: "supplier_payment",
      lang: "ar",
      company: "C",
      to: { name: "فندق النيل", supplier: true },
      amount: "25,000 EGP",
      transferNo: "FT2611250001",
      date: "25 نوفمبر 2026",
      account: "بنك مصر — حساب ينتهي بـ 4417",
      ref: "R26-9",
    });
    expect(t.subject).toContain("25,000 EGP");
    expect(t.body).toContain("رقم التحويل: FT2611250001");
    expect(t.body).toContain("حساب ينتهي بـ 4417");
    expect(t.body).not.toContain("مرفق");
  });

  it("the whole account: statement + request", () => {
    const t = emailText({
      kind: "statement",
      lang: "ar",
      company: "C",
      to: { name: "النور", orgKind: "company" },
      docs: ["statement", "collection"],
      amount: "40,000 EGP",
      period: "من 1 أكتوبر إلى 25 نوفمبر 2026",
    });
    expect(t.body).toContain("كشف الحساب وخطاب المطالبة بالسداد");
    expect(t.body).toContain("40,000 EGP");
  });

  it("uses the company signature when one is set", () => {
    const t = emailText({ kind: "invoice", lang: "ar", company: "C", to: co, signature: "قسم الحجوزات" });
    expect(t.body.endsWith("قسم الحجوزات")).toBe(true);
  });
});

describe("addresses", () => {
  it("reads several addresses, any separator, once each", () => {
    expect(readEmails("A@x.com, b@y.org; a@x.com  c@z.eg،d@w.co")).toEqual({
      ok: ["a@x.com", "b@y.org", "c@z.eg", "d@w.co"],
      bad: [],
    });
  });
  it("reports a wrong one", () => {
    expect(readEmails("good@x.com, nope@, ")).toEqual({ ok: ["good@x.com"], bad: ["nope@"] });
  });
  it("attachment names keep Arabic, end in .pdf and lose path characters", () => {
    expect(attachmentName("روز / ترافيل: كشف")).toBe("روز - ترافيل- كشف.pdf");
    expect(attachmentName("Statement-of-Account-R1.pdf")).toBe("Statement-of-Account-R1.pdf");
  });
});
