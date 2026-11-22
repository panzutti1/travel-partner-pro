import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn/${p}` } }) }),
    },
    from: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
  },
}));

import {
  amountWords,
  docFileName,
  docLines,
  docMessage,
  docTotals,
  numberWords,
  receivers,
  stayOf,
  voucherWarning,
  waLink,
  waNumber,
} from "@/features/documents/model";
import { SAMPLE_BOOKING as b } from "@/features/documents/sample";
import { DocSheet, inkOn, shortDate } from "@/features/documents/Sheets";
import { TripVoucherSheet } from "@/features/documents/TripVoucher";
import { DEFAULT_COMPANY, type Company } from "@/features/company/api";
import type { BookingDetail } from "@/features/hotel-bookings/api";

const company: Company = {
  ...DEFAULT_COMPANY,
  name: "النيل للسياحة",
  logo_path: "company/logo.png",
  brand_color: "#0E6B73",
  phone: "0225551234",
  tax_id: "123-456",
  bank_details: [{ bank: "CIB", holder: "النيل", number: "1000", iban: "EG00", currency: "EGP" }],
  voucher_notes: "الدخول من 2 ظهرًا",
};

describe("amounts in words", () => {
  it("reads whole numbers the Egyptian-Arabic way", () => {
    expect(numberWords(0)).toBe("صفر");
    expect(numberWords(25)).toBe("خمسة وعشرون");
    expect(numberWords(1250)).toBe("ألف ومائتان وخمسون");
    expect(numberWords(2000)).toBe("ألفان");
    expect(numberWords(5000)).toBe("خمسة آلاف");
    expect(numberWords(41100)).toBe("واحد وأربعون ألف ومائة");
    expect(numberWords(100000)).toBe("مائة ألف");
    expect(numberWords(3500000)).toBe("ثلاثة ملايين وخمسمائة ألف");
  });
  it("adds the currency and the piastres", () => {
    expect(amountWords(20000, "EGP")).toBe("فقط عشرون ألف جنيه مصري لا غير");
    expect(amountWords(150.5, "EGP")).toBe("فقط مائة وخمسون جنيه مصري وخمسون قرش لا غير");
    expect(amountWords(12, "USD")).toBe("فقط اثنا عشر دولار أمريكي لا غير");
  });
});

describe("WhatsApp", () => {
  it("turns Egyptian mobiles into international numbers", () => {
    expect(waNumber("01001234567")).toBe("201001234567");
    expect(waNumber("+20 100 123 4567")).toBe("201001234567");
    expect(waNumber("00966501234567")).toBe("966501234567");
    expect(waNumber("123")).toBeNull();
    expect(waNumber(null)).toBeNull();
  });
  it("builds the chat link with the message", () => {
    expect(waLink("01001234567", "أهلاً")).toBe(
      `https://wa.me/201001234567?text=${encodeURIComponent("أهلاً")}`,
    );
    expect(waLink(null, "x")).toBe("https://wa.me/?text=x");
  });
  it("writes a message for each document", () => {
    const v = docMessage("voucher", b, "النيل", shortDate);
    expect(v).toContain("أهلاً أحمد سمير");
    expect(v).toContain("R26-00102");
    expect(v).toContain("رقم التأكيد: HC-77");
    expect(v.endsWith("— النيل")).toBe(true);
    expect(docMessage("invoice", b, "النيل", shortDate)).toContain("المتبقي 21,100 EGP");
    expect(docMessage("receipt", b, "النيل", shortDate, b.payments[0])).toContain(
      "استلمنا 20,000 EGP",
    );
  });
});

