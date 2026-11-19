import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { groupDue, payBy, readRequest, requestNumber } from "@/features/collection-request/model";
import { CollectionRequestPaper } from "@/features/collection-request/CollectionRequestPaper";
import { DEFAULT_COMPANY } from "@/features/company/api";

export const SAMPLE = {
  side: "customer",
  today: "2026-11-19",
  party: { id: "p", name: "الاتحاد التعاوني", code: "CRP-0008", phone: "01003778817" },
  groups: [
    {
      currency: "EGP",
      owed: 486000,
      pending: 50000,
      credit: 10000,
      lines: [
        {
          reservation_id: "a",
          ref: "R26-00638",
          currency: "EGP",
          title: "رواية أكوا بارك",
          start: "2026-11-22",
          end: "2026-11-25",
          total: 916000,
          paid: 600000,
          pending: 0,
          remaining: 316000,
          due_date: "2026-11-25",
        },
        {
          reservation_id: "b",
          ref: "R26-00601",
          currency: "EGP",
          title: "ستيجنبرجر الضو",
          start: "2026-11-10",
          end: "2026-11-13",
          total: 120000,
          paid: 0,
          pending: 50000,
          remaining: 120000,
          due_date: "2026-11-08",
        },
        {
          reservation_id: "c",
          ref: "R26-00655",
          currency: "EGP",
          title: "طيران القاهرة ← جدة",
          start: "2026-12-02",
          end: "2026-12-02",
          total: 50000,
          paid: 0,
          pending: 0,
          remaining: 50000,
          due_date: null,
        },
      ],
    },
  ],
};

describe("collection request", () => {
  const r = readRequest(SAMPLE);
  it("reads, numbers and dates it", () => {
    expect(requestNumber(r)).toBe("MT-CRP0008-261119");
    expect(groupDue(r.groups[0]!)).toBe(476000);
    expect(payBy(r)).toEqual({ date: "2026-11-19", late: true });
  });
  it("the paper shows the amount due, the lines, late dates and the notes", () => {
    const html = renderToStaticMarkup(<CollectionRequestPaper r={r} company={DEFAULT_COMPANY} />);
    expect(html).toContain("مطالبة تحصيل");
    expect(html).toContain("476,000");
    expect(html).toContain("R26-00601");
    expect(html).toContain("متأخر");
    expect(html).toContain("رصيد لكم لدينا");
    expect(html).toContain("تحت المراجعة، لم يُحسب بعد");
  });
});
