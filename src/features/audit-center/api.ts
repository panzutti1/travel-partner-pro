// Reads for «مركز التدقيق والنشاط». Read-only: `audit_log` is read with the signed-in user's own session, so its
// row security (`audit.view`) decides who sees anything; names of bookings / parties / hotels are looked up the
// same way — a record the reader may not open stays unnamed and gets no link. Nothing is written here.
import { supabase } from "@/integrations/supabase/client";
import {
  DOCS_OR,
  ENTITIES,
  REQUESTS_OR,
  actorName,
  cairoDayRange,
  entitiesMatching,
  entitiesOf,
  financeOr,
  fold,
  kindOr,
  nounOf,
  ownLabel,
  sensitiveOr,
  type ActionKind,
  type AuditRow,
  type Lang,
  type ModuleKey,
  type Names,
  type Person,
  type RecordRef,
} from "./model";

/* a loose view of the client for lookups over many tables by name (each still under row security) */
type LooseRes<T> = Promise<{ data: T[] | null; error: unknown }>;
type LooseQuery<T> = {
  in: (c: string, v: string[]) => LooseQuery<T> & LooseRes<T>;
  or: (f: string) => LooseQuery<T> & LooseRes<T>;
  limit: (n: number) => LooseQuery<T> & LooseRes<T>;
};
type Loose = { from: (t: string) => { select: <T>(c: string) => LooseQuery<T> & LooseRes<T> } };
const db = supabase as unknown as Loose;

async function rowsIn<T>(table: string, cols: string, col: string, ids: string[]): Promise<T[]> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return [];
  const out: T[] = [];
  for (let i = 0; i < uniq.length; i += 150) {
    try {
      const { data, error } = await db
        .from(table)
        .select<T>(cols)
        .in(col, uniq.slice(i, i + 150));
      if (!error && data) out.push(...data);
    } catch {
      /* a table the reader can't open: leave those records unnamed */
    }
  }
  return out;
}

const COLS = "id,action,entity,entity_id,actor_id,created_at,details";

/* `audit_feed` (migration 20261211135723_audit_coverage) strips cost keys for readers without
   supplier_costs.view. Until that migration is applied the page falls back to the raw table. */
let feed: "audit_feed" | "audit_log" | null = null;
async function source(): Promise<void> {
  if (feed) return;
  const { error } = await supabase.from("audit_feed").select("id").limit(1);
  feed =
    error && /PGRST205|42P01|audit_feed/.test(`${error.code} ${error.message}`)
      ? "audit_log"
      : "audit_feed";
}
// same columns either way
const feedFrom = () => supabase.from((feed ?? "audit_feed") as "audit_feed");

export type AuditFilters = {
  from: string; // Cairo day
  to: string;
  module: ModuleKey | "";
  kind: ActionKind | "";
  sensitive: boolean;
  person: string; // employee name typed
  role: string; // role code
  record: string; // record name / reference typed
  actor?: string | undefined; // one employee (profile)
  /** one box: employee name OR record / reference OR what was done (record word / module) */
  q?: string | undefined;
  /** a card of the page: vouchers · edit requests · accounting operations */
  scope?: Scope | undefined;
};
export type Scope = "" | "docs" | "requests" | "finance";
export const scopeOr = (s: Scope): string | null =>
  s === "docs" ? DOCS_OR : s === "requests" ? REQUESTS_OR : s === "finance" ? financeOr() : null;

export const emptyFilters = (from: string, to: string): AuditFilters => ({
  from,
  to,
  module: "",
  kind: "",
  sensitive: false,
  person: "",
  role: "",
  record: "",
});

/* ───────────── people ───────────── */

export type PeopleData = { people: Record<string, Person>; roles: Record<string, string> };

