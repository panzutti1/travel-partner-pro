// «المركز المالي» — the right-side drawer behind every slice, bar and table row (owner 2026-12-15): the line or group,
// how it is calculated, the actual records under it (customers / suppliers from `company_position_parties`, ledger
// accounts from `ledger_accounts_list`) and whether they add up to the card. A difference is shown, never hidden.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, CheckCircle2, ExternalLink, Search } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { accountsQuery } from "@/features/ledger/api";
import type { Account } from "@/features/ledger/model";
import { companyPositionPartiesQuery, type PositionParties, type PositionNow } from "./api";
import {
  groups,
  items,
  mismatch,
  pctOf,
  totalOf,
  type GroupKey,
  type Item,
  type ItemKey,
  type Side,
} from "./breakdown";
import { r2 } from "./model";
import { egp } from "./tokens";

export type DrillTarget =
  { kind: "group"; side: Side; group: GroupKey } | { kind: "item"; key: ItemKey } | { kind: "net" };

type Rec = {
  id: string;
  name: string;
  sub?: string;
  value: number;
  /** the party page (bookings, documents) */
  page?: { to: "/customer" | "/suppliers"; id: string };
  /** the general ledger filtered on the party or the account */
  ledger?: { party?: string; account?: string };
};

/** the ledger codes behind a GL line (leaf accounts only) */
const GL: Partial<Record<ItemKey, { prefixes: string[]; sign: 1 | -1 }>> = {
  cash: { prefixes: ["111", "112", "113"], sign: 1 },
  custody_asset: { prefixes: ["1250"], sign: 1 },
  custody_liability: { prefixes: ["1250"], sign: -1 },
  salaries: { prefixes: ["2300"], sign: -1 },
  taxes: { prefixes: ["2200", "2210"], sign: -1 },
  partner_loan: { prefixes: ["25"], sign: -1 },
};

/** the records of one line; null when the line has no record source (then only the figure is shown) */
function recordsOf(
  key: ItemKey,
  p: PositionParties | undefined,
  acc: Account[] | undefined,
): Rec[] | null {
  const cust = (v: (c: PositionParties["customers"][number]) => number) =>
    (p?.customers ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      value: r2(v(c)),
      page: { to: "/customer" as const, id: c.id },
      ledger: { party: c.id },
    }));
  const sup = (v: (s: PositionParties["suppliers"][number]) => number) =>
    (p?.suppliers ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      value: r2(v(s)),
      page: { to: "/suppliers" as const, id: s.id },
      ledger: { party: s.id },
    }));
  switch (key) {
    case "customers":
      return cust((c) => c.bk ?? Number.NaN);
    case "customers_opening":
      return cust((c) => c.opening ?? Number.NaN);
    case "customers_credit":
      return cust((c) => c.free ?? c.credit - c.prepaid);
    case "customers_prepaid":
      return cust((c) => c.prepaid);
    case "insurance":
      return sup((s) => s.insurance);
    case "sup_free":
      return sup((s) => s.balance - (s.advance ?? 0));
    case "sup_advance":
      return sup((s) => s.advance ?? Number.NaN);
    case "suppliers_held":
      return sup((s) => s.held);
    case "suppliers_owed":
      return sup((s) => s.owed);
    default: {
      const gl = GL[key];
      if (!gl) return null;
      return (acc ?? [])
        .filter((a) => !a.is_group && gl.prefixes.some((x) => a.code.startsWith(x)))
        .map((a) => ({
          id: a.id,
          name: a.name,
          sub: a.code,
          value: r2(gl.sign * a.balance),
          ledger: { account: a.id },
        }));
    }
  }
}

const isGl = (k: ItemKey) => k in GL;
const isCustomer = (k: ItemKey) => k.startsWith("customers");

