// «سندات القبض والصرف» redesign (owner 2026-12-05, reference screenshot + prompt): pure helpers over the rows of
// the existing `fin_search_documents` read. Display only — nothing here changes how money is booked.
import { fold } from "@/features/new-booking/hotel-search";
import { DOC_KINDS, label } from "@/features/finance/model";

export type Voucher = {
  id: string;
  ref: string;
  kind: string;
  status: string;
  doc_date: string;
  party_id: string | null;
  party_name: string | null;
  supplier_name: string | null;
  account_name: string | null;
  to_account_name: string | null;
  method_name: string | null;
  currency: string;
  amount: number;
  allocated: number;
  transfer_ref: string | null;
  counterparty_name: string | null;
  notes: string | null;
  reversal_of_ref: string | null;
  reversed_by_ref: string | null;
  created_at: string;
};

/** Money in / out of the company for the cards (owner's rule 2026-12-05). A direct payment to the hotel, a transfer
 *  between our accounts, an opening balance and a reversal entry move nothing in or out, so they count in neither. */
export const FLOW: Record<string, "in" | "out"> = {
  receipt: "in",
  supplier_refund: "in",
  other_income: "in",
  supplier_payment: "out",
  customer_refund: "out",
  expense: "out",
};
export function flowOf(v: Pick<Voucher, "kind">): "in" | "out" | null {
  return FLOW[v.kind] ?? null;
}

/** counted in the cards: posted only — a reversed voucher and its reversal cancel out, drafts and cancelled
 *  requests never moved money */
export function counts(v: Pick<Voucher, "kind" | "status">) {
  return v.status === "posted" && v.kind !== "reversal";
}

export type VoucherKpis = {
  count: number;
  in: Record<string, number>;
  out: Record<string, number>;
  net: Record<string, number>;
  inCount: number;
  outCount: number;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
export function voucherKpis(list: readonly Voucher[]): VoucherKpis {
  const k: VoucherKpis = { count: list.length, in: {}, out: {}, net: {}, inCount: 0, outCount: 0 };
  for (const v of list) {
    if (!counts(v)) continue;
    const f = flowOf(v);
    if (!f) continue;
    const a = Number(v.amount) || 0;
    if (f === "in") {
      k.in[v.currency] = r2((k.in[v.currency] ?? 0) + a);
      k.inCount++;
    } else {
      k.out[v.currency] = r2((k.out[v.currency] ?? 0) + a);
      k.outCount++;
    }
  }
  for (const c of new Set([...Object.keys(k.in), ...Object.keys(k.out)]))
    k.net[c] = r2((k.in[c] ?? 0) - (k.out[c] ?? 0));
  return k;
}

export type VoucherFilters = {
  q: string;
  kind: string;
  status: string;
  account: string;
  flow: "" | "in" | "out" | "none";
  method: string;
};
export const NO_VOUCHER_FILTERS: VoucherFilters = { q: "", kind: "", status: "", account: "", flow: "", method: "" };
export function activeVoucherFilters(f: VoucherFilters) {
  return (Object.keys(f) as (keyof VoucherFilters)[]).filter((k) => f[k]).length;
}

export function accountText(v: Voucher) {
  const a = v.account_name ?? (v.kind === "direct_payment" ? "خارج الخزينة" : "");
  return v.to_account_name ? `${a} ← ${v.to_account_name}` : a;
}
export function partyText(v: Voucher) {
  return v.party_name || v.counterparty_name || "";
}
/** «البيان»: the notes, else what the voucher is about */
export function voucherWhy(v: Voucher) {
  if (v.notes?.trim()) return v.notes.trim();
  if (v.kind === "reversal" && v.reversal_of_ref) return `عكس ${v.reversal_of_ref}`;
  if (v.supplier_name) return `إلى ${v.supplier_name}`;
  return "";
}

export function filterVouchers(list: readonly Voucher[], f: VoucherFilters) {
  const q = fold(f.q);
  return list.filter((v) => {
    if (f.kind && v.kind !== f.kind) return false;
    if (f.status && v.status !== f.status) return false;
    if (f.account && v.account_name !== f.account && v.to_account_name !== f.account) return false;
    if (f.method && v.method_name !== f.method) return false;
    if (f.flow) {
      const fl = flowOf(v);
      if (f.flow === "none" ? fl !== null : fl !== f.flow) return false;
    }
    if (!q) return true;
    const hay = fold(
      [
        v.ref,
        v.transfer_ref,
        v.party_name,
        v.supplier_name,
        v.counterparty_name,
        v.account_name,
        v.to_account_name,
        v.notes,
        v.method_name,
        v.reversal_of_ref,
        v.reversed_by_ref,
        String(v.amount),
      ]
        .filter(Boolean)
        .join(" "),
    );
    return q.split(" ").every((w) => hay.includes(w));
  });
}

export type VoucherSort = { key: "date" | "ref" | "amount"; dir: "asc" | "desc" };
export function sortVouchers(list: readonly Voucher[], s: VoucherSort) {
  const k = s.dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    const d =
      s.key === "amount"
        ? Number(a.amount) - Number(b.amount)
        : s.key === "ref"
          ? a.ref.localeCompare(b.ref, "en", { numeric: true })
          : a.doc_date.localeCompare(b.doc_date) || a.created_at.localeCompare(b.created_at);
    return d * k;
  });
}

export function voucherState(v: Pick<Voucher, "status">): { label: string; tone: "ok" | "wait" | "bad" | "off" } {
  switch (v.status) {
    case "posted":
      return { label: "مُرحّل", tone: "ok" };
    case "reversed":
      return { label: "معكوس", tone: "bad" };
    case "draft":
      return { label: "طلب صرف", tone: "wait" };
    case "cancelled":
      return { label: "ملغى", tone: "off" };
    default:
      return { label: v.status, tone: "off" };
  }
}

export const kindText = (k: string) => label(DOC_KINDS, k);

export const VOUCHER_HEAD = [
  "#",
  "رقم السند",
  "التاريخ",
  "النوع",
  "الطرف",
  "الخزنة / الحساب",
  "البيان",
  "طريقة الدفع",
  "رقم التحويل",
  "الحالة",
  "العملة",
  "المبلغ",
] as const;
export function voucherReportRows(list: readonly Voucher[]): (string | number)[][] {
  return list.map((v, i) => [
    i + 1,
    v.ref,
    v.doc_date,
    kindText(v.kind),
    partyText(v),
    accountText(v),
    voucherWhy(v),
    v.method_name ?? "",
    v.transfer_ref ?? "",
    voucherState(v).label,
    v.currency,
    Number(v.amount) || 0,
  ]);
}
