// The words of every email (owner 2026-11-25: «اوتوماتيك يعمل الصيغه اللي هيتبعت بيها الايميل … لو لشركه:
// السادة الأفاضل شركة كذا، لو لهيئة: السادة الأفاضل هيئة كذا، لو فرد: السيد الفاضل كذا»). Formal Arabic
// (like every customer paper) and an English version. The employee sees the text and may change it. Pure + tested.

export type EmailSide = "customer" | "supplier";
export type EmailKind =
  | "documents"
  | "voucher"
  | "quote"
  | "invoice"
  | "receipt"
  | "cash_receipt"
  | "collection"
  | "statement"
  | "refund"
  | "cancellation"
  | "supplier_request"
  | "supplier_amendment"
  | "supplier_cancellation"
  | "supplier_payment"
  | "supplier_statement"
  | "manifest"
  | "other";

export const KIND_SIDE: Record<EmailKind, EmailSide> = {
  documents: "customer",
  voucher: "customer",
  quote: "customer",
  invoice: "customer",
  receipt: "customer",
  cash_receipt: "customer",
  collection: "customer",
  statement: "customer",
  refund: "customer",
  cancellation: "customer",
  supplier_request: "supplier",
  supplier_amendment: "supplier",
  supplier_cancellation: "supplier",
  supplier_payment: "supplier",
  supplier_statement: "supplier",
  manifest: "supplier",
  other: "customer",
};

export const KIND_LABEL: Record<EmailKind, string> = {
  documents: "مستندات الحجز",
  voucher: "الفاوتشر",
  quote: "عرض السعر",
  invoice: "بيان الحساب",
  receipt: "إيصال الدفعة",
  cash_receipt: "إيصال استلام نقدية",
  collection: "مطالبة بالسداد",
  statement: "كشف حساب العميل",
  refund: "إشعار رد مبلغ",
  cancellation: "إشعار إلغاء",
  supplier_request: "طلب تأكيد حجز من المورد",
  supplier_amendment: "طلب تأكيد تعديل من المورد",
  supplier_cancellation: "طلب إلغاء من المورد",
  supplier_payment: "إشعار تحويل للمورد",
  supplier_statement: "كشف حساب المورد",
  manifest: "كشف الوصول للفندق",
  other: "إيميل",
};

/** The papers a customer email can carry, in the order they are named. */
export type DocName =
  | "voucher"
  | "quote"
  | "invoice"
  | "collection"
  | "receipt"
  | "cash_receipt"
  | "statement";
export const DOC_AR: Record<DocName, string> = {
  voucher: "قسيمة الخدمة (الفاوتشر)",
  quote: "عرض السعر",
  invoice: "بيان الحساب",
  collection: "خطاب المطالبة بالسداد",
  receipt: "إيصال السداد",
  cash_receipt: "إيصال استلام النقدية",
  statement: "كشف الحساب",
};
export const DOC_EN: Record<DocName, string> = {
  voucher: "the service voucher",
  quote: "the quotation",
  invoice: "the statement of account",
  collection: "the payment request",
  receipt: "the payment receipt",
  cash_receipt: "the cash receipt",
  statement: "the account statement",
};
const DOC_ORDER: DocName[] = [
  "voucher",
  "invoice",
  "quote",
  "receipt",
  "cash_receipt",
  "statement",
  "collection",
];

/** Who it goes to, as the system knows it. */
export type Addressee = {
  name: string;
  individual?: boolean | undefined;
  /** parties.org_kind: company | authority (null = not said; treated as a company) */
  orgKind?: "company" | "authority" | null | undefined;
  /** a supplier / hotel email */
  supplier?: boolean | undefined;
  /** the hotel's own name when the email goes to a hotel */
  hotel?: string | null | undefined;
};

