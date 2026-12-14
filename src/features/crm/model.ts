// CRM «العملاء المحتملين» (owner 2026-11-21) — pure logic: stages, call outcomes, reasons, filters, the
// customer list read from a sheet (columns guessed from their titles), and the report figures.
import { fold } from "@/features/new-booking/hotel-search";

export type Stage = "new" | "contacted" | "interested" | "quote" | "later" | "won" | "lost";
export type Outcome =
  | "no_answer"
  | "busy"
  | "call_later"
  | "interested"
  | "quote_sent"
  | "not_interested"
  | "wrong_number";
export type LeadKind = "company" | "authority" | "individual";

export type Lead = {
  id: string;
  company: string;
  kind: LeadKind;
  contact_name: string;
  contact_job: string;
  phone: string;
  phone2: string;
  email: string;
  city: string;
  address: string;
  source: string;
  interest: string;
  notes: string;
  stage: Stage;
  next_call_at: string | null;
  lost_reason: string;
  owner_id: string | null;
  owner_name: string | null;
  party_id: string | null;
  party_code: string | null;
  calls: number;
  last_call_at: string | null;
  last_outcome: string;
  /** the newest note typed with a call or alone */
  last_note?: string;
  /** a customer already in the system with this lead's phone (not converted yet) — migration 20261211203235 */
  customer?: { id: string; code: string; name: string } | null;
  won_at: string | null;
  lost_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Activity = {
  id: string;
  kind: "call" | "note" | "stage" | "assign" | "import" | "convert" | "edit";
  outcome: string;
  note: string;
  next_call_at: string | null;
  stage_from: string | null;
  stage_to: string | null;
  created_at: string;
  user_name: string | null;
};
export type LeadDetail = Lead & { activities: Activity[] };

export type LeadsData = {
  can_manage: boolean;
  me: string;
  leads: Lead[];
  staff: { id: string; name: string }[];
};

export const STAGES: { key: Stage; label: string; tone: string }[] = [
  { key: "new", label: "جديد", tone: "bg-slate-500/12 text-slate-700 dark:text-slate-300" },
  { key: "contacted", label: "اتكلمنا", tone: "bg-sky-500/12 text-sky-700 dark:text-sky-300" },
  {
    key: "interested",
    label: "مهتم",
    tone: "bg-emerald-500/14 text-emerald-700 dark:text-emerald-300",
  },
  { key: "quote", label: "عرض سعر", tone: "bg-violet-500/14 text-violet-700 dark:text-violet-300" },
  {
    key: "later",
    label: "فيه أمل — نرجعله",
    tone: "bg-amber-500/16 text-amber-800 dark:text-amber-300",
  },
  { key: "won", label: "اتقفل — بقى عميل", tone: "bg-emerald-600 text-white" },
  { key: "lost", label: "مقفول", tone: "bg-rose-500/12 text-rose-700 dark:text-rose-300" },
];
export const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.key, s.label])) as Record<
  Stage,
  string
>;
export const stageTone = (s: Stage) => STAGES.find((x) => x.key === s)?.tone ?? "";

export const OUTCOMES: { key: Outcome; label: string; hint: string }[] = [
  { key: "interested", label: "مهتم", hint: "عايز يعرف أكتر أو يحجز" },
  { key: "quote_sent", label: "بعتله عرض سعر", hint: "بعتنا له أسعار" },
  { key: "call_later", label: "كلّمني بعدين", hint: "حدد ميعاد المكالمة الجاية" },
  { key: "no_answer", label: "مردش", hint: "" },
  { key: "busy", label: "مشغول / مقفول", hint: "" },
  { key: "not_interested", label: "مش مهتم", hint: "السبب + فيه أمل نرجعله ولا لأ" },
  { key: "wrong_number", label: "رقم غلط", hint: "يتقفل" },
];
export const OUTCOME_LABEL: Record<string, string> = {
  ...Object.fromEntries(OUTCOMES.map((o) => [o.key, o.label])),
  won: "اتقفل",
};

