// «كشف حساب موحّد» for a party that is customer AND supplier (owner's decisions 2026-11-22: «كشف حساب واحد فيه كل
// تفصيلة»; our bookings from him show at their cost — «هو المورد وده سعره»): the customer paper (cover + his bookings
// with us + his payments), then the supplier paper without a second cover (our bookings from him + what we paid),
// then one «صافي الحساب» page. PDF (images), print with real text, WhatsApp, and one Excel with both sides + the net.
import { useLayoutEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Download,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  MessageCircle,
  Printer,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading } from "@/components/app/ui";
import { useCompany } from "@/features/company/api";
import { downloadBlob, shareOnWhatsApp } from "@/features/documents/pdf";
import { statementQuery } from "@/features/finance/api";
import { todayCairo } from "@/features/finance/model";
import { formatMoney } from "@/features/operations/model";
import { statementDetailQuery } from "@/features/statements/api";
import {
  PAGE_H,
  PAGE_W,
  STATEMENT_CSS,
  StatementPaper,
  type StatementTail,
} from "@/features/statements/StatementPaper";
import { customerFileName } from "@/features/statements/customer-sheet";
import type { NetCurrency, PartyNet } from "./api";
import { netLines, netSide, shownNet, zeroNet } from "./model";

const W = PAGE_W;
const pageNodes = (root: HTMLElement) =>
  Array.from(
    root.querySelectorAll<HTMLElement>(":scope > [data-part] > .vxs > div > [data-pdf-page]"),
  );

export const combinedFileName = (name: string, today: string, ext: "pdf" | "xlsx") =>
  `${name
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} - كشف حساب موحد Statement - ${today}.${ext}`;

