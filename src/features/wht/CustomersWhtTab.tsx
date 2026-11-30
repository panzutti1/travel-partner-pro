// «العملاء خصموا مننا» tab of the «نموذج 41» page (owner 2026-11-30): per customer, what he withheld from us in the
// quarter and paid to the tax authority for us — an asset on 1270 that comes off our own tax. Excel for the accountant.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileSpreadsheet, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading } from "@/components/app/ui";
import { useCompany } from "@/features/company/api";
import { downloadBlob } from "@/features/documents/pdf";
import { egp } from "./model";
import { custWhtQuarterQuery, custWhtXlsx } from "./form41";

export function CustomersWhtTab({ year, quarter }: { year: number; quarter: number }) {
  const company = useCompany();
  const q = useQuery(custWhtQuarterQuery(year, quarter, true));
  const [busy, setBusy] = useState(false);
  const f = q.data;
  if (q.isLoading) return <Loading label="بيحمّل خصومات العملاء" />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!f) return null;
  const missing = f.rows.filter((r) => !r.tax_id.trim()).length;
  async function excel() {
    if (!f) return;
    setBusy(true);
    try {
      downloadBlob(await custWhtXlsx(f, company), `Customers-WHT-Q${f.quarter}-${f.year}.xlsx`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          {[
            ["العملاء خصموا مننا في الربع", egp(f.total)],
            ["رصيدنا عند الضرايب (كل الأرباع)", egp(f.ledger_balance)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">{k}</p>
              <p className="text-xl font-bold" dir="ltr">
                {v}
              </p>
            </div>
          ))}
        </div>
        <Button variant="outline" onClick={() => void excel()} disabled={busy || f.rows.length === 0}>
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />} Excel للمحاسب
        </Button>
      </div>
      {missing > 0 && (
        <p className="flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          <AlertTriangle className="size-4" aria-hidden="true" />
          {missing} عميل مالوش رقم تسجيل ضريبي — المحاسب محتاجه يطابق الخصم على البوابة.
        </p>
      )}
      <div className="overflow-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs">
            <tr>
              <th className="p-2 text-start">العميل</th>
              <th className="p-2 text-start">الرقم الضريبي</th>
              <th className="p-2">التعاملات</th>
              <th className="p-2">إجمالي التعاملات</th>
              <th className="p-2">قبل الضريبة</th>
              <th className="p-2">النسبة</th>
              <th className="p-2">المخصوم لصالحنا</th>
              <th className="p-2 text-start">الحجوزات</th>
            </tr>
          </thead>
          <tbody>
            {f.rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-4 text-center text-muted-foreground">
                  مفيش عميل خصم مننا في الربع ده.
                </td>
              </tr>
            ) : (
              f.rows.map((r) => (
                <tr key={r.party_id} className="border-t">
                  <td className="p-2">
                    <a href={`/customer?id=${r.party_id}`} className="text-primary hover:underline">
                      {r.name}
                    </a>
                  </td>
                  <td className="p-2" dir="ltr">
                    {r.tax_id || <span className="text-amber-600">ناقص</span>}
                  </td>
                  <td className="p-2 text-center">{r.count}</td>
                  <td className="p-2 text-center" dir="ltr">{egp(r.gross)}</td>
                  <td className="p-2 text-center" dir="ltr">{egp(r.base)}</td>
                  <td className="p-2 text-center">{r.rate == null ? "متعدد" : `${r.rate}%`}</td>
                  <td className="p-2 text-center font-semibold" dir="ltr">{egp(r.amount)}</td>
                  <td className="p-2 text-xs" dir="ltr">{r.bookings ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        الربع بيتحسب بيوم تسجيل الخصم. ده مش مصروف: فلوس العميل ورّدها للضرايب لحسابنا، وبتتخصم من ضرايب الشركة.
      </p>
    </div>
  );
}
