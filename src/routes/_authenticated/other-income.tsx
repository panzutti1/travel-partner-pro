import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError, NoAccess } from "@/features/master-data/components";
import { dateAr } from "@/features/operations/model";
import { newKey, todayCairo } from "@/features/finance/model";
import { accountSummaryQuery } from "@/features/finance/api";
import { fmt } from "@/features/ledger/model";
import { incomeKeys, incomeQuery, recordIncome } from "@/features/other-income/api";
import { byAccount, incomeTotals, type IncomeList } from "@/features/other-income/model";

// «إيرادات أخرى»: money in that is not a booking — bank interest, a supplier's commission, an asset sold.
export const Route = createFileRoute("/_authenticated/other-income")({
  validateSearch: (s: Record<string, unknown>) => ({
    ...(typeof s["from"] === "string" ? { from: s["from"] } : {}),
    ...(typeof s["to"] === "string" ? { to: s["to"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "إيرادات أخرى — Valley X" },
      { name: "description", content: "فلوس داخلة من غير الحجوزات." },
    ],
  }),
  component: OtherIncomePage,
});

type CashRow = {
  id: string;
  name: string;
  code: string;
  currency: string;
  balance: number;
  is_active: boolean;
};

function OtherIncomePage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const from = s.from ?? `${today.slice(0, 4)}-01-01`;
  const to = s.to ?? today;
  const q = useQuery({ ...incomeQuery(from, to), enabled: can });
  const [adding, setAdding] = useState(false);
  if (!can) return <NoAccess what="الإيرادات" />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const d = q.data;
  const totals = incomeTotals(d.rows);
  const egp = byAccount(d.rows, "EGP");

  return (
    <>
      <PageHeader
        title="إيرادات أخرى"
        description="فلوس داخلة للشركة من غير الحجوزات: فوايد بنك، عمولة من مورد، إيجار، أو بيع أصل (البيع نفسه بيتسجل من «الأصول الثابتة»)."
        actions={
          d.can_manage && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" /> تسجيل إيراد
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TextField
          label="من"
          type="date"
          dir="ltr"
          value={from}
          onChange={(e) => void navigate({ search: (o) => ({ ...o, from: e.target.value }) })}
        />
        <TextField
          label="إلى"
          type="date"
          dir="ltr"
          value={to}
          onChange={(e) => void navigate({ search: (o) => ({ ...o, to: e.target.value }) })}
        />
        <div className="ms-auto flex flex-wrap gap-3">
          {Object.keys(totals).length === 0
            ? null
            : Object.entries(totals).map(([cur, v]) => (
                <div key={cur} className="vx-card px-4 py-2">
                  <div className="text-xs text-muted-foreground">الإجمالي</div>
                  <div className="text-lg font-semibold tabular-nums" dir="ltr">
                    {fmt(v)} {cur}
                  </div>
                </div>
              ))}
        </div>
      </div>
      {egp.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2 text-xs">
          {egp.map((a) => (
            <span key={a.account} className="rounded-full bg-muted px-3 py-1">
              {a.account}: <b className="tabular-nums">{fmt(a.amount)}</b>
            </span>
          ))}
        </div>
      )}
      {d.rows.length === 0 ? (
        <div className="vx-card px-4 py-10 text-center text-sm text-muted-foreground">
          مفيش إيرادات في الفترة دي.
        </div>
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">السند</th>
                <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                <th className="px-3 py-2 text-start font-medium">البند</th>
                <th className="px-3 py-2 text-start font-medium">من</th>
                <th className="px-3 py-2 text-start font-medium">دخل على</th>
                <th className="px-3 py-2 text-end font-medium">المبلغ</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr
                  key={r.id}
                  className={cn(
                    "border-t",
                    r.status === "reversed" && "text-muted-foreground line-through",
                  )}
                >
                  <td className="px-3 py-2" dir="ltr">
                    {r.ref}
                  </td>
                  <td className="px-3 py-2">{dateAr(r.date)}</td>
                  <td className="px-3 py-2">
                    {r.account}
                    {r.asset && (
                      <span className="ms-1 rounded bg-sky-500/12 px-1.5 py-0.5 text-xs text-sky-800">
                        بيع {r.asset}
                      </span>
                    )}
                    {r.cost_center && (
                      <span className="block text-xs text-muted-foreground">{r.cost_center}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {r.payer || "—"}
                    {r.notes && (
                      <span className="block text-xs text-muted-foreground">{r.notes}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">{r.cash}</td>
                  <td className="px-3 py-2 text-end font-semibold" dir="ltr">
                    {fmt(r.amount)} {r.currency !== "EGP" ? r.currency : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        لإلغاء إيراد اتسجل غلط: اعكس السند من «سندات القبض والصرف».
      </p>
      {adding && <AddDialog data={d} onClose={() => setAdding(false)} />}
    </>
  );
}

function AddDialog({ data, onClose }: { data: IncomeList; onClose: () => void }) {
  const qc = useQueryClient();
  const cash = useQuery(accountSummaryQuery);
  const boxes = ((cash.data ?? []) as unknown as CashRow[]).filter(
    (a) => a.is_active && !a.code.startsWith("NET-"),
  );
  const [key] = useState(newKey);
  const [account, setAccount] = useState(data.accounts.find((a) => a.code === "4900")?.id ?? "");
  const [box, setBox] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [payer, setPayer] = useState("");
  const [notes, setNotes] = useState("");
  const [center, setCenter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const acc = boxes.find((b) => b.id === box);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="تسجيل إيراد"
      description="فلوس دخلت خزنة أو حساب، من غير حجز."
      submitLabel="تسجيل"
      busy={busy}
      onSubmit={async () => {
        setError("");
        if (!box) return setError("اختار الخزنة أو الحساب");
        const v = Number(amount.replace(/,/g, ""));
        if (!(v > 0)) return setError("اكتب المبلغ");
        setBusy(true);
        try {
          const r = await recordIncome({
            key,
            cash: box,
            account,
            costCenter: center || null,
            amount: v,
            date,
            payer,
            notes,
          });
          toast.success(`اتسجل — السند ${r.ref}`);
          void qc.invalidateQueries({ queryKey: incomeKeys.all });
          void qc.invalidateQueries();
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر التسجيل");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="البند"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          required
        >
          {data.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.code} — {a.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="دخل على" value={box} onChange={(e) => setBox(e.target.value)} required>
          <option value="">اختار الخزنة أو الحساب</option>
          {boxes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} ({b.currency})
            </option>
          ))}
        </SelectField>
        <TextField
          label={`المبلغ${acc ? ` (${acc.currency})` : ""}`}
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
        <TextField
          label="التاريخ"
          type="date"
          dir="ltr"
          value={date}
          max={todayCairo()}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <TextField
          label="من مين (اختياري)"
          value={payer}
          onChange={(e) => setPayer(e.target.value)}
          maxLength={200}
          placeholder="البنك الأهلي"
        />
        {data.cost_centers.length > 0 ? (
          <SelectField
            label="مركز التكلفة (اختياري)"
            value={center}
            onChange={(e) => setCenter(e.target.value)}
          >
            <option value="">—</option>
            {data.cost_centers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <span />
        )}
      </div>
      <TextField
        label="البيان"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={2000}
        placeholder="فوايد وديعة أكتوبر"
      />
      <FormError message={error} />
    </FormDialog>
  );
}
