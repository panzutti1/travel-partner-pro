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
import { custWhtQuarterQuery, custWhtXlsx, recordOffset } from "./form41";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { newKey, todayCairo } from "@/features/finance/model";

export function CustomersWhtTab({ year, quarter }: { year: number; quarter: number }) {
  const company = useCompany();
  const q = useQuery(custWhtQuarterQuery(year, quarter, true));
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(false);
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
        <div className="grid flex-1 gap-3 sm:grid-cols-3">
          {[
            ["العملاء خصموا مننا في الربع", egp(f.total)],
            ["إشعاراتها وصلت", `${egp(f.received)} من ${egp(f.total)}`],
            ["رصيدنا عند الضرايب (لسه ما اتخصمش في إقرار)", egp(f.ledger_balance)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">{k}</p>
              <p className="text-xl font-bold" dir="ltr">
                {v}
              </p>
            </div>
          ))}
        </div>
        <Button onClick={() => setOffset(true)} disabled={f.ledger_balance <= 0}>
          اتخصم في الإقرار
        </Button>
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
              <th className="p-2">الإشعارات</th>
              <th className="p-2 text-start">الحجوزات</th>
            </tr>
          </thead>
          <tbody>
            {f.rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-4 text-center text-muted-foreground">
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
                  <td className={r.received < r.count ? "p-2 text-center text-amber-600" : "p-2 text-center text-good"}>
                    {r.received} من {r.count}
                  </td>
                  <td className="p-2 text-xs" dir="ltr">{r.bookings ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {f.offsets.length > 0 && (
        <div className="rounded-xl border p-3 text-sm">
          <p className="mb-2 font-semibold">اتخصم من إقرارات الشركة</p>
          <ul className="space-y-1">
            {f.offsets.map((o) => (
              <li key={o.id} className="flex flex-wrap gap-x-3">
                <span dir="ltr">{o.date}</span>
                <b dir="ltr">{egp(o.amount)}</b>
                <span>{o.period}</span>
                {o.notes ? <span className="text-muted-foreground">{o.notes}</span> : null}
                <span className="text-muted-foreground" dir="ltr">{o.ref}</span>
                {o.by ? <span className="text-muted-foreground">· {o.by}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
      {offset && <OffsetDialog left={f.ledger_balance} onClose={() => setOffset(false)} />}
      <p className="text-xs text-muted-foreground">
        الربع بيتحسب بيوم تسجيل الخصم. ده مش مصروف: فلوس العميل ورّدها للضرايب لحسابنا، وبتتخصم من ضرايب الشركة.
      </p>
    </div>
  );
}

// using our balance with the tax authority in the company's return: Dr 2200 «ضرائب مستحقة» / Cr 1270, no cash
function OffsetDialog({ left, onClose }: { left: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [amount, setAmount] = useState(String(left));
  const [date, setDate] = useState(todayCairo());
  const [period, setPeriod] = useState("");
  const [notes, setNotes] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const v = Number(amount.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
      if (!(v > 0)) throw new Error("اكتب المبلغ");
      if (!period.trim()) throw new Error("اكتب الإقرار");
      return recordOffset({ key, amount: v, date, period: period.trim(), notes: notes.trim() });
    },
    onSuccess: async (r) => {
      toast.success(`اتسجل — رصيدنا عند الضرايب بقى ${egp(Number(r.left))} ج`);
      await qc.invalidateQueries({ queryKey: ["wht"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>رصيد الخصم اتخصم في إقرار الشركة</DialogTitle>
          <DialogDescription>
            بيتسجل قيد من «ضرائب مستحقة» (2200) إلى «ضرائب خصمها العملاء لصالحنا» (1270) — مفيش فلوس بتتحرك. المتاح{" "}
            {egp(left)} ج.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 text-sm">
          <label>
            المبلغ
            <Input dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label>
            التاريخ
            <Input type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            الإقرار
            <Input value={period} placeholder="مثلًا: إقرار ضريبة الدخل 2026" onChange={(e) => setPeriod(e.target.value)} />
          </label>
          <label>
            ملاحظات
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
        <DialogFooter>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <LoaderCircle className="size-4 animate-spin" />} سجّل
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
