// The words of every email (owner 2026-11-25: «اعمل انت صيغة بروفيشنال لكل حالة»). Formal Arabic for
// customers (like every customer paper), an English version for hotels / suppliers abroad. The employee
// sees the text in the composer and may change it before sending. Pure and tested.

export type EmailSide = "customer" | "supplier";
export type EmailKind =
  | "invoice"
  | "invoice_update"
  | "payment"
  | "voucher"
  | "cancellation"
  | "refund"
  | "receipt"
  | "quote"
  | "cash_receipt"
  | "collection"
  | "statement"
  | "supplier_request"
  | "supplier_amendment"
  | "supplier_cancellation"
  | "supplier_payment"
  | "supplier_statement";

export const KIND_SIDE: Record<EmailKind, EmailSide> = {
  invoice: "customer",
  invoice_update: "customer",
  payment: "customer",
  voucher: "customer",
  cancellation: "customer",
  refund: "customer",
  receipt: "customer",
  quote: "customer",
  cash_receipt: "customer",
  collection: "customer",
  statement: "customer",
  supplier_request: "supplier",
  supplier_amendment: "supplier",
  supplier_cancellation: "supplier",
  supplier_payment: "supplier",
  supplier_statement: "supplier",
};

/** What the employee reads in the outbox. */
export const KIND_LABEL: Record<EmailKind, string> = {
  invoice: "بيان حساب حجز جديد",
  invoice_update: "بيان حساب محدَّث",
  payment: "تأكيد استلام دفعة",
  voucher: "الفاوتشر (تأكيد الحجز)",
  cancellation: "إشعار إلغاء للعميل",
  refund: "إشعار رد مبلغ للعميل",
  receipt: "إيصال دفعة",
  quote: "عرض سعر",
  cash_receipt: "إيصال استلام نقدية",
  collection: "مطالبة بالسداد",
  statement: "كشف حساب العميل",
  supplier_request: "طلب حجز للمورد",
  supplier_amendment: "طلب تعديل للمورد",
  supplier_cancellation: "طلب إلغاء للمورد",
  supplier_payment: "إشعار تحويل للمورد",
  supplier_statement: "كشف حساب المورد",
};

/** Which events prepare a draft by themselves (settings page). */
export const AUTO_KINDS: EmailKind[] = [
  "invoice",
  "invoice_update",
  "payment",
  "voucher",
  "cancellation",
  "refund",
  "collection",
  "statement",
  "supplier_request",
  "supplier_amendment",
  "supplier_cancellation",
  "supplier_payment",
  "supplier_statement",
];

export const AUTO_WHEN: Partial<Record<EmailKind, string>> = {
  invoice: "أول ما الحجز يتعمل",
  invoice_update: "لما الحجز يتعدّل أو تتضاف عليه خدمة، بعد ما العميل خد بيان الحساب",
  payment: "لما تتسجل دفعة (التحويل بعد ما الحسابات تأكده)",
  voucher: "لما المورد يأكّد الحجز",
  cancellation: "لما الحسابات / المدير يقفلوا الإلغاء",
  refund: "لما الحسابات تحوّل مبلغ مرتجع للعميل",
  collection: "كل يوم الصبح: ميعاد دفع قرب (يومين) أو فات",
  statement: "أول كل شهر لكل عميل عليه فلوس",
  supplier_request: "لما الحجز يتبعت للمورد",
  supplier_amendment: "لما حجز وصل للمورد يتعدّل",
  supplier_cancellation: "لما حجز وصل للمورد يتلغي",
  supplier_payment: "لما الحسابات تحوّل للمورد",
};

