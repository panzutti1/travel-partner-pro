import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const base = {
  stage: "awaiting",
  reservation_id: "r1",
  ref: "R26-00001",
  notes: "",
  created_at: "2026-10-27T10:00:00Z",
  created_by_name: "Booker",
  kind: "hotel",
  customer: { id: "c1", name: "عميل", code: "IND-0001", phone: "0100", mode: "cash" },
  credit: {
    mode: "cash",
    currency: "EGP",
    limit: 0,
    balance: 0,
    pending_deposits: 0,
    used: 0,
    headroom: 0,
  },
  credit_approved_at: null,
  payment_block: "سجّل دفعة (مقدم أو كامل) قبل الإرسال للفندق",
  service: null,
  hotel: { id: "h1", name: "Palm", phone: "065", address: "", cover_path: "" },
  check_in: "2026-10-30",
  check_out: "2026-11-01",
  nights: 2,
  meal_plan: "BB",
  currency: "EGP",
  due: 7000,
  paid: 0,
  outstanding: 7000,
  hotel_confirmation_no: "",
  today: "2026-10-27",
  names_complete: false,
  pending_transfers: 0,
  rejected_transfers: [],
  sent_to_hotel_at: null,
  hotel_confirmed_at: null,
  checked_in_at: null,
  refunded_at: null,
  rooms: [
    {
      room_type_id: "t1",
      code: "DBL",
      name: "دبل",
      qty: 2,
      unit_total: 2000,
      per_night: 1000,
      total: 4000,
      guest_names: ["أحمد"],
    },
  ],
  payments: [],
  refund: null,
  events: [
    {
      event: "hotel_booking_created",
      reason: "",
      details: {},
      at: "2026-10-27T10:00:00Z",
      by: "Booker",
    },
  ],
};
let detail: Record<string, unknown> = base;
let perms = ["hotel_bookings.manage"];

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ allows: (p: string) => perms.includes(p) }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    // the booking chat, owner and inbox panels inside the dialog read through RPCs: nothing yet
    rpc: async () => ({ data: [], error: null }),
  },
}));
vi.mock("@/features/master-data/api", () => ({
  governoratesQuery: { queryKey: ["gov"], queryFn: async () => [] },
  destinationsQuery: { queryKey: ["dest"], queryFn: async () => [] },
  roomTypesQuery: { queryKey: ["rt"], queryFn: async () => [] },
}));
vi.mock("@/features/hotel-bookings/api", async (orig) => {
  const real = await orig<typeof import("@/features/hotel-bookings/api")>();
  return {
    ...real,
    detailQuery: (id: string) => ({ queryKey: ["hb", "detail", id], queryFn: async () => detail }),
    catalogQuery: { queryKey: ["hb", "catalog"], queryFn: async () => [] },
    accountsQuery: {
      queryKey: ["hb", "accounts"],
      queryFn: async () => [
        { id: "a1", name: "بنك", kind: "bank", currency: "EGP", bank_name: "", account_number: "" },
      ],
    },
    methodsQuery: {
      queryKey: ["hb", "methods"],
      queryFn: async () => [
        { id: "m1", code: "bank_transfer", name_ar: "تحويل بنكي", kind: "bank_transfer" },
      ],
    },
  };
});

import { BookingDialog } from "@/features/hotel-bookings/Pipeline";

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BookingDialog id="r1" onClose={() => undefined} />
    </QueryClientProvider>,
  );

