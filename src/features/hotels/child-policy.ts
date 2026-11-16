// Child policy (owner's decisions 2026-11-16): one policy per hotel for every season, and the same shape
// typed on an outside hotel line from what the company said.
//  • a child is younger than `max_age`; older = not a child (booked as an adult);
//  • a rule = child order (1st, 2nd … or 0 = «any additional child»: positions after the highest specific
//    one) × age range [from, to) × pricing: free | % of the ROOM price per night | fixed per night
//    (cost + sell) | the full room price;
//  • no matching rule = a clear message, never free.
// The server (ops_private.child_policy_clean / child_rule_match / child_rule_night) is the source of truth;
// these mirrors drive the editor, its «جرّب السياسة» panel and the outside hotel's preview.

export type ChildKind = "free" | "pct" | "fixed" | "full";
export type ChildRule = {
  child_no: number;
  age_from: number;
  age_to: number;
  kind: ChildKind;
  pct?: number;
  cost?: number;
  sell?: number;
  active: boolean;
};
export type ChildOrder = "oldest_first" | "youngest_first";
export type ChildPolicy = { max_age: number; order?: ChildOrder; rules: ChildRule[] };

export const CHILD_KIND_LABEL: Record<ChildKind, string> = {
  free: "مجانًا",
  pct: "نسبة من سعر الغرفة",
  fixed: "مبلغ ثابت في الليلة",
  full: "سعر الغرفة كامل",
};
const ORDINAL = [
  "الأول",
  "التاني",
  "التالت",
  "الرابع",
  "الخامس",
  "السادس",
  "السابع",
  "التامن",
  "التاسع",
];
export const childNoLabel = (n: number) =>
  n === 0 ? "أي طفل زيادة" : `الطفل ${ORDINAL[n - 1] ?? n}`;
const trim = (n: number) => String(Math.round(n * 100) / 100);

export function ruleLabel(r: ChildRule, currency = "") {
  const price =
    r.kind === "free"
      ? "مجانًا"
      : r.kind === "full"
        ? "سعر الغرفة كامل"
        : r.kind === "pct"
          ? `${trim(r.pct ?? 0)}% من سعر الغرفة`
          : `${trim(r.sell ?? 0)}${currency ? ` ${currency}` : ""} في الليلة`;
  return `${childNoLabel(r.child_no)} من ${trim(r.age_from)} لأقل من ${trim(r.age_to)}: ${price}`;
}

export type Match =
  | { status: "ok"; rule: ChildRule; label: string }
  | { status: "not_child" | "no_rule"; why: string };

/** The rule of child number `no` (1 = first in the room) aged `age` (same as ops_private.child_rule_match). */
export function matchRule(p: ChildPolicy, no: number, age: number): Match {
  if (age >= p.max_age)
    return {
      status: "not_child",
      why: `سن ${trim(age)} مش طفل هنا (الطفل أقل من ${trim(p.max_age)} سنة) — سجّله فرد كبير`,
    };
  const on = p.rules.filter((r) => r.active);
  const hit = (r: ChildRule) => age >= r.age_from && age < r.age_to;
  let r = on.find((x) => x.child_no === no && hit(x));
  if (!r) {
    const top = Math.max(0, ...on.filter((x) => x.child_no > 0).map((x) => x.child_no));
    if (no > top) r = on.find((x) => x.child_no === 0 && hit(x));
  }
  if (!r)
    return {
      status: "no_rule",
      why: `مفيش قاعدة للطفل رقم ${no} في الغرفة وسنه ${trim(age)}`,
    };
  return { status: "ok", rule: r, label: ruleLabel(r) };
}

/** One night of a child on a room priced `room` (cost or sell side). */
export function ruleNight(r: ChildRule, side: "cost" | "sell", room: number) {
  if (r.kind === "free") return 0;
  if (r.kind === "full") return room;
  if (r.kind === "pct") return Math.round(room * (r.pct ?? 0)) / 100;
  return (side === "cost" ? r.cost : r.sell) ?? 0;
}