/** When to call again, offered (and required) after every result that keeps the lead open
 * (owner 2026-11-21: «أي نتيجة إلا لو مش مهتم يظهر خانة نكلمه إمتى تاني عشان السيستم يفكره»). Hours from now. */
export const NEXT_DEFAULT_HOURS: Partial<Record<Outcome, number>> = {
  no_answer: 2,
  busy: 2,
  call_later: 24,
  interested: 24,
  quote_sent: 48,
};
/** Results that need «نكلمه إمتى تاني» (not interested asks it only when there is hope; wrong number closes). */
export const needsNext = (o: Outcome | "note" | null, hope: boolean | null) =>
  o === "not_interested" ? hope === true : o !== null && o !== "note" && o !== "wrong_number";

/** Ready reasons for «مش مهتم» (any other reason can be typed). */
export const REASONS = [
  "السعر غالي",
  "متعاقد مع شركة تانية",
  "مش محتاج دلوقتي",
  "مش صاحب القرار",
  "الميزانية مش متاحة",
  "مش بيسافر / مش نشاطه",
];

export const KIND_LABEL: Record<LeadKind, string> = {
  company: "شركة",
  authority: "هيئة",
  individual: "فرد",
};

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
const dayOf = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }) : "";

/** A lead's follow-up: late (before today), today, later, or none. */
export function dueState(
  l: Pick<Lead, "next_call_at" | "stage">,
  now = new Date(),
): "late" | "today" | "later" | "" {
  if (!l.next_call_at || l.stage === "won" || l.stage === "lost") return "";
  const d = dayOf(l.next_call_at);
  const t = now.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  if (new Date(l.next_call_at) < now && d < t) return "late";
  if (d === t) return "today";
  return d < t ? "late" : "later";
}

export type LeadFilter = {
  q: string;
  stage: Stage | "" | "open";
  owner: string; // '' = all, 'me', 'none', or an id
  source: string;
  /** follow-up status: due = late or today; none = open with no date */
  due: "" | "due" | "late" | "today" | "upcoming" | "none";
};
export const EMPTY_FILTER: LeadFilter = { q: "", stage: "open", owner: "", source: "", due: "" };

export function filterLeads(leads: readonly Lead[], f: LeadFilter, me: string): Lead[] {
  const q = fold(f.q.trim());
  const digits = f.q.replace(/\D/g, "");
  return leads.filter((l) => {
    if (f.stage === "open" && (l.stage === "won" || l.stage === "lost")) return false;
    if (f.stage && f.stage !== "open" && l.stage !== f.stage) return false;
    if (f.owner === "me" && l.owner_id !== me) return false;
    if (f.owner === "none" && l.owner_id) return false;
    if (f.owner && !["me", "none"].includes(f.owner) && l.owner_id !== f.owner) return false;
    if (f.source && l.source !== f.source) return false;
    if (f.due) {
      const d = dueState(l);
      if (f.due === "due" && d !== "late" && d !== "today") return false;
      if (f.due === "late" && d !== "late") return false;
      if (f.due === "today" && d !== "today") return false;
      if (f.due === "upcoming" && d !== "later") return false;
      if (f.due === "none" && (l.next_call_at || l.stage === "won" || l.stage === "lost"))
        return false;
    }
    if (q) {
      const hay = fold(
        [l.company, l.contact_name, l.city, l.source, l.email, l.interest].join(" "),
      );
      const hit = q.split(/\s+/).every((w) => hay.includes(w));
      const phone = digits.length >= 3 && (l.phone + l.phone2).replace(/\D/g, "").includes(digits);
      if (!hit && !phone) return false;
    }
    return true;
  });
}

/** Follow-ups first (late, today), then by next call, then newest. */
export function sortLeads(leads: Lead[]): Lead[] {
  const rank = { late: 0, today: 1, later: 2, "": 3 } as const;
  return [...leads].sort(
    (a, b) =>
      rank[dueState(a)] - rank[dueState(b)] ||
      (a.next_call_at ?? "9").localeCompare(b.next_call_at ?? "9") ||
      b.updated_at.localeCompare(a.updated_at),
  );
}

