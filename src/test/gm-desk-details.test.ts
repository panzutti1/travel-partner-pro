import { describe, expect, it } from "vitest";
import { forGm, toItems } from "@/features/gm/approvals";
import { detailFacts } from "@/features/gm/details";
import type { GmInbox } from "@/features/gm/api";
import type { TransferRequest } from "@/features/transfer-requests/api";

const inbox = {
  transfers: [
    {
      id: "t1",
      ref: "TR26-00009",
      purpose: "supplier_deposit",
      category: "",
      amount: 5000,
      currency: "EGP",
      description: "عربون فندق",
      payee: null,
      bank: null,
      source: "البنك",
      party: "نيو ستيب",
      party_id: "p1",
      booking: "R26-00038",
      reservation_id: "r1",
      by: "دعاء",
      at: "2026-12-11T07:00:00Z",
    },
  ],
  checks: [
    {
      doc: "d1",
      kind: "transfer",
      ref: "RC26-00050",
      amount: 3000,
      currency: "EGP",
      account: "CIB شركة",
      method: "تحويل بنكي",
      transfer_ref: "778899",
      doc_date: "2026-12-10",
      customer: "مدرسة نيو سمارت",
      booking: "R26-00038",
      reservation_id: "r1",
      by: "دعاء",
      at: "2026-12-10T10:00:00Z",
      custodian: null,
    },
  ],
  leaves: [
    {
      id: "l1",
      kind: "annual",
      from: "2026-12-14",
      to: "2026-12-15",
      days: 2,
      reason: "سفر",
      who: "هاجر احمد",
      user_id: "u1",
      at: "2026-12-11T06:30:00Z",
      manager: "عاطف",
    },
  ],
  attendance: [
    {
      id: "a1",
      day: "2026-12-11",
      who: "مارينا",
      user_id: "u2",
      in_at: "2026-12-11T07:40:00Z",
      in_reason: "زحمة",
      in_distance: 820,
      out_at: null,
      out_reason: null,
      out_distance: null,
      manager: null,
    },
  ],
} as unknown as GmInbox;

const facts = (cat: string, full?: TransferRequest) => {
  const it = toItems(inbox).find((x) => x.cat === cat)!;
  return Object.fromEntries(detailFacts(it, full).map((f) => [f.k, f.v]));
};

describe("GM desk — full details of every request (owner 2026-12-11)", () => {
  it("leaves and attendance now wait on «كل اللي مستنيك» too", () => {
    const cats = forGm(toItems(inbox)).map((x) => x.cat);
    expect(cats).toContain("leaves");
    expect(cats).toContain("attendance");
  });

  it("a leave says who, which kind, from which day to which day, how many days", () => {
    const f = facts("leaves");
    expect(f["الموظف"]).toBe("هاجر احمد");
    expect(f["نوع الإجازة"]).toBe("سنوية");
    expect(f["من يوم"]).toBe("2026-12-14");
    expect(f["لحد يوم"]).toBe("2026-12-15");
    expect(f["عدد الأيام"]).toBe("2 يوم");
    expect(f["المدير المباشر"]).toBe("عاطف");
  });

  it("a transfer check carries the transfer number, the account and the customer", () => {
    const f = facts("checks");
    expect(f["رقم التحويل"]).toBe("778899");
    expect(f["اتحول على حساب"]).toBe("CIB شركة");
    expect(f["من العميل"]).toBe("مدرسة نيو سمارت");
    expect(f["على الحجوزات"]).toBe("R26-00038");
    expect(f["مين يأكد"]).toBe("إنت أو الحسابات");
  });

  it("a transfer request says to whom, from where and the payee's bank account (finance's full row)", () => {
    const full = {
      id: "t1",
      purpose: "supplier_deposit",
      category: "",
      payee_name: "شركة نيو ستيب",
      payee_bank: "بنك مصر",
      payee_account: "1234567890",
      party_name: "نيو ستيب",
      source_kind: "bank",
      source_account_name: null,
      approved_account_name: null,
      booking_ref: "R26-00038",
      booking_title: "رحلة افريكانو بارك",
      available: 11000,
      refund_due: false,
      department: "الحجوزات",
    } as unknown as TransferRequest;
    const f = facts("transfers", full);
    expect(f["هيتحول لمين (المستفيد)"]).toBe("شركة نيو ستيب");
    expect(f["بنك المستفيد"]).toBe("بنك مصر");
    expect(f["رقم حساب المستفيد"]).toBe("1234567890");
    expect(f["هيتحول منين"]).toBe("البنك — الحسابات تحدد الحساب");
    expect(f["الحجز"]).toBe("R26-00038 — رحلة افريكانو بارك");
    expect(f["المتبقي للمورد على الحجز"]).toBe("EGP 11,000.00");
    expect(f["الطرف"]).toBe("نيو ستيب");
  });

  it("without finance's row the transfer still shows what the desk has", () => {
    const f = facts("transfers");
    expect(f["هيتحول لمين (المستفيد)"]).toBe("نيو ستيب");
    expect(f["هيتحول منين"]).toBe("البنك");
    expect(f["الحجز"]).toBe("R26-00038");
  });

  it("attendance shows the time, the excuse and the distance", () => {
    const f = facts("attendance");
    expect(f["حضر الساعة"]).toBe("09:40");
    expect(f["عذر الحضور"]).toBe("زحمة — بعيد عن الشركة 820 متر");
    expect(f["انصرف الساعة"]).toBeUndefined();
  });
});