export async function loadPeople(): Promise<PeopleData> {
  await source();
  const [p, a, r] = await Promise.all([
    supabase.from("profiles").select("id,full_name,avatar_path"),
    db
      .from("access_assignments")
      .select<{ user_id: string; role_code: string }>("user_id,role_code"),
    db.from("access_roles").select<{ code: string; label_ar: string }>("code,label_ar"),
  ]);
  const people: Record<string, Person> = {};
  for (const x of p.data ?? [])
    people[x.id] = { id: x.id, name: x.full_name || "—", avatar: x.avatar_path ?? null, roles: [] };
  // assignments are readable with `users.view`; without it the role column stays empty
  for (const x of a.data ?? []) people[x.user_id]?.roles.push(x.role_code);
  const roles: Record<string, string> = {};
  for (const x of r.data ?? []) roles[x.code] = x.label_ar || x.code;
  return { people, roles };
}

/* ───────────── record search → ids ───────────── */

const clean = (q: string) => q.replace(/[,()*%\\"]/g, " ").trim();

type Found = { ids: string[]; res: string[]; party: string[] };
async function recordIds(q: string): Promise<Found> {
  const s = clean(q);
  if (s.length < 2) return { ids: [], res: [], party: [] };
  const like = `%${s}%`;
  const one = async <T extends { id: string }>(table: string, cols: string, or: string) => {
    try {
      const { data } = await db.from(table).select<T>(cols).or(or).limit(60);
      return data ?? [];
    } catch {
      return [];
    }
  };
  const [res, parties, docs, hotels, accounts, requests] = await Promise.all([
    one("reservations", "id", `ref.ilike.${like},lead_guest.ilike.${like}`),
    one("parties", "id", `code.ilike.${like},name.ilike.${like}`),
    one("fin_documents", "id", `ref.ilike.${like}`),
    one("accommodations", "id", `name.ilike.${like},code.ilike.${like}`),
    one("cash_accounts", "id", `name.ilike.${like},code.ilike.${like}`),
    one("transfer_requests", "id", `ref.ilike.${like}`),
  ]);
  const resIds = res.map((x) => x.id);
  const partyIds = parties.map((x) => x.id);
  const hotelIds = hotels.map((x) => x.id);
  type Id = { id: string };
  const [extras, stays, transfers, guests, allocs, contacts, services, payouts, roomTypes, rates] =
    await Promise.all([
      rowsIn<Id>("reservation_extras", "id", "reservation_id", resIds),
      rowsIn<Id>("reservation_stays", "id", "reservation_id", resIds),
      rowsIn<Id>("reservation_transfers", "id", "reservation_id", resIds),
      rowsIn<Id>("reservation_guests", "id", "reservation_id", resIds),
      rowsIn<Id>("fin_allocations", "id", "reservation_id", resIds),
      rowsIn<Id>("party_contacts", "id", "party_id", partyIds),
      rowsIn<Id>("supplier_services", "id", "party_id", partyIds),
      rowsIn<Id>("party_payout_accounts", "id", "party_id", partyIds),
      rowsIn<Id>("accommodation_room_types", "id", "accommodation_id", hotelIds),
      rowsIn<Id>("stay_rates", "id", "accommodation_id", hotelIds),
    ]);
  const rooms = await rowsIn<Id>(
    "reservation_stay_rooms",
    "id",
    "stay_id",
    stays.map((x) => x.id),
  );
  const ids = [
    ...resIds,
    ...partyIds,
    ...hotelIds,
    ...docs.map((x) => x.id),
    ...accounts.map((x) => x.id),
    ...requests.map((x) => x.id),
    ...[
      extras,
      stays,
      transfers,
      guests,
      allocs,
      contacts,
      services,
      payouts,
      roomTypes,
      rates,
      rooms,
    ]
      .flat()
      .map((x) => x.id),
  ].slice(0, 300);
  return { ids, res: resIds.slice(0, 100), party: partyIds.slice(0, 100) };
}

/* ───────────── the list ───────────── */

type Q = ReturnType<typeof base>;
function base(count: boolean, head = false) {
  return feedFrom()
    .select(COLS, count ? { count: "exact", head } : undefined)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
}

/** Apply the filters; returns null when they can't match anything (e.g. a name nobody has). */
async function applyFilters(
  q: Q,
  f: AuditFilters,
  people: Record<string, Person>,
): Promise<{ q: Q } | null> {
  // wrapped on purpose: awaiting a query builder itself would run the query
  const [start] = cairoDayRange(f.from);
  const [, end] = cairoDayRange(f.to);
  let x = q.gte("created_at", start).lt("created_at", end);
  if (f.module) x = x.in("entity", entitiesOf(f.module).length ? entitiesOf(f.module) : ["—"]);
  if (f.module === "other") x = x.not("entity", "in", `(${Object.keys(ENTITIES).join(",")})`);
  if (f.kind) x = x.or(kindOr(f.kind));
  if (f.sensitive) x = x.or(sensitiveOr());
  const sc = scopeOr(f.scope ?? "");
  if (sc) x = x.or(sc);
  if (f.q?.trim()) {
    const s = clean(f.q);
    const want = fold(f.q);
    const who = Object.values(people)
      .filter((p) => fold(p.name).includes(want))
      .map((p) => p.id);
    const found = await recordIds(f.q);
    const tables = entitiesMatching(f.q);
    const parts = ["key", "name", "code", "ref"].map((k) => `details->>${k}.ilike.*${s}*`);
    if (who.length) parts.push(`actor_id.in.(${who.join(",")})`);
    if (tables.length) parts.push(`entity.in.(${tables.join(",")})`);
    if (found.ids.length) parts.push(`entity_id.in.(${found.ids.join(",")})`);
    if (found.res.length)
      parts.push(`details->parent->>reservation_id.in.(${found.res.join(",")})`);
    if (found.party.length) parts.push(`details->parent->>party_id.in.(${found.party.join(",")})`);
    x = x.or(parts.join(","));
  }
  // employee: by name, by role, or one person
  let actors: string[] | null = null;
  if (f.person.trim()) {
    const want = fold(f.person);
    actors = Object.values(people)
      .filter((p) => fold(p.name).includes(want))
      .map((p) => p.id);
  }
  if (f.role) {
    const withRole = Object.values(people)
      .filter((p) => p.roles.includes(f.role))
      .map((p) => p.id);
    actors = actors ? actors.filter((a) => withRole.includes(a)) : withRole;
  }
  if (f.actor) actors = actors ? actors.filter((a) => a === f.actor) : [f.actor];
  if (actors) {
    if (!actors.length) return null;
    x = x.in("actor_id", actors);
  }
  if (f.record.trim()) {
    const s = clean(f.record);
    const found = await recordIds(f.record);
    const text = ["key", "name", "code", "ref"].map((k) => `details->>${k}.ilike.*${s}*`);
    const parts = [...text];
    if (found.ids.length) parts.push(`entity_id.in.(${found.ids.join(",")})`);
    // rows that only carry their booking / party in details.parent (cost lines, stages, approvals…)
    if (found.res.length)
      parts.push(`details->parent->>reservation_id.in.(${found.res.join(",")})`);
    if (found.party.length) parts.push(`details->parent->>party_id.in.(${found.party.join(",")})`);
    x = x.or(parts.join(","));
  }
  return { q: x };
}

export type Page = { rows: AuditRow[]; total: number };

export async function loadPage(
  f: AuditFilters,
  people: Record<string, Person>,
  page: number,
  size: number,
): Promise<Page> {
  const w = await applyFilters(base(true), f, people);
  if (!w) return { rows: [], total: 0 };
  const { data, count, error } = await w.q.range(page * size, page * size + size - 1);
  if (error) throw new Error("تعذر تحميل سجل النشاط.");
  return { rows: (data ?? []) as AuditRow[], total: count ?? 0 };
}

/** Every row of the filters, 1,000 at a time, up to `cap` (for Excel). */
export async function loadAll(
  f: AuditFilters,
  people: Record<string, Person>,
  cap = 10000,
): Promise<{ rows: AuditRow[]; capped: boolean }> {
  const rows: AuditRow[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const w = await applyFilters(base(false), f, people);
    if (!w) break;
    const { data, error } = await w.q.range(from, Math.min(from + 999, cap - 1));
    if (error) throw new Error("تعذر تحميل سجل النشاط.");
    rows.push(...((data ?? []) as AuditRow[]));
    if (!data || data.length < 1000) return { rows, capped: false };
  }
  return { rows, capped: rows.length >= cap };
}

async function countOf(
  f: AuditFilters,
  people: Record<string, Person>,
  extra?: (q: Q) => Q,
): Promise<number> {
  const w = await applyFilters(base(true, true), f, people);
  if (!w) return 0;
  const { count, error } = await (extra ? extra(w.q) : w.q);
  if (error) throw new Error("تعذر حساب الأرقام.");
  return count ?? 0;
}

export type Summary = {
  total: number;
  created: number;
  updated: number;
  deleted: number;
  sensitive: number;
  /** the reference page's cards */
  docs: number;
  requests: number;
  finance: number;
};

/** The cards: counts for the period (other filters left out on purpose — the cards describe the period). */
export async function loadSummary(
  from: string,
  to: string,
  people: Record<string, Person>,
): Promise<Summary> {
  const f = { ...emptyFilters(from, to) };
  const [total, created, updated, deleted, sensitive, docs, requests, finance] = await Promise.all([
    countOf(f, people),
    countOf(f, people, (q) => q.or(kindOr("create"))),
    countOf(f, people, (q) => q.or(kindOr("update"))),
    countOf(f, people, (q) => q.or(kindOr("delete"))),
    countOf(f, people, (q) => q.or(sensitiveOr())),
    countOf(f, people, (q) => q.or(DOCS_OR)),
    countOf(f, people, (q) => q.or(REQUESTS_OR)),
    countOf(f, people, (q) => q.or(financeOr())),
  ]);
  return { total, created, updated, deleted, sensitive, docs, requests, finance };
}

/** distinct employees who did something on a Cairo day */
export async function activeOn(day: string): Promise<number> {
  await source();
  const [s, e] = cairoDayRange(day);
  const seen = new Set<string>();
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await feedFrom()
      .select("actor_id")
      .gte("created_at", s)
      .lt("created_at", e)
      .not("actor_id", "is", null)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error("تعذر حساب الموظفين النشطين.");
    for (const x of data ?? []) if (x.actor_id) seen.add(x.actor_id);
    if (!data || data.length < 1000) break;
  }
  return seen.size;
}

/** first day the log holds anything (Cairo) — no comparison before it */
export async function firstLogDay(): Promise<string | null> {
  await source();
  const { data } = await feedFrom()
    .select("created_at")
    .order("created_at", { ascending: true })
    .limit(1);
  const t = data?.[0]?.created_at;
  return t
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(t))
    : null;
}