export function stageCounts(leads: readonly Lead[]): Record<Stage | "open" | "due", number> {
  const out = {
    new: 0,
    contacted: 0,
    interested: 0,
    quote: 0,
    later: 0,
    won: 0,
    lost: 0,
    open: 0,
    due: 0,
  };
  for (const l of leads) {
    out[l.stage] += 1;
    if (l.stage !== "won" && l.stage !== "lost") out.open += 1;
    if (["late", "today"].includes(dueState(l))) out.due += 1;
  }
  return out;
}

export const sources = (leads: readonly Lead[]) =>
  [...new Set(leads.map((l) => l.source).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));

// ---- the customer list from a sheet ----------------------------------------------------------------------

export const SHEET_FIELDS = [
  ["company", "اسم الشركة / العميل"],
  ["phone", "التليفون"],
  ["contact_name", "المسؤول"],
  ["contact_job", "وظيفة المسؤول"],
  ["phone2", "تليفون تاني"],
  ["email", "الإيميل"],
  ["city", "المدينة"],
  ["address", "العنوان"],
  ["interest", "مهتم بإيه"],
  ["notes", "ملاحظات"],
  ["kind", "النوع (شركة / هيئة / فرد)"],
] as const;
export type SheetField = (typeof SHEET_FIELDS)[number][0];

const GUESS: [SheetField, RegExp][] = [
  ["email", /mail|ايميل|إيميل|بريد/i],
  ["phone2", /(تليفون|موبايل|هاتف|phone|mobile|tel)\s*(2|٢|تاني|ثاني|اخر|آخر)|whats|واتس/i],
  ["phone", /تليفون|موبايل|هاتف|جوال|رقم|phone|mobile|tel/i],
  ["contact_job", /وظيف|منصب|title|position|job/i],
  ["contact_name", /مسؤول|المسئول|contact|person|الاسم الشخص|مدير/i],
  ["city", /مدين|محافظ|city|governorate/i],
  ["address", /عنوان|address/i],
  ["interest", /مهتم|خدم|interest|service/i],
  ["notes", /ملاحظ|notes?|comment/i],
  ["kind", /نوع|type|kind/i],
  ["company", /شرك|جه|هيئ|اسم|company|name|client|عميل|organization/i],
];

/** The header row = the first of the top rows that names a company / name column. */
export function findHeaderRow(table: string[][]): number {
  for (let i = 0; i < Math.min(table.length, 10); i++)
    if ((table[i] ?? []).some((c) => /شرك|اسم|company|name|عميل|جه/i.test(c))) return i;
  return 0;
}

/** Column index → field, guessed from the titles (each field once). */
export function guessSheetColumns(head: readonly string[]): (SheetField | "")[] {
  const used = new Set<SheetField>();
  const out: (SheetField | "")[] = head.map(() => "");
  for (const [field, re] of GUESS)
    head.forEach((h, i) => {
      if (!out[i] && !used.has(field) && re.test(h ?? "")) {
        out[i] = field;
        used.add(field);
      }
    });
  return out;
}

const kindOf = (v: string): LeadKind | "" =>
  /هيئ|حكوم|وزار|نقاب|جامع|authority|gov/i.test(v)
    ? "authority"
    : /فرد|شخص|individual|person/i.test(v)
      ? "individual"
      : /شرك|company/i.test(v)
        ? "company"
        : "";

/** The rows to import: needs a company name and a phone. */
export function sheetRows(
  table: string[][],
  header: number,
  cols: readonly (SheetField | "")[],
): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const row of table.slice(header + 1)) {
    const r: Record<string, string> = {};
    cols.forEach((f, i) => {
      const v = (row[i] ?? "").trim();
      if (f && v) r[f] = f === "kind" ? kindOf(v) : v;
    });
    if (!r["company"] && r["contact_name"]) r["company"] = r["contact_name"];
    if (r["company"] && r["phone"]) out.push(r);
  }
  return out;
}

// ---- report figures --------------------------------------------------------------------------------------

