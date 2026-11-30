// The customer's statement and «الشيكات» (owner 2026-11-30, phase 1 completed): cheques not cleared yet are shown
// APART, as a memo — they are not in the balance (the debt goes down only when a cheque clears, and then it is an
// ordinary receipt in the ledger). On screen a box under the figures; on the PDF one more page («04 / CHEQUES»).
import { useQuery } from "@tanstack/react-query";
import { ScrollText } from "lucide-react";
import type { StatementTail } from "@/features/statements/StatementPaper";
import { dateAr, formatMoney } from "@/features/operations/model";
import { chequesQuery, type Cheque } from "./api";
import { supplierChequesQuery, type SupplierCheque } from "./supplier-api";
import {
  SCQ_STATUS_LABEL,
  STATUS_LABEL,
  statementCheques,
  supplierStatementCheques,
} from "./model";

export function useStatementCheques(party: string, currency: string, enabled = true) {
  const q = useQuery({ ...chequesQuery("", party), enabled: enabled && !!party });
  return statementCheques(q.data ?? [], currency);
}

const total = (cs: readonly Cheque[], bounced: boolean) =>
  cs
    .filter((c) => (c.status === "bounced" || c.status === "legal") === bounced)
    .reduce((s, c) => s + c.amount, 0);

export function StatementChequesBox({ party, currency }: { party: string; currency: string }) {
  const cs = useStatementCheques(party, currency);
  if (cs.length === 0) return null;
  const live = total(cs, false);
  const bounced = total(cs, true);
  return (
    <div className="mx-5 mb-4 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 text-sm">
      <p className="flex items-center gap-1.5 font-semibold">
        <ScrollText className="size-4 text-sky-600" /> شيكات تحت التحصيل — مش محسوبة في الرصيد
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {live > 0 && <>هتغطي {formatMoney(live, currency)} لما تتصرف</>}
        {live > 0 && bounced > 0 && " · "}
        {bounced > 0 && <span className="text-bad">مرتدة {formatMoney(bounced, currency)}</span>}
      </p>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        {cs.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-background/70 px-2 py-1"
          >
            <b className="num">{c.cheque_no}</b>
            <span className="text-muted-foreground">{c.bank}</span>
            <span className="text-xs text-muted-foreground">{dateAr(c.due_date)}</span>
            <span
              className={
                c.status === "bounced" || c.status === "legal"
                  ? "text-xs text-bad"
                  : "text-xs text-muted-foreground"
              }
            >
              {STATUS_LABEL[c.status]}
            </span>
            <b className="num ms-auto">{formatMoney(c.amount, currency)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

const num = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const STATUS_FORMAL: Partial<Record<Cheque["status"], string>> = {
  in_hand: "تحت التحصيل",
  deposited: "مودع بالبنك",
  endorsed: "تحت التحصيل",
  bounced: "مرتد",
  legal: "مرتد — إجراء قانوني",
};
const MAX_ROWS = 16;

/** The PDF's last page: the cheques, in formal Arabic, outside the balance. */
export function chequesTail(cs: readonly Cheque[], name: string, currency: string): StatementTail {
  const live = total(cs, false);
  const bounced = total(cs, true);
  const shown = cs.slice(0, MAX_ROWS);
  return {
    kicker: "04 / Cheques",
    title: "الشيكات تحت التحصيل",
    sub: `${name} · Post-dated cheques`,
    section: "Cheques",
    body: ({ fig }) => (
      <>
        <div className="payHighlights">
          {fig("شيكات تحت التحصيل", "Cheques to be collected", live)}
          {fig("شيكات مرتدة", "Returned cheques", bounced)}
          {fig(`إجمالي الشيكات (${cs.length})`, "All cheques", live + bounced, true)}
        </div>
        <table className="ledgerTable">
          <colgroup>
            <col style={{ width: 40 }} />
            <col style={{ width: 110 }} />
            <col />
            <col style={{ width: 120 }} />
            <col style={{ width: 130 }} />
            <col style={{ width: 150 }} />
          </colgroup>
          <thead>
            <tr>
              <th>م</th>
              <th>رقم الشيك</th>
              <th>البنك</th>
              <th>تاريخ الاستحقاق</th>
              <th>الحالة</th>
              <th className="num">المبلغ ({currency})</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c, i) => (
              <tr key={c.id}>
                <td>{i + 1}</td>
                <td className="ref" dir="ltr">
                  {c.cheque_no}
                </td>
                <td>{c.bank}</td>
                <td dir="ltr">{c.due_date}</td>
                <td className={c.status === "bounced" || c.status === "legal" ? "due" : ""}>
                  {STATUS_FORMAL[c.status] ?? ""}
                </td>
                <td className="num" dir="ltr">
                  {num(c.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">
          {cs.length > MAX_ROWS ? `يوجد ${cs.length - MAX_ROWS} شيكات أخرى. ` : ""}
          الشيكات الواردة بهذه الصفحة غير محتسبة ضمن الرصيد، ولا تُعتبر سدادًا إلا بعد صرف قيمتها
          فعليًا، وعندها تظهر ضمن المدفوعات.
        </p>
      </>
    ),
  };
}

// ------------------------------------------------------------------ the supplier's side (owner 2026-12-01)
// Our cheques to him not cleared yet: on screen a box (requests waiting for the GM too), on the PDF one more page
// with what he actually has (handed over / bounced). Like the customer's: outside the balance — what we owe him
// goes down only when a cheque clears (then it is an ordinary payment in the ledger).
export function useSupplierStatementCheques(
  party: string,
  currency: string,
  enabled = true,
  paper = false,
) {
  const q = useQuery({
    ...supplierChequesQuery("", party),
    enabled: enabled && !!party,
    retry: false,
  });
  return supplierStatementCheques(q.data ?? [], currency, paper);
}

const supTotal = (cs: readonly SupplierCheque[], st: SupplierCheque["status"][]) =>
  cs.filter((c) => st.includes(c.status)).reduce((s, c) => s + c.amount, 0);

export function SupplierStatementChequesBox({
  party,
  currency,
}: {
  party: string;
  currency: string;
}) {
  const cs = useSupplierStatementCheques(party, currency);
  if (cs.length === 0) return null;
  const issued = supTotal(cs, ["issued"]);
  const pending = supTotal(cs, ["pending"]);
  const bounced = supTotal(cs, ["bounced"]);
  return (
    <div className="mx-5 mb-4 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 text-sm">
      <p className="flex items-center gap-1.5 font-semibold">
        <ScrollText className="size-4 text-sky-600" /> شيكاتنا للمورد اللي لسه ما اتصرفتش — مش
        محسوبة في الرصيد
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {issued > 0 && <>معاه {formatMoney(issued, currency)} — اللي علينا بيقل لما تتصرف</>}
        {issued > 0 && (pending > 0 || bounced > 0) && " · "}
        {pending > 0 && <>مستني المدير {formatMoney(pending, currency)}</>}
        {pending > 0 && bounced > 0 && " · "}
        {bounced > 0 && <span className="text-bad">مرتدة {formatMoney(bounced, currency)}</span>}
      </p>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        {cs.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-background/70 px-2 py-1"
          >
            <b className="num">{c.cheque_no}</b>
            <span className="text-muted-foreground">
              {c.kind === "endorsed" ? `شيك عميل — ${c.bank}` : (c.account ?? c.bank)}
            </span>
            <span className="text-xs text-muted-foreground">{dateAr(c.due_date)}</span>
            <span
              className={
                c.status === "bounced" ? "text-xs text-bad" : "text-xs text-muted-foreground"
              }
            >
              {SCQ_STATUS_LABEL[c.status]}
            </span>
            <b className="num ms-auto">{formatMoney(c.amount, currency)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The supplier PDF's last page: our cheques he holds, in formal Arabic, outside the balance. */
export function supplierChequesTail(
  cs: readonly SupplierCheque[],
  name: string,
  currency: string,
): StatementTail {
  const live = supTotal(cs, ["issued"]);
  const bounced = supTotal(cs, ["bounced"]);
  const shown = cs.slice(0, MAX_ROWS);
  return {
    kicker: "04 / Cheques",
    title: "الشيكات المسلّمة تحت الصرف",
    sub: `${name} · Cheques issued`,
    section: "Cheques",
    body: ({ fig }) => (
      <>
        <div className="payHighlights">
          {fig("شيكات تحت الصرف", "Cheques to be cashed", live)}
          {fig("شيكات مرتدة", "Returned cheques", bounced)}
          {fig(`إجمالي الشيكات (${cs.length})`, "All cheques", live + bounced, true)}
        </div>
        <table className="ledgerTable">
          <colgroup>
            <col style={{ width: 40 }} />
            <col style={{ width: 110 }} />
            <col />
            <col style={{ width: 120 }} />
            <col style={{ width: 130 }} />
            <col style={{ width: 150 }} />
          </colgroup>
          <thead>
            <tr>
              <th>م</th>
              <th>رقم الشيك</th>
              <th>البنك</th>
              <th>تاريخ الاستحقاق</th>
              <th>الحالة</th>
              <th className="num">المبلغ ({currency})</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c, i) => (
              <tr key={c.id}>
                <td>{i + 1}</td>
                <td className="ref" dir="ltr">
                  {c.cheque_no}
                </td>
                <td>{c.kind === "endorsed" ? `${c.bank} (شيك مظهّر)` : (c.account ?? c.bank)}</td>
                <td dir="ltr">{c.due_date}</td>
                <td className={c.status === "bounced" ? "due" : ""}>
                  {c.status === "bounced" ? "مرتد" : "تحت الصرف"}
                </td>
                <td className="num" dir="ltr">
                  {num(c.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">
          {cs.length > MAX_ROWS ? `يوجد ${cs.length - MAX_ROWS} شيكات أخرى. ` : ""}
          الشيكات الواردة بهذه الصفحة غير محتسبة ضمن الرصيد، ولا تُعتبر سدادًا إلا بعد صرف قيمتها
          فعليًا، وعندها تظهر ضمن المدفوعات.
        </p>
      </>
    ),
  };
}
