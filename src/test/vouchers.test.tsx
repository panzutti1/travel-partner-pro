import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn/${p}` } }) }),
    },
  },
}));

import { DEFAULT_COMPANY } from "@/features/company/api";
import {
  boardText,
  detailRows,
  guestTotals,
  roomRows,
  roomsSummary,
  verifyUrl,
  voucherFileName,
  voucherMessage,
  voucherNumber,
  type VLine,
  type Voucher,
} from "@/features/vouchers/model";
import { VoucherSheet, paginate, voucherBlocks } from "@/features/vouchers/VoucherSheet";

const line: VLine = {
  reservation_id: "r1",
  ref: "R26-00001",
  booking_kind: "hotel",
  service_kind: "hotel",
  stage: "confirmed",
  lead_guest: "Ahmed Samir",
  customer: { name: "Ahmed Samir", phone: "01000000000", individual: true },
  adults: 3,
  children: 1,
  child_ages: [7],
  guests: [],
  confirmation_no: "CN-77",
  start: "2026-12-05",
  end: "2026-12-08",
  nights: 3,
  meal_plan: "HB",
  hotel: {
    name: "Nile Palace",
    address: "Corniche",
    phone: "0225550000",
    city: "Luxor",
    stars: 5,
    check_in_time: "14:00",
    check_out_time: "12:00",
  },
  rooms: [
    {
      code: "DBL",
      name: "دبل",
      qty: 1,
      occupancy: 2,
      guest_names: ["Ahmed Samir + Mona Ali"],
      guest_notes: ["High floor"],
      child_ages: [[7]],
    },
    {
      code: "SGL",
      name: "سنجل",
      qty: 1,
      occupancy: 1,
      guest_names: ["Omar Samir"],
      guest_notes: [],
      child_ages: [],
    },
  ],
  rooms_text: "",
  included: ["Airport transfer"],
  service: null,
};
const voucher: Voucher = {
  id: "v1",
  number: "V26-00012",
  version: 2,
  kind: "hotel",
  status: "amended",
  lang: "en",
  token: "a".repeat(64),
  is_current: true,
  issued_at: "2026-11-15T10:00:00Z",
  extras: { nationality: "Egyptian", special_requests: "Twin beds" },
  terms: { cancellation: "Free until 7 days before arrival." },
  lead_guest: "Ahmed Samir",
  title: "Nile Palace",
  start: "2026-12-05",
  end: "2026-12-08",
  events: [],
  data: line,
};

describe("voucher model", () => {
  it("lays out one row per room with its guests and children", () => {
    const rows = roomRows(line.rooms, "en");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      no: 1,
      room: "Double",
      guests: "Ahmed Samir + Mona Ali",
      notes: "High floor",
      kids: [7],
    });
    expect(roomsSummary(line, "ar")).toBe("1 × دبل + 1 × سنجل");
  });
  it("names the board basis and counts guests", () => {
    expect(boardText("HB", "en")).toBe("Half Board (HB)");
    expect(guestTotals([line])).toEqual({ adults: 3, children: 1, ages: [7], total: 4 });
  });
  it("shows only whitelisted service details", () => {
    const rows = detailRows(
      { from: "Cairo", to: "Hurghada", trip: "round", seat_sell: 500, pnr: "XYZ" },
      "en",
    );
    expect(rows.map((r) => r[0])).toEqual(["From", "To", "Trip", "PNR"]);
    expect(rows.find((r) => r[0] === "Trip")?.[1]).toBe("Round trip");
  });
  it("numbers, file names, links and messages", () => {
    expect(voucherNumber(voucher, "en")).toBe("V26-00012 · Rev. 2");
    expect(voucherFileName(voucher)).toBe("Voucher V26-00012-R2 - Ahmed Samir.pdf");
    expect(verifyUrl(voucher.token, "https://system.example")).toBe(
      `https://system.example/v/${voucher.token}`,
    );
    expect(voucherMessage(voucher, "Nile Travel")).toContain("V26-00012 · Rev. 2");
  });
});

describe("voucher pages", () => {
  it("fills a page and carries on to the next", () => {
    expect(paginate([300, 300, 300], 700, 900)).toEqual([[0, 1], [2]]);
    expect(paginate([100, 100], 700, 900)).toEqual([[0, 1]]);
    // a block taller than the page still gets its own page
    expect(paginate([200, 1200, 100], 700, 900)).toEqual([[0], [1], [2]]);
  });
  it("has guests, the stay and the terms, and never money", () => {
    const keys = voucherBlocks(voucher, "en", "#123", "").map((b) => b.key);
    expect(keys[0]).toBe("guests");
    expect(keys).toContain("h0");
    expect(keys).toContain("term-cancellation");
  });
  it("renders the official sheet", () => {
    render(
      <VoucherSheet
        voucher={voucher}
        company={{ ...DEFAULT_COMPANY, name_en: "Nile Travel" }}
        emergency="+20 100"
      />,
    );
    expect(screen.getAllByText("Hotel Accommodation Voucher").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Nile Palace").length).toBeGreaterThan(0);
    // no booking status on the sheet (owner 2026-11-16)
    expect(screen.queryAllByText("Amended")).toHaveLength(0);
    expect(screen.getAllByText("Egyptian").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/EGP|price|paid/i);
    // the receiver is the customer himself: no separate client line
    expect(screen.getAllByText("Service receiver").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Client")).toHaveLength(0);
  });

  it("shows the company next to the service receiver", () => {
    const company = {
      ...voucher,
      data: { ...line, customer: { name: "Delta Tours", phone: "", individual: false } },
    };
    render(<VoucherSheet voucher={company} company={DEFAULT_COMPANY} emergency="" />);
    expect(screen.getAllByText("Client").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Delta Tours").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ahmed Samir").length).toBeGreaterThan(0);
  });
});