export type StaffReport = {
  id: string;
  name: string;
  calls: number;
  answered: number;
  no_answer: number;
  interested: number;
  not_interested: number;
  quotes: number;
  won: number;
  leads_called: number;
  open: number;
  due: number;
};
export type CrmReport = {
  staff: StaffReport[];
  sources: { source: string; leads: number; won: number; lost: number; open: number }[];
  reasons: { reason: string; count: number }[];
  stages: Partial<Record<Stage, number>>;
};

export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

export function reportTotals(rows: readonly StaffReport[]) {
  const t = { calls: 0, answered: 0, interested: 0, quotes: 0, won: 0, leads_called: 0 };
  for (const r of rows) {
    t.calls += r.calls;
    t.answered += r.answered;
    t.interested += r.interested;
    t.quotes += r.quotes;
    t.won += r.won;
    t.leads_called += r.leads_called;
  }
  return t;
}

/** «النهارده / الأسبوع ده / الشهر ده / الشهر اللي فات» → [from, to] Cairo days */
export function presetRange(
  p: "today" | "week" | "month" | "last" | "year",
  now = new Date(),
): [string, string] {
  const t = now.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const [y, m, d] = t.split("-").map(Number) as [number, number, number];
  const iso = (dt: Date) => dt.toISOString().slice(0, 10);
  const utc = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd));
  if (p === "today") return [t, t];
  if (p === "week") {
    // the week starts on Saturday in Egypt
    const dow = utc(y, m, d).getUTCDay(); // 0 Sun … 6 Sat
    const back = (dow + 1) % 7;
    return [iso(utc(y, m, d - back)), t];
  }
  if (p === "month") return [iso(utc(y, m, 1)), t];
  if (p === "year") return [iso(utc(y, 1, 1)), t];
  return [iso(utc(y, m - 1, 1)), iso(utc(y, m, 0))];
}

export { today as cairoToday };

// ---- redesign 2026-12-11: what the overview, pipeline, follow-ups and import preview show -------------------
// Every figure below is counted from the leads the server already returned (crm_leads_list) — nothing is
// estimated, and no stage rule lives here: stages still move only through crm_log / crm_convert on the server.

export const STAGE_EN: Record<Stage, string> = {
  new: "New",
  contacted: "Contacted",
  interested: "Interested",
  quote: "Quote",
  later: "Follow up later",
  won: "Converted",
  lost: "Closed",
};
export const OUTCOME_EN: Record<string, string> = {
  interested: "Interested",
  quote_sent: "Quote sent",
  call_later: "Call me later",
  no_answer: "No answer",
  busy: "Busy / off",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
  won: "Won",
};
export const KIND_EN: Record<LeadKind, string> = {
  company: "Company",
  authority: "Authority",
  individual: "Individual",
};

/** The pipeline columns, in order. «فيه أمل» and «مقفول» are shown apart from the main flow. */
export const PIPELINE: Stage[] = ["new", "contacted", "interested", "quote", "later", "won"];

const isOpen = (l: Pick<Lead, "stage">) => l.stage !== "won" && l.stage !== "lost";
const UNTOUCHED_DAYS = 7;

/** Days since the lead was last called (or added, when never called). */
export function idleDays(l: Pick<Lead, "last_call_at" | "created_at">, now = new Date()): number {
  const from = new Date(l.last_call_at ?? l.created_at).getTime();
  return Math.max(0, Math.floor((now.getTime() - from) / 86_400_000));
}

export type FollowBucket = "late" | "today" | "upcoming" | "unscheduled" | "untouched";

