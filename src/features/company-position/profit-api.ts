// «تحليل الربح»: reads only. The P&L ledger lines of a period (row security: `finance.view`), the customer / supplier
// tags of their recognition entries, what each booking line is (reservation tables, their own row security) and the
// names of the parties. Run AFTER `ledger_monthly` of the same period — that call brings the books up to date
// (`ledger_sync`) — so these lines are the ones the income statement summed. See `profit.ts`.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ALL_CUR } from "@/features/ledger/model";
import type { AccKind, LineMeta, PartyTag, PlRawLine, ResMeta } from "./profit";

const PAGE = 1000;
const CHUNK = 150;
const num = (v: unknown) => Number(v ?? 0) || 0;

type Row = {
  account_id: string;
  party_id: string | null;
  reservation_id: string | null;
  line_id: string | null;
  currency: string;
  debit: number;
  credit: number;
  base_debit: number;
  base_credit: number;
  fx_currency: string | null;
  entry_id: string;
  ledger_entries: { entry_date: string; source: string } | null;
};
/** the accounts the analysis reads: every revenue / cost / expense account + customers (1200) and suppliers (2100) */
export type AccRef = { id: string; type: string; system_key: string | null };

function chunks<T>(xs: readonly T[], n = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}
function fail(e: { message?: string } | null, what: string): never {
  throw new Error(`${what}${e?.message ? ` (${e.message})` : ""}`);
}

export type ProfitData = {
  lines: PlRawLine[];
  tags: PartyTag[];
  meta: Map<string, LineMeta>;
  res: Map<string, ResMeta>;
  names: Map<string, string>;
};

async function readLines(
  from: string,
  to: string,
  cur: string,
  accounts: readonly AccRef[],
): Promise<{ lines: PlRawLine[]; tags: PartyTag[] }> {
  const accOf = new Map(
    accounts
      .filter(
        (a) =>
          a.type === "revenue" ||
          a.type === "cost" ||
          a.type === "expense" ||
          a.system_key === "customers" ||
          a.system_key === "suppliers",
      )
      .map((a) => [a.id, a]),
  );
  const all = cur === ALL_CUR;
  const closing = new Set<string>();
  {
    const r = await supabase.from("fiscal_years").select("entry_id, reversal_entry_id");
    if (r.error) fail(r.error, "تعذر تحميل السنوات المالية.");
    for (const y of (r.data ?? []) as {
      entry_id: string | null;
      reversal_entry_id: string | null;
    }[]) {
      if (y.entry_id) closing.add(y.entry_id);
      if (y.reversal_entry_id) closing.add(y.reversal_entry_id);
    }
  }
  const rows: Row[] = [];
  for (let page = 0; ; page++) {
    let q = supabase
      .from("ledger_lines")
      .select(
        "account_id, party_id, reservation_id, line_id, currency, debit, credit, base_debit, base_credit, fx_currency, entry_id, ledger_entries!inner(entry_date, source)",
      )
      .in("account_id", [...accOf.keys()])
      .gte("ledger_entries.entry_date", from)
      .lte("ledger_entries.entry_date", to);
    if (!all) q = q.eq("currency", cur).is("fx_currency", null);
    const r = await q.order("id").range(page * PAGE, page * PAGE + PAGE - 1);
    if (r.error) fail(r.error, "تعذر تحميل قيود الإيرادات والتكاليف.");
    const got = (r.data ?? []) as unknown as Row[];
    rows.push(...got);
    if (got.length < PAGE) break;
  }
  const lines: PlRawLine[] = [];
  const tags: PartyTag[] = [];
  for (const x of rows) {
    const e = x.ledger_entries;
    const a = accOf.get(x.account_id);
    if (!e || !a || closing.has(x.entry_id)) continue;
    if (a.system_key === "customers" || a.system_key === "suppliers") {
      if (e.source === "recognition" && x.line_id)
        tags.push({
          line_id: x.line_id,
          side: a.system_key === "customers" ? "customer" : "supplier",
          party_id: x.party_id,
          reservation_id: x.reservation_id,
        });
      continue;
    }
    if (a.type !== "revenue" && a.type !== "cost" && a.type !== "expense") continue;
    lines.push({
      date: e.entry_date,
      source: e.source,
      account_id: x.account_id,
      type: a.type as AccKind,
      system_key: a.system_key,
      party_id: x.party_id,
      reservation_id: x.reservation_id,
      line_id: x.line_id,
      amount: all ? num(x.base_debit) - num(x.base_credit) : num(x.debit) - num(x.credit),
    });
  }
  return { lines, tags };
}

