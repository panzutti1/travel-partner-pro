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
import { tenure } from "@/features/staff/report";
import { inHours, waLink } from "@/features/crm/LeadPanel";
import { dueNow } from "@/features/crm/CrmReminder";
import {
  bySource,
  byOwner,
  checkImport,
  followUps,
  idleDays,
  needsNext,
  overview,
  shareOut,
  weeklyTrend,
  periodStats,
  avgConvertDays,
  moveIntent,
  sortBy,
  rowProblems,
} from "@/features/crm/model";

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

describe("crm redesign helpers (2026-12-11)", () => {
  const now = new Date("2026-12-11T10:00:00Z"); // Friday 12:00 Cairo
  const ls = [
    lead({
      id: "late",
      next_call_at: "2026-12-09T09:00:00Z",
      calls: 2,
      last_call_at: "2026-12-08T09:00:00Z",
      owner_id: "m",
      owner_name: "مارينا",
    }),
    lead({
      id: "today",
      next_call_at: "2026-12-11T15:00:00Z",
      calls: 1,
      last_call_at: "2026-12-10T09:00:00Z",
      stage: "interested",
      owner_id: "m",
      owner_name: "مارينا",
    }),
    lead({
      id: "up",
      next_call_at: "2026-12-20T09:00:00Z",
      calls: 1,
      last_call_at: "2026-12-10T09:00:00Z",
      stage: "contacted",
    }),
    lead({ id: "none", created_at: "2026-12-01T10:00:00Z", source: "معرض" }),
    lead({
      id: "won",
      stage: "won",
      calls: 3,
      won_at: "2026-12-10T12:00:00Z",
      owner_id: "a",
      owner_name: "أحمد",
      source: "معرض",
    }),
    lead({ id: "lost", stage: "lost", calls: 1, next_call_at: null }),
  ];

  it("follow-up buckets: closed leads never appear; untouched = no call for 7+ days", () => {
    const b = followUps(ls, now);
    expect(b.late.map((l) => l.id)).toEqual(["late"]);
    expect(b.today.map((l) => l.id)).toEqual(["today"]);
    expect(b.upcoming.map((l) => l.id)).toEqual(["up"]);
    expect(b.unscheduled.map((l) => l.id)).toEqual(["none"]);
    expect(b.untouched.map((l) => l.id)).toEqual(["none"]);
    expect(idleDays(ls[0]!, now)).toBe(3);
  });

  it("overview: contacted = called or won; conversion = won ÷ contacted; null with nobody contacted", () => {
    const o = overview(ls, now);
    expect(o.total).toBe(6);
    expect(o.contacted).toBe(5);
    expect(o.late).toBe(1);
    expect(o.today).toBe(1);
    expect(o.neverCalled).toBe(1);
    expect(o.unscheduled).toBe(1);
    expect(o.conversion).toBe(20);
    expect(overview([lead({})], now).conversion).toBeNull();
  });

  it("by source and by owner count the leads as they are", () => {
    expect(bySource(ls)).toEqual([
      { source: "", leads: 4, won: 0, open: 3 },
      { source: "معرض", leads: 2, won: 1, open: 1 },
    ]);
    const m = byOwner(ls, now).find((r) => r.id === "m");
    expect(m).toMatchObject({ leads: 2, contacted: 2, interested: 1, late: 1, due: 2 });
  });

  it("weekly trend: weeks start Saturday; only weeks since the first lead", () => {
    const w = weeklyTrend(ls, 8, now);
    expect(w.at(-1)?.week).toBe("2026-12-05");
    expect(w.at(-1)).toMatchObject({ won: 1 });
    expect(w[0]?.week).toBe("2026-10-31");
    expect(w.reduce((n, x) => n + x.added, 0)).toBe(6);
  });

  it("import check: invalid, already listed, repeated in the file, similar names", () => {
    const known = [lead({ company: "شركة النيل للسياحة", phone: "0100 111 2222" })];
    const c = checkImport(
      [
        { company: "XX", phone: "0100-111-2222" },
        { company: "YY", phone: "123" },
        { company: "مؤسسة النيل للسياحه", phone: "0111 000 0000" },
        { company: "ZZ", phone: "01110000000" },
      ],
      known,
    );
    expect(c.existing).toHaveLength(1);
    expect(c.invalid).toHaveLength(1);
    expect(c.repeated).toHaveLength(1);
    expect(c.ready).toBe(1);
    expect(c.similar).toEqual([{ company: "مؤسسة النيل للسياحه", match: "شركة النيل للسياحة" }]);
  });

  it("share out in turn, like crm_import", () => {
    const m = shareOut(["1", "2", "3", "4", "5"], ["a", "b"]);
    expect(m.get("a")).toEqual(["1", "3", "5"]);
    expect(m.get("b")).toEqual(["2", "4"]);
  });

  it("follow-up filter values", () => {
    const f = { ...EMPTY_FILTER, stage: "" as const };
    expect(filterLeads(ls, { ...f, due: "none" }, "me").map((l) => l.id)).toEqual(["none"]);
    expect(filterLeads(ls, { ...f, due: "upcoming" }, "me").map((l) => l.id)).toEqual(["up"]);
  });
});

