// «تفاصيل الطلب» on the GM desk (owner 2026-12-11: «بيجيله المعلومات ناقصة … مين محول لمين، رقم التحويل … طلب
// إجازة من يوم إيه … مش عايز يعدل في الشكل»): every request shows ALL it carries, as more tiles of the same
// panel (same `Fact` look, nothing redesigned). Pure: each queue's own fields, from the data the desk already
// reads (+ the full transfer request row finance sees, when loaded). Empty values are dropped.
import type { ApprovalItem } from "./approvals";
import type {
  InboxAttendance,
  InboxBill,
  InboxCheck,
  InboxCredit,
  InboxLeave,
  InboxTransfer,
} from "./api";
import type { TransferRequest } from "@/features/transfer-requests/api";
import type { PriceApproval, LateInstallment } from "@/features/hotel-bookings/api";
import type { CheckinEx } from "@/features/hotel-bookings/CheckinException";
import type { Cancellation } from "@/features/cancellations/model";
import type { EarlyExitRequest, RoomNoShowRequest } from "@/features/manifest/api";
import { categoryLabel, purposeLabel } from "@/features/transfer-requests/model";
import { LEAVE_LABEL, type LeaveKind } from "@/features/hr/model";

export type DetailFact = { k: string; v: string; wide?: boolean };

const fmt = (v: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const money = (v: unknown, c: string | null | undefined) =>
  v == null || v === "" || !Number.isFinite(Number(v)) ? "" : `${c ?? ""} ${fmt(Number(v))}`.trim();
const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : "");
/** Cairo clock time of an ISO timestamp, e.g. «09:14» */
export const clock = (iso: string | null | undefined) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Cairo",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(iso))
    : "";
const WAY: Record<string, string> = {
  transfer: "تحويل",
  cash: "كاش",
  arrival: "عند الوصول",
  hotel: "عند المورد",
};

function clean(rows: (DetailFact | false | null | undefined)[]): DetailFact[] {
  return rows.filter((r): r is DetailFact => !!r && r.v.trim() !== "" && r.v.trim() !== "—");
}

