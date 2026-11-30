// «نموذج 41» page (finance / GM): the quarter's withholding tax per supplier, Excel for the accountant, and recording
// what was paid to the tax authority (an expense from a bank account on 2210 — owner 2026-11-30).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileSpreadsheet, Landmark, LoaderCircle, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { useAuth } from "@/lib/auth";
import { useCompany } from "@/features/company/api";
import { newKey, todayCairo } from "@/features/finance/model";
import { methodsQuery } from "@/features/hotel-bookings/api";
import { sourcesQuery } from "@/features/transfer-requests/api";
import { downloadBlob } from "@/features/documents/pdf";
import { egp, noticeData, slashDate, type NoticePaperData } from "./model";
import { issueNotice, whtKeys } from "./api";
import { WhtNoticeDialog } from "./WhtNoticeDialog";
import { CustomersWhtTab } from "./CustomersWhtTab";
import {
  QUARTER_NAMES,
  form41Query,
  form41Xlsx,
  missingTax,
  previousQuarter,
  quarterOf,
  quarterRange,
  remitWht,
  type Form41,
} from "./form41";

// «طلّع إشعار» per supplier (GM 2026-11-30): one period notice for the quarter's withholding that has no notice yet —
// grouped by the stay's start day like the supplier page's period notice (owner's choice), so it can differ from the row
function QuarterNoticeButton({ party, year, quarter, onIssued }: { party: string; year: number; quarter: number; onIssued: (d: NoticePaperData) => void }) {
  const qc = useQueryClient();
  const go = useMutation({
    mutationFn: () => {
      const { from, to } = quarterRange(year, quarter);
      return issueNotice(party, "period", null, from, to);
    },
    onSuccess: (n) => {
      void qc.invalidateQueries({ queryKey: whtKeys.all });
      void qc.invalidateQueries({ queryKey: ["wht"] });
      onIssued(noticeData(n));
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Button size="sm" variant="outline" className="mt-1 h-7 px-2 text-xs" onClick={() => go.mutate()} disabled={go.isPending}>
      {go.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <ReceiptText className="size-3.5" />} طلّع إشعار
    </Button>
  );
}

function RemitDialog({ f, onClose }: { f: Form41; onClose: () => void }) {
  const qc = useQueryClient();
  const sources = useQuery(sourcesQuery);
  const methods = useQuery(methodsQuery);
  const left = Math.round((f.total - f.remitted) * 100) / 100;
  const [key] = useState(newKey);
  const [amount, setAmount] = useState(String(left));
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [ref, setRef] = useState("");
  const [notes, setNotes] = useState("");
  const banks = (sources.data ?? []).filter((a) => a.kind !== "cashbox" && a.currency === "EGP");
  const ways = (methods.data ?? []).filter((m) => m.kind !== "cash" && m.kind !== "hotel_direct" && m.kind !== "other");
  const go = useMutation({
    mutationFn: () => {
      const v = Number(amount.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
      if (!(v > 0)) throw new Error("اكتب المبلغ");
      if (!account) throw new Error("اختار الحساب اللي اتدفع منه");
      if (!method) throw new Error("اختار طريقة الدفع");
      return remitWht({ key, year: f.year, quarter: f.quarter, account, method, amount: v, date, transferRef: ref, notes });
    },
    onSuccess: (r) => {
      toast.success(`اتسجل التوريد — السند ${r.ref}`);
      void qc.invalidateQueries({ queryKey: ["wht"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            سجّل التوريد — {QUARTER_NAMES[f.quarter]} {f.year}
          </DialogTitle>
          <DialogDescription>
            الفلوس بتخرج من الحساب البنكي، وحساب «ضرائب خصم مستحقة» (2210) بينزل بنفس المبلغ. الباقي على الربع{" "}
            <b dir="ltr">{egp(left)}</b> ج.
          </DialogDescription>
        </DialogHeader>
        {sources.error || methods.error ? (
          <ErrorBox error={sources.error ?? methods.error} />
        ) : (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">المبلغ</span>
              <Input dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">التاريخ</span>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">من حساب</span>
              <NativeSelect value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="">—</option>
                {banks.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">الطريقة</span>
              <NativeSelect value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">—</option>
                {ways.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name_ar}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs text-muted-foreground">رقم التحويل / رقم إيصال السداد</span>
              <Input dir="ltr" value={ref} onChange={(e) => setRef(e.target.value)} />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs text-muted-foreground">ملاحظات</span>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          </div>
        )}
        <DialogFooter>
          <Button onClick={() => go.mutate()} disabled={go.isPending}>
            {go.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Landmark className="size-4" />}
            سجّل التوريد
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Form41Page() {
  const { allows } = useAuth();
  const can = allows("supplier_payments.create");
  const company = useCompany();
  const start = previousQuarter(quarterOf(todayCairo()));
  const [year, setYear] = useState(start.year);
  const [quarter, setQuarter] = useState(start.quarter);
  const [remit, setRemit] = useState(false);
  const [busy, setBusy] = useState(false);
  // two sides of the same tax (owner 2026-11-30): what we withheld from suppliers / what customers withheld from us
  const [side, setSide] = useState<"suppliers" | "customers">("suppliers");
  const [show, setShow] = useState<NoticePaperData | null>(null);
  const q = useQuery(form41Query(year, quarter, can && side === "suppliers"));
  if (!can) return <NoAccess what="نموذج 41" />;
  const f = q.data;
  const left = f ? Math.round((f.total - f.remitted) * 100) / 100 : 0;
  const thisYear = quarterOf(todayCairo()).year;
  async function excel() {
    if (!f) return;
    setBusy(true);
    try {
      downloadBlob(await form41Xlsx(f, company), `Form-41-Q${f.quarter}-${f.year}.xlsx`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <PageHeader
        title="نموذج 41 — الخصم تحت حساب الضريبة"
        description="الخصم اللي اتعمل على مدفوعات الموردين في الربع، لكل مورد برقمه الضريبي — ملف Excel للمحاسب يرفعه على بوابة الضرائب، وتسجيل التوريد لما الفلوس تتدفع."
      />
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          السنة
          <NativeSelect value={String(year)} onChange={(e) => setYear(Number(e.target.value))} className="w-28">
            {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="text-xs text-muted-foreground">
          الربع
          <NativeSelect value={String(quarter)} onChange={(e) => setQuarter(Number(e.target.value))} className="w-64">
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {QUARTER_NAMES[n]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <div className="flex gap-1 rounded-lg border p-1">
          <Button size="sm" variant={side === "suppliers" ? "default" : "ghost"} onClick={() => setSide("suppliers")}>
            خصمنا من الموردين
          </Button>
          <Button size="sm" variant={side === "customers" ? "default" : "ghost"} onClick={() => setSide("customers")}>
            العملاء خصموا مننا
          </Button>
        </div>
        <div className={side === "suppliers" ? "ms-auto flex flex-wrap gap-2" : "hidden"}>
          <Button variant="outline" onClick={() => void excel()} disabled={!f || busy || f.rows.length === 0}>
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />} Excel للمحاسب
          </Button>
          <Button onClick={() => setRemit(true)} disabled={!f || left <= 0}>
            <Landmark className="size-4" /> سجّل التوريد
          </Button>
        </div>
      </div>

      {side === "customers" ? (
        <CustomersWhtTab year={year} quarter={quarter} />
      ) : q.isLoading ? (
        <Loading label="بيحمّل نموذج 41" />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : f ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              ["المخصوم في الربع", egp(f.total)],
              ["اتورد", egp(f.remitted)],
              ["الباقي للتوريد", egp(left)],
              ["آخر ميعاد", slashDate(f.due)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border bg-card p-3">
                <p className="text-xs text-muted-foreground">{k}</p>
                <p className="text-xl font-bold" dir="ltr">
                  {v}
                </p>
              </div>
            ))}
          </div>
          {missingTax(f) > 0 && (
            <p className="flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle className="size-4" aria-hidden="true" />
              {missingTax(f)} مورد مالوش رقم تسجيل ضريبي — النموذج محتاجه. سجّله من صفحة المورد قبل الرفع.
            </p>
          )}
          <div className="overflow-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs">
                <tr>
                  <th className="p-2 text-start">المورد</th>
                  <th className="p-2 text-start">الرقم الضريبي</th>
                  <th className="p-2">التعاملات</th>
                  <th className="p-2">إجمالي التعاملات</th>
                  <th className="p-2">قبل الضريبة</th>
                  <th className="p-2">النسبة</th>
                  <th className="p-2">المخصوم</th>
                  <th className="p-2 text-start">الإشعارات</th>
                </tr>
              </thead>
              <tbody>
                {f.rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-4 text-center text-muted-foreground">
                      مفيش خصم اتعمل في الربع ده.
                    </td>
                  </tr>
                ) : (
                  f.rows.map((r) => (
                    <tr key={r.party_id} className="border-t">
                      <td className="p-2">
                        <a href={`/suppliers?id=${r.party_id}`} className="text-primary hover:underline">
                          {r.name}
                        </a>
                        {r.address ? <span className="block text-xs text-muted-foreground">{r.address}</span> : null}
                      </td>
                      <td className="p-2" dir="ltr">
                        {r.tax_id || <span className="text-amber-600">ناقص</span>}
                      </td>
                      <td className="p-2 text-center">{r.count}</td>
                      <td className="p-2 text-center" dir="ltr">{egp(r.gross)}</td>
                      <td className="p-2 text-center" dir="ltr">{egp(r.base)}</td>
                      <td className="p-2 text-center">{r.rate == null ? "متعدد" : `${r.rate}%`}</td>
                      <td className="p-2 text-center font-semibold" dir="ltr">{egp(r.amount)}</td>
                      <td className="p-2 text-xs">
                        <span dir="ltr">{r.notices ?? "—"}</span>
                        <QuarterNoticeButton party={r.party_id} year={f.year} quarter={f.quarter} onIssued={setShow} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {f.payments.length > 0 && (
            <div className="rounded-xl border p-3 text-sm">
              <p className="mb-2 font-semibold">التوريدات على الربع ده</p>
              <ul className="space-y-1">
                {f.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap gap-x-3">
                    <span dir="ltr">{slashDate(p.date)}</span>
                    <b dir="ltr">{egp(p.amount)}</b>
                    <span>{p.account}</span>
                    <span dir="ltr">{p.transfer_ref}</span>
                    <span className="text-muted-foreground" dir="ltr">{p.ref}</span>
                    {p.by ? <span className="text-muted-foreground">· {p.by}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            الربع بيتحسب بيوم الخصم (يوم الدفع للمورد)، و«طلّع إشعار» بيجمّع خصم الحجوزات اللي دخولها في الربع ومالهاش إشعار — فممكن رقمه يختلف عن الصف. رصيد «ضرائب خصم مستحقة» في الدفاتر لكل الأرباع:{" "}
            <span dir="ltr">{egp(f.ledger_balance)}</span> ج (الدفاتر بتتحدث في الخلفية).
          </p>
          {remit && <RemitDialog f={f} onClose={() => setRemit(false)} />}
          {show && <WhtNoticeDialog d={show} onClose={() => setShow(null)} />}
        </>
      ) : null}
    </div>
  );
}
