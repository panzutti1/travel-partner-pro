// Every way the booking's page («إنشاء حجز» with each service open, one «احفظ التعديلات») can go — owner 2026-12-05.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const svcBase = {
  stage: "confirmed",
  reservation_id: "s1",
  ref: "R26-00010",
  notes: "",
  created_at: "2026-12-01T10:00:00Z",
  created_by_name: "Booker",
  kind: "service",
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
  payment_block: null,
  service: {
    kind: "flight",
    title: "طيران القاهرة — جدة",
    date: "2026-12-20",
    details: { from: "القاهرة", to: "جدة" },
    persons: 2,
    guest_names: ["أحمد", "منى"],
    sell: 9000,
    cost: 8000,
    supplier: { id: "sup1", name: "مصر للطيران", phone: "0122" },
  },
  hotel: { id: "", name: "", phone: "", address: "", cover_path: "" },
  check_in: "2026-12-20",
  check_out: "2026-12-20",
  nights: 0,
  meal_plan: "",
  currency: "EGP",
  due: 9000,
  paid: 3000,
  outstanding: 6000,
  hotel_confirmation_no: "",
  today: "2026-12-05",
  names_complete: true,
  pending_transfers: 0,
  rejected_transfers: [],
  sent_to_hotel_at: null,
  hotel_confirmed_at: null,
  checked_in_at: null,
  refunded_at: null,
  rooms: [],
  payments: [],
  refund: null,
  events: [
    {
      event: "service_booking_created",
      reason: "",
      details: {},
      at: "2026-12-01T10:00:00Z",
      by: "Booker",
    },
  ],
};
type Detail = typeof svcBase;
const svc = (p: Partial<Detail> = {}) => ({ ...svcBase, ...p }) as never;

let perms = ["hotel_bookings.manage"];
const update = vi.fn();

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ allows: (p: string) => perms.includes(p), user: { id: "u1" }, profile: null }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    rpc: async () => ({ data: [], error: null }),
    from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }),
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
    updateServiceBooking: (a: unknown) => update(a),
    detailQuery: (id: string) => ({ queryKey: ["hb", "detail", id], queryFn: async () => svcBase }),
  };
});

import {
  EditRegistryProvider,
  NoEditRegistry,
  useEditAll,
} from "@/features/new-booking/edit-registry";
import { ServiceEditor } from "@/features/hotel-bookings/Pipeline";
import { FollowServiceCard } from "@/features/new-booking/FollowServices";

let all: ReturnType<typeof useEditAll> | null = null;
function Bar() {
  all = useEditAll();
  return (
    <p data-testid="bar">
      dirty {all.dirty.length} | {all.dirty.map((d) => d.problem ?? "ok").join(",")}
    </p>
  );
}
const wrap = (node: ReactNode, page = true) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {page ? (
        <EditRegistryProvider>
          {node}
          <Bar />
        </EditRegistryProvider>
      ) : (
        node
      )}
    </QueryClientProvider>,
  );
// the app's fields put the label beside the input (no `for`): find the input in the label's box
const fieldsOf = (label: string) =>
  screen
    .queryAllByText((_, el) => el?.tagName === "LABEL" && (el.textContent ?? "").startsWith(label))
    .map((l) => l.parentElement!.querySelector("input, textarea") as HTMLInputElement);
const field = (label: string) => fieldsOf(label)[0]!;
const type = (label: string, v: string) => fireEvent.change(field(label), { target: { value: v } });
const bar = () => screen.getByTestId("bar").textContent ?? "";
const saveAll = async () => {
  let ok = false;
  await act(async () => {
    ok = await all!.saveAll();
  });
  return ok;
};

beforeEach(() => {
  perms = ["hotel_bookings.manage"];
  update.mockReset();
  update.mockResolvedValue(null);
});