/** Ages of one room in «first child» order. */
export const sortAges = (ages: readonly number[], order: ChildOrder = "oldest_first") =>
  [...ages].sort((a, b) => (order === "youngest_first" ? a - b : b - a));

export type ChildPrice = {
  age: number;
  child_no: number;
  match: Match;
  /** per night, sell side (null when not priced) */
  nightly: number | null;
};

/** Prices the children of one room for one night price (the «جرّب السياسة» panel). */
export function priceRoom(
  p: ChildPolicy,
  ages: readonly number[],
  roomPrice: number,
): ChildPrice[] {
  return sortAges(ages, p.order).map((age, i) => {
    const m = matchRule(p, i + 1, age);
    return {
      age,
      child_no: i + 1,
      match: m,
      nightly: m.status === "ok" ? ruleNight(m.rule, "sell", roomPrice) : null,
    };
  });
}

// ------------------------------------------------------------------ the editor's form
export type RuleForm = {
  key: number;
  child_no: number;
  age_from: string;
  age_to: string;
  kind: ChildKind;
  pct: string;
  cost: string;
  sell: string;
  active: boolean;
};
export type PolicyForm = { max_age: string; order: ChildOrder; rules: RuleForm[] };

let seq = 1;
const s = (v: number | undefined | null) => (v === undefined || v === null ? "" : String(v));
export const newRule = (child_no = 1): RuleForm => ({
  key: seq++,
  child_no,
  age_from: "0",
  age_to: "",
  kind: "free",
  pct: "",
  cost: "",
  sell: "",
  active: true,
});

export const emptyPolicyForm = (order: ChildOrder = "oldest_first"): PolicyForm => ({
  max_age: "12",
  order,
  rules: [],
});

/** Reads a policy coming from the server (or details of a booked outside hotel). */
export function readPolicy(v: unknown): ChildPolicy | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o["rules"]) || o["rules"].length === 0) return null;
  const n = (x: unknown) => (x === null || x === undefined || x === "" ? undefined : Number(x));
  return {
    max_age: Number(o["max_age"]) || 12,
    order: o["order"] === "youngest_first" ? "youngest_first" : "oldest_first",
    rules: (o["rules"] as Record<string, unknown>[]).map((r) => {
      const kind =
        (["free", "pct", "fixed", "full"] as const).find((k) => k === r["kind"]) ?? "free";
      const out: ChildRule = {
        child_no: Number(r["child_no"]) || 0,
        age_from: Number(r["age_from"]) || 0,
        age_to: Number(r["age_to"]) || 0,
        kind,
        active: r["active"] !== false,
      };
      const pct = n(r["pct"]);
      const cost = n(r["cost"]);
      const sell = n(r["sell"]);
      if (pct !== undefined) out.pct = pct;
      if (cost !== undefined) out.cost = cost;
      if (sell !== undefined) out.sell = sell;
      return out;
    }),
  };
}

export function policyForm(p: ChildPolicy | null, order: ChildOrder = "oldest_first"): PolicyForm {
  if (!p) return emptyPolicyForm(order);
  return {
    max_age: s(p.max_age),
    order: p.order ?? order,
    rules: p.rules.map((r) => ({
      key: seq++,
      child_no: r.child_no,
      age_from: s(r.age_from),
      age_to: s(r.age_to),
      kind: r.kind,
      pct: s(r.pct),
      cost: s(r.cost),
      sell: s(r.sell),
      active: r.active,
    })),
  };
}

const num = (v: string) => {
  const t = v.trim().replace(/,/g, "");
  if (t === "") return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};

