// Customer money dialogs (deposit, cash / credit and limit, netting with his supplier dues) — shared by
// «أرصدة العملاء» and the customer page.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeftRight,
  BadgeCheck,
  Phone,
  Search,
  ScrollText,
  Settings2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { FormError, NoAccess, useDebounced } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { newKey, parseAmount, todayCairo } from "@/features/finance/model";
import {
  creditApprove,
  customerAccountsQuery,
  customerDeposit,
  hbKeys,
  partyNetting,
  setCustomerCredit,
  type BoardRow,
  type CustomerAccount,
} from "@/features/hotel-bookings/api";
import { useAccountsFor, useBoard } from "@/features/hotel-bookings/Pipeline";
import { paymentKind } from "@/features/hotel-bookings/model";

type Filter = "all" | "credit" | "cash" | "supplier";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "الكل" },
  { key: "credit", label: "كريديت" },
  { key: "cash", label: "كاش" },
  { key: "supplier", label: "عميل ومورد" },
];

export function useDone(onClose: () => void) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: hbKeys.all });
    void qc.invalidateQueries({ queryKey: ["hb", "customer-accounts"] });
    onClose();
  };
}

export function DepositDialog({ a, onClose }: { a: CustomerAccount; onClose: () => void }) {
  const done = useDone(onClose);
  const { accounts, methods, error: loadError, loading } = useAccountsFor(a.currency);
  const [key] = useState(newKey);
  const [amount, setAmount] = useState("");
  const [account, setAccount] = useState("");
  const [method, setMethod] = useState("");
  const [ref, setRef] = useState("");
  const [receiver, setReceiver] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const acc = accounts.find((x) => x.id === account);
  const kind = paymentKind(acc?.kind);
  const transferMethods = methods.filter((m) => m.kind !== "cash" && m.kind !== "hotel_direct");
  const cash = methods.find((m) => m.kind === "cash");
  const save = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (!acc) throw new Error("اختر الحساب أو الخزينة");
      const m = kind === "cash" ? cash?.id : method;
      if (!m) throw new Error("اختر طريقة التحويل");
      if (kind === "transfer" && !ref.trim()) throw new Error("اكتب رقم التحويل");
      if (kind === "cash" && !receiver.trim()) throw new Error("اكتب اسم مستلم المبلغ في الخزينة");
      return customerDeposit({
        key,
        party: a.id,
        amount: v,
        account: acc.id,
        method: m,
        transferRef: kind === "transfer" ? ref.trim() : "",
        receiver: kind === "cash" ? receiver.trim() : "",
        date,
        notes: notes.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(
        kind === "transfer"
          ? `تم تسجيل الشحن ${r.ref} — يُضاف للرصيد بعد تأكيد الحسابات للتحويل`
          : `تم شحن الرصيد ${r.ref}`,
      );
      done();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر شحن الرصيد"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle>شحن رصيد — {a.name}</DialogTitle>
        <DialogDescription>
          التحويل لا يُحتسب في الرصيد إلا بعد أن تؤكد الحسابات وصوله من «تأكيد التحويلات».
        </DialogDescription>
        {loadError ? (
          <ErrorBox error={loadError} />
        ) : loading ? (
          <Loading label="جارٍ تحميل الحسابات" />
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              save.mutate();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={`المبلغ (${a.currency})`}
                inputMode="decimal"
                dir="ltr"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
              <TextField
                label="التاريخ"
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
              <SelectField
                label="الدفع تم على"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                className="sm:col-span-2"
                required
              >
                <option value="">اختر حساب الشركة أو الخزينة</option>
                {accounts.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.kind === "cashbox" ? "خزينة" : x.kind === "wallet" ? "محفظة" : "حساب"}:{" "}
                    {x.name}
                    {x.bank_name ? ` — ${x.bank_name}` : ""} {x.account_number}
                  </option>
                ))}
              </SelectField>
              {acc && kind === "transfer" && (
                <>
                  <SelectField
                    label="طريقة التحويل"
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    required
                  >
                    <option value="">اختر</option>
                    {transferMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name_ar}
                      </option>
                    ))}
                  </SelectField>
                  <TextField
                    label="رقم التحويل"
                    dir="ltr"
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                    maxLength={120}
                    required
                  />
                </>
              )}
              {acc && kind === "cash" && (
                <TextField
                  label="اسم مستلم المبلغ"
                  value={receiver}
                  onChange={(e) => setReceiver(e.target.value)}
                  maxLength={200}
                  required
                />
              )}
              <TextField
                label="ملاحظات"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="sm:col-span-2"
                maxLength={500}
              />
            </div>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                إلغاء
              </Button>
              <Button type="submit" disabled={save.isPending}>
                شحن الرصيد
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CreditDialog({ a, onClose }: { a: CustomerAccount; onClose: () => void }) {
  const done = useDone(onClose);
  const [mode, setMode] = useState<"cash" | "credit">(
    a.payment_mode === "credit" ? "credit" : "cash",
  );
  const [limit, setLimit] = useState(String(a.credit_limit ?? 0));
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      const l = mode === "credit" ? parseAmount(limit) : null;
      if (mode === "credit" && (l === null || l < 0))
        throw new Error("اكتب الحد الائتماني (0 أو أكثر)");
      await setCustomerCredit(a.id, mode, l);
    },
    onSuccess: () => {
      toast.success("تم حفظ نوع التعامل");
      done();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>نوع التعامل — {a.name}</DialogTitle>
        <DialogDescription>
          كريديت: الحجز يُخصم من الرصيد ثم من الحد الائتماني تلقائيًا. الحد بعملة {a.currency}.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["cash", "كاش"],
                ["credit", "كريديت"],
              ] as const
            ).map(([k, v]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMode(k)}
                className={cn(
                  "rounded-lg border p-3 font-medium",
                  mode === k ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted",
                )}
              >
                {v}
              </button>
            ))}
          </div>
          {mode === "credit" && (
            <TextField
              label={`الحد الائتماني (${a.currency})`}
              inputMode="decimal"
              dir="ltr"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              required
            />
          )}
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              حفظ
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NettingDialog({ a, onClose }: { a: CustomerAccount; onClose: () => void }) {
  const done = useDone(onClose);
  const [key] = useState(newKey);
  const [amount, setAmount] = useState(String(a.supplier_owed));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      const v = parseAmount(amount);
      if (v === null || v <= 0) throw new Error("اكتب المبلغ");
      if (v > a.supplier_owed)
        throw new Error(`المبلغ أكبر من المستحق له (${formatMoney(a.supplier_owed, a.currency)})`);
      return partyNetting(key, a.id, a.currency, v, note.trim());
    },
    onSuccess: (r) => {
      toast.success(`تمت المقاصة ${r.ref} — أُضيف المبلغ لرصيد العميل`);
      done();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذرت المقاصة"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>مقاصة — {a.name}</DialogTitle>
        <DialogDescription>
          تسديد مستحقاته كمورد ({formatMoney(a.supplier_owed, a.currency)}) بتحويلها إلى رصيد له
          كعميل، بدون حركة نقدية.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <TextField
            label={`المبلغ (${a.currency})`}
            inputMode="decimal"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          <TextField
            label="ملاحظة"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
          />
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" disabled={save.isPending}>
              تنفيذ المقاصة
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
