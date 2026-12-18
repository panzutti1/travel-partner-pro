// «تمويل الشركاء» on «أرصدة الخزائن والحسابات» (owner 2026-12-19): what the company owes the partner for the money he
// paid from his own pocket. Shown to finance and the GMs; only a GM creates the account, records the opening debt
// (money lent before the system) and pays him back (= «تحويل بين الحسابات» from a company account into his account).
// Paying company costs FROM his account is done from the usual screens (expense, salaries, supplier payment, transfer
// request): the account shows there to a GM as «— تمويل الشريك».
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HandCoins } from "lucide-react";
import { toast } from "sonner";
import { FormDialog } from "@/components/app/FormDialog";
import { SelectField, TextField } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { readOpening } from "@/features/master-data/opening";
import { accountTransfer, accountSummaryQuery } from "@/features/finance/api";
import { newKey, todayCairo } from "@/features/finance/model";
import { useAuth } from "@/lib/auth";
import { createPartnerLoanAccount, partnerLoanOpening, partnerLoansQuery } from "./api";
import { isNotCompanyMoney, repayProblem, type PartnerLoan } from "./model";

const fmt = (v: number) =>
  new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

export function PartnerLoanPanel({ onOpen }: { onOpen: (accountId: string) => void }) {
  const { allows } = useAuth();
  const gm = allows("transfer_requests.approve");
  const can = gm || allows("finance.view");
  const loans = useQuery({ ...partnerLoansQuery, enabled: can });
  const [creating, setCreating] = useState(false);
  const [opening, setOpening] = useState<PartnerLoan | null>(null);
  const [repaying, setRepaying] = useState<PartnerLoan | null>(null);

  if (!can || !loans.data) return null;
  const list = loans.data.filter((l) => l.is_active || l.owed > 0);
  if (list.length === 0 && !gm) return null;

  return (
    <section
      aria-label="تمويل الشركاء"
      className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HandCoins className="size-5 text-amber-600" aria-hidden />
          <div>
            <h2 className="text-base font-bold">تمويل الشركاء</h2>
            <p className="text-xs text-muted-foreground">
              فلوس الشريك الشخصية اللي صرف منها على الشركة — دين على الشركة، ومش داخلة في أرصدة
              الخزائن.
            </p>
          </div>
        </div>
        {gm && list.length === 0 ? (
          <button type="button" className="cs-btn pri" onClick={() => setCreating(true)}>
            إنشاء حساب تمويل الشريك
          </button>
        ) : null}
      </div>

      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          مفيش حساب لسه. اعمله مرة واحدة، وبعدها هيظهر لك في «اتدفع من» في المصروفات والمرتبات ودفع
          الموردين.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map((l) => (
            <div key={l.id} className="rounded-xl border bg-background p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{l.name}</div>
                  <div className="text-xs text-muted-foreground" dir="ltr">
                    {l.code}
                  </div>
                </div>
                <div className="text-end">
                  <div className="num text-lg font-bold" dir="ltr">
                    {fmt(l.owed)} {l.currency}
                  </div>
                  <div
                    className={l.owed > 0 ? "text-xs text-amber-700" : "text-xs text-emerald-700"}
                  >
                    {l.owed > 0 ? "مستحق للشريك على الشركة" : "متسدد بالكامل"}
                  </div>
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                <dt>صرف من جيبه</dt>
                <dd className="num text-end" dir="ltr">
                  {fmt(l.lent)}
                </dd>
                <dt>اترد له</dt>
                <dd className="num text-end" dir="ltr">
                  {fmt(l.repaid)}
                </dd>
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="cs-btn sm" onClick={() => onOpen(l.id)}>
                  كشف الحساب
                </button>
                {gm && l.movements === 0 ? (
                  <button type="button" className="cs-btn sm" onClick={() => setOpening(l)}>
                    دين افتتاحي (سلف قبل كده)
                  </button>
                ) : null}
                {gm && l.owed > 0 ? (
                  <button type="button" className="cs-btn sm pri" onClick={() => setRepaying(l)}>
                    سداد للشريك
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {creating ? <CreateDialog onClose={() => setCreating(false)} /> : null}
      {opening ? <OpeningDialog loan={opening} onClose={() => setOpening(null)} /> : null}
      {repaying ? <RepayDialog loan={repaying} onClose={() => setRepaying(null)} /> : null}
    </section>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ["fin"] });
}

function CreateDialog({ onClose }: { onClose: () => void }) {
  const refresh = useRefresh();
  const [name, setName] = useState("عاطف (تمويل شخصي)");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => createPartnerLoanAccount(name.trim(), "PL-ATEF"),
    onSuccess: () => {
      toast.success("اتعمل حساب تمويل الشريك");
      refresh();
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="إنشاء حساب تمويل الشريك"
      description="حساب بالجنيه لفلوس الشريك الشخصية. أي فلوس تطلع منه للشركة بتتسجل دين على الشركة له. المدير العام بس هو اللي بيصرف منه أو يسدد له."
      submitLabel="إنشاء"
      busy={save.isPending}
      submitDisabled={name.trim().length < 2}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <TextField label="اسم الحساب" value={name} onChange={(e) => setName(e.target.value)} />
      <FormError message={error} />
    </FormDialog>
  );
}

function OpeningDialog({ loan, onClose }: { loan: PartnerLoan; onClose: () => void }) {
  const refresh = useRefresh();
  const [key] = useState(newKey);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const value = readOpening(amount);
  const save = useMutation({
    mutationFn: () => partnerLoanOpening({ key, account: loan.id, amount: value, date, notes }),
    onSuccess: () => {
      toast.success("اتسجل الدين الافتتاحي");
      refresh();
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`دين افتتاحي — ${loan.name}`}
      description="الفلوس اللي الشريك سلّفها للشركة قبل السيستم ولسه ما اترجعتش. بتتسجل مرة واحدة قبل أي حركة، ولو فيها غلط بتتعكس من «سندات القبض والصرف»."
      submitLabel="تسجيل"
      busy={save.isPending}
      submitDisabled={!(value > 0)}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <TextField
        label="المبلغ (جنيه)"
        inputMode="decimal"
        dir="ltr"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        hint={Number.isNaN(value) ? "اكتب مبلغ صحيح" : undefined}
      />
      <TextField
        label="بتاريخ"
        type="date"
        value={date}
        max={todayCairo()}
        onChange={(e) => setDate(e.target.value)}
      />
      <TextField
        label="ملاحظة (اختياري)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

function RepayDialog({ loan, onClose }: { loan: PartnerLoan; onClose: () => void }) {
  const refresh = useRefresh();
  const accounts = useQuery(accountSummaryQuery);
  const [key] = useState(newKey);
  const [from, setFrom] = useState("");
  const [amount, setAmount] = useState(String(loan.owed));
  const [date, setDate] = useState(todayCairo());
  const [ref, setRef] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const value = readOpening(amount);
  const sources = (accounts.data ?? []).filter(
    (a) => a.is_active && a.currency === loan.currency && !isNotCompanyMoney(a),
  );
  const src = sources.find((a) => a.id === from);
  const problem =
    repayProblem(value, loan.owed) ||
    (src && value > Number(src.balance) + 0.001 ? "الرصيد في الحساب ده مش كفاية" : "");
  const save = useMutation({
    mutationFn: () =>
      accountTransfer({
        key,
        from,
        to: loan.id,
        amount: value,
        date,
        transferRef: ref.trim(),
        notes: notes.trim() || `سداد للشريك — ${loan.name}`,
      }),
    onSuccess: () => {
      toast.success("اتسجل السداد للشريك");
      refresh();
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`سداد للشريك — ${loan.name}`}
      description={`الفلوس بتطلع من حساب الشركة اللي تختاره، والدين بيقل. الدين دلوقتي ${fmt(loan.owed)} ${loan.currency}.`}
      submitLabel="تسجيل السداد"
      busy={save.isPending}
      submitDisabled={!from || Boolean(problem)}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <SelectField
        label="من حساب الشركة"
        value={from}
        onChange={(e) => setFrom(e.target.value)}
        required
      >
        <option value="">— اختار —</option>
        {sources.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} — رصيده {fmt(Number(a.balance))}
          </option>
        ))}
      </SelectField>
      <TextField
        label="المبلغ"
        inputMode="decimal"
        dir="ltr"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        hint={amount && problem ? problem : undefined}
      />
      <TextField
        label="التاريخ"
        type="date"
        value={date}
        max={todayCairo()}
        onChange={(e) => setDate(e.target.value)}
      />
      <TextField
        label="رقم التحويل (اختياري)"
        dir="ltr"
        value={ref}
        onChange={(e) => setRef(e.target.value)}
      />
      <TextField
        label="ملاحظة (اختياري)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
