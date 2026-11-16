// Money with one supplier, from his profile (owner 2026-11-16):
// - «اطلب تحويل» on a booking we owe him (the usual supplier deposit) or «اطلب تحويل تأمين» — paying
//   him only ever goes through a transfer request (the general manager approves, finance pays).
// - Insurance with him: «اخصمه من اللي علينا» (on bookings, with a reason) or «رجّعه لحسابنا» (into one
//   of our accounts, with a reason) — finance / GM only (`supplier_payments.create`).
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowDownToLine, HandCoins, Loader2, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { dbErrorMessage } from "@/features/master-data/model";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { activeAccountsQuery, methodsQuery, recordRefund } from "@/features/finance/api";
import { newKey } from "@/features/finance/model";
import { createRequest, sourcesQuery } from "@/features/transfer-requests/api";
import { PURPOSES, STATUS } from "@/features/transfer-requests/model";
import { supplierKeys } from "./api";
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
  };
}

/** «اطلب تحويل تأمين»: a transfer request the general manager approves. */
function InsuranceRequestDialog({ p, onClose }: { p: SupplierProfile; onClose: () => void }) {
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
      if (!(a > 0)) throw new Error("اكتب مبلغ التأمين");
      if (from === "bank" && !saved && !payee.trim())
        throw new Error("مفيش حساب تحويل محفوظ للمورد ده — اكتب رقم الحساب");
      return createRequest({
        purpose: "supplier_insurance",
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
      toast.success(`اتبعت طلب التأمين ${r.ref} للمدير العام`);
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
        <DialogTitle>طلب تحويل تأمين — {p.party.name}</DialogTitle>
        <DialogDescription>
          بيروح للمدير العام يوافق، وبعدين الحسابات تحوّل. التأمين بيفضل عند المورد لحد ما يتخصم من
          اللي علينا على حجوزاتنا معاه أو يرجعلنا.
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
            placeholder="مثلًا: تأمين موسم الصيف"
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

/** «اخصمه من اللي علينا»: the insurance pays bookings we owe him, with a reason. */
function ApplyDialog({
  p,
  currency,
  balance,
  onClose,
}: {
  p: SupplierProfile;
  currency: string;
  balance: number;
  onClose: () => void;
}) {
  const refresh = useRefresh(p.party.id);
  const [key] = useState(newKey);
  const rows = (p.payables ?? []).filter((x) => x.currency === currency);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const total = Object.values(amounts).reduce((s, v) => s + (num(v) > 0 ? num(v) : 0), 0);
  const fill = () => {
    let left = balance;
    const next: Record<string, string> = {};
    for (const x of rows) {
      if (left <= 0) break;
      const take = Math.min(left, Number(x.remaining));
      next[x.reservation_id] = String(Math.round(take * 100) / 100);
      left -= take;
    }
    setAmounts(next);
  };
  const save = useMutation({
    mutationFn: async () => {
      if (reason.trim().length < 2) throw new Error("اكتب سبب الخصم");
      const items = Object.entries(amounts)
        .map(([reservation, v]) => ({ reservation, amount: num(v) }))
        .filter((x) => x.amount > 0);
      if (items.length === 0) throw new Error("اكتب مبلغ على حجز واحد على الأقل");
      if (total > balance + 0.001) throw new Error("المبلغ أكبر من التأمين اللي عنده");
      const r = await supabase.rpc("supplier_insurance_apply", {
        _key: key,
        _party: p.party.id,
        _currency: currency,
        _items: items,
        _reason: reason.trim(),
      });
      if (r.error) {
        const m = r.error.message ?? "";
        throw new Error(/[؀-ۿ]/.test(m) ? m : dbErrorMessage(r.error, "تعذر الخصم"));
      }
    },
    onSuccess: () => {
      toast.success(`اتخصم ${formatMoney(total, currency)} من التأمين`);
      refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الخصم"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>اخصم من التأمين — {p.party.name}</DialogTitle>
        <DialogDescription>
          التأمين اللي عنده {formatMoney(balance, currency)}. اكتب كام يتخصم على كل حجز علينا له —
          بيتسجل إننا دفعناله على الحجز ده.
        </DialogDescription>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">مفيش حجوزات علينا له بالعملة دي.</p>
        ) : (
          <>
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={fill}>
              وزّع التأمين على الأقدم
            </Button>
            <ul className="divide-y rounded-xl border text-sm">
              {rows.map((x) => (
                <li key={x.reservation_id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="font-medium" dir="ltr">
                    {x.ref}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {x.title} · {x.customer}
                    {x.due_date ? ` · ميعاده ${dateAr(x.due_date)}` : ""}
                  </span>
                  <span className="text-xs tabular-nums">
                    علينا {formatMoney(x.remaining, x.currency)}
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
                    onChange={(e) => setAmounts({ ...amounts, [x.reservation_id]: e.target.value })}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
        <TextAreaField
          label="سبب الخصم"
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="مثلًا: خصم من تأمين الموسم على حجوزات ديسمبر"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => save.mutate()} disabled={save.isPending || rows.length === 0}>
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
  currency,
  balance,
  onClose,
}: {
  p: SupplierProfile;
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
      if (a > balance + 0.001) throw new Error("المبلغ أكبر من التأمين اللي عنده");
      if (!account) throw new Error("اختار الحساب اللي الفلوس دخلته");
      if (!method) throw new Error("اختار طريقة الدفع");
      if (reason.trim().length < 2) throw new Error("اكتب السبب");
      return recordRefund({
        key,
        side: "supplier",
        party: p.party.id,
        account,
        method,
        amount: a,
        date,
        transferRef: ref.trim(),
        counterparty: p.party.name,
        notes: reason.trim(),
      });
    },
    onSuccess: () => {
      toast.success("اتسجل إن التأمين رجعلنا");
      refresh();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>التأمين رجعلنا — {p.party.name}</DialogTitle>
        <DialogDescription>
          المورد رجّع فلوس من التأمين اللي عنده ({formatMoney(balance, currency)}) — بتدخل حساب من
          حساباتنا.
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
            placeholder="مثلًا: انتهى التعاقد ورجّع باقي التأمين"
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

const LOG: Record<string, { label: string; cls: string }> = {
  paid: { label: "دفعنا تأمين", cls: "bg-sky-500/12 text-sky-700 dark:text-sky-300" },
  used: { label: "اتخصم من اللي علينا", cls: "bg-amber-500/12 text-amber-700 dark:text-amber-300" },
  back: { label: "رجعلنا", cls: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
};

/** The insurance block, requests and log on the «الفلوس» tab. */
export function InsuranceBlock({ p }: { p: SupplierProfile }) {
  const [dialog, setDialog] = useState<
    null | { kind: "request" } | { kind: "apply" | "back"; currency: string; balance: number }
  >(null);
  const list = useMemo(
    () => (p.insurance ?? []).filter((i) => Number(i.balance) > 0 || Number(i.overpaid) > 0),
    [p.insurance],
  );
  return (
    <section className="vx-card rounded-2xl border bg-card p-4 shadow-sm">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <ShieldCheck className="size-4" />
        </span>
        <h2 className="font-semibold">التأمين عند المورد</h2>
        <Button
          size="sm"
          variant="outline"
          className="ms-auto"
          onClick={() => setDialog({ kind: "request" })}
        >
          <Send className="size-4" /> اطلب تحويل تأمين
        </Button>
      </header>
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">مفيش تأمين ولا فلوس زيادة لينا عنده دلوقتي.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map((i) => (
            <div key={i.currency} className="rounded-xl border p-3">
              <p className="text-xs text-muted-foreground">تأمين ودفعات مقدمة ({i.currency})</p>
              <p className="font-display text-xl font-semibold tabular-nums">
                {formatMoney(Number(i.balance), i.currency)}
              </p>
              {Number(i.overpaid) > 0 && (
                <p className="text-xs text-muted-foreground">
                  + دفعناله زيادة عن تكلفة حجوزات: {formatMoney(Number(i.overpaid), i.currency)}
                </p>
              )}
              {p.can.pay && Number(i.balance) > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      setDialog({ kind: "apply", currency: i.currency, balance: Number(i.balance) })
                    }
                  >
                    <HandCoins className="size-4" /> اخصمه من اللي علينا
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDialog({ kind: "back", currency: i.currency, balance: Number(i.balance) })
                    }
                  >
                    <ArrowDownToLine className="size-4" /> رجّعه لحسابنا
                  </Button>
                </div>
              )}
            </div>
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
          <p className="mb-1 text-sm font-medium">سجل التأمين</p>
          <ul className="divide-y rounded-xl border text-sm">
            {(p.insurance_log ?? []).map((l, k) => (
              <li key={k} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className={cn("rounded-full px-2 py-0.5 text-xs", LOG[l.kind]?.cls)}>
                  {LOG[l.kind]?.label}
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
        <InsuranceRequestDialog p={p} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "apply" && (
        <ApplyDialog
          p={p}
          currency={dialog.currency}
          balance={dialog.balance}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "back" && (
        <BackDialog
          p={p}
          currency={dialog.currency}
          balance={dialog.balance}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}