/** The first problem with the form, like the server's checks (null = fine). */
export function policyProblem(f: PolicyForm, needCost = true): string | null {
  if (f.rules.length === 0) return null;
  const mx = num(f.max_age);
  if (mx === null || mx <= 0 || mx > 18) return "اكتب الطفل لحد سن كام (من 1 لـ 18)";
  for (const [i, r] of f.rules.entries()) {
    const w = `القاعدة ${i + 1}`;
    const af = num(r.age_from);
    const at = num(r.age_to);
    if (af === null || at === null || af < 0 || at <= af)
      return `${w}: السن «من» لازم يكون أصغر من «لحد»`;
    if (at > mx) return `${w}: السن لحد ${at} أكبر من سن الطفل الأقصى (${mx})`;
    if (r.kind === "pct") {
      const p = num(r.pct);
      if (p === null || p <= 0 || p > 100) return `${w}: النسبة لازم تكون أكبر من 0 ولحد 100%`;
    }
    if (r.kind === "fixed") {
      const sv = num(r.sell);
      const cv = num(r.cost);
      if (sv === null || sv < 0) return `${w}: اكتب سعر البيع لليلة`;
      if (needCost) {
        if (cv === null || cv < 0) return `${w}: اكتب التكلفة لليلة`;
        if (cv > sv) return `${w}: التكلفة أعلى من سعر البيع`;
      }
    }
  }
  const on = f.rules.filter((r) => r.active);
  for (const a of on)
    for (const b of on) {
      if (a === b || a.child_no !== b.child_no) continue;
      if (num(a.age_from)! < num(b.age_to)! && num(b.age_from)! < num(a.age_to)!)
        return `قاعدتين متداخلين لـ${childNoLabel(a.child_no)} — ظبط السن`;
    }
  return null;
}

/** Form → policy (the server cleans it again). Empty rules = no policy. */
export function formPolicy(f: PolicyForm): ChildPolicy | null {
  if (f.rules.length === 0) return null;
  return {
    max_age: num(f.max_age) ?? 12,
    order: f.order,
    rules: f.rules.map((r) => {
      const out: ChildRule = {
        child_no: r.child_no,
        age_from: num(r.age_from) ?? 0,
        age_to: num(r.age_to) ?? 0,
        kind: r.kind,
        active: r.active,
      };
      if (r.kind === "pct") out.pct = num(r.pct) ?? 0;
      if (r.kind === "fixed") {
        out.sell = num(r.sell) ?? 0;
        const c = num(r.cost);
        if (c !== null) out.cost = c;
      }
      return out;
    }),
  };
}

/**
 * Children of an outside hotel's room lines (one ages list per room unit) priced by the typed policy:
 * same sums as ops_private.ext_hotel_children (weekday / weekend night prices of each room line).
 */
export function extChildren(
  p: ChildPolicy | null,
  rooms: readonly {
    room: string;
    cost: number | null;
    sell: number | null;
    costWeekend: number | null;
    sellWeekend: number | null;
    children: readonly (readonly number[])[];
  }[],
  nights: number,
  weekendNights: number,
) {
  let cost = 0;
  let sell = 0;
  let count = 0;
  const problems: string[] = [];
  const lines: { room: string; room_no: number; age: number; label: string; sell: number }[] = [];
  for (const r of rooms) {
    r.children.forEach((unit, u) => {
      if (unit.length === 0) return;
      if (!p) {
        problems.push(`اكتب سياسة الأطفال اللي الشركة قالتها (فيه أطفال في «${r.room}»)`);
        return;
      }
      sortAges(unit, p.order).forEach((age, i) => {
        const m = matchRule(p, i + 1, age);
        if (m.status !== "ok") {
          problems.push(`${m.why} (غرفة «${r.room}» رقم ${u + 1})`);
          return;
        }
        const c = r.cost ?? 0;
        const v = r.sell ?? 0;
        const lc =
          ruleNight(m.rule, "cost", c) * (nights - weekendNights) +
          ruleNight(m.rule, "cost", r.costWeekend ?? c) * weekendNights;
        const ls =
          ruleNight(m.rule, "sell", v) * (nights - weekendNights) +
          ruleNight(m.rule, "sell", r.sellWeekend ?? v) * weekendNights;
        cost += lc;
        sell += ls;
        count++;
        lines.push({
          room: r.room,
          room_no: u + 1,
          age,
          label: m.label,
          sell: Math.round(ls * 100) / 100,
        });
      });
    });
  }
  return {
    count,
    cost: Math.round(cost * 100) / 100,
    sell: Math.round(sell * 100) / 100,
    lines,
    problem: problems[0] ?? null,
  };
}