export type EmailContext = {
  kind: EmailKind;
  lang: "ar" | "en";
  company: string;
  to: Addressee;
  /** booking number(s) */
  ref?: string | undefined;
  /** «مستلم الخدمة» */
  receiver?: string | undefined;
  /** the hotel / service and its dates, as one line */
  service?: string | undefined;
  /** the papers attached (customer documents) */
  docs?: DocName[] | undefined;
  /** the document's own number (voucher, receipt, request…) */
  docNo?: string | undefined;
  /** an amount already formatted with its currency */
  amount?: string | undefined;
  /** customer pays by */
  dueDate?: string | undefined;
  /** a statement's / manifest's period */
  period?: string | undefined;
  /** voucher verification / supplier upload link */
  link?: string | undefined;
  /** the supplier's confirmation number */
  confirmation?: string | undefined;
  /** the booking spelled out for the supplier (one fact per line) */
  details?: string | undefined;
  /** a transfer: its number, date and the account it went to */
  transferNo?: string | undefined;
  date?: string | undefined;
  account?: string | undefined;
  signature?: string | undefined;
};

// a name that already says what it is keeps it; otherwise «شركة» / «هيئة» / «فندق» goes before it
const ORG_WORDS =
  /^(ال)?(شركة|شركه|مؤسسة|مؤسسه|مكتب|وكالة|وكاله|مجموعة|مجموعه|هيئة|هيئه|وزارة|وزاره|جهاز|مصلحة|محافظة|جامعة|نقابة|مديرية|بنك|مستشفى|نادي|فندق|منتجع|قرية|قريه|جمعية|اتحاد)\s|^(company|co\.|group|hotel|resort|ministry|authority|bank|club)\b/i;
export function withWord(name: string, word: string) {
  const n = name.trim();
  return ORG_WORDS.test(n) ? n : `${word} ${n}`;
}

/** «السادة الأفاضل / شركة …» · «السادة الأفاضل / هيئة …» · «السيد الفاضل / …» */
export function greeting(a: Addressee, lang: "ar" | "en") {
  const name = a.hotel?.trim() || a.name.trim();
  if (lang === "en")
    return a.individual && !a.supplier && !a.hotel ? `Dear ${name},` : `Dear Sirs, ${name},`;
  if (a.hotel) return `السادة الأفاضل / ${withWord(a.hotel, "فندق")}`;
  if (a.supplier) return `السادة الأفاضل / ${name}`;
  if (a.individual) return `السيد الفاضل / ${name}`;
  if (a.orgKind === "authority") return `السادة الأفاضل / ${withWord(name, "هيئة")}`;
  return `السادة الأفاضل / ${withWord(name, "شركة")}`;
}

const lines = (...xs: (string | false | undefined | null)[]) =>
  xs.filter((x): x is string => typeof x === "string" && x.trim() !== "").join("\n\n");

