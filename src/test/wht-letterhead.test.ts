import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x/${p}` } }) }),
    },
  },
}));

import { DEFAULT_COMPANY, type Company } from "@/features/company/api";
import { letterhead, letterheadGaps, letterheadInput } from "@/features/wht/letterhead";
import { noticeData, noticeWordParts, type WhtNotice } from "@/features/wht/model";

const base: Company = {
  ...DEFAULT_COMPANY,
  name: "لوكيشن ترافيل",
  legal_name: "",
  address: "عمارات العبور",
  email: "a@b.c",
  phone: "0100",
  logo_path: "company/logo.jpg",
};

describe("«إشعار خصم» letterhead (owner 2026-12-18)", () => {
  it("writes the amount like the company's paper", () => {
    expect(noticeWordParts(2755.78)).toEqual({
      pounds: "فقط وقدره ألفان وسبعمائة وخمسة وخمسون جنيهاً",
      piasters: "100/78",
    });
    expect(noticeWordParts(104720).piasters).toBeNull();
    expect(noticeWordParts(10.05).piasters).toBe("100/05");
  });
  it("falls back to the company profile when nothing was typed", () => {
    const h = letterhead(base);
    expect(h.name).toBe("لوكيشن ترافيل");
    expect(h.city).toBe("القاهرة");
    expect(h.footer).toEqual(["عمارات العبور", "a@b.c", "Tel: 0100"]);
    expect(h.fallbackLogo).toBe("https://x/company/logo.jpg");
    expect(h.qr).toBe("");
  });
  it("uses the notice's own data when typed", () => {
    const c: Company = {
      ...base,
      wht_notice: {
        name: "شركة الوكيشن للتسويق الفندقي",
        commercial_registration: "176910",
        tax_id: "658/349/295",
        footer: "32 El Obour Building\n\n www.x.com / info@x.com ",
        qr: "https://www.x.com",
        logo_path: "notice/logo-1.png",
        signature_path: "notice/signature-1.png",
        stamp_path: "notice/stamp-1.png",
      },
    };
    const h = letterhead(c);
    expect(h.name).toBe("شركة الوكيشن للتسويق الفندقي");
    expect(h.cr).toBe("176910");
    expect(h.taxId).toBe("658/349/295");
    expect(h.footer).toEqual(["32 El Obour Building", "www.x.com / info@x.com"]);
    expect(h.fallbackLogo).toBeNull();
    expect(h.stampPath).toBe("notice/stamp-1.png");
    expect(letterheadInput({ wht_notice: null as never }).name).toBe("");
  });
  it("lists what a proper notice is missing", () => {
    expect(letterheadGaps({ cr: "", taxId: "" }, "")).toHaveLength(3);
    expect(letterheadGaps({ cr: "1", taxId: "2" }, "3")).toHaveLength(0);
  });
  it("keeps the supplier on a notice so his tax number can be typed", () => {
    const n = {
      party_id: "p1",
      no: "2026/0001",
      issued_at: "2026-12-18T10:00:00Z",
      scope: "booking",
      reservation_ref: "R26-1",
      amount: 1,
      gross: 2,
      base: 1,
      rate: 3,
      supplier_name: "س",
      supplier_tax_id: "",
      status: "final",
      entries: [],
    } as unknown as WhtNotice;
    expect(noticeData(n).partyId).toBe("p1");
  });
});
