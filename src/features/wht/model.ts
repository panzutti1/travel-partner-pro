// «الخصم تحت حساب الضريبة» (owner 2026-11-30): mirrors of the server's maths for previews, and the notice's words.
// The server (ops_private.wht_calc) is the only one that books money; these only show it.
import { amountWords, numberWords } from "@/features/documents/model";

export type WhtRate = 1 | 3 | 5;
export const WHT_RATES: WhtRate[] = [1, 3, 5];
export const RATE_LABEL: Record<WhtRate, string> = {
  1: "1% — مقاولات وتوريدات",
  3: "3% — خدمات (فنادق، نقل، رحلات)",
  5: "5% — عمولات",
};

/** base = gross ÷ 1.14 when the price includes VAT, rounded to the piaster */
export function whtBase(gross: number, vatInclusive = true): number {
  return Math.round(((gross || 0) / (vatInclusive ? 1.14 : 1)) * 100) / 100;
}
/** the tax: base × rate with the piasters CUT, never rounded (owner: «نقطع الكسر») — 8,600 → 226.31 */
export function whtCalc(gross: number, rate: number, vatInclusive = true): number {
  const cents = Math.round(whtBase(gross, vatInclusive) * rate * 100) / 100; // base × rate in piasters (float-safe)
  return Math.floor(cents + 1e-6) / 100;
}

export type WhtSettings = {
  party_id: string;
  apply_default: boolean;
  rate: WhtRate;
  vat_inclusive: boolean;
  notice_mode: "booking" | "period";
};

export type NoticeEntry = {
  ref: string | null;
  date: string;
  gross: number;
  base: number;
  rate: number;
  amount: number;
  document: string;
};
export type NoticeCompany = {
  name: string;
  legal_name: string;
  tax_id: string;
  commercial_registration: string;
  logo_path: string | null;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  name_en?: string;
};
export type WhtNotice = {
  id: string;
  no: string;
  party_id?: string;
  scope: "booking" | "period";
  reservation_ref: string | null;
  date_from: string | null;
  date_to: string | null;
  gross: number;
  base: number;
  amount: number;
  rate: number | null;
  supplier_name: string;
  supplier_tax_id: string;
  status: "final" | "void";
  void_reason: string | null;
  issued_at: string;
  issued_by_name: string | null;
  entries: NoticeEntry[];
  company: NoticeCompany;
};

/** What a paper needs — a final notice or a preliminary one (not numbered, not booked). */
export type NoticePaperData = {
  preliminary: boolean;
  /** the supplier — lets the employee type his tax number on the notice when he has none */
  partyId?: string | undefined;
  no: string;
  date: string;
  supplier: string;
  supplierTaxId: string;
  amount: number;
  gross: number;
  rate: number | null;
  /** «عن الحجز R26-…» / «عن الفترة من … إلى …» */
  about: string;
  entries: NoticeEntry[];
  void: boolean;
};

const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
/** 2026-11-11 → 2026/11/11 (as on the company's paper notices) */
export const slashDate = (d: string) => d.slice(0, 10).replace(/-/g, "/");
export function monthYear(d: string): string {
  const [y, m] = d.split("-");
  return `${AR_MONTHS[Number(m) - 1] ?? m} ${y}`;
}

/** «عن الفترة» in words: a whole year → «عام 2026», a whole month → «شهر نوفمبر 2026», else from / to */
export function periodWords(from: string, to: string): string {
  const [fy, fm, fd] = from.split("-");
  const [ty, tm, td] = to.split("-");
  if (fy === ty && fm === "01" && fd === "01" && tm === "12" && td === "31") return `عام ${fy}`;
  const last = new Date(Date.UTC(Number(ty), Number(tm), 0)).getUTCDate();
  if (fy === ty && fm === tm && fd === "01" && Number(td) === last) return `شهر ${monthYear(from)}`;
  return `الفترة من ${slashDate(from)} إلى ${slashDate(to)}`;
}

export function noticeData(n: WhtNotice): NoticePaperData {
  return {
    preliminary: false,
    partyId: n.party_id,
    no: n.no,
    date: n.issued_at.slice(0, 10),
    supplier: n.supplier_name,
    supplierTaxId: n.supplier_tax_id,
    amount: Number(n.amount),
    gross: Number(n.gross),
    rate: n.rate == null ? null : Number(n.rate),
    about:
      n.scope === "booking"
        ? `عن الحجز رقم ${n.reservation_ref ?? ""}`
        : `عن ${periodWords(n.date_from ?? "", n.date_to ?? "")}`,
    entries: (n.entries ?? []).map((e) => ({
      ...e,
      gross: Number(e.gross),
      base: Number(e.base),
      amount: Number(e.amount),
    })),
    void: n.status === "void",
  };
}

/** «فقط مائتان وستة وعشرون جنيه مصري وواحد وثلاثون قرش لا غير» — always from the same number as the figure */
export const noticeWords = (amount: number) => amountWords(amount, "EGP");

/** The notice's own wording (owner 2026-12-18, the company's paper): «فقط وقدره ألفان … جنيهاً و100/78 قرشاً لا غير».
 *  The piasters are written as the paper writes them, «100/78» (left to right on the line); none → no piasters part. */
export function noticeWordParts(amount: number): { pounds: string; piasters: string | null } {
  const v = Math.abs(amount || 0);
  const whole = Math.floor(v + 1e-9);
  const pt = Math.round((v - whole) * 100);
  return {
    pounds: `فقط وقدره ${numberWords(whole)} جنيهاً`,
    piasters: pt > 0 ? `100/${String(pt).padStart(2, "0")}` : null,
  };
}

export const egp = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function noticeMessage(d: NoticePaperData, company: string): string {
  return [
    company,
    d.preliminary ? "إشعار خصم مبدئي" : `إشعار خصم رقم ${d.no}`,
    `${d.supplier}`,
    `مبلغ الخصم: ${egp(d.amount)} ج (${d.rate ?? 3}% تحت حساب الضريبة) ${d.about}`,
  ].join("\n");
}

export const noticeFileName = (d: NoticePaperData) =>
  `${d.preliminary ? "WHT-Notice-Draft" : `WHT-Notice-${d.no}`}.pdf`.replace(
    /[^A-Za-z0-9._-]+/g,
    "-",
  );

/** what is missing on our side / the supplier's for a proper notice */
export function noticeGaps(c: NoticeCompany, supplierTaxId: string): string[] {
  const out: string[] = [];
  if (!c.commercial_registration?.trim()) out.push("السجل التجاري للشركة (إعدادات الشركة)");
  if (!c.tax_id?.trim()) out.push("البطاقة الضريبية للشركة (إعدادات الشركة)");
  if (!supplierTaxId.trim()) out.push("رقم التسجيل الضريبي للمورد (بيانات المورد)");
  return out;
}
