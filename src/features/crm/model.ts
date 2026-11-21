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
  due: "" | "due";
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
    if (f.due === "due" && !["late", "today"].includes(dueState(l))) return false;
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