function Reconcile({ parts, card, what }: { parts: number; card: number; what: string }) {
  const d = mismatch(parts, card);
  return d === null ? (
    <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
      <CheckCircle2 className="size-4 shrink-0" /> مجموع {what} = رقم الكارت بالظبط ({egp(card)}).
    </p>
  ) : (
    <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>
        مجموع {what} {egp(parts)} والكارت {egp(card)} — فرق <bdi dir="ltr">{egp(d)}</bdi>. الكارت ما
        اتغيرش؛ الفرق محتاج مراجعة من الحسابات.
      </span>
    </p>
  );
}

function Records({ item, recs }: { item: Item; recs: Rec[] }) {
  const [q, setQ] = useState("");
  const missing = recs.some((r) => Number.isNaN(r.value));
  const live = recs.filter((r) => !Number.isNaN(r.value) && Math.abs(r.value) > 0.004);
  const total = r2(live.reduce((s, r) => s + r.value, 0));
  const shown = live
    .filter((r) => q.trim() === "" || r.name.includes(q.trim()) || (r.sub ?? "").includes(q.trim()))
    .sort((a, b) => b.value - a.value);
  if (missing)
    return (
      <p className="rounded-xl border border-dashed p-3 text-xs text-muted-foreground">
        تفصيل الرقم ده لكل عميل محتاج تحديث قاعدة البيانات (migration 20261214235820) — لسه ما
        اتطبقش.
      </p>
    );
  return (
    <div className="space-y-2">
      <Reconcile parts={total} card={item.value} what={isGl(item.key) ? "الحسابات" : "السجلات"} />
      {live.length > 8 && (
        <label className="flex items-center gap-2 rounded-xl border px-3 py-1.5">
          <Search className="size-4 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="بحث بالاسم…"
            className="w-full bg-transparent text-sm outline-none"
          />
        </label>
      )}
      <ul className="max-h-[45vh] divide-y overflow-y-auto rounded-xl border">
        {shown.map((r) => (
          <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{r.name}</p>
              <p className="text-xs text-muted-foreground">
                {r.sub ? (
                  <>
                    <bdi dir="ltr">{r.sub}</bdi> ·{" "}
                  </>
                ) : null}
                {pctOf(r.value, total)}% من البند
              </p>
            </div>
            <b dir="ltr" className="shrink-0 tabular-nums">
              {egp(r.value)}
            </b>
            {r.page && (
              <Link
                to={r.page.to}
                search={{ id: r.page.id } as never}
                title={
                  isCustomer(item.key)
                    ? "صفحة العميل: الحجوزات والمستندات"
                    : "صفحة المورد: الحجوزات والمستندات"
                }
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <ExternalLink className="size-4" />
              </Link>
            )}
            {r.ledger && (
              <Link
                to="/account-ledger"
                search={{ cur: "EGP", ...r.ledger } as never}
                title="القيود في دفتر الأستاذ"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <BookOpen className="size-4" />
              </Link>
            )}
          </li>
        ))}
        {shown.length === 0 && (
          <li className="px-3 py-4 text-center text-xs text-muted-foreground">مفيش سجلات.</li>
        )}
      </ul>
      <p className="text-[11px] text-muted-foreground">
        {live.length} سجل · <ExternalLink className="inline size-3" /> الحجوزات والمستندات ·{" "}
        <BookOpen className="inline size-3" /> المعاملات والقيود
      </p>
    </div>
  );
}

function ItemBlock({
  item,
  sideTotal,
  parties,
  accounts,
  loading,
}: {
  item: Item;
  sideTotal: number;
  parties: PositionParties | undefined;
  accounts: Account[] | undefined;
  loading: boolean;
}) {
  const recs = recordsOf(item.key, parties, accounts);
  return (
    <section className="space-y-2 rounded-2xl border bg-white p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold">{item.label}</h3>
          <p className="text-xs text-muted-foreground">
            {item.code ? (
              <>
                كود الحساب <bdi dir="ltr">{item.code}</bdi> ·{" "}
              </>
            ) : (
              "حساب فرعي (عملاء / موردين) · "
            )}
            {item.side === "asset" ? "أصول" : "خصوم"} · {pctOf(item.value, sideTotal)}% من الإجمالي
          </p>
        </div>
        <b dir="ltr" className="shrink-0 text-lg tabular-nums">
          {egp(item.value)}
        </b>
      </header>
      <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs leading-6 text-slate-600">
        {item.how}
      </p>
      {recs === null ? null : loading && recs.length === 0 ? (
        <p className="text-xs text-muted-foreground">بيتحمل السجلات…</p>
      ) : (
        <Records item={item} recs={recs} />
      )}
    </section>
  );
}