export function detailFacts(it: ApprovalItem, full?: TransferRequest | null): DetailFact[] {
  switch (it.cat) {
    case "transfers": {
      const t = it.raw as InboxTransfer;
      const f = full ?? null;
      const payee = f?.payee_name || t.payee || f?.party_name || t.party || "";
      const cat = categoryLabel(f?.category ?? t.category);
      const from =
        f?.approved_account_name ||
        f?.source_account_name ||
        (f?.source_kind === "bank" ? "البنك — الحسابات تحدد الحساب" : "") ||
        t.source;
      const avail = f && f.available != null && !f.refund_due ? Number(f.available) : null;
      return clean([
        { k: "الغرض", v: `${purposeLabel(f?.purpose ?? t.purpose)}${cat ? ` — ${cat}` : ""}` },
        { k: "هيتحول لمين (المستفيد)", v: payee },
        { k: "بنك المستفيد", v: f?.payee_bank || t.bank || "" },
        { k: "رقم حساب المستفيد", v: f?.payee_account || "" },
        { k: "هيتحول منين", v: from },
        {
          k: "الطرف",
          v: (f?.party_name || t.party || "") !== payee ? f?.party_name || t.party || "" : "",
        },
        {
          k: "الحجز",
          v: [f?.booking_ref || t.booking, f?.booking_title].filter(Boolean).join(" — "),
          wide: true,
        },
        avail != null && {
          k:
            (f?.purpose ?? t.purpose) === "customer_withdrawal"
              ? "رصيد العميل المتاح الآن"
              : "المتبقي للمورد على الحجز",
          v: money(avail, t.currency),
        },
        { k: "جهة الطلب", v: f?.department || "" },
      ]);
    }
    case "checks":
    case "cashbox": {
      const g = it.raw as InboxCheck[];
      const c = g[0]!;
      const cash = c.kind === "cashbox";
      const bookings = g
        .filter((x) => x.booking)
        .map((x) => (g.length > 1 ? `${x.booking} (${fmt(Number(x.amount))})` : x.booking!))
        .join(" + ");
      return clean([
        { k: cash ? "اتحصلت في خزنة" : "اتحول على حساب", v: c.account ?? "" },
        !cash && { k: "رقم التحويل", v: c.transfer_ref ?? "" },
        { k: "طريقة الدفع", v: c.method ?? "" },
        { k: cash ? "تاريخ التحصيل" : "تاريخ التحويل", v: day(c.doc_date) },
        { k: "من العميل", v: c.customer ?? "" },
        { k: "على الحجوزات", v: bookings, wide: true },
        { k: "رقم السند", v: g.map((x) => x.ref).join(" + ") },
        { k: "سجّلها", v: c.by ?? "" },
        {
          k: "مين يأكد",
          v: c.custodian ? `إنت أو مسؤول الحساب (${c.custodian})` : "إنت أو الحسابات",
        },
      ]);
    }
    case "bills": {
      const b = it.raw as InboxBill;
      return clean([
        { k: "المورد", v: b.supplier ?? "" },
        { k: "رقم فاتورة المورد", v: b.invoice_no },
        { k: "رقم المطالبة عندنا", v: b.bill },
        { k: "الحجز", v: b.booking ?? "" },
        { k: "المورد كاتب", v: money(b.billed, b.currency) },
        { k: "التكلفة المتسجلة عندنا", v: money(b.cost, b.currency) },
        { k: "الفرق", v: money(b.over, b.currency) },
        { k: "الحالة", v: b.status === "disputed" ? "معترض عليها" : "مستنية قرار" },
      ]);
    }
    case "prices": {
      const p = it.raw as PriceApproval;
      const v = p.kind === "amend" ? (p.proposed ?? p.snapshot) : p.snapshot;
      const c = v?.currency ?? null;
      const profit = v?.sell != null && v?.cost != null ? Number(v.sell) - Number(v.cost) : null;
      return clean([
        { k: "الخدمة", v: p.title ?? "", wide: true },
        { k: "ميعاد الخدمة", v: day(p.start) },
        { k: "السعر المطلوب", v: money(v?.sell, c) },
        { k: "الحد الأدنى", v: money(v?.min, c) },
        { k: "التكلفة", v: money(v?.cost, c) },
        profit != null && { k: "المكسب", v: money(profit, c) },
        p.kind === "amend" && {
          k: "السعر الحالي قبل التعديل",
          v: money(p.snapshot?.sell, p.snapshot?.currency),
        },
        { k: "المشكلة", v: p.issues ?? "", wide: true },
      ]);
    }
    case "credit": {
      const c = it.raw as InboxCredit;
      return clean([
        { k: "الخدمة", v: c.title ?? "", wide: true },
        { k: "ميعاد الخدمة", v: day(c.start) },
        { k: "قيمة الحجز", v: money(c.due, c.currency) },
        { k: "المدفوع", v: money(c.paid, c.currency) },
        { k: "الباقي عليه", v: money(Math.max(0, Number(c.due) - Number(c.paid)), c.currency) },
        { k: "ليه واقف", v: c.why ?? "", wide: true },
      ]);
    }
    case "checkin_ex": {
      const x = it.raw as CheckinEx;
      return clean([
        { k: "الخدمة", v: x.title ?? "", wide: true },
        { k: "ميعاد الدخول", v: day(x.start) },
        { k: "المطلوب", v: x.whole ? "تسكين الحجز كله" : "تسكين غرف معينة" },
        { k: "الغرف", v: (x.rooms ?? []).join("، "), wide: true },
        { k: "الناقص على العميل", v: money(x.short, x.currency) },
        { k: "ملاحظة الموظف", v: x.note ?? "", wide: true },
      ]);
    }
    case "late_pay": {
      const r = it.raw as LateInstallment;
      return clean([
        { k: "عدد الدفعات المتأخرة", v: String(r.late_count ?? "") },
        { k: "أول دفعة فاتت", v: day(r.first_date) },
        { k: "متأخرة بقالها", v: r.days ? `${r.days} يوم` : "" },
        { k: "كان هيدفع", v: WAY[r.way] ?? r.way ?? "" },
        { k: "المتأخر", v: money(r.late_amount, r.currency) },
        { k: "الباقي كله", v: money(r.left, r.currency) },
      ]);
    }
    case "cancels": {
      const c = it.raw as Cancellation;
      return clean([
        { k: "الخدمة", v: c.title, wide: true },
        { k: "المورد", v: c.supplier ?? "" },
        { k: "ميعاد الخدمة", v: day(c.start) },
        { k: "سعر الحجز", v: money(c.sell, c.currency) },
        { k: "العميل دفع", v: money(c.paid, c.currency) },
        { k: "التكلفة", v: money(c.cost, c.currency) },
        { k: "دفعنا للمورد", v: money(c.supplier_paid, c.currency) },
        { k: "غرامة العميل المقترحة", v: money(c.proposed_customer_fee, c.currency) },
        { k: "غرامة المورد المقترحة", v: money(c.proposed_supplier_fee, c.currency) },
        { k: "رصيد العميل عندنا", v: money(c.balance, c.currency) },
      ]);
    }
    case "rooms": {
      const r = it.raw as RoomNoShowRequest;
      return clean([
        { k: "الفندق", v: r.hotel ?? "" },
        { k: "الإقامة", v: `${day(r.check_in)} ← ${day(r.check_out)}` },
        { k: "الغرف اللي ما سكنتش", v: (r.rooms ?? []).map((x) => x.name).join("، "), wide: true },
        { k: "المدفوع", v: money(r.paid, r.currency) },
        { k: "غرامة الفندق", v: money(r.hotel_fee, r.currency) },
        { k: "غرامة العميل", v: money(r.customer_fee, r.currency) },
        { k: "يرجع للعميل", v: money(r.refund_amount, r.currency) },
        {
          k: "يرجع على",
          v: [r.refund?.holder, r.refund?.bank, r.refund?.number].filter(Boolean).join(" — "),
        },
      ]);
    }
    case "early_exits": {
      const e = it.raw as EarlyExitRequest;
      return clean([
        { k: "الفندق", v: e.hotel ?? "" },
        { k: "الغرفة", v: e.room ?? "" },
        { k: "الخروج كان", v: day(e.old_out) },
        { k: "هيخرج", v: day(e.new_out) },
        { k: "الليالي", v: `${e.nights_used} قضاها — ${e.nights_cut} اتشالت` },
        { k: "سعر الليالي اللي اتشالت", v: money(e.cut_sell, e.currency) },
        { k: "غرامة الفندق", v: money(e.hotel_fee, e.currency) },
        { k: "غرامة العميل", v: money(e.customer_fee, e.currency) },
        { k: "يرجع للعميل", v: money(e.refund_amount, e.currency) },
      ]);
    }
    case "leaves": {
      const l = it.raw as InboxLeave;
      return clean([
        { k: "الموظف", v: l.who },
        { k: "نوع الإجازة", v: LEAVE_LABEL[l.kind as LeaveKind] ?? l.kind },
        { k: "من يوم", v: day(l.from) },
        { k: "لحد يوم", v: day(l.to) },
        { k: "عدد الأيام", v: l.days ? `${l.days} يوم` : "" },
        { k: "المدير المباشر", v: l.manager ?? "" },
        { k: "اتقدم الطلب", v: l.at ? `${day(l.at)} ${clock(l.at)}` : "" },
      ]);
    }
    case "attendance": {
      const a = it.raw as InboxAttendance;
      const dist = (m: number | null) => (m == null ? "" : `بعيد عن الشركة ${Math.round(m)} متر`);
      return clean([
        { k: "الموظف", v: a.who },
        { k: "اليوم", v: day(a.day) },
        !!a.in_at && { k: "حضر الساعة", v: clock(a.in_at) },
        !!a.in_at && {
          k: "عذر الحضور",
          v: [a.in_reason, dist(a.in_distance)].filter(Boolean).join(" — "),
          wide: true,
        },
        !!a.out_at && { k: "انصرف الساعة", v: clock(a.out_at) },
        !!a.out_at && {
          k: "عذر الانصراف",
          v: [a.out_reason, dist(a.out_distance)].filter(Boolean).join(" — "),
          wide: true,
        },
        { k: "المدير المباشر", v: a.manager ?? "" },
      ]);
    }
    default:
      return [];
  }
}
