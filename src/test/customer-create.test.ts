import { describe, expect, it } from "vitest";
import { EMPTY_EXTRA, extraCount, extraPayload, extraProblem } from "@/features/customers/create";

describe("new customer data", () => {
  const x = {
    ...EMPTY_EXTRA,
    email: " Info@Nile.EG ",
    tax_id: "123",
    contact_name: "م. سامي",
    address: " القاهرة ",
  };
  it("sends only typed fields; company fields only for organisations", () => {
    expect(extraPayload("authority", x)).toEqual({
      email: "info@nile.eg",
      tax_id: "123",
      contact_name: "م. سامي",
      address: "القاهرة",
    });
    expect(extraPayload("individual", x)).toEqual({ email: "info@nile.eg", address: "القاهرة" });
    expect(extraCount("company", x)).toBe(4);
  });
  it("checks e-mail and numbers", () => {
    expect(extraProblem("company", x)).toBe("");
    expect(extraProblem("company", { ...x, email: "nile" })).toBe("الإيميل مش مكتوب صح");
    expect(extraProblem("individual", { ...x, phone2: "12" })).toBe("الرقم التاني مش صحيح");
    expect(extraProblem("company", { ...x, contact_phone: "55" })).toBe("رقم المسؤول مش صحيح");
    expect(extraProblem("individual", { ...x, contact_phone: "55" })).toBe("");
  });
});