/** Open leads sorted into the daily follow-up sections. A lead can be in «untouched» and one other section. */
export function followUps(leads: readonly Lead[], now = new Date()) {
  const out: Record<FollowBucket, Lead[]> = {
    late: [],
    today: [],
    upcoming: [],
    unscheduled: [],
    untouched: [],
  };
  for (const l of leads) {
    if (!isOpen(l)) continue;
    const d = dueState(l, now);
    if (d === "late") out.late.push(l);
    else if (d === "today") out.today.push(l);
    else if (d === "later") out.upcoming.push(l);
    else out.unscheduled.push(l);
    if (idleDays(l, now) >= UNTOUCHED_DAYS) out.untouched.push(l);
  }
  const byNext = (a: Lead, b: Lead) => (a.next_call_at ?? "").localeCompare(b.next_call_at ?? "");
  out.late.sort(byNext);
  out.today.sort(byNext);
  out.upcoming.sort(byNext);
  out.unscheduled.sort((a, b) => a.created_at.localeCompare(b.created_at));
  out.untouched.sort((a, b) => idleDays(b, now) - idleDays(a, now));
  return out;
}
export { UNTOUCHED_DAYS };

/** The overview's headline numbers. «اتواصلنا» = at least one call logged; conversion = won ÷ contacted. */
export function overview(leads: readonly Lead[], now = new Date()) {
  const c = stageCounts(leads);
  let contacted = 0;
  let late = 0;
  let today = 0;
  let neverCalled = 0;
  let unscheduled = 0;
  for (const l of leads) {
    if (l.calls > 0 || l.stage === "won") contacted += 1;
    const d = dueState(l, now);
    if (d === "late") late += 1;
    if (d === "today") today += 1;
    if (isOpen(l) && l.calls === 0) neverCalled += 1;
    if (isOpen(l) && !l.next_call_at) unscheduled += 1;
  }
  return {
    total: leads.length,
    stages: c,
    open: c.open,
    contacted,
    late,
    today,
    neverCalled,
    unscheduled,
    conversion: contacted > 0 ? Math.round((c.won / contacted) * 1000) / 10 : null,
  };
}

/** Leads per source (an empty source is its own row). */
export function bySource(leads: readonly Lead[]) {
  const m = new Map<string, { source: string; leads: number; won: number; open: number }>();
  for (const l of leads) {
    const k = l.source.trim();
    const r = m.get(k) ?? { source: k, leads: 0, won: 0, open: 0 };
    r.leads += 1;
    if (l.stage === "won") r.won += 1;
    if (isOpen(l)) r.open += 1;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.leads - a.leads);
}

/** Per owner, from the leads as they are now (not a period report — that is crm_report). */
export function byOwner(leads: readonly Lead[], now = new Date()) {
  const m = new Map<
    string,
    {
      id: string;
      name: string;
      leads: number;
      contacted: number;
      interested: number;
      won: number;
      late: number;
      due: number;
    }
  >();
  for (const l of leads) {
    const id = l.owner_id ?? "";
    const r = m.get(id) ?? {
      id,
      name: l.owner_name ?? "",
      leads: 0,
      contacted: 0,
      interested: 0,
      won: 0,
      late: 0,
      due: 0,
    };
    r.leads += 1;
    if (l.calls > 0 || l.stage === "won") r.contacted += 1;
    if (l.stage === "interested" || l.stage === "quote") r.interested += 1;
    if (l.stage === "won") r.won += 1;
    const d = dueState(l, now);
    if (d === "late") r.late += 1;
    if (d === "late" || d === "today") r.due += 1;
    m.set(id, r);
  }
  return [...m.values()].sort((a, b) => b.leads - a.leads);
}

/** Week by week (weeks start Saturday, Cairo): leads added and leads won. Only weeks since the first lead. */
export function weeklyTrend(leads: readonly Lead[], weeks = 8, now = new Date()) {
  const [start] = presetRange("week", now);
  const base = new Date(`${start}T00:00:00Z`).getTime();
  const out = Array.from({ length: weeks }, (_, i) => {
    const from = new Date(base - (weeks - 1 - i) * 7 * 86_400_000).toISOString().slice(0, 10);
    return { week: from, added: 0, won: 0 };
  });
  const first = out[0]?.week ?? start;
  const slot = (iso: string | null) => {
    if (!iso) return -1;
    const day = dayOf(iso);
    if (day < first) return -1;
    let i = out.length - 1;
    while (i > 0 && (out[i]?.week ?? "") > day) i -= 1;
    return i;
  };
  for (const l of leads) {
    const a = slot(l.created_at);
    if (a >= 0) out[a]!.added += 1;
    const w = l.stage === "won" ? slot(l.won_at) : -1;
    if (w >= 0) out[w]!.won += 1;
  }
  const oldest = leads.reduce(
    (m, l) => (dayOf(l.created_at) < m ? dayOf(l.created_at) : m),
    "9999",
  );
  return out.filter((w, i) => i === out.length - 1 || addDays(w.week, 7) > oldest);
}
const addDays = (day: string, n: number) =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

