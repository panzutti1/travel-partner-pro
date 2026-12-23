// Money with one supplier, from his profile (owners 2026-11-16 / 17):
// - «اطلب تحويل» on a booking we owe him, «اطلب تحويل رصيد» or «اطلب تحويل تأمين» — paying him only
//   ever goes through a transfer request (the general manager approves, finance pays).
// - Our balance and our insurance with him are two pools (`pools.ts`): «اخصم من اللي علينا» (all, part
//   or nothing, on bookings, with a reason) or «رجّعه لحسابنا» — finance / GM (`supplier_payments.create`).
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  HandCoins,
  Loader2,
  Send,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { activeAccountsQuery, methodsQuery } from "@/features/finance/api";
import { newKey } from "@/features/finance/model";
import { createRequest, sourcesQuery } from "@/features/transfer-requests/api";
import { PURPOSES, STATUS } from "@/features/transfer-requests/model";
import { supplierKeys } from "./api";
import {
  POOL_WORD,
  afterMove,
  applyPool,
  fillOldest,
  movePool,
  poolBack,
  type Pool,
} from "./pools";
import type { SupplierProfile } from "./model";

const num = (s: string) => {
  const v = Number(s.replace(/,/g, "").trim());
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
};

function useRefresh(id: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: supplierKeys.one(id) });
    void qc.invalidateQueries({ queryKey: supplierKeys.list });
    void qc.invalidateQueries({ queryKey: ["suppliers", "pools"] });
    void qc.invalidateQueries({ queryKey: ["fd"] });
    void qc.invalidateQueries({ queryKey: ["tr"] });
  };
}

