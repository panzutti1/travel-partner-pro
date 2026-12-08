// «كشف حساب موحّد» for a party that is customer AND supplier (owner's decisions 2026-11-22: «كشف حساب واحد فيه كل
// تفصيلة»; our bookings from him show at their cost — «هو المورد وده سعره»): the customer paper (cover + his bookings
// with us + his payments), then the supplier paper without a second cover (our bookings from him + what we paid),
// then one «صافي الحساب» page. PDF (images), print with real text, WhatsApp, and one Excel with both sides + the net.
import { useLayoutEffect, useMemo, useState } from "react";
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
import { type StatementTail } from "@/features/statements/StatementPaper";
import { customerFileName } from "@/features/statements/customer-sheet";
import type { NetCurrency, PartyNet } from "./api";
import { ConsolidatedPaper, CONS_CSS } from "@/features/statements/ConsolidatedPaper";
import { buildConsolidatedView, type ConsStanding } from "@/features/statements/consolidated-paper";
import { buildCustomerView } from "@/features/statements/customer-paper";
import { buildSupplierView } from "@/features/statements/supplier-paper";
import {
  SUP_PAGE_H,
  SUP_PAGE_W,
  SUP_STATEMENT_CSS,
} from "@/features/statements/SupplierStatementPaper";
import { netLines, netSide, shownNet } from "./model";

// the consolidated paper (owner 2026-12-08): the supplier statement's A4 portrait look
const W = SUP_PAGE_W;
const pageNodes = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(":scope > .vxsp > div > [data-pdf-page]"));

export const combinedFileName = (name: string, today: string, ext: "pdf" | "xlsx") =>
  `${name
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} - كشف حساب موحد Statement - ${today}.${ext}`;

export function CombinedStatementDialog({
  net,
  onClose,
  standing,
  currencies,
  from = "",
  to = "",
}: {
  /** the page's period (owner 2026-12-08) */
  from?: string;
  to?: string;
  net: PartyNet;
  onClose: () => void;
  /** the «الكل» page's figures per currency (customer page + supplier page), shown on the summary */
  standing?: Record<string, ConsStanding> | undefined;
  /** the currencies to offer (the «الكل» page's); a settled party has none in `party_net` (fix 2026-12-08, بانتو) */
  currencies?: string[] | undefined;
}) {
  const company = useCompany();
  const today = todayCairo();
  const curList =
    currencies && currencies.length
      ? currencies
      : net.currencies.length
        ? net.currencies.map((x) => x.currency)
        : ["EGP"];
  const [currency, setCurrency] = useState(curList[0] ?? "EGP");
  // the old Excel needs the server's net line; the PDF does not
  const c = net.currencies.find((x) => x.currency === currency);
  const id = net.party.id;
  const s = { party: id, currency, from, to };
  const cd = useQuery(statementDetailQuery({ ...s, side: "customer" }));
  const cl = useQuery(statementQuery({ ...s, side: "customer" }));
  const sd = useQuery(statementDetailQuery({ ...s, side: "supplier" }));
  const sl = useQuery(statementQuery({ ...s, side: "supplier" }));
  const error = cd.error ?? cl.error ?? sd.error ?? sl.error;
  const ready = cd.data && cl.data && sd.data && sl.data;

  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.7);
  const [height, setHeight] = useState(SUP_PAGE_H);
  const view = useMemo(
    () =>
      cd.data && cl.data && sd.data && sl.data
        ? buildConsolidatedView(
            buildCustomerView(cd.data, cl.data, today),
            buildSupplierView(sd.data, sl.data, today),
            standing?.[currency] ?? null,
          )
        : null,
    [cd.data, cl.data, sd.data, sl.data, today, standing, currency],
  );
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
        `<style>${SUP_STATEMENT_CSS}${CONS_CSS}@page{size:A4 portrait;margin:0}html,body{margin:0;background:#fff}` +
        `.vxsp .page{break-after:page;page-break-after:always;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style>` +
        `</head><body><div class="vxsp">${pages}</div></body></html>`,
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
    if (!sheet) return;
    setBusy(kind);
    try {
      const { pagesToPdf } = await import("@/features/vouchers/pdf");
      const blob = await pagesToPdf(pageNodes(sheet), { landscape: false });
      if (kind === "pdf") downloadBlob(blob, pdfName);
      else {
        // the paper's own net (plus = he owes us)
        const n = view ? view.standing.net : c ? shownNet(c) : 0;
        const tail =
          n > 0.005
            ? `والصافي المستحق عليكم ${formatMoney(n, currency)}.`
            : n < -0.005
              ? `والصافي المستحق لكم ${formatMoney(-n, currency)}.`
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
              {ready && " · مبيعات ومشتريات في سجل واحد بمدين ودائن، ثم المدفوعات والرصيد الصافي"}
            </DialogDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {curList.length > 1 &&
              curList.map((x) => (
                <button
                  key={x}
                  type="button"
                  onClick={() => setCurrency(x)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm",
                    x === currency
                      ? "border-primary bg-primary-solid text-primary-foreground"
                      : "hover:bg-muted",
                  )}
                >
                  {x}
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
            <Button
              variant="outline"
              onClick={() => void excel()}
              disabled={!ready || !c || !!busy}
            >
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
                <div ref={setSheet}>
                  {view && <ConsolidatedPaper view={view} company={company} />}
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