describe("hotel booking dialog", () => {
  it("arrival day with a transfer not yet confirmed by finance: check-in is blocked", async () => {
    detail = {
      ...base,
      stage: "confirmed",
      check_in: "2026-10-27",
      paid: 7000,
      outstanding: 0,
      names_complete: true,
      pending_transfers: 1,
      payments: [
        {
          ref: "RC-1",
          date: "2026-10-27",
          amount: 7000,
          currency: "EGP",
          account: "بنك",
          account_kind: "bank",
          method: "تحويل بنكي",
          transfer_ref: "TR-9",
          receiver: "",
          by: "Booker",
          created_at: "2026-10-27T10:00:00Z",
          check: "pending",
          checked_by: null,
          checked_at: null,
        },
      ],
      rejected_transfers: [
        {
          ref: "RC-0",
          date: "2026-10-26",
          amount: 1000,
          currency: "EGP",
          account: "بنك",
          transfer_ref: "FAKE-1",
          reason: "غير موجود في الكشف",
          by: "Finance",
          at: "2026-10-27T09:00:00Z",
        },
      ],
    };
    perms = ["hotel_bookings.manage"];
    show();
    expect(await screen.findByText("بانتظار تأكيد الحسابات")).toBeTruthy();
    expect(screen.getByText(/لم تؤكده/)).toBeTruthy();
    const btn = screen.getByRole("button", { name: /تأكيد التسكين/ }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText("غير موجود في الكشف")).toBeTruthy();
  });

  it("awaiting: asks for receiver names and a payment before sending to the hotel", async () => {
    detail = base;
    perms = ["hotel_bookings.manage"];
    show();
    expect(await screen.findByText("أسماء مستلمي كل الغرف")).toBeTruthy();
    expect(await screen.findByText("تسجيل الدفع والإرسال للفندق")).toBeTruthy();
    expect(screen.getAllByPlaceholderText(/اسم مستلم الغرفة/).length).toBe(2);
    expect(screen.getByText("إلغاء الحجز")).toBeTruthy();
  });

  it("checked in with overpayment: finance sees the refund form, nothing is editable", async () => {
    detail = { ...base, stage: "checked_in", paid: 8000, outstanding: -1000, names_complete: true };
    perms = ["receipts.create"];
    show();
    expect(await screen.findByText(/مطلوب رد/)).toBeTruthy();
    expect(screen.queryByPlaceholderText(/اسم مستلم الغرفة/)).toBeNull();
  });

  it("credit customer over the limit: booking waits, finance can approve", async () => {
    const block =
      "تجاوز الحد الائتماني للعميل: المطلوب 7000 والمتاح 2000 EGP؛ يحتاج موافقة الحسابات";
    detail = {
      ...base,
      names_complete: true,
      customer: { ...base.customer, mode: "credit" },
      credit: { ...base.credit, mode: "credit", limit: 5000, used: 3000, headroom: 2000 },
      payment_block: block,
    };
    perms = ["hotel_bookings.manage"];
    const { unmount } = show();
    expect(await screen.findByText(/عميل كريديت — الرصيد والحد الائتماني/)).toBeTruthy();
    expect(screen.getAllByText(block).length).toBeGreaterThan(0);
    expect(screen.queryByText(/موافقة الحسابات على التجاوز/)).toBeNull();
    expect(
      (screen.getByRole("button", { name: /إرسال للفندق/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    unmount();
    perms = ["receipts.create"];
    show();
    expect(await screen.findByRole("button", { name: /موافقة الحسابات على التجاوز/ })).toBeTruthy();
  });

  it("service booking: supplier wording, service details, «تنفيذ الخدمة» instead of check-in", async () => {
    detail = {
      ...base,
      kind: "service",
      stage: "confirmed",
      check_in: "2026-10-27",
      check_out: "2026-10-27",
      nights: 0,
      meal_plan: "",
      rooms: [],
      names_complete: true,
      paid: 1500,
      due: 1500,
      outstanding: 0,
      payment_block: null,
      hotel: {
        id: null,
        name: "نقل — القاهرة ← الغردقة",
        phone: "0122",
        address: "",
        cover_path: "",
      },
      service: {
        kind: "transport",
        title: "نقل — القاهرة ← الغردقة",
        date: "2026-10-27",
        details: { from: "القاهرة", to: "الغردقة", time: "08:00" },
        persons: 3,
        guest_names: ["أحمد", "منى"],
        sell: 1500,
        cost: 1000,
        supplier: { id: "s1", name: "شركة النقل", phone: "0122" },
      },
      payments: [
        {
          ref: "RC-2",
          date: "2026-10-27",
          amount: 1500,
          currency: "EGP",
          account: "خزينة",
          account_kind: "cashbox",
          method: "نقدي",
          transfer_ref: "",
          receiver: "",
          by: "Booker",
          created_at: "2026-10-27T10:00:00Z",
          check: null,
          checked_by: null,
          checked_at: null,
          from_balance: true,
        },
      ],
    };
    perms = ["hotel_bookings.manage"];
    show();
    expect(await screen.findByText("تفاصيل الخدمة")).toBeTruthy();
    expect(screen.getByRole("button", { name: /تأكيد تنفيذ الخدمة/ })).toBeTruthy();
    expect(screen.getByText("من رصيد العميل")).toBeTruthy();
    expect(screen.getByText(/ربح/)).toBeTruthy();
    expect(screen.queryByPlaceholderText(/اسم مستلم الغرفة/)).toBeNull();
    expect(screen.queryByText(/تأكيد التسكين/)).toBeNull();
  });
});