/** «اطلب تحويل رصيد / تأمين»: a transfer request the general manager approves. */
export function PoolRequestDialog({
  p,
  pool,
  onClose,
}: {
  p: SupplierProfile;
  pool: Pool;
  onClose: () => void;
}) {
  const refresh = useRefresh(p.party.id);
  const sources = useQuery(sourcesQuery);
  const [currency, setCurrency] = useState(p.party.default_currency ?? "EGP");
  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState("bank");
  const [note, setNote] = useState("");
  const [payee, setPayee] = useState("");
  const [error, setError] = useState("");
  const boxes = (sources.data ?? []).filter((s) => s.kind === "cashbox" && s.currency === currency);
  const saved = p.payout_accounts.find((a) => a.currency === currency);
  const send = useMutation({
    mutationFn: () => {
      const a = num(amount);
      if (!(a > 0)) throw new Error("اكتب المبلغ");
      if (from === "bank" && !saved && !payee.trim())
        throw new Error("مفيش حساب تحويل محفوظ للمورد ده — اكتب رقم الحساب");
      return createRequest({
        purpose: pool === "balance" ? "supplier_balance" : "supplier_insurance",
        amount: a,
        description: note.trim(),
        sourceKind: from === "bank" ? "bank" : "cashbox",
        sourceAccount: from === "bank" ? null : from,
        category: "",
        department: "",
        party: p.party.id,
        reservation: null,
        currency,
        payeeName: "",
        payeeBank: "",
        payeeAccount: payee.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(`اتبعت طلب ${POOL_WORD[pool].the} ${r.ref} للمدير العام`);
      refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر إرسال الطلب"),
  });
  const currencies = Array.from(
    new Set([p.party.default_currency ?? "EGP", ...p.payout_accounts.map((a) => a.currency)]),
  );
  return (
    <Dialog open onOpenChange={(o) => !o && !send.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>
          طلب تحويل {pool === "balance" ? "رصيد" : "تأمين"} — {p.party.name}
        </DialogTitle>
        <DialogDescription>
          بيروح للمدير العام يوافق، وبعدين الحسابات تحوّل.{" "}
          {pool === "balance"
            ? "الرصيد بيفضل لينا عند المورد ونخصم منه اللي علينا على حجوزاتنا معاه."
            : "التأمين بيفضل عند المورد لحد ما نختار نخصمه من اللي علينا أو يرجعلنا."}
        </DialogDescription>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="المبلغ"
            type="number"
            min={0}
            step="0.01"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <SelectField
            label="العملة"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="هيتحوّل منين"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="sm:col-span-2"
          >
            <option value="bank">من البنك (الحسابات تختار الحساب)</option>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                خزينة {b.name}
              </option>
            ))}
          </SelectField>
          {from === "bank" && (
            <div className="sm:col-span-2">
              {saved ? (
                <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
                  هيتحوّل على حسابه المحفوظ: {saved.bank ?? saved.label}{" "}
                  <span dir="ltr">{saved.account}</span>
                </p>
              ) : (
                <TextField
                  label="رقم حساب أو محفظة المورد"
                  dir="ltr"
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                />
              )}
            </div>
          )}
          <TextAreaField
            label="ملاحظة (اختياري)"
            className="sm:col-span-2"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              pool === "balance" ? "مثلًا: رصيد حجوزات ديسمبر" : "مثلًا: تأمين موسم الصيف"
            }
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => send.mutate()} disabled={send.isPending}>
            {send.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            ابعت الطلب
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={send.isPending}>
            إلغاء
          </Button>
          <FormError message={error} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type PoolRow = {
  reservation_id: string;
  ref: string;
  title: string;
  customer: string;
  due_date: string | null;
  remaining: number;
  currency: string;
};

/** key of «مديونية على الحساب» in the amounts (opening balance / additions, insurance only) */
const ACCOUNT = "__account";

/**
 * «اخصم من الرصيد / التأمين»: the pool pays bookings we owe him — all of what is owed, part of it, or
 * nothing — with a reason. Used on the supplier page, «مستحقات الدفع» and the transfer-request form.
 */
export function PoolApplyDialog({
  party,
  currency,
  pool,
  available,
  rows,
  preset,
  accountOwed = 0,
  onClose,
  onDone,
}: {
  party: { id: string; name: string };
  currency: string;
  pool: Pool;
  available: number;
  rows: PoolRow[];
  /** amounts to start with (e.g. the one booking opened from «مستحقات الدفع») */
  preset?: Record<string, string>;
  /** insurance only: our opening balance / additions to him still owed (not on a booking) */
  accountOwed?: number;
  onClose: () => void;
  onDone?: () => void;
}) {
  const refresh = useRefresh(party.id);
  const [key] = useState(newKey);
  const list = rows.filter((x) => x.currency === currency);
  const owedAcc = pool === "insurance" ? Math.max(Math.round(accountOwed * 100) / 100, 0) : 0;
  const nothing = list.length === 0 && owedAcc <= 0;
  const [amounts, setAmounts] = useState<Record<string, string>>(preset ?? {});
  // insurance: one amount the server spreads (default), or an amount on each booking
  const [mode, setMode] = useState<"amount" | "bookings">(
    pool === "insurance" && !preset ? "amount" : "bookings",
  );
  const [one, setOne] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const byAmount = pool === "insurance" && mode === "amount";
  const total = byAmount
    ? Math.max(num(one), 0)
    : Object.values(amounts).reduce((s, v) => s + (num(v) > 0 ? num(v) : 0), 0);
  const owedAll = owedAcc + list.reduce((s, x) => s + Math.max(Number(x.remaining), 0), 0);
  const w = POOL_WORD[pool];
  const save = useMutation({
    mutationFn: async () => {
      if (reason.trim().length < 2) throw new Error("اكتب سبب الخصم");
      if (byAmount) {
        if (!(total > 0)) throw new Error("اكتب المبلغ اللي هيتخصم");
        if (total > available + 0.001) throw new Error(`المبلغ أكبر من ${w.the} اللي عنده`);
        return applyPool({
          key,
          party: party.id,
          currency,
          pool,
          items: [{ auto: true, amount: total }],
          reason: reason.trim(),
        });
      }
      const items = Object.entries(amounts)
        .map(([reservation, v]) =>
          reservation === ACCOUNT
            ? { account: true as const, amount: num(v) }
            : { reservation, amount: num(v) },
        )
        .filter((x) => x.amount > 0);
      if (items.length === 0) throw new Error("اكتب مبلغ على حجز أو على المديونية");
      if (num(amounts[ACCOUNT] ?? "") > owedAcc + 0.001)
        throw new Error(`المبلغ أكبر من المديونية على الحساب (${formatMoney(owedAcc, currency)})`);
      if (total > available + 0.001) throw new Error(`المبلغ أكبر من ${w.the} اللي عنده`);
      return applyPool({ key, party: party.id, currency, pool, items, reason: reason.trim() });
    },
    onSuccess: (res) => {
      const toBalance = (res.items ?? [])
        .filter((x) => x.balance)
        .reduce((s, x) => s + Number(x.amount), 0);
      toast.success(
        toBalance > 0
          ? `اتخصم ${formatMoney(total - toBalance, currency)} من اللي علينا، و${formatMoney(toBalance, currency)} اتحوّلوا لرصيدنا عند المورد`
          : `اتخصم ${formatMoney(total, currency)} من ${w.the}`,
      );
      refresh();
      onDone?.();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الخصم"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>
          اخصم من {w.the} — {party.name}
        </DialogTitle>
        <DialogDescription>
          {w.the} اللي لينا عنده {formatMoney(available, currency)}.{" "}
          {byAmount
            ? `اكتب أي مبلغ وهيتخصم لوحده من اللي علينا للمورد، وبيظهر في كشف الحساب «خصم من ${w.the} مبلغ كذا بتاريخ كذا».`
            : `اكتب كام يتخصم على كل حجز علينا له${owedAcc > 0 ? " أو على المديونية اللي على الحساب" : ""} (كله أو جزء) — بيتسجل إننا دفعناله، والباقي يفضل ${w.the}.`}
        </DialogDescription>
        {pool === "insurance" && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={byAmount ? "default" : "outline"}
              onClick={() => setMode("amount")}
            >
              اكتب مبلغ واحد (يتوزع لوحده)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={byAmount ? "outline" : "default"}
              onClick={() => setMode("bookings")}
            >
              اكتب على كل حجز
            </Button>
          </div>
        )}
        {byAmount ? (
          <div className="space-y-2 rounded-xl border p-3 text-sm">
            <label className="flex flex-wrap items-center gap-2">
              <span className="font-medium">المبلغ اللي هيتخصم من {w.the}</span>
              <Input
                aria-label="المبلغ اللي هيتخصم من التأمين"
                className="h-9 w-40 tabular-nums"
                type="number"
                min={0}
                max={available}
                step="0.01"
                dir="ltr"
                value={one}
                onChange={(e) => setOne(e.target.value)}
              />
            </label>
            <p className="text-muted-foreground">
              إجمالي اللي علينا للمورد {formatMoney(owedAll, currency)}. المبلغ بيتخصم لوحده من اللي
              علينا (المديونية على الحساب الأول وبعدها الحجوزات من الأقدم)، وأي زيادة عن اللي علينا
              بتتحول رصيدنا عند المورد.
            </p>
            {total > 0 && (
              <p>
                هيتخصم من اللي علينا{" "}
                <b className="tabular-nums">{formatMoney(Math.min(total, owedAll), currency)}</b> —
                يفضل علينا{" "}
                <b className="tabular-nums">
                  {formatMoney(Math.max(owedAll - total, 0), currency)}
                </b>
                {total > owedAll + 0.001 && (
                  <>
                    ، و<b className="tabular-nums">{formatMoney(total - owedAll, currency)}</b>{" "}
                    هيبقوا رصيد
                  </>
                )}
              </p>
            )}
          </div>
        ) : nothing ? (
          <p className="text-sm text-muted-foreground">مفيش حاجة علينا له بالعملة دي.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const acc = Math.min(available, owedAcc);
                  setAmounts({
                    ...(acc > 0 ? { [ACCOUNT]: String(acc) } : {}),
                    ...fillOldest(available - acc, list),
                  });
                }}
              >
                وزّع {w.the} على الأقدم
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setAmounts({})}>
                فضّي
              </Button>
            </div>
            <ul className="divide-y rounded-xl border text-sm">
              {owedAcc > 0 && (
                <li className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="font-medium">مديونية على الحساب</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    رصيد افتتاحي وإضافات مش على حجز
                  </span>
                  <span className="text-xs tabular-nums">
                    علينا {formatMoney(owedAcc, currency)}
                    {num(amounts[ACCOUNT] ?? "") > 0 &&
                      ` ← يفضل ${formatMoney(Math.max(owedAcc - num(amounts[ACCOUNT] ?? ""), 0), currency)}`}
                  </span>
                  <Input
                    aria-label="المبلغ على المديونية اللي على الحساب"
                    className="h-8 w-28 tabular-nums"
                    type="number"
                    min={0}
                    max={owedAcc}
                    step="0.01"
                    dir="ltr"
                    value={amounts[ACCOUNT] ?? ""}
                    onChange={(e) => setAmounts({ ...amounts, [ACCOUNT]: e.target.value })}
                  />
                </li>
              )}
              {list.map((x) => {
                const v = num(amounts[x.reservation_id] ?? "");
                const after = Number(x.remaining) - (v > 0 ? v : 0);
                return (
                  <li
                    key={x.reservation_id}
                    className="flex flex-wrap items-center gap-2 px-3 py-2"
                  >
                    <span className="font-medium" dir="ltr">
                      {x.ref}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      {x.title} · <CustomerLink reservation={x.reservation_id} name={x.customer} />
                      {x.due_date ? ` · ميعاده ${dateAr(x.due_date)}` : ""}
                    </span>
                    <span className="text-xs tabular-nums">
                      علينا {formatMoney(x.remaining, x.currency)}
                      {v > 0 && ` ← يفضل ${formatMoney(Math.max(after, 0), x.currency)}`}
                    </span>
                    <Input
                      aria-label={`المبلغ على ${x.ref}`}
                      className="h-8 w-28 tabular-nums"
                      type="number"
                      min={0}
                      max={x.remaining}
                      step="0.01"
                      dir="ltr"
                      value={amounts[x.reservation_id] ?? ""}
                      onChange={(e) =>
                        setAmounts({ ...amounts, [x.reservation_id]: e.target.value })
                      }
                    />
                  </li>
                );
              })}
            </ul>
            <p className="text-sm">
              هيتخصم {formatMoney(total, currency)} — يفضل {w.the}{" "}
              <b className="tabular-nums">
                {formatMoney(Math.max(available - total, 0), currency)}
              </b>
            </p>
          </>
        )}
        <TextAreaField
          label="سبب الخصم"
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={`مثلًا: خصم من ${w.the} على حجوزات ديسمبر`}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => save.mutate()} disabled={save.isPending || (nothing && !byAmount)}>
            {save.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <HandCoins className="size-4" />
            )}
            اخصم {total > 0 ? formatMoney(total, currency) : ""}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            إلغاء
          </Button>
          <FormError message={error} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «رجّعه لحسابنا»: the supplier gives the insurance back into one of our accounts. */