/** the other rows written by the same person in the same database step (same instant) */
export async function sameOperation(r: AuditRow): Promise<AuditRow[]> {
  let q = feedFrom().select(COLS).eq("created_at", r.created_at).neq("id", r.id);
  q = r.actor_id ? q.eq("actor_id", r.actor_id) : q.is("actor_id", null);
  const { data } = await q.order("id").limit(60);
  return (data ?? []) as AuditRow[];
}

/* ───────────── employee profile ───────────── */

export type ActorStats = {
  total: number;
  created: number;
  updated: number;
  deleted: number;
  sensitive: number;
  modules: Array<{ module: ModuleKey; n: number }>;
};

export async function loadActorStats(
  actor: string,
  from: string,
  to: string,
  people: Record<string, Person>,
): Promise<ActorStats> {
  const f: AuditFilters = { ...emptyFilters(from, to), actor };
  const mods = (Object.keys(MODULE_ORDER) as ModuleKey[]).filter((m) => m !== "other");
  const [total, created, updated, deleted, sensitive, ...per] = await Promise.all([
    countOf(f, people),
    countOf(f, people, (q) => q.or(kindOr("create"))),
    countOf(f, people, (q) => q.or(kindOr("update"))),
    countOf(f, people, (q) => q.or(kindOr("delete"))),
    countOf(f, people, (q) => q.or(sensitiveOr())),
    ...mods.map((m) => countOf({ ...f, module: m }, people)),
  ]);
  const modules: Array<{ module: ModuleKey; n: number }> = mods
    .map((m, i) => ({ module: m, n: per[i] ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const known = modules.reduce((s, x) => s + x.n, 0);
  if (total > known) modules.push({ module: "other", n: total - known });
  return { total, created, updated, deleted, sensitive, modules };
}
const MODULE_ORDER: Record<ModuleKey, true> = {
  bookings: true,
  finance: true,
  partners: true,
  hotels: true,
  pricing: true,
  users: true,
  settings: true,
  hr: true,
  strategy: true,
  other: true,
};

/* ───────────── naming the records of a page ───────────── */

type Res = { id: string; ref: string; lead_guest: string | null };
type Party = { id: string; code: string; name: string; is_customer: boolean; is_supplier: boolean };
type Named = { id: string; name: string; code?: string | null };
type Doc = { id: string; ref: string; kind: string };

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const after = (v: unknown) =>
  v && typeof v === "object" && "after" in (v as object) ? (v as { after: unknown }).after : v;

export type Resolved = { records: Record<number, RecordRef>; names: Names };

/** Readable names and links for the records of these rows (row security decides what can be named). */
export async function resolveRecords(
  rows: AuditRow[],
  people: Record<string, Person>,
  lang: Lang,
): Promise<Resolved> {
  const ids = (e: string | string[]) => {
    const set = Array.isArray(e) ? e : [e];
    return rows.filter((r) => set.includes(r.entity) && r.entity_id).map((r) => r.entity_id!);
  };
  type Ch = {
    reservation_id?: unknown;
    stay_id?: unknown;
    document_id?: unknown;
    party_id?: unknown;
    accommodation_id?: unknown;
    rate_id?: unknown;
  };
  const ch = (r: AuditRow): Ch => {
    const d = r.details as { changes?: Ch } | null;
    return d?.changes ?? {};
  };
  // parent links kept by md_private.audit since migration 20261211135723_audit_coverage
  type Pa = {
    reservation_id?: unknown;
    stay_id?: unknown;
    extra_id?: unknown;
    transfer_id?: unknown;
    document_id?: unknown;
    party_id?: unknown;
    accommodation_id?: unknown;
  };
  const pa = (r: AuditRow): Pa => (r.details as { parent?: Pa } | null)?.parent ?? {};
  const [pExtras, pStays, pTransfers] = await Promise.all([
    rowsIn<{ id: string; reservation_id: string }>(
      "reservation_extras",
      "id,reservation_id",
      "id",
      rows.map((r) => str(pa(r).extra_id) ?? ""),
    ),
    rowsIn<{ id: string; reservation_id: string }>(
      "reservation_stays",
      "id,reservation_id",
      "id",
      rows.map((r) => str(pa(r).stay_id) ?? ""),
    ),
    rowsIn<{ id: string; reservation_id: string }>(
      "reservation_transfers",
      "id,reservation_id",
      "id",
      rows.map((r) => str(pa(r).transfer_id) ?? ""),
    ),
  ]);
  // children → parents (live rows first, then what an insert stored)
  const [
    extras,
    stays,
    transfers,
    guests,
    rooms,
    allocs,
    contacts,
    services,
    payouts,
    links,
    photos,
    rtypes,
    rates,
    rateRooms,
  ] = await Promise.all([
    rowsIn<{ id: string; reservation_id: string }>(
      "reservation_extras",
      "id,reservation_id",
      "id",
      ids("reservation_extras"),
    ),
    rowsIn<{ id: string; reservation_id: string }>(
      "reservation_stays",
      "id,reservation_id",
      "id",
      ids("reservation_stays"),
    ),
    rowsIn<{ id: string; reservation_id: string }>(
      "reservation_transfers",
      "id,reservation_id",
      "id",
      ids("reservation_transfers"),
    ),
    rowsIn<{ id: string; reservation_id: string; full_name: string }>(
      "reservation_guests",
      "id,reservation_id,full_name",
      "id",
      ids("reservation_guests"),
    ),
    rowsIn<{ id: string; stay_id: string }>(
      "reservation_stay_rooms",
      "id,stay_id",
      "id",
      ids("reservation_stay_rooms"),
    ),
    rowsIn<{ id: string; reservation_id: string | null; document_id: string }>(
      "fin_allocations",
      "id,reservation_id,document_id",
      "id",
      ids("fin_allocations"),
    ),
    rowsIn<{ id: string; party_id: string; name: string }>(
      "party_contacts",
      "id,party_id,name",
      "id",
      ids("party_contacts"),
    ),
    rowsIn<{ id: string; party_id: string; title: string | null }>(
      "supplier_services",
      "id,party_id,title",
      "id",
      ids("supplier_services"),
    ),
    rowsIn<{ id: string; party_id: string }>(
      "party_payout_accounts",
      "id,party_id",
      "id",
      ids("party_payout_accounts"),
    ),
    rowsIn<{ id: string; party_id: string }>(
      "supplier_portal_links",
      "id,party_id",
      "id",
      ids("supplier_portal_links"),
    ),
    rowsIn<{ id: string; accommodation_id: string }>(
      "accommodation_photos",
      "id,accommodation_id",
      "id",
      ids("accommodation_photos"),
    ),
    rowsIn<{ id: string; accommodation_id: string }>(
      "accommodation_room_types",
      "id,accommodation_id",
      "id",
      ids("accommodation_room_types"),
    ),
    rowsIn<{ id: string; accommodation_id: string; kind: string }>(
      "stay_rates",
      "id,accommodation_id,kind",
      "id",
      ids("stay_rates"),
    ),
    rowsIn<{ id: string; rate_id: string }>(
      "stay_rate_rooms",
      "id,rate_id",
      "id",
      ids(["stay_rate_rooms", "stay_rate_dates"]),
    ),
  ]);
  const roomStays = await rowsIn<{ id: string; reservation_id: string }>(
    "reservation_stays",
    "id,reservation_id",
    "id",
    rooms.map((x) => x.stay_id),
  );
  const rateParents = await rowsIn<{ id: string; accommodation_id: string }>(
    "stay_rates",
    "id,accommodation_id",
    "id",
    rateRooms.map((x) => x.rate_id),
  );
  const m = <T extends { id: string }, V>(xs: T[], f: (x: T) => V) =>
    Object.fromEntries(xs.map((x) => [x.id, f(x)])) as Record<string, V>;
  const stayRes = {
    ...m(stays, (x) => x.reservation_id),
    ...m(roomStays, (x) => x.reservation_id),
  };
  const rateHotel = {
    ...m(rates, (x) => x.accommodation_id),
    ...m(rateParents, (x) => x.accommodation_id),
  };

  // each row → its parent ids
  type Want = {
    res?: string | undefined;
    party?: string | undefined;
    hotel?: string | undefined;
    doc?: string | undefined;
    account?: string | undefined;
  };
  const want: Record<number, Want> = {};
  for (const r of rows) {
    const c = ch(r);
    const id = r.entity_id ?? "";
    const w: Want = {};
    switch (r.entity) {
      case "reservations":
        w.res = id;
        break;
      case "reservation_extras":
      case "reservation_stays":
      case "reservation_transfers":
      case "reservation_guests": {
        const src = {
          reservation_extras: extras,
          reservation_stays: stays,
          reservation_transfers: transfers,
          reservation_guests: guests,
        }[r.entity];
        w.res =
          src.find((x) => x.id === id)?.reservation_id ?? str(after(c.reservation_id)) ?? undefined;
        break;
      }
      case "reservation_stay_rooms": {
        const st = rooms.find((x) => x.id === id)?.stay_id ?? str(after(c.stay_id));
        w.res = st ? stayRes[st] : undefined;
        break;
      }
      case "reservation_stay_costs":
        w.res = str(c.stay_id) ? stayRes[str(c.stay_id)!] : undefined;
        break;
      case "fin_allocations": {
        const a = allocs.find((x) => x.id === id);
        w.res = a?.reservation_id ?? str(after(c.reservation_id)) ?? undefined;
        w.doc = a?.document_id ?? str(after(c.document_id)) ?? undefined;
        break;
      }
      case "fin_documents":
        w.doc = id;
        break;
      case "cash_accounts":
        w.account = id;
        break;
      case "parties":
        w.party = id;
        break;
      case "party_contacts":
      case "supplier_services":
      case "party_payout_accounts":
      case "supplier_portal_links":
      case "payment_terms": {
        const src = {
          party_contacts: contacts,
          supplier_services: services,
          party_payout_accounts: payouts,
          supplier_portal_links: links,
          payment_terms: [] as { id: string; party_id: string }[],
        }[r.entity];
        w.party = src.find((x) => x.id === id)?.party_id ?? str(after(c.party_id)) ?? undefined;
        if (r.entity === "payment_terms") w.hotel = str(after(c.accommodation_id)) ?? undefined;
        break;
      }
      case "accommodations":
        w.hotel = id;
        break;
      case "accommodation_photos":
      case "accommodation_room_types":
      case "accommodation_documents": {
        const src = r.entity === "accommodation_photos" ? photos : rtypes;
        w.hotel =
          src.find((x) => x.id === id)?.accommodation_id ??
          str(after(c.accommodation_id)) ??
          undefined;
        break;
      }
      case "stay_rates":
        w.hotel = rateHotel[id] ?? str(after(c.accommodation_id)) ?? undefined;
        break;
      case "stay_rate_rooms":
      case "stay_rate_dates": {
        const rate = rateRooms.find((x) => x.id === id)?.rate_id ?? str(after(c.rate_id));
        w.hotel = rate ? rateHotel[rate] : undefined;
        break;
      }
      default: {
        // business actions on a party / booking carry the record in entity_id
        if (r.entity === "parties") w.party = id;
      }
    }
    const p = pa(r);
    const viaChild =
      pExtras.find((x) => x.id === str(p.extra_id))?.reservation_id ??
      pStays.find((x) => x.id === str(p.stay_id))?.reservation_id ??
      pTransfers.find((x) => x.id === str(p.transfer_id))?.reservation_id;
    w.res ??= str(p.reservation_id) ?? viaChild ?? undefined;
    w.doc ??= str(p.document_id) ?? undefined;
    w.party ??= str(p.party_id) ?? undefined;
    w.hotel ??= str(p.accommodation_id) ?? undefined;
    want[r.id] = w;
  }
  const all = Object.values(want);
  const [res, parties, hotels, docs, accounts, requests, plans] = await Promise.all([
    rowsIn<Res>(
      "reservations",
      "id,ref,lead_guest",
      "id",
      all.map((w) => w.res ?? ""),
    ),
    rowsIn<Party>(
      "parties",
      "id,code,name,is_customer,is_supplier",
      "id",
      all.map((w) => w.party ?? ""),
    ),
    rowsIn<Named>(
      "accommodations",
      "id,name,code",
      "id",
      all.map((w) => w.hotel ?? ""),
    ),
    rowsIn<Doc>(
      "fin_documents",
      "id,ref,kind",
      "id",
      all.map((w) => w.doc ?? ""),
    ),
    rowsIn<Named>(
      "cash_accounts",
      "id,name,code",
      "id",
      all.map((w) => w.account ?? ""),
    ),
    rowsIn<{ id: string; ref: string }>(
      "transfer_requests",
      "id,ref",
      "id",
      ids("transfer_requests"),
    ),
    rowsIn<Named>("strat_plans", "id,name", "id", ids("strat_plans")),
  ]);
  // records with their own number come first (the booking goes in the second line)
  const [cCheques, sCheques, payroll] = await Promise.all([
    rowsIn<{ id: string; ref: string }>(
      "customer_cheques",
      "id,ref",
      "id",
      ids("customer_cheques"),
    ),
    rowsIn<{ id: string; ref: string }>(
      "supplier_cheques",
      "id,ref",
      "id",
      ids("supplier_cheques"),
    ),
    rowsIn<{ id: string; month: string }>("payroll_runs", "id,month", "id", ids("payroll_runs")),
  ]);
  const ownRef: Record<string, string> = {
    ...m(cCheques, (x) => x.ref),
    ...m(sCheques, (x) => x.ref),
    ...m(requests, (x) => x.ref),
    ...m(payroll, (x) => x.month.slice(0, 7)),
  };
  const R = m(res, (x) => x);
  const P = m(parties, (x) => x);
  const H = m(hotels, (x) => x);
  const D = m(docs, (x) => x);
  const A = m(accounts, (x) => x);

  // uuid → name, for before/after values that point at people / parties / hotels / accounts / bookings
  const names: Names = {};
  for (const p of Object.values(people)) names[p.id] = p.name;
  for (const x of parties) names[x.id] = `${x.code} ${x.name}`;
  for (const x of hotels) names[x.id] = x.name;
  for (const x of accounts) names[x.id] = x.name;
  for (const x of res) names[x.id] = x.ref;
  for (const x of docs) names[x.id] = x.ref;

  const records: Record<number, RecordRef> = {};
  for (const r of rows) {
    const w: Want = want[r.id] ?? {};
    const noun = nounOf(r.entity, lang);
    const own = ownLabel(r);
    let rec: RecordRef = { label: own ?? "", noun };
    const b = w.res ? R[w.res] : undefined;
    const dd = w.doc ? D[w.doc] : undefined;
    const pp = w.party ? P[w.party] : undefined;
    const hh = w.hotel ? H[w.hotel] : undefined;
    const aa = w.account ? A[w.account] : undefined;
    const mine = r.entity_id ? ownRef[r.entity_id] : undefined;
    if (mine) {
      // a cheque / transfer request / payroll run: its own number, the booking under it
      rec = {
        label: mine,
        noun,
        sub: b ? `${nounOf("reservations", lang)} ${b.ref}` : undefined,
        ...(b ? { link: { to: "/booking-stages", search: { open: b.id } } } : {}),
      };
    } else if (b) {
      rec = {
        label: b.ref,
        noun,
        sub:
          r.entity === "reservations"
            ? (b.lead_guest ?? undefined)
            : `${nounOf("reservations", lang)} ${b.ref}`,
        link: { to: "/booking-stages", search: { open: b.id } },
      };
      if (r.entity === "reservation_guests") {
        const g = guests.find((x) => x.id === r.entity_id);
        if (g?.full_name) rec.sub = g.full_name;
      }
    } else if (dd) {
      rec = { label: dd.ref, noun, link: { to: "/vouchers", search: { doc: dd.id } } };
    } else if (pp) {
      const p = pp;
      rec = {
        label: `${p.code} ${p.name}`,
        noun,
        link: p.is_customer
          ? { to: "/customer", search: { id: p.id } }
          : { to: "/suppliers", search: { id: p.id } },
      };
      if (r.entity === "party_contacts") rec.sub = contacts.find((x) => x.id === r.entity_id)?.name;
      if (r.entity === "supplier_services")
        rec.sub = services.find((x) => x.id === r.entity_id)?.title ?? undefined;
    } else if (hh) {
      rec = { label: hh.name, noun, link: { to: "/hotel", search: { id: hh.id } } };
      if (r.entity === "stay_rates") {
        const k = rates.find((x) => x.id === r.entity_id)?.kind;
        if (k)
          rec.sub =
            k === "cost"
              ? lang === "en"
                ? "Cost season"
                : "موسم تكلفة"
              : lang === "en"
                ? "Selling season"
                : "موسم بيع";
      }
    } else if (aa) {
      rec = { label: aa.name, noun, link: { to: "/cash-balances", search: { account: aa.id } } };
    } else if (r.entity === "strat_plans") {
      const t = plans.find((x) => x.id === r.entity_id);
      if (t) rec = { label: t.name, noun };
    } else if ((r.entity === "profiles" || r.entity === "profile") && r.entity_id) {
      const n = people[r.entity_id]?.name ?? str((r.details as { name?: unknown } | null)?.name);
      if (n) rec = { label: n, noun };
    } else if (r.entity === "company_profile") {
      rec = { label: lang === "en" ? "Company profile" : "بيانات الشركة", noun };
    }
    if (!rec.label && r.entity_id && people[r.entity_id])
      rec = { label: actorName(r.entity_id, people, lang), noun };
    records[r.id] = rec;
  }
  return { records, names };
}