describe("service card on the booking's page", () => {
  it("1. opens already in edit, with its booked data, and nothing to save", () => {
    wrap(<ServiceEditor b={svc()} editable inPage onSaved={() => {}} />);
    expect(field("سعر البيع").value).toBe("9000");
    expect(field("التكلفة").value).toBe("8000");
    expect(field("عدد الأفراد").value).toBe("2");
    expect(screen.queryByRole("button", { name: "حفظ" })).toBeNull();
    expect(fieldsOf("سبب التعديل")).toHaveLength(0);
    expect(bar()).toContain("dirty 0");
  });

  it("2. a change on a confirmed service needs a reason, then saves with it", async () => {
    const saved = vi.fn();
    wrap(<ServiceEditor b={svc()} editable inPage onSaved={saved} />);
    type("سعر البيع", "9500");
    expect(bar()).toContain("dirty 1");
    expect(bar()).toContain("اكتب سبب");
    type("سبب التعديل", "العميل زوّد درجة");
    expect(bar()).toContain("dirty 1 | ok");
    expect(await saveAll()).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]![0]).toMatchObject({
      id: "s1",
      sell: 9500,
      cost: 8000,
      persons: 2,
      reason: "العميل زوّد درجة",
      guestNames: ["أحمد", "منى"],
    });
    expect(saved).toHaveBeenCalled();
  });

  it("3. a service still waiting for the price (awaiting) saves without a reason", async () => {
    wrap(<ServiceEditor b={svc({ stage: "awaiting" })} editable inPage onSaved={() => {}} />);
    type("عدد الأفراد", "3");
    expect(bar()).toContain("dirty 1 | ok");
    expect(fieldsOf("سبب التعديل")).toHaveLength(0);
    expect(await saveAll()).toBe(true);
    expect(update.mock.calls[0]![0]).toMatchObject({ persons: 3, reason: "" });
  });

  it("4. a field typed then emptied is no change", () => {
    wrap(<ServiceEditor b={svc()} editable inPage onSaved={() => {}} />);
    type("شركة الطيران", "EgyptAir");
    expect(bar()).toContain("dirty 1");
    type("شركة الطيران", "");
    expect(bar()).toContain("dirty 0");
  });

  it("5. «الغي تعديل الخدمة دي» puts everything back", () => {
    wrap(<ServiceEditor b={svc()} editable inPage onSaved={() => {}} />);
    type("التكلفة", "7000");
    type("تاريخ الخدمة", "2026-12-22");
    expect(bar()).toContain("dirty 1");
    fireEvent.click(screen.getByRole("button", { name: "الغي تعديل الخدمة دي" }));
    expect(bar()).toContain("dirty 0");
    expect(field("التكلفة").value).toBe("8000");
  });

  it("6. selling under cost is refused on the card, nothing is sent", async () => {
    wrap(<ServiceEditor b={svc()} editable inPage onSaved={() => {}} />);
    type("سعر البيع", "7000");
    type("سبب التعديل", "خصم");
    expect(await saveAll()).toBe(false);
    expect(update).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/أقل من التكلفة/)).toBeTruthy());
  });

  it("7. a lower price than he paid: the server asks for the refund account, the card shows it and waits", async () => {
    update.mockRejectedValueOnce(
      new Error("السعر الجديد بيرجّع للعميل 1,000 EGP — اختار حساب الرد"),
    );
    wrap(
      <ServiceEditor b={svc({ paid: 9000, outstanding: 0 })} editable inPage onSaved={() => {}} />,
    );
    type("سعر البيع", "8000");
    type("سبب التعديل", "خصم");
    expect(await saveAll()).toBe(false);
    await waitFor(() => expect(screen.getByText(/اكتب حساب الرد/)).toBeTruthy());
    // saving again without the account is stopped on the card, not sent
    expect(await saveAll()).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("8. any other server refusal: the card shows it and the page stops", async () => {
    update.mockRejectedValueOnce(new Error("الحجز ده اتقفل"));
    wrap(<ServiceEditor b={svc()} editable inPage onSaved={() => {}} />);
    type("سعر البيع", "9100");
    type("سبب التعديل", "س");
    expect(await saveAll()).toBe(false);
    await waitFor(() => expect(screen.getByText("الحجز ده اتقفل")).toBeTruthy());
  });

  it("9. a wrong number of people is refused before sending", async () => {
    wrap(<ServiceEditor b={svc()} editable inPage onSaved={() => {}} />);
    type("عدد الأفراد", "0");
    type("سبب التعديل", "س");
    expect(await saveAll()).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("10. two services changed: both saved, one after the other", async () => {
    wrap(
      <>
        <ServiceEditor b={svc()} editable inPage onSaved={() => {}} />
        <ServiceEditor
          b={svc({ reservation_id: "s2", ref: "R26-00011", stage: "awaiting" })}
          editable
          inPage
          onSaved={() => {}}
        />
      </>,
    );
    const sells = fieldsOf("سعر البيع");
    fireEvent.change(sells[0]!, { target: { value: "9600" } });
    fireEvent.change(sells[1]!, { target: { value: "9700" } });
    fireEvent.change(field("سبب التعديل"), { target: { value: "تعديل" } });
    expect(bar()).toContain("dirty 2");
    expect(await saveAll()).toBe(true);
    expect(update.mock.calls.map((c) => (c[0] as { id: string }).id)).toEqual(["s1", "s2"]);
  });

  it("11. the first of two fails: the second is not sent", async () => {
    update.mockRejectedValueOnce(new Error("مرفوض"));
    wrap(
      <>
        <ServiceEditor b={svc({ stage: "awaiting" })} editable inPage onSaved={() => {}} />
        <ServiceEditor
          b={svc({ reservation_id: "s2", ref: "R26-00011", stage: "awaiting" })}
          editable
          inPage
          onSaved={() => {}}
        />
      </>,
    );
    const sells = fieldsOf("سعر البيع");
    fireEvent.change(sells[0]!, { target: { value: "9600" } });
    fireEvent.change(sells[1]!, { target: { value: "9700" } });
    expect(await saveAll()).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("12. outside the booking's page the old way stays: «تعديل الخدمة» then its own «حفظ»", () => {
    wrap(<ServiceEditor b={svc()} editable onSaved={() => {}} />, false);
    expect(fieldsOf("سعر البيع")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "تعديل الخدمة" }));
    expect(screen.getByRole("button", { name: "حفظ" })).toBeTruthy();
  });

  it("13. the booking's full file under a card (NoEditRegistry) saves on its own, not with the page", () => {
    wrap(
      <NoEditRegistry>
        <ServiceEditor b={svc()} editable onSaved={() => {}} />
      </NoEditRegistry>,
    );
    fireEvent.click(screen.getByRole("button", { name: "تعديل الخدمة" }));
    type("سعر البيع", "9900");
    expect(bar()).toContain("dirty 0");
    expect(screen.getByRole("button", { name: "حفظ" })).toBeTruthy();
  });
});

describe("the service's card (header, trash, open editor)", () => {
  const card = (d: never) => wrap(<FollowServiceCard d={d} open={false} onToggle={() => {}} />);

  it("14. a live service: open editor + «اطلب إلغاء» trash", async () => {
    card(svc());
    await waitFor(() => expect(fieldsOf("سعر البيع")).toHaveLength(1));
    expect(screen.getByRole("button", { name: "اطلب إلغاء R26-00010" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /ملف الخدمة/ })).toBeTruthy();
  });

  it("15. the trash opens the usual cancellation request, nothing is cancelled by itself", async () => {
    card(svc());
    fireEvent.click(screen.getByRole("button", { name: "اطلب إلغاء R26-00010" }));
    expect(await screen.findByText(/إلغاء الحجز R26-00010/)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  it("16. a cancelled service: no editor, no trash", () => {
    card(svc({ stage: "cancelled" }));
    expect(fieldsOf("سعر البيع")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /اطلب إلغاء/ })).toBeNull();
  });

  it("17. a service already carried out (checked in, its day passed): no editor, no trash", () => {
    card(svc({ stage: "checked_in", service: { ...svcBase.service, date: "2026-11-01" } }));
    expect(fieldsOf("سعر البيع")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /اطلب إلغاء/ })).toBeNull();
  });

  it("17b. checked in but still running (its day not passed): still editable, no trash", async () => {
    card(svc({ stage: "checked_in", service: { ...svcBase.service, date: "2099-01-01" } }));
    await waitFor(() => expect(fieldsOf("سعر البيع")).toHaveLength(1));
    expect(screen.queryByRole("button", { name: /اطلب إلغاء/ })).toBeNull();
  });

  it("18. an employee without booking rights sees the card only", () => {
    perms = ["finance.view"];
    card(svc());
    expect(fieldsOf("سعر البيع")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /اطلب إلغاء/ })).toBeNull();
  });
});
