// The supplier's money moves in the page's «كشف الحساب والحركات المالية» (owner 2026-12-07): a table like the
// bookings' one, 7 rows a page, the currency to pick when he has more than one, and «Excel» with every detail.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { dateAr, formatMoney } from "@/features/operations/model";
import { statementDetailQuery } from "@/features/statements/api";
import { downloadMoves, moveRows } from "./moves";

const PAGE = 7;

export function SupplierMoves({
  party,
  name,
  code,
  currencies,
  side = "supplier",
  both = false,
  from = "",
  to = "",
}: {
  /** the page's period (owner 2026-12-08) */
  from?: string;
  to?: string;
  side?: "supplier" | "customer";
  /** «الكل» page (owner 2026-12-08): the moves of BOTH sides, each tagged كعميل / كمورد */
  both?: boolean;
  party: string;
  name: string;
  code: string;
  currencies: string[];
}) {
  const [cur, setCur] = useState(currencies[0] ?? "EGP");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const q = useQuery(statementDetailQuery({ party, side, currency: cur, from, to }));
  const other = side === "supplier" ? "customer" : "supplier";
  const q2 = useQuery({
    ...statementDetailQuery({ party, side: other, currency: cur, from, to }),
    enabled: both,
  });
  const rows = useMemo(() => {
    if (!q.data) return [];
    if (!both) return moveRows(q.data);
    const tag = (rs: ReturnType<typeof moveRows>, s: "supplier" | "customer") =>
      rs.map((r) => ({ ...r, type: `${s === "customer" ? "كعميل" : "كمورد"} · ${r.type}` }));
    return [...tag(moveRows(q.data), side), ...(q2.data ? tag(moveRows(q2.data), other) : [])].sort(
      (a, b) => b.date.localeCompare(a.date) || b.ref.localeCompare(a.ref),
    );
  }, [q.data, q2.data, both, side, other]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE, at * PAGE + PAGE);
  async function excel() {
    setBusy(true);
    try {
      await downloadMoves(name, code, rows);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {currencies.length > 1 &&
          currencies.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setCur(c);
                setPage(0);
              }}
              className={cn(
                "rounded-full border px-3 py-1 text-xs",
                c === cur
                  ? "border-primary bg-primary-solid text-primary-foreground"
                  : "hover:bg-muted",
              )}
            >
              {c}
            </button>
          ))}
        <span className="text-xs text-muted-foreground">{rows.length} حركة</span>
        <Button
          size="sm"
          variant="outline"
          className="ms-auto"
          disabled={busy || !rows.length}
          onClick={() => void excel()}
        >
          <FileSpreadsheet className="size-4" /> {busy ? "بيجهّز…" : "كل الحركات Excel"}
        </Button>
      </div>
      {q.isLoading ? (
        <p className="py-4 text-center text-sm text-muted-foreground">بنحمّل الحركات…</p>
      ) : q.error ? (
        <p className="rounded-md bg-bad/10 p-2 text-sm text-bad">
          {q.error instanceof Error ? q.error.message : "تعذر تحميل الحركات"}
        </p>
      ) : rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">مفيش حركات مالية لسه</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-2 py-1.5 text-start font-medium">#</th>
                  <th className="px-2 py-1.5 text-start font-medium">التاريخ</th>
                  <th className="px-2 py-1.5 text-start font-medium">رقم السند</th>
                  <th className="px-2 py-1.5 text-start font-medium">النوع</th>
                  <th className="px-2 py-1.5 text-start font-medium">طريقة الدفع</th>
                  <th className="px-2 py-1.5 text-start font-medium">الحجوزات</th>
                  <th className="px-2 py-1.5 text-end font-medium">المبلغ</th>
                  <th className="px-2 py-1.5 text-start font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => (
                  <tr key={`${r.ref}-${i}`} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="px-2 py-1.5 tabular-nums text-muted-foreground">
                      {at * PAGE + i + 1}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{dateAr(r.date)}</td>
                    <td className="px-2 py-1.5 font-medium" dir="ltr">
                      {r.ref}
                    </td>
                    <td className="px-2 py-1.5">
                      {r.type}
                      <span className="block text-[11px] text-muted-foreground">{r.direction}</span>
                    </td>
                    <td className="px-2 py-1.5 text-xs">{r.how}</td>
                    <td className="px-2 py-1.5 text-xs" dir="ltr">
                      {r.bookings || "—"}
                    </td>
                    <td
                      className={cn(
                        "whitespace-nowrap px-2 py-1.5 text-end font-semibold tabular-nums",
                        r.direction === "دفعناله" || r.direction === "رجعناله"
                          ? "text-bad"
                          : "text-good",
                      )}
                    >
                      {formatMoney(r.amount, r.currency)}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{r.state}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-2 text-sm">
              <Button
                size="sm"
                variant="outline"
                disabled={at === 0}
                onClick={() => setPage(at - 1)}
              >
                السابق
              </Button>
              <span className="tabular-nums">
                {at + 1} / {pages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={at >= pages - 1}
                onClick={() => setPage(at + 1)}
              >
                التالي
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