export function CombinedStatementDialog({ net, onClose }: { net: PartyNet; onClose: () => void }) {
  const company = useCompany();
  const today = todayCairo();
  const [currency, setCurrency] = useState(net.currencies[0]?.currency ?? "EGP");
  const c =
    net.currencies.find((x) => x.currency === currency) ?? net.currencies[0] ?? zeroNet(currency);
  const id = net.party.id;
  const s = { party: id, currency, from: "", to: "" };
  const cd = useQuery(statementDetailQuery({ ...s, side: "customer" }));
  const cl = useQuery(statementQuery({ ...s, side: "customer" }));
  const sd = useQuery(statementDetailQuery({ ...s, side: "supplier" }));
  const sl = useQuery(statementQuery({ ...s, side: "supplier" }));
  const error = cd.error ?? cl.error ?? sd.error ?? sl.error;
  const ready = cd.data && cl.data && sd.data && sl.data && c;

  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.7);
  const [height, setHeight] = useState(PAGE_H);
  const [busy, setBusy] = useState<"" | "wa" | "pdf" | "print" | "xlsx">("");
  useLayoutEffect(() => {
    if (!frame) return;
    const fit = () => setScale(Math.min(1, (frame.clientWidth - 24) / W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [frame]);
  useLayoutEffect(() => {
    if (!sheet) return;
    setHeight(sheet.offsetHeight);
    const ro = new ResizeObserver(() => setHeight(sheet.offsetHeight));
    ro.observe(sheet);
    return () => ro.disconnect();
  }, [sheet]);

  const pdfName = combinedFileName(net.party.name, today, "pdf");

  function print() {
    if (!sheet) return;
    const w = window.open("", "_blank");
    if (!w) {
      toast.error("المتصفح منع فتح نافذة الطباعة — اسمح بالنوافذ المنبثقة للموقع");
      return;
    }
    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .map((n) => n.outerHTML)
      .join("");
    const pages = pageNodes(sheet)
      .map((n) => n.outerHTML)
      .join("");
    w.document.write(
      `<!doctype html><html dir="ltr"><head><meta charset="utf-8"><title>${pdfName.replace(/\.pdf$/, "")}</title>${styles}` +
        `<style>${STATEMENT_CSS}@page{size:A4 landscape;margin:0}html,body{margin:0;background:#fff}` +
        `.vxs .page{break-after:page;page-break-after:always;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style>` +
        `</head><body><div class="vxs">${pages}</div></body></html>`,
    );
    w.document.close();
    void (w.document.fonts?.ready ?? Promise.resolve()).then(() =>
      setTimeout(() => {
        w.focus();
        w.print();
      }, 300),
    );
  }

  async function run(kind: "wa" | "pdf") {
    if (!sheet || !c) return;
    setBusy(kind);
    try {
      const { pagesToPdf } = await import("@/features/vouchers/pdf");
      const blob = await pagesToPdf(pageNodes(sheet), { landscape: true });
      if (kind === "pdf") downloadBlob(blob, pdfName);
      else {
        const side = netSide(c);
        const tail =
          side === "him"
            ? `والصافي المستحق عليكم ${formatMoney(shownNet(c), c.currency)}.`
            : side === "us"
              ? `والصافي المستحق لكم ${formatMoney(-shownNet(c), c.currency)}.`
              : "والحساب خالص.";
        const text = `أهلاً ${net.party.name}، مرفق كشف الحساب الموحد بيننا كعميل ومورد من ${company.name}، ${tail} يرجى مراجعته وإبلاغنا بأي ملاحظات.`;
        const res = await shareOnWhatsApp(blob, pdfName, text, cd.data?.party.phone ?? null);
        if (res === "downloaded")
          toast.success("الملف اتنزل — اسحبه في محادثة الواتساب اللي اتفتحت", { duration: 7000 });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy("");
    }
  }

  async function excel() {
    if (!ready || !c) return;
    setBusy("xlsx");
    try {
      const { buildCombinedWorkbook } = await import("./combined-excel");
      const wb = await buildCombinedWorkbook(
        cd.data!,
        cl.data!,
        sd.data!,
        sl.data!,
        c,
        net.party.name,
        company.name,
      );
      const buf = await wb.xlsx.writeBuffer();
      downloadBlob(
        new Blob([buf], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        combinedFileName(net.party.name, today, "xlsx"),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setBusy("");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[94vh] w-[min(96vw,1180px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div className="min-w-0">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <FileText className="size-5 text-primary" /> كشف حساب موحّد — عميل ومورد
            </DialogTitle>
            <DialogDescription className="text-xs">
              {net.party.name} · {currency}
              {ready && " · حسابه كعميل، ثم حسابه كمورد، ثم صافي الحساب"}
            </DialogDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {net.currencies.length > 1 &&
              net.currencies.map((x) => (
                <button
                  key={x.currency}
                  type="button"
                  onClick={() => setCurrency(x.currency)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm",
                    x.currency === currency
                      ? "border-primary bg-primary text-primary-foreground"
                      : "hover:bg-muted",
                  )}
                >
                  {x.currency}
                </button>
              ))}
            <Button
              onClick={() => run("wa")}
              disabled={!ready || !!busy}
              className="bg-[#1FA855] text-white hover:bg-[#178a45]"
            >
              {busy === "wa" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <MessageCircle className="size-4" />
              )}
              واتساب
            </Button>
            <Button onClick={() => run("pdf")} disabled={!ready || !!busy}>
              {busy === "pdf" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              تنزيل PDF
            </Button>
            <Button variant="outline" onClick={() => void excel()} disabled={!ready || !!busy}>
              {busy === "xlsx" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="size-4" />
              )}
              Excel
            </Button>
            <Button variant="outline" onClick={print} disabled={!ready || !!busy}>
              <Printer className="size-4" /> طباعة / PDF بنص
            </Button>
          </div>
        </div>
        <div ref={setFrame} className="min-w-0 flex-1 overflow-auto bg-muted/60 p-3 sm:p-5">
          {error ? (
            <ErrorBox error={error} />
          ) : !ready ? (
            <Loading label="بنجهّز الكشف من الناحيتين" />
          ) : (
            <div
              dir="ltr"
              className="mx-auto overflow-hidden"
              style={{ width: W * scale, height: height * scale }}
            >
              <div style={{ width: W, transform: `scale(${scale})`, transformOrigin: "top left" }}>
                <div
                  ref={setSheet}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 24,
                  }}
                >
                  <div data-part="customer">
                    <StatementPaper d={cd.data!} rows={cl.data!} company={company} today={today} />
                  </div>
                  <div data-part="supplier">
                    <StatementPaper
                      d={sd.data!}
                      rows={sl.data!}
                      company={company}
                      today={today}
                      noCover
                      tail={netTail(c!, net.party.name)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const num = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * «04 / NET POSITION» — a last page of the supplier paper, in the same navy / gold ledger look
 * (owner 2026-11-22). Formal Arabic; transfers finance hasn't confirmed are never mentioned.
 */
export function netTail(c: NetCurrency, name: string): StatementTail {
  const side = netSide(c);
  const lines = netLines(c);
  const owes = lines.filter((l) => l.sign > 0).reduce((s, l) => s + l.amount, 0);
  const owed = lines.filter((l) => l.sign < 0).reduce((s, l) => s + l.amount, 0);
  const heroLabel =
    side === "him"
      ? "الرصيد الصافي المستحق عليكم"
      : side === "us"
        ? "الرصيد الصافي المستحق لكم"
        : "الحساب مسدد بالكامل";
  return {
    kicker: "04 / Net position",
    title: "صافي الحساب",
    sub: `${name} · Client & supplier`,
    acct: "Client & supplier account",
    section: "Net",
    body: ({ fig }) => (
      <>
        <div className="payHighlights">
          {fig("إجمالي المستحق عليكم", "Total due from you", owes)}
          {fig("إجمالي المستحق لكم", "Total due to you", owed)}
          {fig(heroLabel, "Net balance", Math.abs(shownNet(c)), true)}
        </div>
        <table className="ledgerTable">
          <colgroup>
            <col style={{ width: 50 }} />
            <col />
            <col style={{ width: 120 }} />
            <col style={{ width: 170 }} />
          </colgroup>
          <thead>
            <tr>
              <th>م</th>
              <th>البيان</th>
              <th>الأثر</th>
              <th className="num">المبلغ ({c.currency})</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.key}>
                <td>{i + 1}</td>
                <td className="ref">{l.paper}</td>
                <td>{l.sign > 0 ? "مستحق عليكم" : "مستحق لكم"}</td>
                <td className={cn("num", l.sign > 0 ? "due" : "neg")} dir="ltr">
                  {l.sign > 0 ? "+" : "−"} {num(l.amount)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td>{heroLabel}</td>
              <td />
              <td className="num" dir="ltr">
                {num(Math.abs(shownNet(c)))} {c.currency}
              </td>
            </tr>
          </tfoot>
        </table>
        <div className="recon">
          <div className="formula">
            <span>
              المستحق عليكم <b className="ltr">{num(owes)}</b>
            </span>
            <span>−</span>
            <span>
              المستحق لكم <b className="ltr">{num(owed)}</b>
            </span>
            <span>=</span>
            <span>
              الصافي{" "}
              <b className="ltr">
                {num(Math.abs(shownNet(c)))} {c.currency}
              </b>{" "}
              {side === "him" ? "(عليكم)" : side === "us" ? "(لكم)" : ""}
            </span>
          </div>
          {c.our_insurance > 0.005 && (
            <p className="note">
              مبلغ التأمين المودع لديكم ({num(c.our_insurance)} {c.currency}) لا يدخل في صافي
              الحساب.
            </p>
          )}
          <p className="note">
            يُعد هذا الكشف صحيحًا ما لم يتم الاعتراض عليه خلال خمسة عشر يومًا من تاريخ إصداره، وتتم
            التسوية الفعلية بقيد مقاصة معتمد من إدارة الحسابات.
          </p>
        </div>
      </>
    ),
  };
}
