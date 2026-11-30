// The buttons of one cheque, by its state and who is looking (the server checks every one again).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Ban,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Coins,
  FileText,
  Gavel,
  Image as ImageIcon,
  Landmark,
  RotateCcw,
  Send,
  Undo2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { ActionDialog } from "@/features/operations/components";
import { formatMoney } from "@/features/operations/model";
import { activeAccountsQuery } from "@/features/finance/api";
import { todayCairo } from "@/features/finance/model";
import { rcvKeys } from "@/features/receivables/api";
import { gmKeys } from "@/features/gm/api";
import {
  bounceCheque,
  cancelCheque,
  chargeBounceFee,
  chequeImageUrl,
  chqKeys,
  clearCheque,
  confirmCheques,
  decideBounce,
  decideEarly,
  depositCheque,
  requestEarly,
  returnCheque,
  type Cheque,
  type Decision,
} from "./api";
import { DECISION_LABEL } from "./model";
import { ChequeReceiptDialog } from "./ChequeReceipt";
import { EndorseDialog } from "./SupplierCheques";

type Kind =
  | "confirm"
  | "reject"
  | "cancel"
  | "deposit"
  | "early"
  | "early_ok"
  | "early_no"
  | "clear"
  | "bounce"
  | "return"
  | "decide"
  | "fee"
  | "receipt"
  | "endorse";

export function useChequeRights() {
  const { allows } = useAuth();
  return {
    manage: allows("transfers.verify"),
    gm: allows("transfer_requests.approve"),
    register: allows("hotel_bookings.manage") || allows("receipts.create"),
    debt: allows("finance.view") || allows("receipts.create"),
    endorse: allows("supplier_payments.create"),
  };
}

