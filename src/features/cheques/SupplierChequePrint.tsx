// Printing our cheque to a supplier (owner 2026-12-01, «كله»):
// 1) «اطبع الشيك» — the date, the payee, the amount in words and in figures printed straight on the bank's leaf.
//    Leaves differ by bank and printers feed a little off, so the whole print shifts by dx / dy (mm), saved per bank
//    account on this device. Printed from a hidden frame with the leaf's own page size.
// 2) «إيصال تسليم» — the paper the supplier signs when he takes the cheque (ours or a customer's we endorsed).
import { useMemo, useRef, useState } from "react";
import { FileText, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { logoUrl, useCompany } from "@/features/company/api";
import { amountWords } from "@/features/documents/model";
import { PaperPreviewDialog } from "@/features/documents/PaperPreviewDialog";
import { todayCairo } from "@/features/finance/model";
import { CHEQUE_PAPER_CSS } from "./ChequeReceipt";
import type { SupplierCheque } from "./supplier-api";
import { chequeDate, chequeFigures, LEAF_DEFAULT, readLayout, type LeafLayout } from "./model";

const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
const KEY = (account: string | null) => `vx.leaf.${account ?? "any"}`;
function loadLayout(account: string | null): LeafLayout {
  try {
    return readLayout(localStorage.getItem(KEY(account)));
  } catch {
    return LEAF_DEFAULT;
  }
}
function saveLayout(account: string | null, l: LeafLayout) {
  try {
    localStorage.setItem(KEY(account), JSON.stringify(l));
  } catch {
    /* private mode: the shift just isn't remembered */
  }
}

/** The leaf as a page of its own size; `guide` draws the leaf's edge (preview only, never printed). */
export function leafHtml(
  s: Pick<SupplierCheque, "payee" | "amount" | "currency" | "due_date">,
  l: LeafLayout,
  o: { crossed: boolean; guide: boolean },
) {
  const at = (p: { right: number; top: number }, w?: number) =>
    `right:${p.right + l.dx}mm;top:${p.top + l.dy}mm;${w ? `width:${w}mm;` : ""}`;
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>
@page{size:${l.width}mm ${l.height}mm;margin:0}
html,body{margin:0;padding:0}
body{font-family:"Readex Pro","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif;color:#000}
.leaf{position:relative;width:${l.width}mm;height:${l.height}mm;overflow:hidden;box-sizing:border-box;
  ${o.guide ? "outline:1px dashed #9aa7b6;background:repeating-linear-gradient(0deg,#fbfcfe,#fbfcfe 6mm,#f3f6fa 6mm,#f3f6fa 12mm);" : ""}}
.f{position:absolute;font-size:13px;font-weight:700;white-space:nowrap}
.w{white-space:normal;line-height:1.5}
.n{direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.x{position:absolute;left:${6 - l.dx}mm;top:${4 + l.dy}mm;width:28mm;height:14mm;transform:rotate(-18deg);
  border-top:1.4px solid #000;border-bottom:1.4px solid #000;font-size:9px;font-weight:700;
  display:flex;align-items:center;justify-content:center}
</style></head><body><div class="leaf">
${o.crossed ? `<div class="x">يُصرف في الحساب</div>` : ""}
<div class="f n" style="${at(l.date)}">${esc(chequeDate(s.due_date))}</div>
<div class="f w" style="${at(l.payee, l.payee.width)}">${esc(s.payee)}</div>
<div class="f w" style="${at(l.words, l.words.width)}">${esc(amountWords(s.amount, s.currency))}</div>
<div class="f n" style="${at(l.figures)}">${esc(chequeFigures(s.amount))}</div>
</div></body></html>`;
}

function Num({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="space-y-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <Input
        type="number"
        step="0.5"
        value={value}
        onChange={(e) => {
          // an emptied box keeps the last number (Number("") would be 0 mm)
          if (e.target.value.trim() === "") return;
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
      />
    </label>
  );
}

export function ChequeLeafDialog({ s, onClose }: { s: SupplierCheque; onClose: () => void }) {
  const [l, setL] = useState<LeafLayout>(() => loadLayout(s.account_id));
  const [crossed, setCrossed] = useState(true);
  const [more, setMore] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  // every number checked the same way as a saved layout (no 0 mm leaf, no field off the page)
  const safe = useMemo(() => readLayout(JSON.stringify(l)), [l]);
  const preview = useMemo(() => leafHtml(s, safe, { crossed, guide: true }), [s, safe, crossed]);
  const set = (patch: Partial<LeafLayout>) => setL((x) => ({ ...x, ...patch }));
  const print = () => {
    saveLayout(s.account_id, safe);
    const f = frame.current;
    if (!f) return;
    f.onload = () => {
      f.onload = null;
      f.contentWindow?.focus();
      f.contentWindow?.print();
    };
    f.srcdoc = leafHtml(s, safe, { crossed, guide: false });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
        <DialogTitle>اطبع الشيك {s.cheque_no}</DialogTitle>
        <DialogDescription>
          حط ورقة الشيك في الطابعة واطبع. لو الكتابة نزلت مزحزحة، عدّل «يمين / شمال» و«فوق / تحت»
          بالمليمتر — بتتحفظ لحساب {s.account ?? "البنك"} على الجهاز ده.
        </DialogDescription>
        <div className="overflow-x-auto rounded-lg border bg-muted/30 p-2">
          <iframe
            title="معاينة الشيك"
            srcDoc={preview}
            className="mx-auto block border-0 bg-white"
            style={{ width: `${safe.width}mm`, height: `${safe.height}mm` }}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Num label="يمين ← شمال (مم)" value={l.dx} onChange={(dx) => set({ dx })} />
          <Num label="فوق ← تحت (مم)" value={l.dy} onChange={(dy) => set({ dy })} />
          <Num label="عرض الورقة (مم)" value={l.width} onChange={(width) => set({ width })} />
          <Num label="طول الورقة (مم)" value={l.height} onChange={(height) => set({ height })} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={crossed} onChange={(e) => setCrossed(e.target.checked)} />
          شيك مسطّر («يُصرف في الحساب»)
        </label>
        <button
          type="button"
          className="w-fit text-xs text-primary underline"
          onClick={() => setMore(!more)}
        >
          {more ? "اقفل أماكن الخانات" : "أماكن الخانات (لو دفتر البنك مختلف)"}
        </button>
        {more && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Num
              label="التاريخ: من اليمين"
              value={l.date.right}
              onChange={(v) => set({ date: { ...l.date, right: v } })}
            />
            <Num
              label="التاريخ: من فوق"
              value={l.date.top}
              onChange={(v) => set({ date: { ...l.date, top: v } })}
            />
            <Num
              label="لأمر: من اليمين"
              value={l.payee.right}
              onChange={(v) => set({ payee: { ...l.payee, right: v } })}
            />
            <Num
              label="لأمر: من فوق"
              value={l.payee.top}
              onChange={(v) => set({ payee: { ...l.payee, top: v } })}
            />
            <Num
              label="المبلغ كتابة: من اليمين"
              value={l.words.right}
              onChange={(v) => set({ words: { ...l.words, right: v } })}
            />
            <Num
              label="المبلغ كتابة: من فوق"
              value={l.words.top}
              onChange={(v) => set({ words: { ...l.words, top: v } })}
            />
            <Num
              label="المبلغ أرقام: من اليمين"
              value={l.figures.right}
              onChange={(v) => set({ figures: { ...l.figures, right: v } })}
            />
            <Num
              label="المبلغ أرقام: من فوق"
              value={l.figures.top}
              onChange={(v) => set({ figures: { ...l.figures, top: v } })}
            />
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setL(LEAF_DEFAULT)}>
            رجّع الأماكن الأصلية
          </Button>
          <Button variant="outline" onClick={onClose}>
            اقفل
          </Button>
          <Button onClick={print}>
            <Printer className="size-4" /> اطبع على الورقة
          </Button>
        </div>
        <iframe
          ref={frame}
          title="طباعة الشيك"
          aria-hidden
          tabIndex={-1}
          style={{ position: "fixed", left: -9999, top: 0, width: 0, height: 0, border: 0 }}
        />
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ hand-over receipt
const num = (v: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateAr = (v: string) =>
  new Date(`${v.slice(0, 10)}T00:00:00`).toLocaleDateString("ar-EG", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export function HandoverReceiptDialog({ s, onClose }: { s: SupplierCheque; onClose: () => void }) {
  const company = useCompany();
  const brand = /^#[0-9a-f]{6}$/i.test(company.brand_color ?? "") ? company.brand_color : "#168E91";
  const logo = logoUrl(company.logo_path);
  const phones = [company.phone, company.whatsapp].filter(Boolean).join(" · ");
  const today = todayCairo();
  const own = s.kind === "own";
  return (
    <PaperPreviewDialog
      title="إيصال تسليم شيك"
      icon={<FileText className="size-5 text-primary" />}
      number={s.ref}
      subtitle={`${s.party} · ${s.cheque_no}`}
      fileName={`Cheque-Handover-${s.ref}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-")}
      message={`${company.name}\nإيصال تسليم شيك رقم ${s.cheque_no} بمبلغ ${num(s.amount)} ${s.currency}`}
      phone=""
      onClose={onClose}
    >
      <article
        dir="rtl"
        lang="ar"
        className="vx-paper vxq"
        style={{ "--brand": brand } as React.CSSProperties}
      >
        <style>{CHEQUE_PAPER_CSS}</style>
        <div className="rule" />
        <header className="head">
          <div className="id">
            <div className="logo">
              {logo ? <img src={logo} alt="" crossOrigin="anonymous" /> : company.name.charAt(0)}
            </div>
            <div>
              <p className="co">{company.name}</p>
              {(company.legal_name || company.tagline) && (
                <p className="small">{company.legal_name || company.tagline}</p>
              )}
              {phones && (
                <p className="small">
                  هاتف: <span className="ltr">{phones}</span>
                </p>
              )}
            </div>
          </div>
          <div className="title">
            <span className="eye">CHEQUE HANDOVER</span>
            <h1>إيصال تسليم شيك</h1>
            <p className="small">
              رقم <b className="ltr">{s.ref}</b> · {dateAr(today)}
            </p>
          </div>
        </header>

        <section className="panel">
          <div>
            <p className="small">قيمة الشيك</p>
            <p className="big">
              <span className="ltr">{num(s.amount)}</span>
              <span className="cur ltr">{s.currency}</span>
            </p>
          </div>
          <div className="words">{amountWords(s.amount, s.currency)}</div>
        </section>

        <div className="cap">إقرار استلام</div>
        <p className="text">
          أقر أنا الموقّع أدناه، بصفتي ممثلًا عن <strong>{s.party}</strong>، بأنني استلمت من{" "}
          <strong>{company.legal_name || company.name}</strong>{" "}
          {own ? "الشيك" : "شيك العميل المظهّر لصالحنا"} الموضح بياناته أدناه بمبلغ{" "}
          <strong>
            <span className="ltr">{num(s.amount)}</span> {s.currency}
          </strong>
          ، وذلك{" "}
          {s.booking ? (
            <>
              عن حجز رقم <strong className="ltr">{s.booking}</strong>
            </>
          ) : (
            <>من المستحقات المطلوبة لنا</>
          )}
          .
        </p>

        <table>
          <thead>
            <tr>
              <th>رقم الشيك</th>
              <th>{own ? "مسحوب على" : "البنك"}</th>
              <th>{own ? "لأمر" : "الساحب"}</th>
              <th>تاريخ الاستحقاق</th>
              <th>المبلغ</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <span className="ltr">{s.cheque_no}</span>
              </td>
              <td>{own ? (s.account ?? s.bank) : s.bank}</td>
              <td>{own ? s.payee : (s.customer ?? "")}</td>
              <td>{dateAr(s.due_date)}</td>
              <td>
                <span className="ltr">{num(s.amount)}</span> {s.currency}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="notice">
          لا يُعتبر الشيك سدادًا إلا بعد صرف قيمته فعليًا من البنك. في حالة عدم الصرف تظل المستحقات
          قائمة كما هي.
        </div>

        <section className="lower" style={{ height: 110 }}>
          <div>
            <p className="small">الاسم: ..............................................</p>
            <p className="small" style={{ marginTop: 10 }}>
              الرقم القومي: ......................................
            </p>
            <div className="line" />
            <div className="st">توقيع المستلم</div>
          </div>
          <div className="stamp">
            <div className="circle" />
            <span className="st">ختم الشركة</span>
          </div>
        </section>
        <footer className="foot">
          <strong>{company.name}</strong>
          <span className="ltr">{company.website || phones}</span>
        </footer>
      </article>
    </PaperPreviewDialog>
  );
}