export type EmailContext = {
  kind: EmailKind;
  lang: "ar" | "en";
  company: string;
  /** who it goes to: the party the booking belongs to («حجز تابع لـ») or the supplier */
  party: string;
  individual?: boolean | undefined;
  /** booking number(s) */
  ref?: string | undefined;
  /** «مستلم الخدمة» */
  receiver?: string | undefined;
  /** the hotel / service and its dates, as one line */
  service?: string | undefined;
  /** the document's own number (voucher, receipt, request…) */
  docNo?: string | undefined;
  /** an amount already formatted with its currency */
  amount?: string | undefined;
  /** customer pays by / supplier confirmation needed by */
  dueDate?: string | undefined;
  /** a statement's period */
  period?: string | undefined;
  /** voucher verification / supplier upload link */
  link?: string | undefined;
  /** the supplier's confirmation number */
  confirmation?: string | undefined;
  signature?: string | undefined;
  /** the PDF goes with it */
  attached?: boolean | undefined;
};

const AR_GREETING = (c: EmailContext) =>
  c.kind.startsWith("supplier_")
    ? `السادة / ${c.party} المحترمين،`
    : c.individual
      ? `الأستاذ/ة ${c.party} المحترم/ة،`
      : `السادة / ${c.party} المحترمين،`;

const EN_GREETING = (c: EmailContext) => `Dear ${c.party},`;

function arSign(c: EmailContext) {
  return c.signature?.trim() || `مع خالص التحية والتقدير،\n${c.company}`;
}
function enSign(c: EmailContext) {
  return c.signature?.trim() || `Kind regards,\n${c.company}`;
}

const lines = (...xs: (string | false | undefined | null)[]) =>
  xs.filter((x): x is string => typeof x === "string" && x.trim() !== "").join("\n\n");

/** «الحجز رقم R26-00779 (فندق …، من … إلى …) — مستلم الخدمة: …» */
function arBooking(c: EmailContext) {
  return [
    c.ref ? `الحجز رقم ${c.ref}` : "الحجز",
    c.service ? ` (${c.service})` : "",
    c.receiver && c.receiver !== c.party ? `، باسم مستلم الخدمة: ${c.receiver}` : "",
  ].join("");
}
function enBooking(c: EmailContext) {
  return [
    c.ref ? `booking no. ${c.ref}` : "your booking",
    c.service ? ` (${c.service})` : "",
    c.receiver && c.receiver !== c.party ? `, guest name: ${c.receiver}` : "",
  ].join("");
}

export function emailText(c: EmailContext): { subject: string; body: string } {
  return c.lang === "en" ? en(c) : ar(c);
}