describe("crm reference look helpers (2026-12-11, second pass)", () => {
  const now = new Date("2026-12-11T10:00:00Z");
  it("period stats: added / won in the period vs before; no badge without a period before", () => {
    const ls = [
      lead({ id: "a", created_at: "2026-12-05T10:00:00Z" }),
      lead({
        id: "b",
        created_at: "2026-12-01T10:00:00Z",
        stage: "won",
        won_at: "2026-12-10T10:00:00Z",
      }),
      lead({ id: "c", created_at: "2026-11-28T10:00:00Z" }),
    ];
    const p = periodStats(ls, 7, now);
    expect(p).toMatchObject({ added: 1, addedPrev: 2, won: 1, wonPrev: 0 });
    expect(p.addedChange).toBe(-50);
    expect(p.wonChange).toBeNull();
  });
  it("average days to convert, won leads only", () => {
    expect(
      avgConvertDays([
        lead({ stage: "won", created_at: "2026-12-01T00:00:00Z", won_at: "2026-12-04T00:00:00Z" }),
        lead({}),
      ]),
    ).toBe(3);
    expect(avgConvertDays([lead({})])).toBeNull();
  });
  it("a pipeline move maps to the server's own actions", () => {
    expect(moveIntent("new", "interested")).toEqual({ kind: "call", outcome: "interested" });
    expect(moveIntent("contacted", "quote")).toEqual({ kind: "call", outcome: "quote_sent" });
    expect(moveIntent("quote", "won")).toEqual({ kind: "convert" });
    expect(moveIntent("new", "won")).toBeNull();
    expect(moveIntent("interested", "new")).toBeNull();
    expect(moveIntent("won", "lost")).toBeNull();
    expect(moveIntent("new", "lost")).toEqual({ kind: "call", outcome: "not_interested" });
  });
  it("sorts by name and next call", () => {
    const ls = [
      lead({ id: "b", company: "ب", next_call_at: "2026-12-12T09:00:00Z" }),
      lead({ id: "a", company: "أ" }),
    ];
    expect(sortBy(ls, "name", false).map((l) => l.id)).toEqual(["a", "b"]);
    expect(sortBy(ls, "next", false).map((l) => l.id)).toEqual(["b", "a"]);
  });
  it("row problems say why a row is left out", () => {
    const t = [
      ["الاسم", "التليفون"],
      ["شركة", "01000000000"],
      ["", "0100"],
      ["هيئة", ""],
      ["جهة", "123"],
      ["", ""],
    ];
    expect(rowProblems(t, 0, ["company", "phone"]).map((x) => [x.row, x.reason])).toEqual([
      [3, "no_name"],
      [4, "no_phone"],
      [5, "short_phone"],
    ]);
  });
});
