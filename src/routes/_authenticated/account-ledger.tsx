import { PartyLink } from "@/features/party-net/PartyLink";
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Field, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { PartyPicker, type PickedParty } from "@/features/finance/components";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { accountsQuery, entriesQuery, linesQuery, type Entry } from "@/features/ledger/api";
import { Amount, EntrySheet, PeriodBar, SourceBadge } from "@/features/ledger/components";
import {
  TYPE_LABEL,
  downloadText,
  natural,
  readLedgerSearch,
  toCsv,
  withRunning,
  type AccountType,
  type LedgerLine,
  ALL_CUR,
  curLabel,
  fmt,
} from "@/features/ledger/model";

// «دفتر الأستاذ»: one account's movements with a running balance (a group shows everything under it).
export const Route = createFileRoute("/_authenticated/account-ledger")({
  validateSearch: readLedgerSearch,
  head: () => ({
    meta: [
      { title: "دفتر الأستاذ — Valley X" },
      { name: "description", content: "حركة أي حساب برصيد متحرك." },
    ],
  }),
  component: LedgerPage,
});

function LedgerPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const canManage = allows("ledger.manage");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const from = s.from ?? `${today.slice(0, 4)}-01-01`;
  const to = s.to ?? today;
  const cur = s.cur ?? ALL_CUR;
  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const account = accounts.data?.find((a) => a.id === s.account) ?? null;
  const [party, setParty] = useState<PickedParty | null>(null);
  const lines = useQuery({
    ...linesQuery({
      account: s.account ?? "",
      from,
      to,
      currency: cur,
      party: party?.id ?? s.party ?? "",
    }),
    enabled: can && Boolean(s.account),
  });
  const [openRef, setOpenRef] = useState<string | null>(null);
  const opened = useQuery({
    ...entriesQuery({ from: "", to: "", q: openRef ?? "", source: "", account: "" }),
    enabled: Boolean(openRef),
  });
  const entry: Entry | null = openRef
    ? (opened.data?.find((e) => e.ref === openRef) ?? null)
    : null;
  const rows = useMemo(
    () =>
      account && lines.data ? withRunning(account.type, lines.data.opening, lines.data.lines) : [],
    [account, lines.data],
  );
  if (!can) return <NoAccess what="دفتر الأستاذ" />;

  const type = account?.type ?? "asset";
  const opening = natural(type, lines.data?.opening ?? 0);
  const closing = rows.length ? (rows[rows.length - 1]?.balance ?? opening) : opening;
  const dr = rows.reduce((x, r) => x + r.debit, 0);
  const cr = rows.reduce((x, r) => x + r.credit, 0);
  const partyKind =
    account?.system_key === "customers"
      ? "customer"
      : account?.system_key === "suppliers"
        ? "supplier"
        : null;

  const exportCsv = () =>
    downloadText(
      toCsv(
        [
          "التاريخ",
          "رقم القيد",
          "البيان",
          "العميل/المورد",
          "الحجز",
          "السند",
          "مدين",
          "دائن",
          "الرصيد",
        ],
        [
          ["", "", "رصيد أول المدة", "", "", "", "", "", opening],
          ...rows.map((r) => [
            r.entry_date,
            r.ref,
            r.memo || r.entry_memo,
            r.party_name ?? "",
            r.reservation_ref ?? "",
            r.document_ref ?? "",
            r.debit || "",
            r.credit || "",
            r.balance,
          ]),
        ],
      ),
      `دفتر أستاذ ${account?.code ?? ""} ${from} - ${to}.csv`,
    );

  return (
    <>
      <PageHeader
        title="دفتر الأستاذ"
        description="اختار الحساب والفترة: هتلاقي رصيد أول المدة وكل حركة برصيدها. اضغط على أي سطر تفتح القيد."
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={!rows.length}>
            <Download className="size-4" /> Excel
          </Button>
        }
      />
      <div className="mb-3 grid gap-3 sm:grid-cols-[minmax(0,26rem)_1fr]">
        <Field label="الحساب">
          <NativeSelect
            value={s.account ?? ""}
            onChange={(e) => {
              setParty(null);
              void navigate({
                search: (o) => {
                  const { account: _a, party: _p, ...rest } = o;
                  return e.target.value ? { ...rest, account: e.target.value } : rest;
                },
              });
            }}
          >
            <option value="">— اختار حساب —</option>
            {(accounts.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
                {a.is_group ? " (مجموعة)" : ""}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {partyKind && (
          <PartyPicker
            kind={partyKind}
            label={partyKind === "customer" ? "عميل واحد (اختياري)" : "مورد واحد (اختياري)"}
            value={party}
            onChange={setParty}
          />
        )}
      </div>
      <PeriodBar
        from={from}
        to={to}
        currency={cur}
        onChange={(p) =>
          void navigate({
            search: (o) => ({
              ...o,
              ...(p.from !== undefined ? { from: p.from } : {}),
              ...(p.to !== undefined ? { to: p.to } : {}),
              ...(p.currency ? { cur: p.currency } : {}),
            }),
          })
        }
      />
      {!s.account ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">
          اختار حساب من فوق، أو افتحه من{" "}
          <Link to="/chart-of-accounts" className="text-primary underline">
            دليل الحسابات
          </Link>
          .
        </p>
      ) : lines.error ? (
        <ErrorBox error={lines.error} />
      ) : !lines.data || !account ? (
        <Loading label="جارٍ تحميل الحركة" />
      ) : (
        <>
          <div className="mb-3 grid gap-3 sm:grid-cols-4">
            {[
              ["رصيد أول المدة", opening],
              ["مدين", dr],
              ["دائن", cr],
              ["رصيد آخر المدة", closing],
            ].map(([l, v]) => (
              <div key={l as string} className="vx-card p-4">
                <div className="text-xs text-muted-foreground">{l}</div>
                <div className="mt-1 text-xl font-semibold">
                  <Amount v={v as number} zero="0.00" />
                </div>
              </div>
            ))}
          </div>
          <p className="mb-2 text-xs text-muted-foreground">
            {account.code} — {account.name} · {TYPE_LABEL[account.type as AccountType]} · الرصيد على
            طبيعة الحساب ({["asset", "cost", "expense"].includes(account.type) ? "مدين" : "دائن"}) ·{" "}
            {curLabel(cur)}
          </p>
          <div className="vx-card overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                  <th className="px-3 py-2 text-start font-medium">القيد</th>
                  <th className="px-3 py-2 text-start font-medium">البيان</th>
                  <th className="px-3 py-2 text-start font-medium">عميل / مورد</th>
                  <th className="px-3 py-2 text-end font-medium">مدين</th>
                  <th className="px-3 py-2 text-end font-medium">دائن</th>
                  <th className="px-3 py-2 text-end font-medium">الرصيد</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t bg-muted/20 text-muted-foreground">
                  <td className="px-3 py-1.5" colSpan={6}>
                    رصيد أول المدة ({dateAr(from)})
                  </td>
                  <td className="px-3 py-1.5 text-end">
                    <Amount v={opening} zero="0.00" />
                  </td>
                </tr>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setOpenRef(r.ref)}
                    className="cursor-pointer border-t align-top hover:bg-lime/15"
                  >
                    <td className="whitespace-nowrap px-3 py-1.5">{dateAr(r.entry_date)}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      <span dir="ltr">{r.ref}</span> <SourceBadge source={r.source} />
                    </td>
                    <td className="max-w-[20rem] px-3 py-1.5">
                      <span className="line-clamp-2">{r.memo || r.entry_memo}</span>
                      {account.is_group && (
                        <span className="block text-xs text-muted-foreground">
                          {r.code} — {r.account_name}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-xs">
                      {r.party_name ? <PartyLink id={r.party_id} name={r.party_name} /> : ""}
                      {r.reservation_ref && (
                        <span dir="ltr" className="block text-muted-foreground">
                          {r.reservation_ref}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-end">
                      <Amount v={r.debit} zero="" />
                      <OwnAmount r={r} side="debit" cur={cur} />
                    </td>
                    <td className="px-3 py-1.5 text-end">
                      <Amount v={r.credit} zero="" />
                      <OwnAmount r={r} side="credit" cur={cur} />
                    </td>
                    <td className="px-3 py-1.5 text-end font-medium">
                      <Amount v={r.balance} zero="0.00" />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/40 font-semibold">
                  <td className="px-3 py-2" colSpan={4}>
                    {rows.length} حركة
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={dr} />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={cr} />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={closing} zero="0.00" />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
      <EntrySheet entry={entry} canManage={canManage} onClose={() => setOpenRef(null)} />
    </>
  );
}

/** In «ALL» a foreign line shows its own amount under the pound value. */
function OwnAmount({ r, side, cur }: { r: LedgerLine; side: "debit" | "credit"; cur: string }) {
  if (cur !== ALL_CUR || !r.currency || r.currency === "EGP") return null;
  const own = side === "debit" ? r.fx_debit : r.fx_credit;
  if (!own) return null;
  return (
    <span dir="ltr" className="block text-[11px] text-muted-foreground tabular-nums">
      {fmt(own)} {r.currency}
    </span>
  );
}