function ar(c: EmailContext): { subject: string; body: string } {
  const hi = AR_GREETING(c);
  const open = "تحية طيبة وبعد،";
  const ref = c.ref ? ` رقم ${c.ref}` : "";
  const att = (s: string) => (c.attached === false ? "" : s);
  const ask = "وفي حال وجود أي استفسار، يسعدنا تواصلكم معنا بالرد على هذه الرسالة.";
  switch (c.kind) {
    case "invoice":
      return {
        subject: `بيان حساب الحجز${ref} — ${c.company}`,
        body: lines(
          hi,
          open,
          `نشكركم على ثقتكم في ${c.company}، ويسعدنا إفادتكم بتسجيل ${arBooking(c)}.`,
          att(
            "مرفق بيان الحساب الخاص بالحجز، ويتضمن تفاصيل الخدمات وإجمالي القيمة والمبالغ المسددة والرصيد المتبقي.",
          ),
          c.dueDate && `نرجو التكرم بسداد الرصيد المتبقي في موعد أقصاه ${c.dueDate}.`,
          "سنوافيكم بقسيمة الخدمة (الفاوتشر) فور ورود التأكيد النهائي.",
          ask,
          arSign(c),
        ),
      };
    case "invoice_update":
      return {
        subject: `بيان حساب محدَّث — الحجز${ref}`,
        body: lines(
          hi,
          open,
          `نحيطكم علمًا بأنه تم تحديث ${arBooking(c)}.`,
          att("مرفق بيان الحساب المحدَّث موضحًا به الخدمات بعد التعديل والقيمة الإجمالية والمبالغ المسددة والرصيد المتبقي."),
          c.dueDate && `نرجو التكرم بسداد الرصيد المتبقي في موعد أقصاه ${c.dueDate}.`,
          ask,
          arSign(c),
        ),
      };
    case "payment":
      return {
        subject: `تأكيد استلام دفعة — الحجز${ref}`,
        body: lines(
          hi,
          open,
          `نؤكد لكم استلام دفعتكم الخاصة بـ${arBooking(c)}${c.docNo ? ` (سند رقم ${c.docNo})` : ""}${c.amount ? ` بمبلغ ${c.amount}` : ""}.`,
          att("مرفق بيان الحساب المحدَّث موضحًا به جميع المبالغ المسددة والرصيد المتبقي إن وُجد."),
          "نشكركم على حسن تعاونكم.",
          arSign(c),
        ),
      };
    case "voucher":
      return {
        subject: `تأكيد الحجز وقسيمة الخدمة${c.docNo ? ` ${c.docNo}` : ""} — الحجز${ref}`,
        body: lines(
          hi,
          open,
          `يسعدنا تأكيد ${arBooking(c)}.`,
          att(
            `مرفق قسيمة الخدمة (الفاوتشر)${c.docNo ? ` رقم ${c.docNo}` : ""}، ويرجى تقديمها عند الوصول أو عند تنفيذ الخدمة.`,
          ),
          c.link && `ويمكن التحقق من صحة القسيمة عبر الرابط التالي:\n${c.link}`,
          "نتمنى لكم إقامة سعيدة ورحلة موفقة.",
          ask,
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
          att(
            "مرفق بيان الحساب النهائي للحجز موضحًا به رسوم الإلغاء إن وُجدت، والمبالغ التي تم ردها أو إضافتها إلى رصيدكم لدينا.",
          ),
          "نأسف لعدم إتمام الحجز، ويسعدنا خدمتكم في أي وقت.",
          ask,
          arSign(c),
        ),
      };
    case "refund":
      return {
        subject: `إشعار رد مبلغ${c.docNo ? ` — ${c.docNo}` : ""}`,
        body: lines(
          hi,
          open,
          `نحيطكم علمًا بأنه تم تنفيذ رد ${c.amount ? `مبلغ ${c.amount}` : "المبلغ المستحق لكم"}${c.docNo ? ` بموجب الطلب رقم ${c.docNo}` : ""}${c.ref ? ` والخاص بالحجز رقم ${c.ref}` : ""}.`,
          att("مرفق ما يفيد التحويل."),
          "نرجو التكرم بتأكيد الاستلام.",
          arSign(c),
        ),
      };
    case "receipt":
      return {
        subject: `إيصال سداد${c.docNo ? ` رقم ${c.docNo}` : ""} — الحجز${ref}`,
        body: lines(
          hi,
          open,
          `مرفق إيصال السداد${c.docNo ? ` رقم ${c.docNo}` : ""}${c.amount ? ` بمبلغ ${c.amount}` : ""} والخاص بـ${arBooking(c)}.`,
          "نشكركم على حسن تعاونكم.",
          arSign(c),
        ),
      };
    case "quote":
      return {
        subject: `عرض سعر${ref ? ` — ${c.ref}` : ""} — ${c.company}`,
        body: lines(
          hi,
          open,
          `بالإشارة إلى طلبكم، يسعدنا أن نقدم لكم عرض السعر الخاص بـ${c.service || "الخدمات المطلوبة"}.`,
          att("مرفق عرض السعر موضحًا به تفاصيل الخدمات والأسعار."),
          "الأسعار سارية وفق الإتاحة وقت التأكيد، ويسعدنا إتمام الحجز فور موافقتكم.",
          ask,
          arSign(c),
        ),
      };
    case "cash_receipt":
      return {
        subject: `إيصال استلام نقدية${c.docNo ? ` رقم ${c.docNo}` : ""}`,
        body: lines(
          hi,
          open,
          `مرفق إيصال استلام النقدية${c.docNo ? ` رقم ${c.docNo}` : ""}${c.amount ? ` بمبلغ ${c.amount}` : ""}${c.ref ? ` عن الحجز رقم ${c.ref}` : ""}.`,
          "نشكركم على حسن تعاونكم.",
          arSign(c),
        ),
      };
    case "collection":
      return {
        subject: `مطالبة بسداد مستحقات — ${c.company}`,
        body: lines(
          hi,
          open,
          `نود تذكيركم بوجود مبالغ مستحقة على حسابكم لدينا${c.amount ? ` بإجمالي ${c.amount}` : ""}.`,
          att("مرفق خطاب المطالبة موضحًا به الحجوزات والمبالغ المتبقية ومواعيد استحقاقها، وبيانات الحسابات البنكية للسداد."),
          c.dueDate && `نرجو التكرم بالسداد في موعد أقصاه ${c.dueDate}.`,
          "وفي حال تم السداد بالفعل، نرجو التكرم بتجاهل هذه الرسالة وإفادتنا بصورة التحويل لتسجيله.",
          arSign(c),
        ),
      };
    case "statement":
      return {
        subject: `كشف حساب${c.period ? ` — ${c.period}` : ""} — ${c.company}`,
        body: lines(
          hi,
          open,
          `مرفق كشف حسابكم لدى ${c.company}${c.period ? ` عن الفترة ${c.period}` : ""}، ويتضمن الحجوزات والمبالغ المسددة والرصيد.`,
          "نرجو التكرم بمراجعته وإفادتنا بأي ملاحظات خلال خمسة عشر يومًا من تاريخه، وإلا اعتُبر الكشف صحيحًا.",
          arSign(c),
        ),
      };
    case "supplier_request":
      return {
        subject: `طلب حجز — ${c.ref ?? ""}${c.service ? ` — ${c.service}` : ""}`.trim(),
        body: lines(
          hi,
          open,
          `نرجو التكرم بتأكيد ${arBooking(c)}.`,
          att("مرفق ملف الطلب متضمنًا بيانات الحجز والنزلاء والمستندات المطلوبة."),
          c.link && `ويمكنكم مراجعة الطلب ورفع التأكيد مباشرة عبر الرابط التالي:\n${c.link}`,
          `نرجو إفادتنا برقم التأكيد${c.dueDate ? ` في موعد أقصاه ${c.dueDate}` : " في أقرب وقت"}.`,
          arSign(c),
        ),
      };
    case "supplier_amendment":
      return {
        subject: `تعديل حجز — ${c.ref ?? ""}${c.confirmation ? ` (تأكيد ${c.confirmation})` : ""}`.trim(),
        body: lines(
          hi,
          open,
          `نرجو التكرم بتعديل ${arBooking(c)}${c.confirmation ? `، رقم التأكيد لديكم: ${c.confirmation}` : ""}، وفق البيانات المحدَّثة.`,
          att("مرفق ملف الطلب بعد التعديل."),
          c.link && `ويمكنكم رفع التأكيد عبر الرابط:\n${c.link}`,
          "نرجو إفادتنا بتأكيد التعديل في أقرب وقت.",
          arSign(c),
        ),
      };
    case "supplier_cancellation":
      return {
        subject: `إلغاء حجز — ${c.ref ?? ""}${c.confirmation ? ` (تأكيد ${c.confirmation})` : ""}`.trim(),
        body: lines(
          hi,
          open,
          `نرجو التكرم بإلغاء ${arBooking(c)}${c.confirmation ? `، رقم التأكيد لديكم: ${c.confirmation}` : ""}.`,
          "ونرجو إفادتنا بتأكيد الإلغاء وبرسوم الإلغاء إن وُجدت.",
          arSign(c),
        ),
      };
    case "supplier_payment":
      return {
        subject: `إشعار تحويل${c.docNo ? ` — ${c.docNo}` : ""}`,
        body: lines(
          hi,
          open,
          `نحيطكم علمًا بأنه تم تحويل ${c.amount ? `مبلغ ${c.amount}` : "المبلغ"} إلى حسابكم${c.ref ? ` عن الحجز رقم ${c.ref}` : ""}${c.docNo ? ` بموجب الإشعار رقم ${c.docNo}` : ""}.`,
          att("مرفق إيصال التحويل."),
          "نرجو التكرم بتأكيد الاستلام.",
          arSign(c),
        ),
      };
    case "supplier_statement":
      return {
        subject: `كشف حساب مورد${c.period ? ` — ${c.period}` : ""} — ${c.company}`,
        body: lines(
          hi,
          open,
          `مرفق كشف حسابكم لدى ${c.company}${c.period ? ` عن الفترة ${c.period}` : ""}، ويتضمن الحجوزات والمبالغ المحوَّلة والرصيد.`,
          "نرجو التكرم بمراجعته ومطابقته وإفادتنا بأي فروق خلال خمسة عشر يومًا من تاريخه.",
          arSign(c),
        ),
      };
  }
}

