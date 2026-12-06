// «تقرير الشيكات Excel» on the cheques page (owner 2026-12-01): for the accountant — a period (by the cheque's date
// or the day it was recorded), then one workbook: «الملخص», «شيكات العملاء», «شيكاتنا للموردين». Read-only.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { todayCairo } from "@/features/finance/model";
import { useCompany } from "@/features/company/api";
import { chequesQuery } from "./api";
import { supplierChequesQuery } from "./supplier-api";
import { useChequeRights } from "./ChequeActions";
import { useSupplierChequeRights } from "./SupplierCheques";
import {
  CUSTOMER_HEAD,
  SUPPLIER_HEAD,
  customerRows,
  reportFileName,
  reportSummary,
  supplierRows,
  type Cell,
  type ReportFilter,
} from "./report";

const NAVY = "FF101B32";
const LINE = "FFDFE5ED";
const MONEY = "#,##0.00";
const border = { style: "thin" as const, color: { argb: LINE } };
const boxed = { top: border, left: border, bottom: border, right: border };

export function ChequesReportButton() {
  const r = useChequeRights();
  const s = useSupplierChequeRights();
  const [open, setOpen] = useState(false);
  if (!(r.manage || r.gm || r.debt || s.view)) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <FileSpreadsheet className="size-4" /> تقرير Excel
      </Button>
      {open && <ReportDialog withSuppliers={s.view} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReportDialog({ withSuppliers, onClose }: { withSuppliers: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const company = useCompany();
  const today = todayCairo();
  const [f, setF] = useState<ReportFilter>({ from: `${today.slice(0, 7)}-01`, to: "", by: "due" });
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (f.from && f.to && f.from > f.to) {
      toast.error("«من» بعد «إلى»");
      return;
    }
    setBusy(true);
    try {
      const cust = await qc.fetchQuery(chequesQuery("all", "", ""));
      const sup = withSuppliers ? await qc.fetchQuery(supplierChequesQuery("all", "", "")) : [];
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = company.name;
      const period = `${f.by === "due" ? "بتاريخ الشيك" : "بيوم التسجيل"}: ${f.from || "من البداية"} ← ${f.to || today}`;
      const sheet = (name: string, head: readonly string[], rows: Cell[][], money: number[]) => {
        const ws = wb.addWorksheet(name, {
          views: [{ rightToLeft: true, state: "frozen", ySplit: 3 }],
          pageSetup: {
            orientation: "landscape",
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            paperSize: 9,
          },
        });
        ws.mergeCells(1, 1, 1, head.length);
        ws.getCell(1, 1).value = `${name} — ${company.name}`;
        ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: NAVY } };
        ws.mergeCells(2, 1, 2, head.length);
        ws.getCell(2, 1).value = `${period} · طُبع ${today}`;
        const h = ws.getRow(3);
        head.forEach((t, i) => {
          const c = h.getCell(i + 1);
          c.value = t;
          c.font = { bold: true, color: { argb: "FFFFFFFF" } };
          c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
          c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          c.border = boxed;
        });
        h.height = 30;
        rows.forEach((v, i) => {
          const row = ws.getRow(4 + i);
          row.values = v;
          v.forEach((_, j) => {
            const c = row.getCell(j + 1);
            c.border = boxed;
            c.alignment = { horizontal: "right", vertical: "top", wrapText: true };
            if (money.includes(j + 1)) c.numFmt = MONEY;
          });
        });
        ws.columns = head.map((t) => ({ width: Math.max(10, Math.min(28, t.length + 6)) }));
        return ws;
      };
      const sum = reportSummary(cust, sup, f);
      sheet(
        "الملخص",
        ["الجهة", "الحالة", "العملة", "العدد", "المبلغ"],
        sum.map((x) => [x.side, x.status, x.currency, x.count, x.amount]),
        [5],
      );
      sheet("شيكات العملاء", CUSTOMER_HEAD, customerRows(cust, f), [9, 20]);
      if (withSuppliers) sheet("شيكاتنا للموردين", SUPPLIER_HEAD, supplierRows(sup, f), [10]);
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(
        new Blob([buf], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = reportFileName(f, today);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر عمل التقرير.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>تقرير الشيكات (Excel)</DialogTitle>
        <DialogDescription>
          للمحاسب: كل الشيكات في الفترة بكل حالاتها
          {withSuppliers ? " — شيكات العملاء وشيكاتنا للموردين" : ""}، وملخص بالحالة والعملة.
        </DialogDescription>
        <div className="flex gap-1 rounded-xl border bg-card p-1 text-sm">
          {(
            [
              ["due", "بتاريخ الشيك"],
              ["created", "بيوم التسجيل"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setF({ ...f, by: k })}
              className={`flex-1 rounded-lg px-3 py-1.5 ${f.by === k ? "bg-primary-solid text-primary-foreground" : "hover:bg-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-sm">
            <span>من</span>
            <Input
              type="date"
              value={f.from}
              onChange={(e) => setF({ ...f, from: e.target.value })}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>إلى</span>
            <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </label>
        </div>
        <p className="text-xs text-muted-foreground">سيب التاريخين فاضيين عشان كل الشيكات.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button onClick={run} disabled={busy}>
            {busy ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="size-4" />
            )}{" "}
            نزّل التقرير
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