// ---- import preview: what the server will skip, said before the upload ------------------------------------

export const phoneKey = (p: string) => p.replace(/\D/g, "");
const NAME_WORDS = new Set(
  ["شركة", "شركه", "مؤسسة", "مؤسسه", "هيئة", "هيئه", "company", "co", "ltd", "llc"].map((w) =>
    fold(w),
  ),
);
/** A company name without «شركة / مؤسسة / company…», spaces and signs — to spot the same name written twice. */
const nameKey = (s: string) =>
  fold(s)
    .split(/[\s.,،-]+/)
    .filter((w) => w && !NAME_WORDS.has(w))
    .join("")
    .replace(/[^\p{L}\p{N}]+/gu, "");

export type ImportCheck = {
  /** rows ready to send */
  ready: number;
  /** phone with fewer than 7 digits (the server refuses these) */
  invalid: { company: string; phone: string }[];
  /** same phone already in the visible leads (the server skips these) */
  existing: { company: string; phone: string; match: string }[];
  /** same phone twice in this file (only the first is added) */
  repeated: { company: string; phone: string }[];
  /** a different phone but a very close company name to a lead we can see — a warning, still imported */
  similar: { company: string; match: string }[];
};

/** Preview checks against the leads this user can see. The server stays the judge (phone_key is unique). */
export function checkImport(
  rows: readonly Record<string, string>[],
  known: readonly Pick<Lead, "company" | "phone" | "phone2">[],
): ImportCheck {
  const phones = new Map<string, string>();
  const names = new Map<string, string>();
  for (const l of known) {
    phones.set(phoneKey(l.phone), l.company);
    if (l.phone2) phones.set(phoneKey(l.phone2), l.company);
    const n = nameKey(l.company);
    if (n.length >= 3) names.set(n, l.company);
  }
  const seen = new Set<string>();
  const out: ImportCheck = { ready: 0, invalid: [], existing: [], repeated: [], similar: [] };
  for (const r of rows) {
    const company = r["company"] ?? "";
    const phone = r["phone"] ?? "";
    const k = phoneKey(phone);
    if (k.length < 7 || company.trim().length < 2) {
      out.invalid.push({ company, phone });
      continue;
    }
    if (phones.has(k)) {
      out.existing.push({ company, phone, match: phones.get(k) ?? "" });
      continue;
    }
    if (seen.has(k)) {
      out.repeated.push({ company, phone });
      continue;
    }
    seen.add(k);
    out.ready += 1;
    const n = nameKey(company);
    if (n.length >= 3 && names.has(n)) out.similar.push({ company, match: names.get(n) ?? "" });
  }
  return out;
}

/** Split ids between employees in turn (the same order crm_import uses). */
export function shareOut(ids: readonly string[], owners: readonly string[]): Map<string, string[]> {
  const m = new Map<string, string[]>(owners.map((o) => [o, []]));
  ids.forEach((id, i) => {
    const o = owners[i % owners.length];
    if (o) m.get(o)?.push(id);
  });
  return m;
}

// ---- reference look (owner 2026-12-11, second pass) -------------------------------------------------------

/** Leads added and leads won in the last `days` and in the same length before. `change` is null when the
 * period before had none (no invented baseline). */