function BackDialog({
  p,
  pool,
  currency,
  balance,
  onClose,
}: {
  p: SupplierProfile;
  pool: Pool;
  currency: string;
  balance: number;
  onClose: () => void;
}) {
  const refresh = useRefresh(p.party.id);
  const accounts = useQuery(activeAccountsQuery);
  const methods = useQuery(methodsQuery);
  const [key] = useState(newKey);
  const [amount, setAmount] = useState(String(balance));
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [date, setDate] = useState(todayIso());
  const [ref, setRef] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const list = (accounts.data ?? []).filter((a) => a.currency === currency);
  const acc = list.find((a) => a.id === account);
  const ways = (methods.data ?? []).filter((m) =>
    acc?.kind === "cashbox" ? m.kind === "cash" : m.kind !== "cash",
  );
  const save = useMutation({
    mutationFn: () => {
      const a = num(amount);
      if (!(a > 0)) throw new Error("اكتب المبلغ");
      if (a > balance + 0.001) throw new Error(`المبلغ أكبر من ${POOL_WORD[pool].the} اللي عنده`);
      if (!account) throw new Error("اختار الحساب اللي الفلوس دخلته");
      if (!method) throw new Error("اختار طريقة الدفع");
      if (reason.trim().length < 2) throw new Error("اكتب السبب");
      return poolBack({
        key,
        party: p.party.id,
        pool,
        account,
        method,
        amount: a,
        date,
        transferRef: ref.trim(),
        reason: reason.trim(),
      });
    },
    onSuccess: () => {
      toast.success(`اتسجل إن ${POOL_WORD[pool].the} رجعلنا`);
      refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>
          {POOL_WORD[pool].the} رجعلنا — {p.party.name}
        </DialogTitle>
        <DialogDescription>
          المورد رجّع فلوس من {POOL_WORD[pool].the} اللي عنده ({formatMoney(balance, currency)}) —
          بتدخل حساب من حساباتنا.
        </DialogDescription>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={`المبلغ (${currency})`}
            type="number"
            min={0}
            step="0.01"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <TextField
            label="التاريخ"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <SelectField
            label="دخلت حساب"
            value={account}
            onChange={(e) => {
              setAccount(e.target.value);
              setMethod("");
            }}
          >
            <option value="">اختار…</option>
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.kind === "cashbox" ? "خزينة" : "بنك"} — {a.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="الطريقة" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">اختار…</option>
            {ways.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name_ar}
              </option>
            ))}
          </SelectField>
          {acc?.kind !== "cashbox" && (
            <TextField
              label="رقم التحويل"
              dir="ltr"
              className="sm:col-span-2"
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            />
          )}
          <TextAreaField
            label="السبب"
            className="sm:col-span-2"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={`مثلًا: انتهى التعاقد ورجّع باقي ${POOL_WORD[pool].the}`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ArrowDownToLine className="size-4" />
            )}
            سجّل
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            إلغاء
          </Button>
          <FormError message={error} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «حوّل بين الرصيد والتأمين»: any amount from one pool to the other, both ways, with a reason. */
