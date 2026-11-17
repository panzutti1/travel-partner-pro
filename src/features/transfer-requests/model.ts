// Labels for transfer requests («طلبات التحويل»).
import type { Category, Purpose, RequestScope } from "./api";

export const PURPOSES: Record<Purpose, { label: string; hint: string }> = {
  customer_withdrawal: {
    label: "سحب من رصيد عميل",
    hint: "العميل عايز يسحب فلوس من رصيده. يُخصم من رصيده لما الحسابات تحوّل.",
  },
  supplier_deposit: {
    label: "جدية حجز لفندق/مورد",
    hint: "تحويل جدية للفندق أو المورد على حجز من حجوزاتنا.",
  },
  supplier_insurance: {
    label: "تأمين لمورد",
    hint: "مبلغ تأمين عند المورد على حجوزاتنا معاه — بيتطلب من صفحة المورد، وبيتخصم بعدين من اللي علينا أو يرجعلنا.",
  },
  supplier_balance: {
    label: "رصيد عند مورد",
    hint: "فلوس نحوّلها للمورد رصيد لينا عنده، ونخصم منها اللي علينا على حجوزاتنا معاه.",
  },
  other: {
    label: "سبب آخر",
    hint: "مأمورية، شراء مستلزمات أو أي مصروف آخر.",
  },
};
export const PURPOSE_ORDER: Purpose[] = [
  "customer_withdrawal",
  "supplier_deposit",
  "supplier_balance",
  "other",
];

export const CATEGORIES: Record<Category, string> = {
  mission: "مأمورية",
  purchase: "شراء مستلزمات/موارد",
  other: "أخرى",
};

export const DEPARTMENTS = [
  "المبيعات",
  "الحجوزات والعمليات",
  "الحسابات",
  "التعاقدات والمشتريات",
  "الإدارة",
  "أخرى",
] as const;

export const STATUS: Record<
  string,
  { label: string; tone: "warn" | "info" | "good" | "bad" | "muted" }
> = {
  pending: { label: "بانتظار موافقة المدير العام", tone: "warn" },
  approved: { label: "موافق — بانتظار التحويل", tone: "info" },
  executed: { label: "تم التحويل", tone: "good" },
  rejected: { label: "مرفوض", tone: "bad" },
  cancelled: { label: "ملغى", tone: "muted" },
};

export const SCOPES: Record<RequestScope, string> = {
  mine: "طلباتي",
  approval: "موافقة المدير العام",
  urgent: "طلب تحويل عاجل",
  refunds: "مستحق على الموردين",
  all: "كل الطلبات",
};

export const purposeLabel = (p: string) => (p in PURPOSES ? PURPOSES[p as Purpose].label : p);
export const categoryLabel = (c: string) => (c in CATEGORIES ? CATEGORIES[c as Category] : "");