/** «أ، ب وج» / «a, b and c» */
function joinAr(xs: string[]) {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join("، ")} و${xs[xs.length - 1]}`;
}
function joinEn(xs: string[]) {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

const sortDocs = (d: readonly DocName[]) => DOC_ORDER.filter((x) => d.includes(x));

/** The papers an email carries: the picked ones, or the kind's own paper. */
function docsOf(c: EmailContext): DocName[] {
  if (c.docs?.length) return sortDocs(c.docs);
  switch (c.kind) {
    case "voucher":
    case "quote":
    case "invoice":
    case "receipt":
    case "cash_receipt":
    case "collection":
    case "statement":
      return [c.kind];
    default:
      return [];
  }
}

function arBooking(c: EmailContext) {
  return [
    c.ref ? `الحجز رقم ${c.ref}` : "حجزكم",
    c.service ? ` (${c.service})` : "",
    c.receiver && c.receiver !== c.to.name ? `، باسم مستلم الخدمة: ${c.receiver}` : "",
  ].join("");
}
function enBooking(c: EmailContext) {
  return [
    c.ref ? `booking no. ${c.ref}` : "your booking",
    c.service ? ` (${c.service})` : "",
    c.receiver && c.receiver !== c.to.name ? `, guest name: ${c.receiver}` : "",
  ].join("");
}

export function emailText(c: EmailContext): { subject: string; body: string } {
  return c.lang === "en" ? en(c) : ar(c);
}

function arSign(c: EmailContext) {
  return c.signature?.trim() || `وتفضلوا بقبول فائق الاحترام والتقدير،\n${c.company}`;
}
function enSign(c: EmailContext) {
  return c.signature?.trim() || `Kind regards,\n${c.company}`;
}

function ar(c: EmailContext): { subject: string; body: string } {
  const hi = greeting(c.to, "ar");
  const open = "تحية طيبة وبعد،";
  const ask = "وفي حال وجود أي استفسار، يسعدنا تواصلكم معنا بالرد على هذه الرسالة.";
  const ref = c.ref ? ` رقم ${c.ref}` : "";
  switch (c.kind) {
    case "supplier_request":
    case "supplier_amendment": {
      const amend = c.kind === "supplier_amendment";
      return {
        subject:
          `${amend ? "طلب تأكيد تعديل حجز" : "طلب تأكيد حجز"} — ${c.ref ?? ""}${c.service ? ` — ${c.service}` : ""}`.trim(),
        body: lines(
          hi,
          open,
          amend
            ? `نرجو التكرم بتعديل الحجز${ref}${c.confirmation ? ` (رقم التأكيد لديكم: ${c.confirmation})` : ""} وفق البيانات المحدَّثة التالية، وإفادتنا بتأكيد التعديل:`
            : "نرجو التكرم بتأكيد الحجز التالي وإفادتنا برقم التأكيد:",
          c.details,
          c.link && `ويمكنكم رفع التأكيد مباشرة عبر الرابط التالي:\n${c.link}`,
          "نشكر لكم حسن تعاونكم، ونرجو الرد في أقرب وقت.",
          arSign(c),
        ),
      };
    }
    case "supplier_cancellation":
      return {
        subject:
          `طلب إلغاء حجز — ${c.ref ?? ""}${c.confirmation ? ` (تأكيد ${c.confirmation})` : ""}`.trim(),
        body: lines(
          hi,
          open,
          `نرجو التكرم بإلغاء الحجز${ref}${c.confirmation ? ` (رقم التأكيد لديكم: ${c.confirmation})` : ""}${c.service ? `: ${c.service}` : ""}.`,
          c.details,
          "ونرجو إفادتنا بتأكيد الإلغاء وبرسوم الإلغاء إن وُجدت.",
          arSign(c),
        ),
      };
    case "supplier_payment":
    case "refund": {
      const sup = c.kind === "supplier_payment";
      return {
        subject: `${sup ? "إشعار تحويل" : "إشعار رد مبلغ"}${c.amount ? ` — ${c.amount}` : ""}${c.transferNo ? ` — رقم ${c.transferNo}` : ""}`,
        body: lines(
          hi,
          open,
          `نحيطكم علمًا بأنه تم ${sup ? "تحويل" : "رد"} ${c.amount ? `مبلغ ${c.amount}` : "المبلغ المستحق لكم"}${c.account ? ` إلى حسابكم (${c.account})` : " إلى حسابكم"}${c.date ? ` بتاريخ ${c.date}` : ""}.`,
          c.transferNo && `رقم التحويل: ${c.transferNo}`,
          c.ref && `وذلك عن الحجز رقم ${c.ref}.`,
          "نرجو التكرم بتأكيد الاستلام.",
          arSign(c),
        ),
      };
    }
    case "supplier_statement":
      return {
        subject: `كشف حساب${c.period ? ` — ${c.period}` : ""} — ${c.company}`,
        body: lines(
          hi,
          open,
          `مرفق كشف حسابكم لدى ${c.company}${c.period ? ` عن الفترة ${c.period}` : ""}، ويتضمن الحجوزات والمبالغ المحوَّلة والرصيد.`,
          "نرجو التكرم بمراجعته ومطابقته وإفادتنا بأي فروق خلال خمسة عشر يومًا من تاريخه.",
          arSign(c),
        ),
      };
    case "manifest":
      return {
        subject: `كشف الوصول${c.period ? ` — ${c.period}` : ""} — ${c.company}`,
        body: lines(
          hi,
          open,
          `مرفق كشف الوصول (Rooming List) لنزلائنا${c.period ? ` في الفترة ${c.period}` : ""}${c.details ? `، ${c.details}` : ""}.`,
          "نرجو التكرم بمراجعته وتأكيد الحجوزات وتجهيز الغرف، وإفادتنا بأي ملاحظات.",
          arSign(c),
        ),
      };
    case "cancellation":
      return {
        subject: `إشعار إلغاء الحجز${ref}`,
        body: lines(
          hi,
          open,
          `نحيطكم علمًا بأنه تم إلغاء ${arBooking(c)}.`,
          c.docs?.length
            ? `ومرفق ${joinAr(sortDocs(c.docs).map((d) => DOC_AR[d]))} موضحًا به رسوم الإلغاء إن وُجدت وما تم رده أو إضافته لرصيدكم.`
            : "",
          ask,
          arSign(c),
        ),
      };
    default: {
      const docs = docsOf(c);
      const names = docs.map((d) => DOC_AR[d]);
      const account = !c.ref && (docs.includes("statement") || docs.includes("collection"));
      return {
        subject: `${names.length ? joinAr(names) : "مستندات"}${c.ref ? ` — الحجز رقم ${c.ref}` : ""}${c.period ? ` — ${c.period}` : ""} — ${c.company}`,
        body: lines(
          hi,
          open,
          account
            ? `يسعدنا أن نرفق لسيادتكم ${joinAr(names)}${c.period ? ` عن الفترة ${c.period}` : ""}${c.amount ? `، وإجمالي المستحق ${c.amount}` : ""}.`
            : `يسعدنا أن نرفق لسيادتكم ${joinAr(names)} الخاصة بـ${arBooking(c)}.`,
          docs.includes("voucher") &&
            `يُرجى تقديم قسيمة الخدمة (الفاوتشر)${c.docNo ? ` رقم ${c.docNo}` : ""} عند الوصول أو عند تنفيذ الخدمة.`,
          docs.includes("voucher") && c.link && `ويمكن التحقق من صحتها عبر الرابط:\n${c.link}`,
          docs.includes("quote") &&
            "الأسعار سارية وفق الإتاحة وقت التأكيد، ويسعدنا إتمام الحجز فور موافقتكم.",
          (docs.includes("invoice") || docs.includes("collection")) &&
            c.dueDate &&
            `نرجو التكرم بسداد الرصيد المتبقي في موعد أقصاه ${c.dueDate}.`,
          docs.includes("collection") &&
            "وفي حال تم السداد بالفعل، نرجو التكرم بتجاهل المطالبة وإفادتنا بصورة التحويل لتسجيله.",
          docs.includes("statement") &&
            "نرجو التكرم بمراجعة كشف الحساب وإفادتنا بأي ملاحظات خلال خمسة عشر يومًا من تاريخه، وإلا اعتُبر صحيحًا.",
          (docs.includes("receipt") || docs.includes("cash_receipt")) && "نشكر لكم حسن تعاونكم.",
          ask,
          arSign(c),
        ),
      };
    }
  }
}

function en(c: EmailContext): { subject: string; body: string } {
  const hi = greeting(c.to, "en");
  const ask = "Should you have any questions, please reply to this email.";
  switch (c.kind) {
    case "supplier_request":
    case "supplier_amendment": {
      const amend = c.kind === "supplier_amendment";
      return {
        subject:
          `${amend ? "Booking amendment" : "Booking request"} — ${c.ref ?? ""}${c.service ? ` — ${c.service}` : ""}`.trim(),
        body: lines(
          hi,
          amend
            ? `Kindly amend booking ${c.ref ?? ""}${c.confirmation ? ` (your confirmation no. ${c.confirmation})` : ""} as per the updated details below and confirm:`
            : "Kindly confirm the following booking and send us the confirmation number:",
          c.details,
          c.link && `You may upload the confirmation here:\n${c.link}`,
          "Thank you for your prompt reply.",
          enSign(c),
        ),
      };
    }
    case "supplier_cancellation":
      return {
        subject:
          `Booking cancellation — ${c.ref ?? ""}${c.confirmation ? ` (conf. ${c.confirmation})` : ""}`.trim(),
        body: lines(
          hi,
          `Kindly cancel booking ${c.ref ?? ""}${c.confirmation ? ` (your confirmation no. ${c.confirmation})` : ""}${c.service ? `: ${c.service}` : ""}.`,
          c.details,
          "Please confirm the cancellation and advise any cancellation charges.",
          enSign(c),
        ),
      };
    case "supplier_payment":
    case "refund":
      return {
        subject: `${c.kind === "refund" ? "Refund" : "Payment advice"}${c.amount ? ` — ${c.amount}` : ""}${c.transferNo ? ` — ref. ${c.transferNo}` : ""}`,
        body: lines(
          hi,
          `Please note that ${c.amount ? `an amount of ${c.amount}` : "a payment"} has been transferred to your account${c.account ? ` (${c.account})` : ""}${c.date ? ` on ${c.date}` : ""}.`,
          c.transferNo && `Transfer reference: ${c.transferNo}`,
          c.ref && `For booking ${c.ref}.`,
          "Kindly confirm receipt.",
          enSign(c),
        ),
      };
    case "supplier_statement":
      return {
        subject: `Statement of account${c.period ? ` — ${c.period}` : ""} — ${c.company}`,
        body: lines(
          hi,
          `Please find attached your statement of account with ${c.company}${c.period ? ` for ${c.period}` : ""}.`,
          "Kindly review it and let us know of any discrepancy within fifteen days.",
          enSign(c),
        ),
      };
    case "manifest":
      return {
        subject: `Rooming list${c.period ? ` — ${c.period}` : ""} — ${c.company}`,
        body: lines(
          hi,
          `Please find attached the rooming list of our guests${c.period ? ` for ${c.period}` : ""}${c.details ? `, ${c.details}` : ""}.`,
          "Kindly review it, confirm the bookings and prepare the rooms.",
          enSign(c),
        ),
      };
    case "cancellation":
      return {
        subject: `Cancellation notice — booking ${c.ref ?? ""}`.trim(),
        body: lines(hi, `Please note that ${enBooking(c)} has been cancelled.`, ask, enSign(c)),
      };
    default: {
      const docs = docsOf(c);
      const names = docs.map((d) => DOC_EN[d]);
      const title = names.length
        ? joinEn(names)
            .replace(/\bthe /g, "")
            .replace(/^./, (x) => x.toUpperCase())
        : "Documents";
      return {
        subject: `${title}${c.ref ? ` — booking ${c.ref}` : ""} — ${c.company}`,
        body: lines(
          hi,
          `Please find attached ${joinEn(names)}${c.ref ? ` for ${enBooking(c)}` : c.period ? ` for ${c.period}` : ""}.`,
          docs.includes("voucher") && "Please present the voucher on arrival.",
          docs.includes("voucher") && c.link && `The voucher can be verified here:\n${c.link}`,
          docs.includes("quote") && "Rates are subject to availability at the time of confirmation.",
          (docs.includes("invoice") || docs.includes("collection")) &&
            c.dueDate &&
            `Kindly settle the balance by ${c.dueDate}.`,
          ask,
          enSign(c),
        ),
      };
    }
  }
}

/** Addresses typed in a field: comma / semicolon / space separated, lower-cased, de-duplicated. */
export function readEmails(text: string): { ok: string[]; bad: string[] } {
  const parts = text
    .split(/[\s,;،]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const ok: string[] = [];
  const bad: string[] = [];
  for (const p of parts) {
    const e = p.replace(/^<|>$/g, "");
    if (/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e) && e.length <= 200) {
      if (!ok.includes(e)) ok.push(e);
    } else bad.push(p);
  }
  return { ok, bad };
}

/** File names keep Arabic (mail clients show it) but lose path characters; always .pdf. */
export function attachmentName(name: string) {
  const n = name.replace(/[\\/:*?"<>|\r\n]+/g, "-").trim();
  return /\.pdf$/i.test(n) ? n : `${n || "document"}.pdf`;
}