export function PoolMoveDialog({
  p,
  from: first,
  currency: cur0,
  onClose,
}: {
  p: SupplierProfile;
  from?: Pool;
  currency?: string;
  onClose: () => void;
}) {
  const refresh = useRefresh(p.party.id);
  const list = (p.pools ?? []).filter((x) => Number(x.balance) > 0 || Number(x.insurance) > 0);
  const [key] = useState(newKey);
  const [currency, setCurrency] = useState(cur0 ?? list[0]?.currency ?? "EGP");
  const row = list.find((x) => x.currency === currency);
  const pools = { balance: Number(row?.balance ?? 0), insurance: Number(row?.insurance ?? 0) };
  const [from, setFrom] = useState<Pool>(first ?? (pools.balance > 0 ? "balance" : "insurance"));
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const accountOwed = Number((p.opening ?? []).find((o) => o.currency === currency)?.owed ?? 0);
  const to: Pool = from === "balance" ? "insurance" : "balance";
  const after = afterMove(pools, from, num(amount));
  const save = useMutation({
    mutationFn: () => {
      const a = num(amount);
      if (!(a > 0)) throw new Error("اكتب المبلغ");
      if (!afterMove(pools, from, a))
        throw new Error(`المبلغ أكبر من ${POOL_WORD[from].the} اللي عنده`);
      if (reason.trim().length < 2) throw new Error("اكتب السبب");
      return movePool({ key, party: p.party.id, currency, from, amount: a, reason: reason.trim() });
    },
    onSuccess: () => {
      toast.success(
        `اتحوّل ${formatMoney(num(amount), currency)} من ${POOL_WORD[from].the} لـ${POOL_WORD[to].the}`,
      );
      refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التحويل"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>حوّل بين الرصيد والتأمين — {p.party.name}</DialogTitle>
        <DialogDescription>
          الفلوس بتفضل عند المورد، بس بتتنقل من الرصيد للتأمين أو العكس. مفيش حركة على الخزنة ولا
          البنك.
        </DialogDescription>
        <div className="flex flex-wrap gap-2" role="group" aria-label="اتجاه التحويل">
          {(["balance", "insurance"] as const).map((x) => (
            <Button
              key={x}
              type="button"
              size="sm"
              variant={from === x ? "default" : "outline"}
              aria-pressed={from === x}
              disabled={pools[x] <= 0}
              onClick={() => {
                setFrom(x);
                setAmount("");
                setError("");
              }}
            >
              {x === "balance" ? "من الرصيد للتأمين" : "من التأمين للرصيد"}
            </Button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={`المبلغ (${currency})`}
            type="number"
            min={0}
            max={pools[from]}
            step="0.01"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {list.length > 1 && (
            <SelectField
              label="العملة"
              value={currency}
              onChange={(e) => {
                const next = list.find((x) => x.currency === e.target.value);
                setCurrency(e.target.value);
                setFrom(Number(next?.balance ?? 0) > 0 ? "balance" : "insurance");
                setAmount("");
              }}
            >
              {list.map((x) => (
                <option key={x.currency} value={x.currency}>
                  {x.currency}
                </option>
              ))}
            </SelectField>
          )}
          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAmount(String(pools[from]))}
            >
              كل {POOL_WORD[from].the} ({formatMoney(pools[from], currency)})
            </Button>
          </div>
          <TextAreaField
            label="السبب"
            className="sm:col-span-2"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="بيظهر في كشف حساب المورد"
          />
        </div>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          {(["balance", "insurance"] as const).map((x) => (
            <div key={x} className="rounded-xl border px-3 py-2">
              <dt className="text-xs text-muted-foreground">{POOL_WORD[x].title}</dt>
              <dd className="tabular-nums">
                {formatMoney(pools[x], currency)}
                {after && (
                  <>
                    {" ← "}
                    <b>{formatMoney(after[x], currency)}</b>
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">
          {from === "balance"
            ? "التأمين مابيتخصمش منه لوحده — المقاصة التلقائية بتخصم من الرصيد بس."
            : "بعد التحويل، المقاصة التلقائية ممكن تخصم من الرصيد على الحجوزات."}
          {from === "insurance" && accountOwed > 0.005
            ? ` وعلينا للمورد ${formatMoney(accountOwed, currency)} مديونية على الحساب هتتغطى من المبلغ الأول.`
            : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ArrowLeftRight className="size-4" />
            )}
            حوّل
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            إلغاء
          </Button>
          <FormError message={error} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

const LOG: Record<string, { label: string; cls: string }> = {
  paid: { label: "دفعنا", cls: "bg-sky-500/12 text-sky-700 dark:text-sky-300" },
  used: { label: "اتخصم من اللي علينا", cls: "bg-amber-500/12 text-amber-700 dark:text-amber-300" },
  back: { label: "رجعلنا", cls: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
  moved: { label: "اتحوّل", cls: "bg-violet-500/12 text-violet-700 dark:text-violet-300" },
};
const POOL_TAG: Record<Pool, string> = { balance: "رصيد", insurance: "تأمين" };

type Dlg =
  | null
  | { kind: "request"; pool: Pool }
  | { kind: "apply" | "back" | "move"; pool: Pool; currency: string; balance: number };

/** Our balance and insurance with him, requests and the log, on the «الفلوس» tab. */
export function PoolsBlock({ p }: { p: SupplierProfile }) {
  const [dialog, setDialog] = useState<Dlg>(null);
  const pools = useMemo(
    () => (p.pools ?? []).filter((x) => Number(x.balance) > 0 || Number(x.insurance) > 0),
    [p.pools],
  );
  const overpaid = (p.insurance ?? []).filter((i) => Number(i.overpaid) > 0);
  const card = (pool: Pool, currency: string, amount: number) => (
    <div key={`${pool}-${currency}`} className="rounded-xl border p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {pool === "balance" ? (
          <Wallet className="size-3.5" />
        ) : (
          <ShieldCheck className="size-3.5" />
        )}
        {POOL_WORD[pool].title} ({currency})
      </p>
      <p className="font-display text-xl font-semibold tabular-nums">
        {formatMoney(amount, currency)}
      </p>
      {p.can.pay && amount > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => setDialog({ kind: "apply", pool, currency, balance: amount })}
          >
            <HandCoins className="size-4" /> اخصم من اللي علينا
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDialog({ kind: "back", pool, currency, balance: amount })}
          >
            <ArrowDownToLine className="size-4" /> رجّعه لحسابنا
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDialog({ kind: "move", pool, currency, balance: amount })}
          >
            <ArrowLeftRight className="size-4" />{" "}
            {pool === "balance" ? "حوّله لتأمين" : "حوّله لرصيد"}
          </Button>
        </div>
      )}
    </div>
  );
  return (
    <section className="vx-card rounded-2xl border bg-card p-4 shadow-sm">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <Wallet className="size-4" />
        </span>
        <h2 className="font-semibold">رصيدنا والتأمين عند المورد</h2>
        <div className="ms-auto flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setDialog({ kind: "request", pool: "balance" })}>
            <Send className="size-4" /> {POOL_WORD.balance.request}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDialog({ kind: "request", pool: "insurance" })}
          >
            <Send className="size-4" /> {POOL_WORD.insurance.request}
          </Button>
        </div>
      </header>
      {pools.length === 0 && overpaid.length === 0 ? (
        <p className="text-sm text-muted-foreground">مفيش رصيد ولا تأمين لينا عنده دلوقتي.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {pools.flatMap((x) => [
            ...(Number(x.balance) > 0 ? [card("balance", x.currency, Number(x.balance))] : []),
            ...(Number(x.insurance) > 0
              ? [card("insurance", x.currency, Number(x.insurance))]
              : []),
          ])}
          {overpaid.map((i) => (
            <p key={`o-${i.currency}`} className="text-xs text-muted-foreground sm:col-span-2">
              دفعناله زيادة عن تكلفة حجوزات: {formatMoney(Number(i.overpaid), i.currency)}
            </p>
          ))}
        </div>
      )}

      {(p.requests ?? []).length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-sm font-medium">طلبات التحويل له</p>
          <ul className="divide-y rounded-xl border text-sm">
            {(p.requests ?? []).map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span dir="ltr" className="font-medium">
                  {q.ref}
                </span>
                <span className="text-muted-foreground">
                  {PURPOSES[q.purpose as keyof typeof PURPOSES]?.label ?? q.purpose}
                  {q.booking ? ` · ${q.booking}` : ""}
                </span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                  {STATUS[q.status]?.label ?? q.status}
                </span>
                <span className="ms-auto tabular-nums">{formatMoney(q.amount, q.currency)}</span>
              </li>
            ))}
          </ul>
          <Link to="/transfer-requests" className="mt-1 inline-block text-xs text-primary">
            كل طلبات التحويل
          </Link>
        </div>
      )}

      {(p.insurance_log ?? []).length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-sm font-medium">سجل الرصيد والتأمين</p>
          <ul className="divide-y rounded-xl border text-sm">
            {(p.insurance_log ?? []).map((l, k) => (
              <li key={k} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className={cn("rounded-full px-2 py-0.5 text-xs", LOG[l.kind]?.cls)}>
                  {LOG[l.kind]?.label}
                  {l.kind === "moved"
                    ? l.pool === "balance"
                      ? " · من الرصيد للتأمين"
                      : " · من التأمين للرصيد"
                    : l.pool
                      ? ` · ${POOL_TAG[l.pool]}`
                      : ""}
                </span>
                <span className="text-xs text-muted-foreground">{dateAr(l.date)}</span>
                <span dir="ltr" className="text-xs">
                  {l.ref}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {l.note}
                  {l.account ? ` · ${l.account}` : ""}
                  {l.by ? ` — ${l.by}` : ""}
                </span>
                <span className="font-semibold tabular-nums">
                  {formatMoney(l.amount, l.currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {dialog?.kind === "request" && (
        <PoolRequestDialog p={p} pool={dialog.pool} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "apply" && (
        <PoolApplyDialog
          party={{ id: p.party.id, name: p.party.name }}
          currency={dialog.currency}
          pool={dialog.pool}
          available={dialog.balance}
          accountOwed={Number(
            (p.opening ?? []).find((o) => o.currency === dialog.currency)?.owed ?? 0,
          )}
          rows={(p.payables ?? []).map((x) => ({
            reservation_id: x.reservation_id,
            ref: x.ref,
            title: x.title ?? "",
            customer: x.customer ?? "",
            due_date: x.due_date,
            currency: x.currency,
            // per booking (all its periods): what is still open after requests
            remaining: Math.max(Number(x.remaining) - Number(x.requested), 0),
          }))}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "move" && (
        <PoolMoveDialog
          p={p}
          from={dialog.pool}
          currency={dialog.currency}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "back" && (
        <BackDialog
          p={p}
          pool={dialog.pool}
          currency={dialog.currency}
          balance={dialog.balance}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}
