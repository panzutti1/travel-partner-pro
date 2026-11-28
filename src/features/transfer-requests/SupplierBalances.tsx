// «رصيدنا عند الموردين» (owner 2026-11-28: «تظهر في سكشن فلوس مستحق لينا عند المورد برده عشان نكون عارفين»): every
// supplier holding money we paid above what his bookings cost now — an amended / cancelled booking, a deposit above
// cost. The system spends it on his next bookings by itself; finance can also take it back from his page («رجعلنا»).
import { useQuery } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { ErrorBox } from "@/components/app/ui";
import { dateAr, formatMoney } from "@/features/operations/model";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { supplierBalancesQuery, type TransferRequest } from "./api";
import { refundDue } from "./components";

export function SupplierBalances({ refunds }: { refunds: readonly TransferRequest[] }) {
  const q = useQuery(supplierBalancesQuery);
  if (q.error) return <ErrorBox error={q.error} />;
  const rows = q.data ?? [];
  if (!rows.length) return null;
  // the part of a supplier's balance that is a cancelled booking's deposit, listed below as its own request
  const inDeposits = (id: string, cur: string) =>
    refunds
      .filter((t) => t.party_id === id && t.currency === cur && t.refund_due)
      .reduce((s, t) => s + refundDue(t), 0);
  return (
    <section className="mb-4 rounded-xl border">
      <h3 className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2.5 font-semibold">
        <Wallet className="size-4" /> رصيدنا عند الموردين ({rows.length})
      </h3>
      <p className="px-4 pt-2 text-xs text-muted-foreground">
        فلوس دفعناها للمورد أكتر من تكلفة حجوزاته دلوقتي (حجز اتعدل أو اتلغى). السيستم بيخصمها لوحده
        من أول حجز جديد يتبعت للمورد ده، أو تسجّل إنها رجعت من صفحة المورد («رجعلنا»).
      </p>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2 text-start font-medium">المورد</th>
            <th className="px-4 py-2 text-end font-medium">رصيدنا عنده</th>
            <th className="px-4 py-2 text-start font-medium">ملاحظة</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => {
            const dep = inDeposits(r.supplier_id, r.currency);
            return (
              <tr key={`${r.supplier_id}-${r.currency}`}>
                <td className="px-4 py-2 font-medium">
                  <SupplierLink id={r.supplier_id} name={r.supplier} />
                </td>
                <td className="px-4 py-2 text-end font-semibold tabular-nums text-good">
                  {formatMoney(r.balance, r.currency)}
                </td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {dep > 0.005 && <>منها {formatMoney(dep, r.currency)} جدية حجز ملغي (تحت) · </>}
                  {r.last_offset
                    ? `آخر خصم تلقائي ${dateAr(r.last_offset.slice(0, 10))}`
                    : "لسه ماتخصمش منه حاجة"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
