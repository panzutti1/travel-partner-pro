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
  dayEn,
} from "@/features/statements/StatementPaper";
import { customerFileName } from "@/features/statements/customer-sheet";
import type { NetCurrency, PartyNet } from "./api";
import { netLines, netSide } from "./model";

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
  const c = net.currencies.find((x) => x.currency === currency) ?? net.currencies[0];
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
            ? `والصافي المستحق عليكم ${formatMoney(c.net, c.currency)}.`
            : side === "us"
              ? `والصافي المستحق لكم ${formatMoney(-c.net, c.currency)}.`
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
                    />
                  </div>
                  <div data-part="net">
                    <NetPaper c={c!} name={net.party.name} code={net.party.code} today={today} />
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

const NAVY = "#15233b";
const GOLD = "#c4a26b";

/** The last page: «صافي الحساب» — formal Arabic, the same navy / gold paper. */
export function NetPaper({
  c,
  name,
  code,
  today,
}: {
  c: NetCurrency;
  name: string;
  code: string;
  today: string;
}) {
  const side = netSide(c);
  const lines = netLines(c);
  return (
    <div className="vxs">
      <div>
        <section
          className="page"
          data-pdf-page
          dir="rtl"
          style={{
            width: PAGE_W,
            height: PAGE_H,
            background: "#fbf8f2",
            color: NAVY,
            fontFamily: "Cairo, 'Readex Pro', sans-serif",
            padding: "56px 72px",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            gap: 24,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              borderBottom: `2px solid ${GOLD}`,
              paddingBottom: 14,
            }}
          >
            <div>
              <div
                style={{
                  fontSize: 13,
                  letterSpacing: 3,
                  color: GOLD,
                  fontFamily: "Montserrat, sans-serif",
                  direction: "ltr",
                }}
              >
                04 / NET POSITION
              </div>
              <div style={{ fontSize: 34, fontWeight: 700 }}>صافي الحساب</div>
              <div style={{ fontSize: 15, opacity: 0.75 }}>
                {name} · <span dir="ltr">{code}</span> · بصفتكم عميلًا ومورّدًا
              </div>
            </div>
            <div style={{ fontSize: 13, opacity: 0.7, direction: "ltr" }}>{dayEn(today)}</div>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 18 }}>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key} style={{ borderBottom: "1px solid #e6dcc9" }}>
                  <td style={{ padding: "14px 8px", fontSize: 18 }}>{l.paper}</td>
                  <td
                    style={{
                      padding: "14px 8px",
                      fontSize: 18,
                      textAlign: "left",
                      fontWeight: 600,
                      direction: "ltr",
                    }}
                  >
                    {l.sign > 0 ? "+" : "−"} {formatMoney(l.amount, c.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div
            style={{
              marginTop: "auto",
              background: NAVY,
              color: "#fff",
              borderRadius: 16,
              padding: "22px 28px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div style={{ fontSize: 20 }}>
              {side === "him"
                ? "الرصيد الصافي المستحق عليكم"
                : side === "us"
                  ? "الرصيد الصافي المستحق لكم"
                  : "الحساب مسدد بالكامل"}
            </div>
            <div style={{ fontSize: 34, fontWeight: 700, color: GOLD, direction: "ltr" }}>
              {side === "even" ? "0" : formatMoney(Math.abs(c.net), c.currency)}
            </div>
          </div>
          {c.cust_pending > 0.005 && (
            <div style={{ fontSize: 14, opacity: 0.75 }}>
              يتضمن المستحق عليكم تحويلات بقيمة {formatMoney(c.cust_pending, c.currency)} قيد
              التأكيد من إدارة الحسابات، وتُخصم فور تأكيد وصولها.
            </div>
          )}
          {c.our_insurance > 0.005 && (
            <div style={{ fontSize: 14, opacity: 0.75 }}>
              مبلغ التأمين المودع لديكم ({formatMoney(c.our_insurance, c.currency)}) لا يدخل في صافي
              الحساب.
            </div>
          )}
          <div style={{ fontSize: 13, opacity: 0.65 }}>
            يُعد هذا الكشف صحيحًا ما لم يتم الاعتراض عليه خلال خمسة عشر يومًا من تاريخ إصداره.
            التسوية الفعلية تتم بقيد مقاصة معتمد من إدارة الحسابات.
          </div>
        </section>
      </div>
    </div>
  );
}
