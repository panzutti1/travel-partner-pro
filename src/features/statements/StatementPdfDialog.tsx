// Preview of the statement paper (A4 pages, scaled to fit) with «واتساب» / «تنزيل PDF». The PDF is one image
// per page (`pagesToPdf` over `[data-pdf-page]`), like the voucher and the manifest.
import { useLayoutEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Download, FileText, LoaderCircle, MessageCircle, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useCompany } from "@/features/company/api";
import { downloadBlob, shareOnWhatsApp } from "@/features/documents/pdf";
import { waNumber } from "@/features/documents/model";
import type { StatementRow } from "@/features/finance/api";
import type { StatementDetail } from "./api";
import {
  SUP_PAGE_H,
  SUP_PAGE_W,
  SUP_STATEMENT_CSS,
  SupplierPaperView,
  supplierKindWord,
  type SupplierStanding,
} from "./SupplierStatementPaper";
import { supplierGroupSettlementsQuery, supplierProfileQuery } from "@/features/suppliers/api";
import { supplierStanding } from "@/features/suppliers/model";
import { paperModel } from "./paper";
import { buildSupplierView } from "./supplier-paper";
import { buildCustomerView, customerStanding } from "./customer-paper";
import { customerProfileQuery } from "@/features/customers/api";
import { CreateLinkButton } from "@/features/supplier-portal/CreateLinkDialog";
import { customerFileName, period } from "./customer-sheet";
import { EmailButton } from "@/features/email/EmailComposer";
import { dayText } from "@/features/email/context";
import {
  chequesTail,
  supplierChequesTail,
  useStatementCheques,
  useSupplierStatementCheques,
} from "@/features/cheques/StatementCheques";

const pageNodes = (root: HTMLElement) =>
  Array.from(
    root.querySelectorAll<HTMLElement>(
      ":scope > .vxs > div > [data-pdf-page], :scope > .vxsp > div > [data-pdf-page]",
    ),
  );