export function DrillDrawer({
  target,
  now,
  onClose,
  onOpenCash,
  parties: given,
}: {
  target: DrillTarget | null;
  now: PositionNow;
  /** the parties' rows after netting (owner 2026-12-15) — read from the server when not given */
  parties?: PositionParties;
  onClose: () => void;
  /** opens the treasuries board inside the page (owner 2026-12-15) */
  onOpenCash?: () => void;
}) {
  const open = target !== null;
  const all = useMemo(() => items(now), [now]);
  const wanted = useMemo((): { title: string; side?: Side; its: Item[]; card?: number } => {
    if (!target) return { title: "", its: [] };
    if (target.kind === "net")
      return { title: "صافي المركز المالي", its: all.filter((x) => Math.abs(x.value) > 0.004) };
    if (target.kind === "item") {
      const it = all.find((x) => x.key === target.key);
      return { title: it?.label ?? "", ...(it ? { side: it.side } : {}), its: it ? [it] : [] };
    }
    const g = groups(now, target.side).find((x) => x.key === target.group);
    return {
      title: g?.label ?? "",
      side: target.side,
      its: (g?.items ?? []).filter((x) => Math.abs(x.value) > 0.004),
      ...(g ? { card: g.total } : {}),
    };
  }, [target, all, now]);

  const needParties = open && wanted.its.some((x) => !isGl(x.key));
  const needGl = open && wanted.its.some((x) => isGl(x.key));
  const fetched = useQuery(companyPositionPartiesQuery(needParties && !given));
  const parties = {
    data: given ?? fetched.data,
    isLoading: !given && fetched.isLoading,
    isError: !given && fetched.isError,
    error: fetched.error,
  };
  const accounts = useQuery({ ...accountsQuery(now.day, "EGP"), enabled: needGl });

  const assets = totalOf(groups(now, "asset"));
  const liab = totalOf(groups(now, "liability"));

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        dir="rtl"
        className="w-full overflow-y-auto bg-slate-50 sm:max-w-xl"
      >
        <SheetHeader className="pr-8 text-right sm:text-right">
          <SheetTitle className="text-xl">{wanted.title}</SheetTitle>
          <SheetDescription>
            {target?.kind === "net" ? (
              <>
                الصافي = الأصول <bdi dir="ltr">{egp(assets)}</bdi> − الخصوم{" "}
                <bdi dir="ltr">{egp(liab)}</bdi> = <b dir="ltr">{egp(r2(assets - liab))}</b>
              </>
            ) : wanted.card !== undefined && wanted.side ? (
              <>
                الإجمالي <b dir="ltr">{egp(wanted.card)}</b> ·{" "}
                {pctOf(wanted.card, wanted.side === "asset" ? assets : liab)}% من{" "}
                {wanted.side === "asset" ? "أصول الشركة" : "الخصوم"}
              </>
            ) : (
              "البند وتفاصيله والسجلات اللي تحته."
            )}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          {wanted.its.map((it) => (
            <ItemBlock
              key={it.key}
              item={it}
              sideTotal={it.side === "asset" ? assets : liab}
              parties={parties.data}
              accounts={accounts.data}
              loading={parties.isLoading || accounts.isLoading}
            />
          ))}
          {onOpenCash && wanted.its.some((x) => x.key === "cash") && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCash();
              }}
              className="w-full cursor-pointer rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-orange-600"
            >
              افتح الخزائن والبنوك بالتفصيل
            </button>
          )}
          {(parties.isError || accounts.isError) && (
            <p className="rounded-xl border border-destructive/40 p-3 text-xs text-destructive">
              {((parties.error ?? accounts.error) as Error).message}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