function en(c: EmailContext): { subject: string; body: string } {
  const hi = EN_GREETING(c);
  const ref = c.ref ? ` ${c.ref}` : "";
  const att = (s: string) => (c.attached === false ? "" : s);
  const ask = "Should you have any questions, please reply to this email.";
  switch (c.kind) {
    case "invoice":
      return {
        subject: `Statement of account — booking${ref} — ${c.company}`,
        body: lines(
          hi,
          `Thank you for choosing ${c.company}. We are pleased to confirm that ${enBooking(c)} has been registered.`,
          att("Please find attached the statement of account showing the services, the total amount, payments received and the balance."),
          c.dueDate && `Kindly settle the remaining balance no later than ${c.dueDate}.`,
          "We will send you the service voucher as soon as the booking is finally confirmed.",
          ask,
          enSign(c),
        ),
      };
    case "invoice_update":
      return {
        subject: `Updated statement of account — booking${ref}`,
        body: lines(
          hi,
          `Please note that ${enBooking(c)} has been updated.`,
          att("Attached is the updated statement of account with the amended services, total, payments and balance."),
          c.dueDate && `Kindly settle the remaining balance no later than ${c.dueDate}.`,
          ask,
          enSign(c),
        ),
      };
    case "payment":
      return {
        subject: `Payment received — booking${ref}`,
        body: lines(
          hi,
          `We confirm receipt of your payment for ${enBooking(c)}${c.docNo ? ` (receipt ${c.docNo})` : ""}${c.amount ? `, amount ${c.amount}` : ""}.`,
          att("Attached is the updated statement of account."),
          "Thank you for your cooperation.",
          enSign(c),
        ),
      };
    case "voucher":
      return {
        subject: `Booking confirmation and voucher${c.docNo ? ` ${c.docNo}` : ""} — booking${ref}`,
        body: lines(
          hi,
          `We are pleased to confirm ${enBooking(c)}.`,
          att(`Attached is your service voucher${c.docNo ? ` no. ${c.docNo}` : ""}; please present it on arrival.`),
          c.link && `The voucher can be verified here:\n${c.link}`,
          "We wish you a pleasant stay.",
          ask,
          enSign(c),
        ),
      };
    case "cancellation":
      return {
        subject: `Cancellation notice — booking${ref}`,
        body: lines(
          hi,
          `Please note that ${enBooking(c)} has been cancelled.`,
          att("Attached is the final statement of account, including any cancellation charges and the amounts refunded or credited to your account."),
          ask,
          enSign(c),
        ),
      };
    case "refund":
      return {
        subject: `Refund notice${c.docNo ? ` — ${c.docNo}` : ""}`,
        body: lines(
          hi,
          `Please note that ${c.amount ? `an amount of ${c.amount}` : "the amount due to you"} has been refunded${c.docNo ? ` under reference ${c.docNo}` : ""}${c.ref ? ` for booking ${c.ref}` : ""}.`,
          "Kindly confirm receipt.",
          enSign(c),
        ),
      };
    case "receipt":
      return {
        subject: `Payment receipt${c.docNo ? ` ${c.docNo}` : ""} — booking${ref}`,
        body: lines(hi, `Please find attached receipt${c.docNo ? ` ${c.docNo}` : ""} for ${enBooking(c)}.`, enSign(c)),
      };
    case "quote":
      return {
        subject: `Quotation — ${c.company}`,
        body: lines(
          hi,
          `Further to your request, please find attached our quotation for ${c.service || "the requested services"}.`,
          "Rates are subject to availability at the time of confirmation.",
          ask,
          enSign(c),
        ),
      };
    case "cash_receipt":
      return {
        subject: `Cash receipt${c.docNo ? ` ${c.docNo}` : ""}`,
        body: lines(hi, `Please find attached cash receipt${c.docNo ? ` ${c.docNo}` : ""}${c.ref ? ` for booking ${c.ref}` : ""}.`, enSign(c)),
      };
    case "collection":
      return {
        subject: `Payment request — ${c.company}`,
        body: lines(
          hi,
          `This is a kind reminder that there is an outstanding balance on your account${c.amount ? ` of ${c.amount}` : ""}.`,
          att("The attached payment request lists the bookings, amounts and due dates, together with our bank details."),
          c.dueDate && `Kindly arrange payment by ${c.dueDate}.`,
          "If payment has already been made, please disregard this message and send us the transfer copy.",
          enSign(c),
        ),
      };
    case "statement":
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
    case "supplier_request":
      return {
        subject: `Booking request — ${c.ref ?? ""}${c.service ? ` — ${c.service}` : ""}`.trim(),
        body: lines(
          hi,
          `Kindly confirm ${enBooking(c)}.`,
          att("The attached file contains the booking details, the guest names and the documents."),
          c.link && `You may review the request and upload the confirmation here:\n${c.link}`,
          `Please send us the confirmation number${c.dueDate ? ` by ${c.dueDate}` : " at your earliest convenience"}.`,
          enSign(c),
        ),
      };
    case "supplier_amendment":
      return {
        subject: `Booking amendment — ${c.ref ?? ""}${c.confirmation ? ` (conf. ${c.confirmation})` : ""}`.trim(),
        body: lines(
          hi,
          `Kindly amend ${enBooking(c)}${c.confirmation ? `, your confirmation no. ${c.confirmation}` : ""}, as per the updated details.`,
          att("The amended request is attached."),
          c.link && `Upload the confirmation here:\n${c.link}`,
          "Please confirm the amendment at your earliest convenience.",
          enSign(c),
        ),
      };
    case "supplier_cancellation":
      return {
        subject: `Booking cancellation — ${c.ref ?? ""}${c.confirmation ? ` (conf. ${c.confirmation})` : ""}`.trim(),
        body: lines(
          hi,
          `Kindly cancel ${enBooking(c)}${c.confirmation ? `, your confirmation no. ${c.confirmation}` : ""}.`,
          "Please confirm the cancellation and advise any cancellation charges.",
          enSign(c),
        ),
      };
    case "supplier_payment":
      return {
        subject: `Payment advice${c.docNo ? ` — ${c.docNo}` : ""}`,
        body: lines(
          hi,
          `Please note that ${c.amount ? `an amount of ${c.amount}` : "a payment"} has been transferred to your account${c.ref ? ` for booking ${c.ref}` : ""}${c.docNo ? ` (reference ${c.docNo})` : ""}.`,
          "Kindly confirm receipt.",
          enSign(c),
        ),
      };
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

/** A safe ASCII-ish file name keeps Arabic (mail clients show it) but drops path characters. */
export function attachmentName(name: string) {
  const n = name.replace(/[\\/:*?"<>|\r\n]+/g, "-").trim();
  return /\.pdf$/i.test(n) ? n : `${n || "document"}.pdf`;
}