describe("document lines", () => {
  it("outside hotel: the hotel's name and one line per room type at its stay price", () => {
    const ext = {
      ...b,
      kind: "service",
      due: 900000 + 6000,
      addons: null,
      service: {
        ...(b.service ?? {}),
        kind: "hotel",
        title: "فندق رواية أكوا بارك — الغردقة",
        persons: 1,
        details: {
          hotel_name: "رواية أكوا بارك",
          nights: 3,
          weekend_nights: 1,
          meal_plan: "AI",
          children: 2,
          children_sell: 6000,
          room_lines: [
            { room: "دبل", qty: 20, sell_night: 7000, sell_weekend: 10000 },
            { room: "تربل", qty: 14, sell_night: 10000 },
          ],
        },
      },
    } as unknown as BookingDetail;
    const lines = docLines(ext);
    expect(lines.map((l) => [l.description, l.qty, l.unit, l.total])).toEqual([
      ["غرف دبل — رواية أكوا بارك", 20, 24000, 480000],
      ["غرف تربل — رواية أكوا بارك", 14, 30000, 420000],
      ["أطفال — رواية أكوا بارك", 2, 3000, 6000],
    ]);
    expect(lines.some((l) => /خارجي|داخلي/.test(l.description))).toBe(false);
    // the booking row of an outside hotel has one date and 0 nights: the paper reads the hotel's own stay
    expect(
      stayOf({
        ...ext,
        nights: 0,
        check_out: ext.check_in,
        service: {
          ...ext.service!,
          details: { ...ext.service!.details, check_in: "2026-11-22", check_out: "2026-11-25" },
        },
      } as BookingDetail),
    ).toMatchObject({ checkIn: "2026-11-22", checkOut: "2026-11-25", nights: 3, meal: "AI" });
  });

  it("hotel: one priced line per room type, selling prices only", () => {
    const lines = docLines(b);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      description: "غرف دبل — Steigenberger Aldau",
      qty: 2,
      unit: 13700,
      total: 27400,
    });
    expect(lines[0]?.detail).toBe("3 ليالي · نصف إقامة");
    expect(docTotals(b)).toEqual({ total: 41100, paid: 20000, remaining: 21100 });
    expect(receivers(b)).toEqual(["أحمد سمير", "منى علي", "عائلة حسن"]);
  });
  it("service: one line, price per person from the booking total", () => {
    const s: BookingDetail = {
      ...b,
      kind: "service",
      due: 33000,
      service: {
        kind: "flight",
        title: "طيران القاهرة ← جدة",
        date: "2026-11-09",
        details: { from: "القاهرة", to: "جدة", flight_no: "MS 669" },
        persons: 3,
        guest_names: ["كريم", "هبة", "يوسف"],
        sell: 11000,
        cost: null,
        supplier: { id: "s", name: "مصر للطيران", phone: null },
      },
    };
    expect(docLines(s)).toEqual([
      {
        description: "طيران — طيران القاهرة ← جدة",
        detail: "القاهرة ← جدة",
        qty: 3,
        unit: 11000,
        total: 33000,
      },
    ]);
    expect(receivers(s)).toEqual(["كريم", "هبة", "يوسف"]);
  });
  it("voucher warns until the hotel confirms", () => {
    expect(voucherWarning(b)).toBeNull();
    expect(voucherWarning({ ...b, stage: "hotel_confirmation" })).toBe("غير مؤكد بعد");
    expect(voucherWarning({ ...b, hotel_confirmation_no: "" })).toBe("غير مؤكد بعد");
    expect(voucherWarning({ ...b, stage: "cancelled" })).toBe("ملغى");
  });
  it("ASCII file names", () => {
    expect(docFileName("voucher", "R26-00102")).toBe("Voucher-R26-00102.pdf");
    expect(docFileName("invoice", "R26-00102", "all")).toBe("Statement-of-Account-R26-00102-all.pdf");
    expect(docFileName("receipt", "R26-00102", "RC26-00040")).toBe(
      "Receipt-R26-00102-RC26-00040.pdf",
    );
  });
  it("text colour on the brand colour stays readable", () => {
    expect(inkOn("#1F4A33")).toBe("#ffffff");
    expect(inkOn("#C6EE6A")).toBe("#14201A");
  });
});

const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe("document sheets", () => {
  it("voucher: company letterhead, confirmation number, rooms, receivers and prices", () => {
    wrap(<DocSheet kind="voucher" b={b} company={company} />);
    expect(screen.getByText("النيل للسياحة")).toBeInTheDocument();
    expect(screen.getByText("HC-77")).toBeInTheDocument();
    expect(screen.getAllByText("أحمد سمير").length).toBeGreaterThan(0);
    expect(screen.getAllByText("منى علي").length).toBeGreaterThan(0);
    expect(screen.getByText("الدخول من 2 ظهرًا")).toBeInTheDocument();
    expect(screen.getByText(/بطاقة ضريبية 123-456/)).toBeInTheDocument();
    expect(screen.getAllByText("41,100.00 EGP").length).toBeGreaterThan(0);
    expect(screen.getByText("21,100.00 EGP")).toBeInTheDocument();
    expect(document.querySelector("img")?.getAttribute("src")).toBe("https://cdn/company/logo.png");
  });
  it("voucher without prices (for the hotel / supplier)", () => {
    wrap(<TripVoucherSheet list={[b]} company={company} prices={false} />);
    expect(screen.queryByText(/41,100/)).toBeNull();
    expect(screen.getByText("HC-77")).toBeInTheDocument();
  });
  it("invoice (بيان حساب): lines, paid, remaining in words and the bank account", () => {
    wrap(<DocSheet kind="invoice" b={b} company={company} />);
    expect(screen.getByText("بيان حساب")).toBeInTheDocument();
    expect(screen.getByText("27,400")).toBeInTheDocument();
    expect(screen.getByText("المتبقي")).toBeInTheDocument();
    expect(screen.getByText("فقط واحد وعشرون ألف ومائة جنيه مصري لا غير")).toBeInTheDocument();
    expect(screen.getByText("EG00")).toBeInTheDocument();
  });
  it("receipt: amount in words, transfer number and signatures", () => {
    wrap(<DocSheet kind="receipt" b={b} company={company} payment={b.payments[0]} />);
    expect(screen.getByText("إيصال استلام مبلغ")).toBeInTheDocument();
    expect(screen.getByText("فقط عشرون ألف جنيه مصري لا غير")).toBeInTheDocument();
    expect(screen.getByText("FT2630155872")).toBeInTheDocument();
    expect(screen.getByText("توقيع المستلم")).toBeInTheDocument();
  });
});
