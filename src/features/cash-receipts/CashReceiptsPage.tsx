// «إيصالات استلام نقدية» (finance → فلوس داخلة): every money-in to a cashbox, each with its cash receipt.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { useAuth } from "@/lib/auth";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { cashReceiptsQuery } from "./api";
import { CashReceiptDialog } from "./CashReceiptDialog";
import { filterReceipts, receiptTotals, type CashReceipt } from "./model";

export function CashReceiptsPage() {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("receipts.create");
  const today = todayCairo();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [q, setQ] = useState("");
  const [account, setAccount] = useState("");
  const [open, setOpen] = useState<CashReceipt | null>(null);
  const data = useQuery({ ...cashReceiptsQuery({ from, to }), enabled: can });
  const accounts = useMemo(
    () => [...new Set((data.data ?? []).map((r) => r.account))].sort(),
    [data.data],
  );
  const list = filterReceipts(data.data ?? [], q, account);
  const totals = receiptTotals(list);
  if (!can) return <NoAccess what="إيصالات استلام النقدية" />;
  return (
    <div className="space-y-4">
      <PageHeader
        title="إيصالات استلام نقدية"
        description="كل فلوس دخلت خزنة كاش — من العملاء على حجوزاتهم أو إيرادات تانية — ولكل واحدة إيصال استلام نقدية يتطبع أو يتبعت للعميل. الإيصال لا يُعتد به إلا بختم الشركة."
      />
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          من
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="w-40"
          />
        </label>
        <label className="text-xs text-muted-foreground">
          لحد
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </label>
        <label className="text-xs text-muted-foreground">
          الخزنة
          <NativeSelect
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            className="w-48"
          >
            <option value="">كل الخزن</option>
            {accounts.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Input
          placeholder="دوّر برقم الإيصال أو الحجز أو اسم العميل أو تليفونه"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-80 max-w-full"
        />
        <div className="ms-auto text-sm">
          الإجمالي:{" "}
          {Object.entries(totals).length
            ? Object.entries(totals).map(([c, v]) => (
                <b key={c} className="me-2 tabular-nums">
                  {formatMoney(v, c)}
                </b>
              ))
            : "—"}
        </div>
      </div>
      {data.error ? (
        <ErrorBox error={data.error} />
      ) : !data.data ? (
        <Loading label="بنجيب الإيصالات" />
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
          مفيش فلوس كاش دخلت الخزن في الفترة دي.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                <th className="px-3 py-2 text-start font-medium">رقم الإيصال</th>
                <th className="px-3 py-2 text-start font-medium">من</th>
                <th className="px-3 py-2 text-start font-medium">عن</th>
                <th className="px-3 py-2 text-start font-medium">الخزنة</th>
                <th className="px-3 py-2 text-start font-medium">استلمه</th>
                <th className="px-3 py-2 text-start font-medium">المبلغ</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr
                  key={r.id}
                  className={`border-t align-top ${r.status === "reversed" ? "opacity-60" : ""}`}
                >
                  <td className="px-3 py-2 text-xs">{dateAr(r.date)}</td>
                  <td className="px-3 py-2 font-mono text-xs" dir="ltr">
                    {r.ref}
                  </td>
                  <td className="px-3 py-2">
                    {r.customer ? (
                      <CustomerLink id={r.customer.id} name={r.payer || r.customer.name} />
                    ) : (
                      r.payer || "—"
                    )}
                    {r.customer?.phone && (
                      <div className="text-xs text-muted-foreground" dir="ltr">
                        {r.customer.phone}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.bookings.length
                      ? r.bookings.map((b) => (
                          <div key={b.reservation_id}>
                            <span dir="ltr" className="font-mono">
                              {b.ref}
                            </span>{" "}
                            {b.title}
                          </div>
                        ))
                      : r.notes || "—"}
                  </td>
                  <td className="px-3 py-2 text-xs">{r.account}</td>
                  <td className="px-3 py-2 text-xs">
                    {r.receiver ?? r.by ?? "—"}
                    {r.check === "pending" && (
                      <div className="text-amber-600">مستني تأكيد أمين الخزنة</div>
                    )}
                    {r.status === "reversed" && <div className="text-bad">اتلغى</div>}
                  </td>
                  <td className="px-3 py-2 font-semibold tabular-nums">
                    {formatMoney(r.amount, r.currency)}
                  </td>
                  <td className="px-3 py-2">
                    <Button size="sm" variant="outline" onClick={() => setOpen(r)}>
                      <Receipt className="size-4" /> الإيصال
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <CashReceiptDialog r={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