export function ChequeActions({
  c,
  onReplace,
  size = "sm",
}: {
  c: Cheque;
  onReplace?: ((c: Cheque) => void) | undefined;
  size?: "sm" | "default";
}) {
  const r = useChequeRights();
  const qc = useQueryClient();
  const [open, setOpen] = useState<Kind | null>(null);
  const today = todayCairo();
  const refresh = () =>
    Promise.all(
      [chqKeys.all, rcvKeys.all, gmKeys.inbox, ["customers"], ["hb"], ["fin"]].map((k) =>
        qc.invalidateQueries({ queryKey: k as readonly unknown[] }),
      ),
    );
  const run = (f: () => Promise<unknown>, ok: string) => async () => {
    await f();
    toast.success(ok);
    await refresh();
  };
  const b = (
    kind: Kind,
    label: string,
    Icon: typeof Ban,
    variant: "default" | "outline" | "ghost" = "outline",
  ) => (
    <Button key={kind} size={size} variant={variant} onClick={() => setOpen(kind)}>
      <Icon className="size-4" /> {label}
    </Button>
  );
  const early =
    c.status === "in_hand" && !c.crossed && c.due_date > today && c.early_status !== "pending";
  const btns = [];
  if (c.image) btns.push(<ImageButton key="img" path={c.image} size={size} />);
  if (c.status === "registered") {
    if (r.manage)
      btns.push(
        b("confirm", "استلمتها", BadgeCheck, "default"),
        b("reject", "ما استلمتهاش", XCircle),
      );
    else if (c.mine) btns.push(b("cancel", "إلغاء", Ban, "ghost"));
  }
  if (c.status === "in_hand") {
    if (r.manage && (c.due_date <= today || c.early_status === "approved"))
      btns.push(b("deposit", "اتودع البنك", Landmark, "default"));
    if (r.gm && c.early_status === "pending")
      btns.push(
        b("early_ok", "وافق على الإيداع بدري", CheckCircle2, "default"),
        b("early_no", "ارفض", XCircle),
      );
    if ((r.manage || (r.register && c.mine)) && early && c.early_status !== "approved")
      btns.push(b("early", "اطلب إيداع بدري", Clock));
    if (r.endorse) btns.push(b("endorse", "ظهّره لمورد", Send));
    if (r.manage) btns.push(b("return", "رجّعه للعميل", Undo2, "ghost"));
  }
  if (c.status === "deposited" && r.manage)
    btns.push(b("clear", "اتصرف", CheckCircle2, "default"), b("bounce", "ارتد", RotateCcw));
  if ((c.status === "bounced" || c.status === "legal") && r.gm)
    btns.push(b("decide", "قرارك", Gavel, "default"));
  if (r.gm && c.bounce_count > 0 && c.fee_due && c.status !== "cleared")
    btns.push(b("fee", "مصاريف الارتداد", Coins, "ghost"));
  if (c.batch_at && c.status !== "registered" && c.status !== "cancelled")
    btns.push(b("receipt", "إيصال الاستلام", FileText, "ghost"));
  if (c.decision === "replace" && !c.replaced_by && r.register && onReplace)
    btns.push(
      <Button key="rep" size={size} onClick={() => onReplace(c)}>
        سجّل الشيك البديل
      </Button>,
    );

  const money = formatMoney(c.amount, c.currency);
  return (
    <>
      <div className="flex flex-wrap gap-1.5">{btns}</div>
      {open === "confirm" && (
        <ActionDialog
          title="الحسابات استلمت الشيكات"
          description={`كل شيكات الدفعة دي من ${c.party} بتدخل الحافظة، وبتتعمل منها الأقساط.`}
          submitLabel="استلمتها"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={async (n) => {
            const x = await confirmCheques(c.batch_id, true, n);
            toast.success(
              x.plan_status === "made"
                ? `استلمتها — الأقساط اتعملت (${x.plan_note})`
                : `استلمتها — ${x.plan_note}`,
            );
            await refresh();
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "reject" && (
        <ActionDialog
          title="الحسابات ما استلمتش الشيكات"
          description="كل شيكات الدفعة دي بتتلغي، والموظف اللي سجلها بيوصله السبب."
          submitLabel="ما استلمتهاش"
          destructive
          needReason
          onSubmit={(n) => run(() => confirmCheques(c.batch_id, false, n), "اتلغت")()}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "cancel" && (
        <ActionDialog
          title={`إلغاء الشيك ${c.ref}`}
          submitLabel="إلغاء الشيك"
          destructive
          needReason={false}
          reasonLabel="السبب (اختياري)"
          onSubmit={(n) => run(() => cancelCheque(c.id, n), "الشيك اتلغى")()}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "deposit" && <DepositDialog c={c} onDone={refresh} onClose={() => setOpen(null)} />}
      {open === "early" && (
        <ActionDialog
          title={`إيداع ${c.ref} قبل ميعاده (${c.due_date})`}
          description="المدير العام هيوافق أو يرفض. الشيك المسطّر ما ينفعش يتودع قبل تاريخه."
          submitLabel="ابعت للمدير"
          needReason
          reasonLabel="ليه؟"
          onSubmit={(n) => run(() => requestEarly(c.id, n), "اتبعت للمدير العام")()}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "early_ok" && (
        <ActionDialog
          title={`موافقة على إيداع ${c.ref} بدري`}
          description={`${c.party} — ${money} — تاريخه ${c.due_date}. السبب: ${c.early_reason ?? ""}`}
          submitLabel="موافق"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={(n) => run(() => decideEarly(c.id, true, n), "وافقت")()}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "early_no" && (
        <ActionDialog
          title={`رفض إيداع ${c.ref} بدري`}
          submitLabel="ارفض"
          destructive
          needReason
          onSubmit={(n) => run(() => decideEarly(c.id, false, n), "رفضت")()}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "clear" && (
        <DateDialog c={c} kind="clear" onDone={refresh} onClose={() => setOpen(null)} />
      )}
      {open === "bounce" && (
        <DateDialog c={c} kind="bounce" onDone={refresh} onClose={() => setOpen(null)} />
      )}
      {open === "return" && (
        <ActionDialog
          title={`رجوع ${c.ref} للعميل`}
          description="الشيك بيخرج من الحافظة ومش بيغطي المديونية تاني."
          submitLabel="رجّعه"
          destructive
          needReason
          onSubmit={(n) => run(() => returnCheque(c.id, n), "الشيك اترجع")()}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "decide" && <DecideDialog c={c} onDone={refresh} onClose={() => setOpen(null)} />}
      {open === "fee" && <FeeDialog c={c} onDone={refresh} onClose={() => setOpen(null)} />}
      {open === "receipt" && <ChequeReceiptDialog c={c} onClose={() => setOpen(null)} />}
      {open === "endorse" && <EndorseDialog c={c} onClose={() => setOpen(null)} />}
    </>
  );
}

function ImageButton({ path, size }: { path: string; size: "sm" | "default" }) {
  return (
    <Button
      size={size}
      variant="ghost"
      onClick={() =>
        void chequeImageUrl(path)
          .then((u) => window.open(u, "_blank", "noopener"))
          .catch((e: Error) => toast.error(e.message))
      }
    >
      <ImageIcon className="size-4" /> الصورة
    </Button>
  );
}

function DepositDialog({
  c,
  onDone,
  onClose,
}: {
  c: Cheque;
  onDone: () => Promise<unknown>;
  onClose: () => void;
}) {
  const accounts = useQuery(activeAccountsQuery);
  const banks = (accounts.data ?? []).filter(
    (a) => a.kind === "bank" && String(a.currency) === c.currency && !a.code.startsWith("NET-"),
  );
  const [acc, setAcc] = useState("");
  const [date, setDate] = useState(todayCairo());
  const pick = acc || banks[0]?.id || "";
  return (
    <ActionDialog
      title={`إيداع ${c.ref} في البنك`}
      description={`${c.party} — ${formatMoney(c.amount, c.currency)} — شيك ${c.cheque_no} (${c.bank})`}
      submitLabel="اتودع"
      submitDisabled={!pick}
      extra={
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span>حساب البنك</span>
            <select
              className="h-9 w-full rounded-md border bg-background px-2"
              value={pick}
              onChange={(e) => setAcc(e.target.value)}
            >
              {banks.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {banks.length === 0 && (
              <span className="text-xs text-bad">مفيش حساب بنك بعملة {c.currency}</span>
            )}
          </label>
          <label className="space-y-1 text-sm">
            <span>تاريخ الإيداع</span>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
      }
      onSubmit={async () => {
        await depositCheque(c.id, pick, date || null);
        toast.success("الشيك اتودع — لما البنك يصرفه اضغط «اتصرف»");
        await onDone();
      }}
      onClose={onClose}
    />
  );
}

function DateDialog({
  c,
  kind,
  onDone,
  onClose,
}: {
  c: Cheque;
  kind: "clear" | "bounce";
  onDone: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [date, setDate] = useState(todayCairo());
  const clear = kind === "clear";
  return (
    <ActionDialog
      title={clear ? `${c.ref} اتصرف` : `${c.ref} ارتد`}
      description={
        clear
          ? `${formatMoney(c.amount, c.currency)} بتدخل ${c.account ?? "البنك"} كسند قبض «سداد مديونية» على ${c.party}، ومديونيته بتقل.`
          : "المديونية بتفضل على العميل زي ما هي، والمدير العام بيقرر: إيداع تاني، شيك بديل، كاش، أو إجراء قانوني."
      }
      submitLabel={clear ? "اتصرف" : "ارتد"}
      destructive={!clear}
      {...(clear ? {} : { needReason: true, reasonLabel: "سبب الارتداد (زي: الرصيد لا يسمح)" })}
      extra={
        <label className="block space-y-1 text-sm">
          <span>{clear ? "تاريخ الصرف" : "تاريخ الارتداد"}</span>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      }
      onSubmit={async (reason) => {
        if (clear) {
          const x = await clearCheque(c.id, date || null);
          toast.success(`اتصرف — سند ${x.document}`);
        } else {
          await bounceCheque(c.id, reason, date || null);
          toast.success("اتسجل الارتداد — وصل للمدير العام");
        }
        await onDone();
      }}
      onClose={onClose}
    />
  );
}

function DecideDialog({
  c,
  onDone,
  onClose,
}: {
  c: Cheque;
  onDone: () => Promise<unknown>;
  onClose: () => void;
}) {
  const opts = (Object.keys(DECISION_LABEL) as Decision[]).filter(
    (d) => !(c.status === "legal" && d === "legal"),
  );
  const [d, setD] = useState<Decision>(opts[0]!);
  const [fee, setFee] = useState("");
  const feeN = Number(fee) || 0;
  return (
    <ActionDialog
      title={`قرارك في الشيك المرتد ${c.ref}`}
      description={`${c.party} — ${formatMoney(c.amount, c.currency)} — ارتد ${c.bounce_count} مرة${c.bounce_reason ? `: ${c.bounce_reason}` : ""}. المديونية لسه عليه.`}
      submitLabel="احفظ القرار"
      needReason={false}
      reasonLabel="ملاحظة (اختياري)"
      extra={
        <div className="grid gap-2 sm:grid-cols-2">
          {opts.map((x) => (
            <label
              key={x}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm ${d === x ? "border-primary bg-primary/5" : ""}`}
            >
              <input type="radio" name="dec" checked={d === x} onChange={() => setD(x)} />
              {DECISION_LABEL[x]}
            </label>
          ))}
          {c.fee_due && (
            <label className="space-y-1 text-sm sm:col-span-2">
              <span>مصاريف الارتداد على العميل ({c.currency}) — اختياري</span>
              <Input
                inputMode="decimal"
                value={fee}
                onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, ""))}
                placeholder="0"
              />
              <span className="block text-xs text-muted-foreground">
                بتتسجل «إضافة على حساب العميل» وبتزود مديونيته.
              </span>
            </label>
          )}
        </div>
      }
      submitDisabled={feeN > c.amount}
      onSubmit={async (n) => {
        await decideBounce(c.id, d, n);
        let fee = "";
        if (feeN > 0) {
          try {
            await chargeBounceFee(c.id, feeN, n);
            fee = ` — واتحمّل ${formatMoney(feeN, c.currency)} مصاريف`;
          } catch (e) {
            // the decision is saved already: the charge can be retried alone
            toast.error(
              `القرار اتحفظ، بس المصاريف ما اتحمّلتش (${(e as Error).message}) — حمّلها من «مصاريف الارتداد»`,
            );
          }
        }
        toast.success(`القرار: ${DECISION_LABEL[d]}${fee}`);
        await onDone();
      }}
      onClose={onClose}
    />
  );
}

function FeeDialog({
  c,
  onDone,
  onClose,
}: {
  c: Cheque;
  onDone: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [fee, setFee] = useState("");
  const n = Number(fee) || 0;
  return (
    <ActionDialog
      title={`مصاريف ارتداد ${c.ref} على العميل`}
      description={`${c.party} — الشيك ${formatMoney(c.amount, c.currency)}. المبلغ بيتسجل «إضافة على حساب العميل» وبيزود مديونيته (مرة واحدة لكل ارتداد).`}
      submitLabel="حمّلها على العميل"
      needReason={false}
      reasonLabel="ملاحظة (اختياري)"
      submitDisabled={n <= 0 || n > c.amount}
      extra={
        <label className="block space-y-1 text-sm">
          <span>المبلغ ({c.currency})</span>
          <Input
            inputMode="decimal"
            value={fee}
            onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, ""))}
          />
        </label>
      }
      onSubmit={async (note) => {
        const x = await chargeBounceFee(c.id, n, note);
        toast.success(x.again ? "المصاريف اتحمّلت قبل كده" : "المصاريف اتحمّلت على العميل");
        await onDone();
      }}
      onClose={onClose}
    />
  );
}
