import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTER,
  dueState,
  filterLeads,
  findHeaderRow,
  guessSheetColumns,
  pct,
  presetRange,
  reportTotals,
  sheetRows,
  sortLeads,
  stageCounts,
  type Lead,
} from "@/features/crm/model";
import { tenure } from "@/features/staff/StaffReportPage";
import { inHours, waLink } from "@/features/crm/LeadPanel";
import { dueNow } from "@/features/crm/CrmReminder";
import { needsNext } from "@/features/crm/model";

const lead = (p: Partial<Lead>): Lead => ({
  id: p.id ?? "x",
  company: "شركة",
  kind: "company",
  contact_name: "",
  contact_job: "",
  phone: "01000000000",
  phone2: "",
  email: "",
  city: "",
  address: "",
  source: "",
  interest: "",
  notes: "",
  stage: "new",
  next_call_at: null,
  lost_reason: "",
  owner_id: null,
  owner_name: null,
  party_id: null,
  party_code: null,
  calls: 0,
  last_call_at: null,
  last_outcome: "",
  won_at: null,
  lost_at: null,
  created_at: "2026-11-01T10:00:00Z",
  updated_at: "2026-11-01T10:00:00Z",
  ...p,
});

describe("crm model", () => {
  const now = new Date("2026-11-21T10:00:00Z"); // 12:00 Cairo
  it("dueState: late / today / later, closed leads never due", () => {
    expect(dueState(lead({ next_call_at: "2026-11-20T09:00:00Z" }), now)).toBe("late");
    expect(dueState(lead({ next_call_at: "2026-11-21T15:00:00Z" }), now)).toBe("today");
    expect(dueState(lead({ next_call_at: "2026-11-25T09:00:00Z" }), now)).toBe("later");
    expect(dueState(lead({ next_call_at: "2026-11-20T09:00:00Z", stage: "won" }), now)).toBe("");
    expect(dueState(lead({}), now)).toBe("");
  });

  it("filters open leads, owner and text / phone search (Arabic folding)", () => {
    const ls = [
      lead({ id: "a", company: "شركة الأمل للسياحة", owner_id: "me" }),
      lead({ id: "b", company: "بنك مصر", phone: "0122 333 4444", stage: "won" }),
      lead({ id: "c", company: "هيئة البريد", owner_id: "other", stage: "lost" }),
    ];
    expect(filterLeads(ls, EMPTY_FILTER, "me").map((l) => l.id)).toEqual(["a"]);
    expect(
      filterLeads(ls, { ...EMPTY_FILTER, stage: "", q: "الامل" }, "me").map((l) => l.id),
    ).toEqual(["a"]);
    expect(
      filterLeads(ls, { ...EMPTY_FILTER, stage: "", q: "3334" }, "me").map((l) => l.id),
    ).toEqual(["b"]);
    expect(
      filterLeads(ls, { ...EMPTY_FILTER, stage: "", owner: "none" }, "me").map((l) => l.id),
    ).toEqual(["b"]);
    const c = stageCounts(ls);
    expect([c.open, c.won, c.lost]).toEqual([1, 1, 1]);
  });

  it("sorts follow-ups first", () => {
    const ls = [
      lead({ id: "n", updated_at: "2026-11-20T00:00:00Z" }),
      lead({ id: "late", next_call_at: "2026-01-01T09:00:00Z" }),
    ];
    expect(sortLeads(ls)[0]!.id).toBe("late");
  });

  it("reads a customer sheet: header row, guessed columns, rows with name + phone", () => {
    const table = [
      ["قائمة معرض القاهرة"],
      ["اسم الشركة", "المسؤول", "الموبايل", "واتساب", "الإيميل", "النوع"],
      ["شركة النيل", "أحمد", "01011112222", "", "A@B.COM", "شركة"],
      ["نقابة المهندسين", "", "0223334444", "", "", "نقابة"],
      ["بدون رقم", "", "", "", "", ""],
    ];
    const h = findHeaderRow(table);
    expect(h).toBe(1);
    const cols = guessSheetColumns(table[h]!);
    expect(cols).toEqual(["company", "contact_name", "phone", "phone2", "email", "kind"]);
    const rows = sheetRows(table, h, cols);
    expect(rows).toHaveLength(2);
    expect(rows[1]!["kind"]).toBe("authority");
  });

  it("report helpers", () => {
    expect(pct(1, 3)).toBe(33);
    expect(pct(1, 0)).toBe(0);
    const t = reportTotals([
      {
        id: "1",
        name: "a",
        calls: 5,
        answered: 3,
        no_answer: 2,
        interested: 1,
        not_interested: 1,
        quotes: 1,
        won: 1,
        leads_called: 4,
        open: 2,
        due: 0,
      },
      {
        id: "2",
        name: "b",
        calls: 2,
        answered: 1,
        no_answer: 1,
        interested: 0,
        not_interested: 1,
        quotes: 0,
        won: 0,
        leads_called: 2,
        open: 1,
        due: 1,
      },
    ]);
    expect(t).toMatchObject({ calls: 7, won: 1, leads_called: 6 });
    // Saturday 2026-11-21 → the week starts that day
    expect(presetRange("week", now)).toEqual(["2026-11-21", "2026-11-21"]);
    expect(presetRange("last", now)).toEqual(["2026-10-01", "2026-10-31"]);
  });

  it("tenure and WhatsApp numbers", () => {
    const n = new Date("2026-11-21T12:00:00Z");
    expect(tenure("2026-10-17", n)).toBe("شهر");
    expect(tenure("2025-08-01", n)).toBe("سنة و3 شهور");
    expect(tenure("2026-11-11", n)).toBe("10 يوم");
    expect(waLink("010 1111 2222")).toBe("https://wa.me/201011112222");
  });

  it("asks «نكلمه إمتى تاني» after every open result", () => {
    expect(needsNext("no_answer", null)).toBe(true);
    expect(needsNext("interested", null)).toBe(true);
    expect(needsNext("quote_sent", null)).toBe(true);
    expect(needsNext("wrong_number", null)).toBe(false);
    expect(needsNext("not_interested", false)).toBe(false);
    expect(needsNext("not_interested", true)).toBe(true);
    expect(needsNext("note", null)).toBe(false);
    const base = new Date(2026, 10, 21, 10, 2);
    expect(inHours(2, base)).toBe("2026-11-21T12:05");
    expect(inHours(24, base)).toBe("2026-11-22T11:00");
  });

  it("reminds each due call once", () => {
    const now = Date.parse("2026-11-21T10:00:00Z");
    const soon = [
      { id: "a", company: "أ", phone: "1", next_call_at: "2026-11-21T09:50:00Z" },
      { id: "b", company: "ب", phone: "2", next_call_at: "2026-11-21T10:10:00Z" },
    ];
    expect(dueNow(soon, new Set(), now).map((x) => x.id)).toEqual(["a"]);
    expect(dueNow(soon, new Set(["a|2026-11-21T09:50:00Z"]), now)).toEqual([]);
  });
});
