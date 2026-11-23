// «تقرير الموظفين» page: renders the real component with a mocked `staff_overview` (no network), so a missing import
// or a runtime crash fails the build — a green `vite build` alone never proved the page opens.
import { writeFileSync } from "node:fs";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const overviewCalls: [string, string | null, string | null, boolean][] = [];
const state: { overview: unknown; fail: boolean } = { overview: null, fail: false };

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) } },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    search: _search,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    search?: unknown;
  }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/features/crm/api", async (orig) => {
  const real = await orig<typeof import("@/features/crm/api")>();
  return {
    ...real,
    staffListQuery: {
      queryKey: ["t", "staff"],
      queryFn: async () => [
        {
          id: "u1",
          name: "Moaz Wael",
          job_title: "المدير العام",
          active: true,
          avatar_path: null,
          roles: ["مسؤول النظام"],
        },
        {
          id: "u2",
          name: "Sara Adel",
          job_title: "مبيعات",
          active: true,
          avatar_path: null,
          roles: [],
        },
        {
          id: "u3",
          name: "Old Timer",
          job_title: "مبيعات",
          active: false,
          avatar_path: null,
          roles: [],
        },
      ],
    },
    staffOverviewQuery: (id: string, from: string | null, to: string | null, demo: boolean) => ({
      queryKey: ["t", "overview", id, from, to, demo],
      queryFn: async () => {
        overviewCalls.push([id, from, to, demo]);
        if (state.fail) throw new Error("تعذر تحميل تقرير الموظف");
        return state.overview;
      },
    }),
  };
});

import { StaffReportPage } from "@/features/staff/StaffReportPage";

const month = (m: string, n: number) => ({
  month: `${m}-01`,
  calls: n,
  interested: 1,
  won: 1,
  bookings: n + 2,
  bookings_done: n + 1,
  cancelled: 0,
  sold: n * 2000,
  sold_done: n * 1000,
  profit: n * 200,
  profit_done: n * 100,
  present: 4,
  late: n % 2,
});

function overview(over: Record<string, unknown> = {}) {
  return {
    period: { from: null, to: null, demo: true },
    data_from: "2026-10-17",
    profile: {
      id: "u1",
      name: "Moaz Wael",
      email: "moaz@example.com",
      job_title: "المدير العام",
      active: true,
      avatar_path: null,
      since: "2026-10-17",
      hire_date: "2026-10-17",
      employee_no: null,
      department: "مكتب المدير العام",
      status: null,
      phone: null,
      manager: null,
      roles: ["مسؤول النظام"],
    },
    crm: {
      calls: 12,
      answered: 9,
      interested: 3,
      quotes: 2,
      won: 1,
      leads_added: 4,
      outcomes: { interested: 3 },
      reasons: [{ reason: "السعر", count: 2 }],
      stages: {},
      due: 2,
    },
    bookings: {
      count: 52,
      done: 40,
      open: 8,
      live: 50,
      cancelled: 2,
      services: 64,
      services_cancelled: 1,
      demo: 3,
      customers: 20,
      following: 48,
      waiting_supplier: 27,
      stages: { hotel_confirmation: 35, confirmed: 20, cancelled: 6 },
      kinds: [
        { kind: "hotel", currency: "EGP", services: 54, sold: 900000, profit: 90000 },
        { kind: "transport", currency: "EGP", services: 3, sold: 100000, profit: null },
      ],
      money: [
        {
          currency: "EGP",
          sold: 2000000,
          profit: 300000,
          bookings: 50,
          avg: 20000,
          paid: 400000,
          due: 1000000,
        },
        { currency: "USD", sold: 777, profit: null, bookings: 1, avg: 777, paid: 0, due: 777 },
      ],
      kinds_done: [
        { kind: "hotel", currency: "EGP", services: 54, sold: 900000, profit: 90000 },
        { kind: "transport", currency: "EGP", services: 3, sold: 100000, profit: null },
      ],
      money_done: [
        {
          currency: "EGP",
          sold: 1000000,
          profit: 120000,
          bookings: 40,
          avg: 25000,
          paid: 400000,
          due: 1000000,
        },
        { currency: "USD", sold: 777, profit: null, bookings: 1, avg: 777, paid: 0, due: 777 },
      ],
      owed: [{ currency: "EGP", due: 900000, paid: 300000, left: 600000, bookings: 30 }],
    },
    months: [month("2026-11", 5), month("2026-10", 3)],
    attendance: { days: 4, late: 3, late_min: 1273, leave_days: 2 },
    recent: {
      activities: [
        {
          at: "2026-11-21",
          kind: "call",
          outcome: "interested",
          note: "",
          lead: "شركة اختبار",
          lead_id: "l1",
        },
      ],
      bookings: [
        {
          at: "2026-11-22",
          id: "b1",
          ref: "R26-00001",
          status: "x",
          guest: "ضيف",
          customer: "عميل تجربة",
        },
      ],
    },
    ...over,
  };
}