export function periodStats(leads: readonly Lead[], days: number, now = new Date()) {
  const end = now.getTime();
  const start = end - days * 86_400_000;
  const prev = start - days * 86_400_000;
  const inRange = (iso: string | null, a: number, b: number) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return t >= a && t < b;
  };
  let added = 0;
  let addedPrev = 0;
  let won = 0;
  let wonPrev = 0;
  for (const l of leads) {
    if (inRange(l.created_at, start, end)) added += 1;
    else if (inRange(l.created_at, prev, start)) addedPrev += 1;
    if (l.stage === "won" && inRange(l.won_at, start, end)) won += 1;
    else if (l.stage === "won" && inRange(l.won_at, prev, start)) wonPrev += 1;
  }
  const change = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
  return {
    added,
    addedPrev,
    won,
    wonPrev,
    addedChange: change(added, addedPrev),
    wonChange: change(won, wonPrev),
  };
}

/** Average days from adding a lead to converting it (won leads only); null with none. */
export function avgConvertDays(leads: readonly Lead[]): number | null {
  const d = leads
    .filter((l) => l.stage === "won" && l.won_at)
    .map(
      (l) =>
        (new Date(l.won_at as string).getTime() - new Date(l.created_at).getTime()) / 86_400_000,
    );
  return d.length ? Math.round((d.reduce((a, b) => a + b, 0) / d.length) * 10) / 10 : null;
}

/** What a move to another stage means — stages change only through a call result or the conversion on the
 * server, so a move opens the lead with that result picked. null = not a move the server allows. */
export type MoveIntent = { kind: "call"; outcome: Outcome | null } | { kind: "convert" };
export function moveIntent(from: Stage, to: Stage): MoveIntent | null {
  if (from === to || from === "won" || to === "new") return null;
  if (to === "won") return from === "interested" || from === "quote" ? { kind: "convert" } : null;
  if (to === "interested") return { kind: "call", outcome: "interested" };
  if (to === "quote") return { kind: "call", outcome: "quote_sent" };
  if (to === "lost" || to === "later") return { kind: "call", outcome: "not_interested" };
  return { kind: "call", outcome: null }; // contacted: any answer keeps or sets it
}

export type SortKey = "due" | "name" | "last" | "next" | "stage";
const STAGE_ORDER: Stage[] = ["new", "contacted", "interested", "quote", "later", "won", "lost"];
export function sortBy(leads: Lead[], key: SortKey, desc: boolean): Lead[] {
  if (key === "due") return sortLeads(leads);
  const v = (l: Lead): string | number =>
    key === "name"
      ? l.company
      : key === "last"
        ? (l.last_call_at ?? "")
        : key === "next"
          ? (l.next_call_at ?? "9999")
          : STAGE_ORDER.indexOf(l.stage);
  const out = [...leads].sort((a, b) => {
    const x = v(a);
    const y = v(b);
    return typeof x === "number" && typeof y === "number"
      ? x - y
      : String(x).localeCompare(String(y), "ar");
  });
  return desc ? out.reverse() : out;
}

/** Rows of a sheet the import leaves out, with the reason (row = the sheet's own row number). */
export type RowProblem = {
  row: number;
  company: string;
  phone: string;
  reason: "no_name" | "no_phone" | "short_phone";
};
export function rowProblems(
  table: string[][],
  header: number,
  cols: readonly (SheetField | "")[],
): RowProblem[] {
  const ci = cols.indexOf("company");
  const ni = cols.indexOf("contact_name");
  const pi = cols.indexOf("phone");
  const out: RowProblem[] = [];
  table.slice(header + 1).forEach((r, i) => {
    if (!r.some((c) => (c ?? "").trim())) return; // empty line
    const company = ((ci >= 0 ? r[ci] : "") || (ni >= 0 ? r[ni] : "") || "").trim();
    const phone = (pi >= 0 ? (r[pi] ?? "") : "").trim();
    const row = header + i + 2;
    if (company.length < 2) out.push({ row, company, phone, reason: "no_name" });
    else if (!phone) out.push({ row, company, phone, reason: "no_phone" });
    else if (phoneKey(phone).length < 7) out.push({ row, company, phone, reason: "short_phone" });
  });
  return out;
}
