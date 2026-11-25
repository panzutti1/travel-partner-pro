import { describe, expect, it } from "vitest";
import {
  AUTO_KINDS,
  KIND_LABEL,
  KIND_SIDE,
  attachmentName,
  emailText,
  readEmails,
  type EmailKind,
} from "@/features/email/model";

const ALL = Object.keys(KIND_SIDE) as EmailKind[];

describe("email texts", () => {
  it("has a subject, a greeting and a signature for every case in both languages", () => {
    for (const kind of ALL)
      for (const lang of ["ar", "en"] as const) {
        const t = emailText({ kind, lang, company: "LOCATION TRAVEL", party: "روز ترافيل", ref: "R26-00779" });
        expect(t.subject.length, `${kind} ${lang}`).toBeGreaterThan(5);
        expect(t.body).toContain("روز ترافيل");
        expect(t.body).toContain("LOCATION TRAVEL");
        expect(t.body).not.toMatch(/undefined|null/);
      }
  });

  it("names the booking, the receiver and the payment date for the customer", () => {
    const t = emailText({
      kind: "invoice",
      lang: "ar",
      company: "لوكيشن",
      party: "شركة النور",
      ref: "R26-00779",
      receiver: "أحمد علي",
      service: "فندق ستيلا، من 3 ديسمبر 2026 إلى 6 ديسمبر 2026",
      dueDate: "1 ديسمبر 2026",
    });
    expect(t.subject).toBe("بيان حساب الحجز رقم R26-00779 — لوكيشن");
    expect(t.body).toContain("السادة / شركة النور المحترمين،");
    expect(t.body).toContain("باسم مستلم الخدمة: أحمد علي");
    expect(t.body).toContain("فندق ستيلا");
    expect(t.body).toContain("في موعد أقصاه 1 ديسمبر 2026");
  });

  it("an individual is addressed personally; the receiver isn't repeated when it is the same person", () => {
    const t = emailText({
      kind: "voucher",
      lang: "ar",
      company: "لوكيشن",
      party: "محمد سامي",
      individual: true,
      receiver: "محمد سامي",
      ref: "R1",
      docNo: "V26-00012",
      link: "https://x/v/abc",
    });
    expect(t.body).toContain("الأستاذ/ة محمد سامي");
    expect(t.body).not.toContain("مستلم الخدمة");
    expect(t.body).toContain("https://x/v/abc");
    expect(t.subject).toContain("V26-00012");
  });

  it("doesn't promise an attachment that isn't there", () => {
    const withFile = emailText({ kind: "payment", lang: "ar", company: "C", party: "P", attached: true });
    const without = emailText({ kind: "payment", lang: "ar", company: "C", party: "P", attached: false });
    expect(withFile.body).toContain("مرفق");
    expect(without.body).not.toContain("مرفق");
  });

  it("supplier emails carry the confirmation number and the upload link", () => {
    const t = emailText({
      kind: "supplier_cancellation",
      lang: "en",
      company: "LOCATION TRAVEL",
      party: "Stella Hotel",
      ref: "R26-1",
      confirmation: "88231",
    });
    expect(t.subject).toContain("88231");
    expect(t.body).toContain("Dear Stella Hotel,");
    const r = emailText({
      kind: "supplier_request",
      lang: "ar",
      company: "C",
      party: "فندق",
      ref: "R26-1",
      link: "https://x/s/tok",
    });
    expect(r.body).toContain("https://x/s/tok");
    expect(KIND_SIDE.supplier_request).toBe("supplier");
  });

  it("uses the company signature when one is set", () => {
    const t = emailText({ kind: "statement", lang: "ar", company: "C", party: "P", signature: "قسم الحسابات\n01000000000" });
    expect(t.body.endsWith("قسم الحسابات\n01000000000")).toBe(true);
  });

  it("every automatic kind has a label", () => {
    for (const k of AUTO_KINDS) expect(KIND_LABEL[k]).toBeTruthy();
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