async function readMeta(lineIds: string[], resIds: Set<string>) {
  const meta = new Map<string, LineMeta>();
  for (const ids of chunks(lineIds)) {
    const [ex, st, tr] = await Promise.all([
      supabase
        .from("reservation_extras")
        .select("id, reservation_id, service_kind, description, supplier_party_id")
        .in("id", ids),
      supabase
        .from("reservation_stays")
        .select("id, reservation_id, supplier_party_id")
        .in("id", ids),
      supabase
        .from("reservation_transfers")
        .select("id, reservation_id, supplier_party_id")
        .in("id", ids),
    ]);
    if (ex.error || st.error || tr.error)
      fail(ex.error ?? st.error ?? tr.error, "تعذر تحميل بيانات الخدمات.");
    for (const e of ex.data ?? [])
      meta.set(e.id, {
        line_id: e.id,
        kind: "extra",
        service_kind: e.service_kind,
        title: e.description,
        reservation_id: e.reservation_id,
        supplier_id: e.supplier_party_id,
      });
    for (const s of st.data ?? [])
      meta.set(s.id, {
        line_id: s.id,
        kind: "stay",
        service_kind: "stay",
        title: "فندق متعاقد",
        reservation_id: s.reservation_id,
        supplier_id: s.supplier_party_id,
      });
    for (const t of tr.data ?? [])
      meta.set(t.id, {
        line_id: t.id,
        kind: "transfer",
        service_kind: "transfer",
        title: "نقل",
        reservation_id: t.reservation_id,
        supplier_id: t.supplier_party_id,
      });
  }
  for (const m of meta.values()) resIds.add(m.reservation_id);
  const res = new Map<string, ResMeta>();
  for (const ids of chunks([...resIds])) {
    const r = await supabase
      .from("reservations")
      .select("id, ref, customer_party_id")
      .in("id", ids);
    if (r.error) fail(r.error, "تعذر تحميل الحجوزات.");
    for (const x of r.data ?? [])
      res.set(x.id, { id: x.id, ref: x.ref, customer_id: x.customer_party_id });
  }
  return { meta, res };
}

async function readNames(ids: Set<string>) {
  const names = new Map<string, string>();
  for (const part of chunks([...ids])) {
    const r = await supabase.from("parties").select("id, name").in("id", part);
    if (r.error) fail(r.error, "تعذر تحميل أسماء العملاء والموردين.");
    for (const p of r.data ?? []) names.set(p.id, p.name);
  }
  return names;
}

export function profitDataQuery(
  from: string,
  to: string,
  cur: string,
  accounts: readonly AccRef[] | undefined,
  enabled: boolean,
) {
  return queryOptions({
    queryKey: ["ledger", "profit-analysis", from, to, cur, accounts?.length ?? 0] as const,
    enabled: enabled && !!accounts?.length,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
    queryFn: async (): Promise<ProfitData> => {
      const { lines, tags } = await readLines(from, to, cur, accounts ?? []);
      const lineIds = [
        ...new Set(
          lines.filter((l) => l.source === "recognition" && l.line_id).map((l) => l.line_id!),
        ),
      ];
      const resIds = new Set<string>();
      for (const l of lines) if (l.reservation_id) resIds.add(l.reservation_id);
      for (const t of tags) if (t.reservation_id) resIds.add(t.reservation_id);
      const { meta, res } = await readMeta(lineIds, resIds);
      const parties = new Set<string>();
      for (const t of tags) if (t.party_id) parties.add(t.party_id);
      for (const m of meta.values()) if (m.supplier_id) parties.add(m.supplier_id);
      for (const r of res.values()) if (r.customer_id) parties.add(r.customer_id);
      const names = await readNames(parties);
      return { lines, tags, meta, res, names };
    },
  });
}