export function StatementPdfDialog({
  d,
  rows,
  today,
  onClose,
}: {
  d: StatementDetail;
  rows: readonly StatementRow[];
  today: string;
  onClose: () => void;
}) {
  const company = useCompany();
  const cust = d.side === "customer";
  // cheques not cleared yet: one more page, outside the balance (owner 2026-11-30)
  const cheques = useStatementCheques(d.party.id, d.currency, cust);
  // the supplier's: our cheques he holds (owner 2026-12-01)
  const ours = useSupplierStatementCheques(d.party.id, d.currency, !cust, true);
  const tail =
    cust && cheques.length > 0
      ? chequesTail(cheques, d.party.name, d.currency)
      : !cust && ours.length > 0
        ? supplierChequesTail(ours, d.party.name, d.currency)
        : undefined;
  const number = paperModel(d, rows, today).number;
  // the supplier gets his own portrait paper (owner 2026-12-07) with the supplier page's four figures; the customer
  // the same paper with his words and figures since 2026-12-08 (owner: «نفس الشغل … لكل العملاء»)
  const sup = !cust;
  const W = SUP_PAGE_W;
  const profile = useQuery({ ...supplierProfileQuery(d.party.id), enabled: sup, retry: false });
  const settleOn = Boolean(sup && profile.data?.can.money && profile.data.bookings.length);
  const settle = useQuery({ ...supplierGroupSettlementsQuery(d.party.id), enabled: settleOn });
  const standing: SupplierStanding | null = useMemo(() => {
    const p = profile.data;
    if (!sup || !p?.can.money) return null;
    if (settleOn && !settle.data) return null;
    const s = supplierStanding(p, settle.data ?? []);
    const c = d.currency;
    if (s.incomplete.has(c)) return null;
    return {
      insurance: s.insurance[c] ?? 0,
      net: s.net[c] ?? 0,
      owesUs: s.after.ahead[c] ?? 0,
      weOwe: Math.max(0, s.after.now[c] ?? 0),
      coming: s.after.future[c] ?? 0,
      comingRefs: s.after.refs,
    };
  }, [sup, profile.data, settle.data, settleOn, d.currency]);
  // wait for the supplier page's figures before a file can be made (they fall back to the statement's own balance
  // only when they can't be read)
  // what he collected above a booking's cost and the system set against his other bookings: shown on its own
  // booking (owner 2026-12-08, R26-00029)
  const offsets = useQuery({
    queryKey: ["supplier", d.party.id, "offsets"],
    enabled: sup,
    retry: false,
    queryFn: async () => {
      const r = await supabase.rpc(
        "supplier_offset_history" as never,
        { _supplier: d.party.id } as never,
      );
      if (r.error) throw new Error(r.error.message || "تعذر تحميل سجل المقاصة");
      return (r.data ?? []) as unknown as {
        kind: string;
        currency: string;
        from_ref: string | null;
        to_ref: string;
        amount: number;
        document: string;
      }[];
    },
  });
  const supExcess = useMemo(
    () =>
      (offsets.data ?? [])
        .filter((o) => o.kind === "hotel_excess" && o.currency === d.currency && o.from_ref)
        .map((o) => ({ from: o.from_ref!, to: o.to_ref, amount: o.amount, doc: o.document })),
    [offsets.data, d.currency],
  );
  const supplierReady =
    !sup ||
    ((profile.isError || settle.isError || (!!profile.data && (!settleOn || !!settle.data))) &&
      (offsets.isError || !!offsets.data));
  // the customer page's figures (what he owes, his unspent balance) for the summary
  const custProfile = useQuery({
    ...customerProfileQuery(d.party.id),
    enabled: cust,
    retry: false,
  });
  const custView = useMemo(() => {
    if (!cust) return null;
    const p = custProfile.data;
    const money = p?.stats.money.find((m) => m.currency === d.currency);
    const bal = p?.balances.find((b) => b.currency === d.currency);
    // only when the page's figures are readable (else the statement's own closing balance)
    const standing =
      p && (p.can.money || p.can.balances) && (money?.owes != null || bal)
        ? customerStanding(money?.owes ?? 0, bal?.balance ?? 0, 0)
        : null;
    return buildCustomerView(d, rows, today, { standing });
  }, [cust, custProfile.data, d, rows, today]);
  const supReady = supplierReady && (!cust || custProfile.isError || !!custProfile.data);
  const supKind = profile.data ? supplierKindWord(profile.data.party.types) : undefined;
  // what customers paid at the supplier, by booking ref (owner 2026-12-08: a small line under such a booking)
  const supCollected = useMemo(() => {
    const out: Record<string, { amount: number; extra: number }> = {};
    for (const b of profile.data?.bookings ?? []) {
      if (b.currency !== d.currency) continue;
      const amount = Number(b.collected_at_supplier ?? 0);
      if (amount > 0.005)
        out[b.ref] = {
          amount: (out[b.ref]?.amount ?? 0) + amount,
          extra: (out[b.ref]?.extra ?? 0) + Number(b.collected_extra ?? 0),
        };
    }
    return out;
  }, [profile.data, d.currency]);
  const supPlace = profile.data
    ? (profile.data.hotels.find((h) => h.city)?.city ?? profile.data.party.address ?? "").trim() ||
      undefined
    : undefined;
  // the supplier portal link keeps exactly what this paper draws (owner 2026-12-08)
  const supView = useMemo(
    () =>
      sup
        ? buildSupplierView(d, rows, today, {
            ...(standing ? { standing } : {}),
            collected: supCollected,
            excess: supExcess,
            ...(supKind ? { kind: supKind } : {}),
            ...(supPlace ? { place: supPlace } : {}),
          })
        : null,
    [sup, d, rows, today, standing, supCollected, supExcess, supKind, supPlace],
  );
  const fileName = customerFileName(d, today, "pdf");
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.7);
  const [height, setHeight] = useState(SUP_PAGE_H);
  const [busy, setBusy] = useState<"" | "wa" | "pdf" | "print">("");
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

  /** Print / «Save as PDF» from the browser: real text (selectable, searchable), same pages. */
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
      `<!doctype html><html dir="ltr"><head><meta charset="utf-8"><title>${fileName.replace(/\.pdf$/, "")}</title>${styles}` +
        `<style>${SUP_STATEMENT_CSS}@page{size:A4 portrait;margin:0}html,body{margin:0;background:#fff}` +
        `.vxsp .page{break-after:page;page-break-after:always;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style>` +
        `</head><body><div class="vxsp">${pages}</div></body></html>`,
    );
    w.document.close();
    const go = () => {
      w.focus();
      w.print();
    };
    void (w.document.fonts?.ready ?? Promise.resolve()).then(() => setTimeout(go, 300));
  }

  async function run(kind: "wa" | "pdf") {
    if (!sheet) return;
    setBusy(kind);
    try {
      const { pagesToPdf } = await import("@/features/vouchers/pdf");
      const blob = await pagesToPdf(pageNodes(sheet), { landscape: false });
      if (kind === "pdf") downloadBlob(blob, fileName);
      else {
        const text = cust
          ? `أهلاً ${d.party.name}، مرفق كشف حسابكم رقم ${number} من ${company.name}. يرجى مراجعته وإبلاغنا بأي ملاحظات.`
          : `أهلاً ${d.party.name}، مرفق كشف حسابكم كمورد رقم ${number} من ${company.name}. يرجى مراجعته وإبلاغنا بأي فروق.`;
        const res = await shareOnWhatsApp(blob, fileName, text, d.party.phone);
        if (res === "downloaded")
          toast.success("الملف اتنزل — اسحبه في محادثة الواتساب اللي اتفتحت", { duration: 7000 });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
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
              <FileText className="size-5 text-primary" />
              {cust ? "كشف حساب" : "كشف حساب مورد"}
              <span className="text-muted-foreground" dir="ltr">
                {number}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              {d.party.name} · {d.currency}
            </DialogDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => run("wa")}
              disabled={!!busy || !supReady}
              className="bg-[#1FA855] text-white hover:bg-[#178a45]"
              title={
                waNumber(d.party.phone)
                  ? "يبعت الملف على واتساب"
                  : "مفيش رقم صحيح — هتختار المحادثة بنفسك"
              }
            >
              {busy === "wa" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <MessageCircle className="size-4" />
              )}
              واتساب
            </Button>
            <EmailButton
              disabled={!!busy || !sheet || !supReady}
              req={{
                kind: cust ? "statement" : "supplier_statement",
                partyId: d.party.id,
                docRef: number,
                context: (lang) => {
                  const p = period(d, today);
                  return {
                    party: d.party.name,
                    docNo: number,
                    period:
                      lang === "en"
                        ? `${dayText(p.from, "en")} – ${dayText(p.to, "en")}`
                        : `من ${dayText(p.from, "ar")} إلى ${dayText(p.to, "ar")}`,
                  };
                },
                attachments: [
                  {
                    name: fileName,
                    doc: "statement",
                    make: async () => {
                      if (!sheet) throw new Error("الكشف لسه بيتحمل");
                      const { pagesToPdf } = await import("@/features/vouchers/pdf");
                      return pagesToPdf(pageNodes(sheet), { landscape: false });
                    },
                  },
                ],
              }}
            />
            <Button onClick={() => run("pdf")} disabled={!!busy || !supReady}>
              {busy === "pdf" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              تنزيل PDF
            </Button>
            {(supView ?? custView) && (
              <CreateLinkButton
                view={(supView ?? custView)!}
                company={{
                  name: company.name,
                  name_en: company.name_en ?? "",
                  logo_path: company.logo_path ?? null,
                }}
                party={{ id: d.party.id, name: d.party.name, phone: d.party.phone }}
                period={{ from: d.from ?? null, to: d.to ?? null }}
                disabled={!!busy || !supReady}
              />
            )}
            <Button
              variant="outline"
              onClick={print}
              disabled={!!busy || !supReady}
              title="يفتح الطباعة — اختار «حفظ كـ PDF» عشان يطلع بنص يتنسخ ويتدوّر فيه"
            >
              <Printer className="size-4" /> طباعة / PDF بنص
            </Button>
          </div>
        </div>
        <div ref={setFrame} className="min-w-0 flex-1 overflow-auto bg-muted/60 p-3 sm:p-5">
          <div
            dir="ltr"
            className="mx-auto overflow-hidden"
            style={{ width: W * scale, height: height * scale }}
          >
            <div style={{ width: W, transform: `scale(${scale})`, transformOrigin: "top left" }}>
              <div ref={setSheet}>
                {sup
                  ? supView && (
                      <SupplierPaperView
                        view={supView}
                        company={company}
                        {...(tail ? { tail } : {})}
                      />
                    )
                  : custView && (
                      <SupplierPaperView
                        view={custView}
                        company={company}
                        {...(tail ? { tail } : {})}
                      />
                    )}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