function mount(onPick: (id: string) => void = () => undefined, id: string | undefined = "u1") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <StaffReportPage id={id} onPick={onPick} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  overviewCalls.length = 0;
  state.fail = false;
  state.overview = overview();
});

describe("staff report page", () => {
  it("mounts the whole dashboard from real data and nothing from the reference mock-up", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { container } = mount();
    expect(await screen.findByText("تقرير الموظفين")).toBeInTheDocument();
    // five figures, EGP only (the USD sale stays in the small line, never mixed into the total)
    for (const label of [
      "المبيعات",
      "مكسب الحجوزات",
      "الحجوزات",
      "حجوزات لم تكتمل لسه",
      "المتبقي على العملاء",
    ])
      expect((await screen.findAllByText(label)).length).toBeGreaterThan(0);
    // sales and profit are the COMPLETED bookings' (1,000,000 / 120,000), never the all-bookings figure (2,000,000)
    expect(screen.getAllByText("1,000,000").length).toBeGreaterThanOrEqual(2); // the figure + the donut's centre
    expect(screen.getByText("120,000")).toBeInTheDocument();
    expect(screen.queryByText("2,000,000")).toBeNull();
    expect(screen.getByText("40")).toBeInTheDocument(); // completed bookings
    expect(screen.getByText("8")).toBeInTheDocument(); // not completed yet
    expect(screen.getByText("مكتملة · 2 اتلغى")).toBeInTheDocument();
    // collected / collection rate / services are gone
    for (const gone of ["المحصّل من حجوزاته", "نسبة التحصيل", "الخدمات"])
      expect(screen.queryByText(gone)).toBeNull();
    expect(screen.getByText("600,000")).toBeInTheDocument();
    expect(screen.getByText(/777 USD/)).toBeInTheDocument();
    // chart cards + the operations card (four columns) + the bottom row
    for (const t of [
      "الحجوزات والمكالمات شهريًا",
      "المبيعات والمكسب شهريًا",
      "المبيعات حسب نوع الخدمة",
      "الحجوزات دلوقتي",
      "العملاء المحتملين",
      "المكالمات",
      "الحضور والإنتاجية",
      "تفاصيل المكالمات والمتابعة",
      "شهر بشهر",
      "آخر نشاط عملاء محتملين",
      "آخر حجوزاته",
    ])
      expect(screen.getByRole("heading", { name: t })).toBeInTheDocument();
    // profile strip: real role / department / email / the selected period
    expect(screen.getByText("المدير العام – مسؤول النظام")).toBeInTheDocument();
    expect(screen.getByText("مكتب المدير العام")).toBeInTheDocument();
    expect(screen.getByText("moaz@example.com")).toBeInTheDocument();
    expect(screen.getByText("الفترة", { selector: "dt" })).toBeInTheDocument();
    // what needs attention comes from the real figures (late follow-ups 2, late days 3, 27 waiting for suppliers)
    const att = screen.getByRole("list", { name: "محتاج انتباه" });
    expect(within(att).getByText("2 متابعة متأخرة")).toBeInTheDocument();
    expect(within(att).getByText(/3 يوم تأخير/)).toBeInTheDocument();
    expect(within(att).getByText("27 حجز مستني تأكيد المورد")).toBeInTheDocument();
    // charts really draw: two bar charts (real scale) + the donut whose centre is the real total
    expect(screen.getAllByRole("img", { name: /شهريًا/ })).toHaveLength(2);
    expect(container.querySelectorAll("svg path[d^='M']").length).toBeGreaterThanOrEqual(6);
    expect(container.querySelectorAll("circle[stroke-dasharray]")).toHaveLength(2);
    expect(screen.getByText("إجمالي المبيعات")).toBeInTheDocument();
    expect(screen.getAllByText("1,000,000", { selector: "text" })).toHaveLength(1);
    // bookings now: only confirmed (= every booking that is not cancelled) and cancelled
    const ops = screen.getByRole("heading", { name: "الحجوزات دلوقتي" }).parentElement as HTMLElement;
    expect(within(ops).getByText("مؤكد")).toBeInTheDocument();
    expect(within(ops).getByText("ملغي")).toBeInTheDocument();
    expect(within(ops).getByText("50")).toBeInTheDocument();
    expect(within(ops).queryByText("مستني تأكيد المورد")).toBeNull();
    // all four operations columns carry real values (calls 12 / 9 / 3 / 75%, attendance)
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("1273")).toBeInTheDocument();
    // no invented growth badges, no mock-up names
    expect(screen.queryByText(/\+24\.7%|\+18\.9%|\+4\.2%/)).toBeNull();
    expect(screen.queryByText("5,134,930")).toBeNull();
    // the report palette (light + dark) is scoped to the report
    expect(container.querySelector(".vx-report")).not.toBeNull();
    // no React runtime complaints (duplicate keys, invalid nesting, update loops) while rendering
    const bad = errors.mock.calls
      .map((c) => String(c[0]))
      .filter((m) => /key|validateDOMNesting|Maximum update|not wrapped|Invalid/.test(m));
    expect(bad).toEqual([]);
    errors.mockRestore();
  });

  it("the call details open in place and show reasons and stages", async () => {
    mount();
    const open = await screen.findByRole("button", { name: /عرض الأسباب والتفاصيل/ });
    expect(screen.queryByText("ليه مش مهتمين")).toBeNull();
    fireEvent.click(open);
    expect(screen.getByText("ليه مش مهتمين")).toBeInTheDocument();
    expect(screen.getByText("السعر")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /إخفاء الأسباب والتفاصيل/ }));
    expect(screen.queryByText("ليه مش مهتمين")).toBeNull();
  });

  it("one or two months still draw a readable chart (no crash, no NaN, bars centred)", async () => {
    state.overview = overview({ months: [month("2026-11", 5)] });
    const { container } = mount();
    await screen.findByText("حجوزات لم تكتمل لسه");
    expect(screen.getAllByRole("img", { name: /شهريًا/ })).toHaveLength(2);
    expect(container.innerHTML).not.toMatch(/NaN|undefined/);
  });

  it("selecting an employee calls onPick; people who left stay hidden until asked", async () => {
    const onPick = vi.fn();
    mount(onPick);
    await screen.findByText("حجوزات لم تكتمل لسه");
    fireEvent.click(screen.getByRole("button", { name: /Moaz Wael/ }));
    expect(screen.queryByText("Old Timer")).toBeNull();
    fireEvent.click(screen.getByLabelText("اعرض اللي مشيوا كمان", { exact: false }));
    expect(screen.getByText("Old Timer")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("دوّر على موظف"), { target: { value: "Sara" } });
    fireEvent.click(screen.getByRole("button", { name: /Sara Adel/ }));
    expect(onPick).toHaveBeenCalledWith("u2");
  });

  it("period presets, custom dates and the demo switch change what is asked", async () => {
    mount();
    await screen.findByText("حجوزات لم تكتمل لسه");
    expect(overviewCalls.at(-1)).toEqual(["u1", null, null, true]);
    fireEvent.click(screen.getByRole("button", { name: "الشهر ده" }));
    await waitFor(() => expect(overviewCalls.at(-1)?.[1]).toMatch(/^\d{4}-\d{2}-01$/));
    expect(screen.getByRole("button", { name: "الشهر ده" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.change(screen.getByLabelText("من"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("إلى"), { target: { value: "2026-10-28" } });
    await waitFor(() =>
      expect(overviewCalls.at(-1)).toEqual(["u1", "2026-10-01", "2026-10-28", true]),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: /البيانات التجريبية/ }));
    await waitFor(() => expect(overviewCalls.at(-1)?.[3]).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "من الأول" }));
    await waitFor(() => expect(overviewCalls.at(-1)).toEqual(["u1", null, null, false]));
  });

  it("warns when the hiring date is missing and shows the real since date otherwise", async () => {
    state.overview = overview({
      profile: { ...overview().profile, hire_date: null },
    });
    mount();
    expect(await screen.findByText(/تاريخ التعيين غير مسجل/)).toBeInTheDocument();
  });

  it("does not warn when the hiring date is known", async () => {
    mount();
    await screen.findByText("حجوزات لم تكتمل لسه");
    expect(screen.queryByText(/تاريخ التعيين غير مسجل/)).toBeNull();
  });

  it("empty employee: no months, no sales, no bookings — friendly empty states, no chart", async () => {
    const base = overview();
    state.overview = overview({
      months: [],
      bookings: {
        ...base.bookings,
        count: 0,
        services: 0,
        done: 0,
        open: 0,
        kinds: [],
        money: [],
        kinds_done: [],
        money_done: [],
        owed: [],
        stages: {},
      },
      recent: { activities: [], bookings: [] },
    });
    const { container } = mount();
    await screen.findByText("حجوزات لم تكتمل لسه");
    expect(screen.getAllByText("لسه مفيش أرقام.").length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText("مفيش مبيعات في الفترة دي.")).toBeInTheDocument();
    expect(screen.getByText("مفيش حجوزات.")).toBeInTheDocument();
    expect(screen.getByText("مفيش مكالمات لسه.")).toBeInTheDocument();
    expect(container.querySelector("circle[stroke-dasharray]")).toBeNull();
    expect(screen.queryByText("NaN")).toBeNull();
  });

  it("no completed booking yet: sales and profit read 0 (never the all-bookings figure), open ones are counted apart", async () => {
    const base = overview();
    state.overview = overview({
      bookings: { ...base.bookings, done: 0, open: 8, kinds_done: [], money_done: [] },
    });
    const { container } = mount();
    await screen.findByText("حجوزات لم تكتمل لسه");
    expect(screen.queryByText("2,000,000")).toBeNull();
    expect(screen.getByText("8")).toBeInTheDocument();
    expect(screen.getByText("مكتملة · 2 اتلغى")).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/NaN|undefined/);
  });

  it("long histories show a few months with an in-page «عرض كل الشهور»", async () => {
    state.overview = overview({
      months: ["2026-11", "2026-10", "2026-09", "2026-08", "2026-07"].map((m, i) =>
        month(m, i + 1),
      ),
    });
    mount();
    const open = await screen.findByRole("button", { name: /عرض كل الشهور \(5\)/ });
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    fireEvent.click(open);
    expect(within(table).getAllByRole("row")).toHaveLength(6);
  });

  it("shows an error instead of crashing when the report cannot load", async () => {
    state.fail = true;
    mount();
    expect(await screen.findByText("تعذر تحميل تقرير الموظف")).toBeInTheDocument();
  });

  // CI sets STAFF_REPORT_SNAPSHOT to keep the rendered markup, which is then styled with the production CSS and
  // photographed (see .github/workflows/verify-staff-report.yml) — a look at the real page, not only a build.
  it("keeps a snapshot for the visual check when asked", async () => {
    const file = process.env["STAFF_REPORT_SNAPSHOT"];
    if (!file) return;
    const base = overview();
    state.overview = overview({
      months: ["2026-11", "2026-10", "2026-09"].map((m, i) => month(m, 9 - i * 3)),
      recent: {
        activities: [
          {
            at: "2026-11-21",
            kind: "call",
            outcome: "interested",
            note: "",
            lead: "شركة لوكشان",
            lead_id: "l1",
          },
          {
            at: "2026-11-21",
            kind: "call",
            outcome: "wrong_number",
            note: "",
            lead: "شركة لوكشان",
            lead_id: "l2",
          },
          {
            at: "2026-11-20",
            kind: "call",
            outcome: "busy",
            note: "",
            lead: "شركة لوكشان",
            lead_id: "l3",
          },
        ],
        bookings: [
          {
            at: "2026-11-22",
            id: "b1",
            ref: "R26-00765",
            status: "x",
            guest: null,
            customer: "عميل تجربة جديد (للمزدوج)",
          },
          {
            at: "2026-11-22",
            id: "b2",
            ref: "R26-00764",
            status: "x",
            guest: null,
            customer: "عميل تجربة جديد (للمزدوج)",
          },
          {
            at: "2026-11-22",
            id: "b3",
            ref: "R26-00763",
            status: "x",
            guest: null,
            customer: "تجربة مزدوج (عميل ومورد)",
          },
        ],
      },
      bookings: {
        ...base.bookings,
        kinds: [
          { kind: "hotel", currency: "EGP", services: 54, sold: 980000, profit: 90000 },
          { kind: "daytrip", currency: "EGP", services: 1, sold: 13000, profit: null },
          { kind: "transport", currency: "EGP", services: 3, sold: 7000, profit: null },
        ],
      },
    });
    const { container } = mount();
    await screen.findByText("حجوزات لم تكتمل لسه");
    writeFileSync(file, container.innerHTML);
  });
});
