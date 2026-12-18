import { CustomerLink } from "@/features/customers/CustomerLink";
import { Fragment, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  Pencil,
  Plus,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { isPartnerLoan } from "@/features/partner-loan/model";
import { ACCESS_ROLES } from "@/features/access/model";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { FormError, NoAccess } from "@/features/master-data/components";
import { ActionDialog } from "@/features/operations/components";
import { dateAr } from "@/features/operations/model";
import { newKey, todayCairo } from "@/features/finance/model";
import { accountSummaryQuery } from "@/features/finance/api";
import { Amount } from "@/features/ledger/components";
import { fmt } from "@/features/ledger/model";
import { monthLabel, shiftMonth } from "@/features/kpis/model";
import { TabBar } from "@/features/finance-controls/components";
import {
  addAdjustment,
  approveMonth,
  cancelAdjustment,
  cancelMonth,
  giveAdvance,
  monthQuery,
  monthStart,
  payLine,
  payrollKeys,
  savePay,
  staffQuery,
} from "@/features/payroll/api";
import {
  ADJ_LABEL,
  SERVICE_KINDS,
  monthTotals,
  type PayLine,
  type StaffRow,
} from "@/features/payroll/model";

// «المرتبات والعمولات»: the month's payroll (salary + allowances + bonuses − deductions + commissions −
// advance instalments), approved by the GM and paid by finance; employees' pay settings; advances.
type Tab = "month" | "staff" | "advances";
const TABS: Record<Tab, string> = {
  month: "مرتبات الشهر",
  staff: "المرتبات والعمولات لكل موظف",
  advances: "السلف",
};

export const Route = createFileRoute("/_authenticated/payroll")({
  validateSearch: (s: Record<string, unknown>) => ({
    ...(typeof s["tab"] === "string" && s["tab"] in TABS ? { tab: s["tab"] as Tab } : {}),
    ...(typeof s["month"] === "string" && /^\d{4}-\d{2}-01$/.test(s["month"])
      ? { month: s["month"] }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "المرتبات والعمولات — Valley X" },
      { name: "description", content: "مرتبات الشهر وعمولات المبيعات والسلف." },
    ],
  }),
  component: PayrollPage,
});

type CashRow = {
  id: string;
  name: string;
  code: string;
  currency: string;
  balance: number;
  is_active: boolean;
};

function PayrollPage() {
  const { allows } = useAuth();
  const can = allows("payroll.manage");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const tab: Tab = s.tab ?? "month";
  const month = monthStart(s.month ?? `${today.slice(0, 7)}-01`);
  const go = (p: Record<string, string | undefined>) =>
    void navigate({ search: (o) => ({ ...o, ...p }) });
  const staff = useQuery({ ...staffQuery, enabled: can });
  const cash = useQuery({ ...accountSummaryQuery, enabled: can });
  const boxes = ((cash.data ?? []) as unknown as CashRow[]).filter(
    (a) =>
      a.is_active &&
      a.currency === "EGP" &&
      !a.code.startsWith("NET-") &&
      // the partner-loan account pays salaries too, but only a GM may use it
      (!isPartnerLoan(a) || allows("transfer_requests.approve")),
  );
  const [advanceFor, setAdvanceFor] = useState<string | null>(null);

  if (!can) return <NoAccess what="المرتبات" />;
  const people = (staff.data?.staff ?? []).filter((p) => p.is_active);
  const openAdvances = (staff.data?.staff ?? []).flatMap((p) =>
    p.advances.filter((a) => a.left > 0).map((a) => ({ ...a, person: p })),
  );

  return (
    <>
      <PageHeader
        title="المرتبات والعمولات"
        description="المرتب الثابت والبدلات والمكافآت والخصومات، وعمولة المبيعات من ربح كل حجز اتحصّل بالكامل وخلصت خدمته، وأقساط السلف. الحسابات بتجهز الشهر، المدير العام بيعتمده، والحسابات بتصرف."
        actions={
          <Button variant="outline" onClick={() => setAdvanceFor("")}>
            <HandCoins className="size-4" /> سلفة لموظف
          </Button>
        }
      />
      <div className="mb-4">
        <TabBar
          tabs={TABS}
          value={tab}
          onChange={(t) => go({ tab: t })}
          counts={{ advances: openAdvances.length }}
        />
      </div>
      {tab === "month" && (
        <MonthPanel month={month} onMonth={(m) => go({ month: m })} boxes={boxes} people={people} />
      )}
      {tab === "staff" &&
        (staff.error ? (
          <ErrorBox error={staff.error} />
        ) : !staff.data ? (
          <Loading label="جارٍ التحميل" />
        ) : (
          <StaffPanel staff={staff.data.staff} canEdit={staff.data.can_approve} />
        ))}
      {tab === "advances" &&
        (!staff.data ? (
          <Loading label="جارٍ التحميل" />
        ) : (
          <AdvancesPanel
            rows={(staff.data.staff ?? []).flatMap((p) =>
              p.advances.map((a) => ({ ...a, person: p })),
            )}
            onNew={() => setAdvanceFor("")}
          />
        ))}
      {advanceFor !== null && (
        <AdvanceDialog
          people={people}
          boxes={boxes}
          user={advanceFor}
          onClose={() => setAdvanceFor(null)}
        />
      )}
    </>
  );
}

// ───────────────────────── the month ─────────────────────────

function MonthPanel({
  month,
  onMonth,
  boxes,
  people,
}: {
  month: string;
  onMonth: (m: string) => void;
  boxes: CashRow[];
  people: StaffRow[];
}) {
  const qc = useQueryClient();
  const { allows } = useAuth();
  const data = useQuery(monthQuery(month));
  const [open, setOpen] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [paying, setPaying] = useState<PayLine[] | null>(null);
  const m = data.data;
  const lines = m?.lines ?? [];
  const t = monthTotals(lines);
  const approved = Boolean(m?.run);
  const unpaid = lines.filter((l) => !l.paid && l.net > 0);
  const anyPaid = lines.some((l) => l.paid);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: payrollKeys.all });
  };
  const current = month === `${todayCairo().slice(0, 7)}-01`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border bg-card p-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onMonth(shiftMonth(month, -1))}
            aria-label="الشهر اللي فات"
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="min-w-32 text-center text-sm font-semibold">{monthLabel(month)}</span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onMonth(shiftMonth(month, 1))}
            aria-label="الشهر الجاي"
          >
            <ChevronLeft className="size-4" />
          </Button>
        </div>
        {m &&
          (approved ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-good/10 px-3 py-1 text-xs font-medium text-good">
              <BadgeCheck className="size-3.5" /> اتعتمد
              {m.run?.approved_by ? ` بواسطة ${m.run.approved_by}` : ""} · قيد {m.run?.entry_ref}
            </span>
          ) : (
            <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-800">
              لسه ماتعتمدش — الأرقام بتتحدث لوحدها
            </span>
          ))}
        <div className="ms-auto flex flex-wrap gap-2">
          {!approved && (
            <Button variant="outline" onClick={() => setAdjusting("")}>
              <Plus className="size-4" /> مكافأة / بدل / خصم
            </Button>
          )}
          {m?.can_approve && !approved && lines.length > 0 && (
            <Button onClick={() => setApproving(true)}>
              <BadgeCheck className="size-4" /> اعتماد مرتبات {monthLabel(month)}
            </Button>
          )}
          {approved && unpaid.length > 0 && (
            <Button onClick={() => setPaying(unpaid)}>
              <Wallet className="size-4" /> صرف للكل ({unpaid.length})
            </Button>
          )}
          {approved && m?.can_approve && !anyPaid && (
            <Button variant="ghost" className="text-bad" onClick={() => setCancelling(true)}>
              إلغاء الاعتماد
            </Button>
          )}
        </div>
      </div>

      {data.error ? (
        <ErrorBox error={data.error} />
      ) : !m ? (
        <Loading label="جارٍ الحساب" />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card label="المرتبات الثابتة" value={t.salaries} />
            <Card label="بدلات ومكافآت" value={t.extras} />
            <Card label="عمولات المبيعات" value={t.commission} tone="good" />
            <Card label="خصومات وأقساط سلف" value={-(t.deductions + t.advances)} tone="bad" />
            <Card
              label={approved ? `الصافي — اتصرف ${fmt(t.paid)}` : "الصافي المطلوب"}
              value={t.net}
              strong
            />
          </div>
          {lines.length === 0 ? (
            <div className="vx-card px-4 py-10 text-center text-sm text-muted-foreground">
              مفيش موظفين ليهم مرتب أو عمولة في الشهر ده. حط المرتبات والنسب من تبويب «المرتبات
              والعمولات لكل موظف».
            </div>
          ) : (
            <div className="vx-card overflow-x-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="w-8 px-2 py-2" />
                    <th className="px-3 py-2 text-start font-medium">الموظف</th>
                    <th className="px-3 py-2 text-end font-medium">المرتب</th>
                    <th className="px-3 py-2 text-end font-medium">بدلات ومكافآت</th>
                    <th className="px-3 py-2 text-end font-medium">العمولة</th>
                    <th className="px-3 py-2 text-end font-medium">خصومات</th>
                    <th className="px-3 py-2 text-end font-medium">قسط سلفة</th>
                    <th className="px-3 py-2 text-end font-medium">الصافي</th>
                    <th className="px-3 py-2 text-end font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const isOpen = open === l.user_id;
                    return (
                      <Fragment key={l.user_id}>
                        <tr
                          className="cursor-pointer border-t hover:bg-lime/10"
                          onClick={() => setOpen(isOpen ? null : l.user_id)}
                        >
                          <td className="px-2 py-2">
                            <ChevronDown
                              className={cn(
                                "size-4 transition-transform",
                                !isOpen && "ltr:-rotate-90 rtl:rotate-90",
                              )}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <span className="flex items-center gap-2">
                              <PersonAvatar name={l.name} path={l.avatar_path} size={30} />
                              <span>
                                <span className="block font-medium">{l.name}</span>
                                {l.job_title && (
                                  <span className="text-xs text-muted-foreground">
                                    {l.job_title}
                                  </span>
                                )}
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-2 text-end">
                            <Amount v={l.base_salary} zero="—" />
                          </td>
                          <td className="px-3 py-2 text-end">
                            <Amount v={l.allowance + l.bonus} zero="—" />
                          </td>
                          <td className="px-3 py-2 text-end text-good">
                            <Amount v={l.commission} zero="—" />
                            {l.commissions.length > 0 && (
                              <span className="block text-xs text-muted-foreground">
                                {l.commissions.length} حجز
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-end text-bad">
                            <Amount v={-l.deduction} zero="—" />
                          </td>
                          <td className="px-3 py-2 text-end text-bad">
                            <Amount v={-l.advance_recovery} zero="—" />
                          </td>
                          <td className="px-3 py-2 text-end text-base font-semibold">
                            <Amount v={l.net} zero="0" />
                          </td>
                          <td className="px-3 py-2 text-end" onClick={(e) => e.stopPropagation()}>
                            {l.paid ? (
                              <span className="text-xs text-good">
                                اتصرف {l.paid_on ? dateAr(l.paid_on) : ""}
                                <span className="block text-muted-foreground" dir="ltr">
                                  {l.document_ref}
                                </span>
                              </span>
                            ) : approved && l.net > 0 ? (
                              <Button size="sm" variant="outline" onClick={() => setPaying([l])}>
                                صرف
                              </Button>
                            ) : null}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-muted/20">
                            <td />
                            <td colSpan={8} className="px-3 pb-4 pt-1">
                              <LineDetail
                                l={l}
                                editable={!approved}
                                gm={allows("payroll.approve")}
                                onAdd={() => setAdjusting(l.user_id)}
                                onChanged={refresh}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!approved && current && (
            <p className="mt-2 text-xs text-muted-foreground">
              العمولة بتدخل الشهر اللي الحجز اتحصّل فيه بالكامل وخلصت خدمته. حجز اتعدّل بعد ما
              اتصرفت عمولته بيتسوى بالزيادة أو النقص في الشهر الجاي.
            </p>
          )}
        </>
      )}

      {adjusting !== null && (
        <AdjustDialog
          month={month}
          people={people}
          user={adjusting}
          onClose={() => setAdjusting(null)}
          onDone={refresh}
        />
      )}
      {approving && m && (
        <ActionDialog
          title={`اعتماد مرتبات ${monthLabel(month)}`}
          description={`${t.people} موظف · الصافي ${fmt(t.net)} ج (عمولات ${fmt(t.commission)} ج). بعد الاعتماد الأرقام بتتثبت وبيتسجل قيد الشهر في الدفاتر، والحسابات تقدر تصرف.`}
          submitLabel="اعتماد"
          onSubmit={async (note) => {
            await approveMonth(month, note);
            toast.success("المرتبات اتعتمدت");
            refresh();
          }}
          onClose={() => setApproving(false)}
        />
      )}
      {cancelling && m?.run && (
        <ActionDialog
          title="إلغاء اعتماد الشهر"
          description="قيد الشهر بيتعكس والمكافآت والخصومات بترجع للشهر عشان تتعدل. مينفعش لو حد اتصرفله."
          submitLabel="إلغاء الاعتماد"
          destructive
          needReason
          onSubmit={async (reason) => {
            await cancelMonth(m.run!.id, reason);
            toast.success("اتلغى الاعتماد");
            refresh();
          }}
          onClose={() => setCancelling(false)}
        />
      )}
      {paying && (
        <PayDialog
          lines={paying}
          boxes={boxes}
          month={month}
          onClose={() => setPaying(null)}
          onDone={refresh}
        />
      )}
    </>
  );
}

function LineDetail({
  l,
  editable,
  gm,
  onAdd,
  onChanged,
}: {
  l: PayLine;
  editable: boolean;
  /** the general manager: bonuses and deductions by hand are his (owner 2026-11-28) */
  gm: boolean;
  onAdd: () => void;
  onChanged: () => void;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <section>
        <h3 className="mb-1 text-xs font-semibold text-muted-foreground">العمولات</h3>
        {l.commissions.length === 0 ? (
          <p className="text-xs text-muted-foreground">مفيش حجوزات استحقت عمولة الشهر ده.</p>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 text-start font-normal">الحجز</th>
                <th className="py-1 text-start font-normal">استحقت</th>
                <th className="py-1 text-end font-normal">الربح</th>
                <th className="py-1 text-end font-normal">النسبة</th>
                <th className="py-1 text-end font-normal">العمولة</th>
              </tr>
            </thead>
            <tbody>
              {l.commissions.map((c) => (
                <tr key={`${c.reservation_id}-${c.currency}`} className="border-t">
                  <td className="py-1">
                    <span dir="ltr" className="font-medium">
                      {c.ref}
                    </span>{" "}
                    <CustomerLink reservation={c.reservation_id} name={c.customer} />
                    {c.adjustment && (
                      <span className="ms-1 rounded bg-sky-500/12 px-1 text-sky-800">تسوية</span>
                    )}
                  </td>
                  <td className="py-1">{dateAr(c.earned_on)}</td>
                  <td className="py-1 text-end tabular-nums" dir="ltr">
                    {fmt(c.profit)} {c.currency}
                  </td>
                  <td className="py-1 text-end tabular-nums">{c.rate_pct}%</td>
                  <td className="py-1 text-end font-semibold">
                    <Amount v={c.amount} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-muted-foreground">
            مكافآت وبدلات وخصومات الشهر
          </h3>
          {editable && (
            <button type="button" className="text-xs text-primary hover:underline" onClick={onAdd}>
              + إضافة
            </button>
          )}
        </div>
        {l.adjustments.length === 0 ? (
          <p className="text-xs text-muted-foreground">مفيش.</p>
        ) : (
          <ul className="divide-y text-xs">
            {l.adjustments.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
                <span>
                  <span
                    className={cn(
                      "me-1 rounded px-1.5 py-0.5",
                      a.kind === "deduction" ? "bg-bad/10 text-bad" : "bg-good/10 text-good",
                    )}
                  >
                    {ADJ_LABEL[a.kind]}
                  </span>
                  {a.reason}
                </span>
                <span className="flex items-center gap-1">
                  <Amount
                    v={a.kind === "deduction" ? -a.amount : a.amount}
                    className="font-semibold"
                  />
                  {editable && (gm || !gmOnly(a)) && (
                    <button
                      type="button"
                      aria-label="إلغاء"
                      className="rounded p-0.5 text-muted-foreground hover:bg-bad/10 hover:text-bad"
                      onClick={async () => {
                        try {
                          await cancelAdjustment(a.id);
                          onChanged();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "تعذر الإلغاء");
                        }
                      }}
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {l.advances.some((a) => a.take > 0) && (
          <p className="mt-2 text-xs text-muted-foreground">
            قسط سلفة {fmt(l.advance_recovery)} ج
            {l.advances[0]?.left !== undefined &&
              ` — الباقي على السلفة بعده ${fmt((l.advances[0]?.left ?? 0) - (l.advances[0]?.take ?? 0))} ج`}
          </p>
        )}
      </section>
    </div>
  );
}

function Card({
  label,
  value,
  tone,
  strong,
}: {
  label: string;
  value: number;
  tone?: "good" | "bad";
  strong?: boolean;
}) {
  return (
    <div className={cn("vx-card p-4", strong && "border-primary/40 bg-lime/15")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-1 text-xl font-semibold tabular-nums",
          tone === "good" && "text-good",
          tone === "bad" && value !== 0 && "text-bad",
        )}
        dir="ltr"
      >
        {fmt(value)}
      </div>
      <div className="text-xs text-muted-foreground">جنيه</div>
    </div>
  );
}

/** a bonus / deduction entered by hand — the general manager's to add and cancel (attendance ones stay finance's) */
function gmOnly(a: { kind: string; reason: string }) {
  return (a.kind === "bonus" || a.kind === "deduction") && !a.reason.startsWith("حضور:");
}

function AdjustDialog({
  month,
  people,
  user,
  onClose,
  onDone,
}: {
  month: string;
  people: StaffRow[];
  user: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { allows } = useAuth();
  const gm = allows("payroll.approve");
  const [who, setWho] = useState(user);
  const [kind, setKind] = useState(gm ? "bonus" : "allowance");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`مكافأة / بدل / خصم — ${monthLabel(month)}`}
      description="بتدخل مرتب الشهر ده بس. الخصم بيقلل الصافي."
      submitLabel="إضافة"
      busy={busy}
      onSubmit={async () => {
        setError("");
        setBusy(true);
        try {
          const v = Number(amount.replace(/,/g, ""));
          if (!who) throw new Error("اختار الموظف");
          if (!(v > 0)) throw new Error("اكتب المبلغ");
          await addAdjustment({ user: who, month, kind, amount: v, reason });
          toast.success("اتسجل");
          onDone();
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر الحفظ");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="الموظف" value={who} onChange={(e) => setWho(e.target.value)} required>
          <option value="">اختار</option>
          {people.map((p) => (
            <option key={p.user_id} value={p.user_id}>
              {p.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="النوع" value={kind} onChange={(e) => setKind(e.target.value)}>
          {gm && <option value="bonus">مكافأة</option>}
          <option value="allowance">بدل (انتقال، سفر…)</option>
          {gm && <option value="deduction">خصم (غياب، جزاء…)</option>}
        </SelectField>
        <TextField
          label="المبلغ (جنيه)"
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
        <TextField
          label="السبب"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
          required
        />
      </div>
      <FormError message={error} />
    </FormDialog>
  );
}

function PayDialog({
  lines,
  boxes,
  month,
  onClose,
  onDone,
}: {
  lines: PayLine[];
  boxes: CashRow[];
  month: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [keys] = useState(() => new Map(lines.map((l) => [l.line_id ?? l.user_id, newKey()])));
  const [cash, setCash] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const total = lines.reduce((x, l) => x + l.net, 0);
  const acc = boxes.find((b) => b.id === cash);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={lines.length === 1 ? `صرف مرتب ${lines[0]!.name}` : `صرف مرتبات ${monthLabel(month)}`}
      description={`${lines.length} موظف · ${fmt(total)} جنيه. كل موظف بيتسجل له سند صرف لوحده.`}
      submitLabel="صرف"
      busy={busy}
      onSubmit={async () => {
        setError("");
        if (!acc) return setError("اختار الخزنة أو الحساب");
        if (Number(acc.balance) < total)
          return setError(`رصيد ${acc.name} مش مكفي (${fmt(Number(acc.balance))})`);
        setBusy(true);
        let done = 0;
        try {
          for (const l of lines) {
            await payLine({
              key: keys.get(l.line_id ?? l.user_id)!,
              line: l.line_id!,
              cash,
              date,
              ref,
            });
            done += 1;
          }
          toast.success(done === 1 ? "اتصرف" : `اتصرف لـ ${done} موظف`);
          onDone();
          onClose();
        } catch (e) {
          setError(
            `${done ? `اتصرف لـ ${done} وبعدين: ` : ""}${e instanceof Error ? e.message : "تعذر الصرف"}`,
          );
          onDone();
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="من" value={cash} onChange={(e) => setCash(e.target.value)} required>
          <option value="">اختار الخزنة أو الحساب</option>
          {boxes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} — {fmt(Number(b.balance))} ج
            </option>
          ))}
        </SelectField>
        <TextField
          label="التاريخ"
          type="date"
          dir="ltr"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <TextField
          label="رقم التحويل (اختياري)"
          dir="ltr"
          value={ref}
          onChange={(e) => setRef(e.target.value)}
        />
      </div>
      {lines.length > 1 && (
        <ul className="max-h-48 divide-y overflow-auto rounded-md border text-sm">
          {lines.map((l) => (
            <li key={l.user_id} className="flex justify-between px-3 py-1.5">
              <span>{l.name}</span>
              <Amount v={l.net} className="font-semibold" />
            </li>
          ))}
        </ul>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

// ───────────────────────── staff settings ─────────────────────────

function StaffPanel({ staff, canEdit }: { staff: StaffRow[]; canEdit: boolean }) {
  const [editing, setEditing] = useState<StaffRow | null>(null);
  const [showAll, setShowAll] = useState(false);
  const rows = staff.filter((p) => p.is_active && (showAll || !p.is_demo));
  const demo = staff.some((p) => p.is_demo);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>
          {canEdit
            ? "المرتب والبدلات ونسبة العمولة بيحطها المدير العام. النسبة من ربح الحجز (البيع − التكلفة)، وممكن نسبة مختلفة لكل نوع خدمة."
            : "المرتبات والنسب بيحطها المدير العام — العرض هنا للقراءة."}
        </span>
        {demo && (
          <label className="ms-auto flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
            />
            اعرض الموظفين التجريبيين
          </label>
        )}
      </div>
      <div className="vx-card overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-start font-medium">الموظف</th>
              <th className="px-3 py-2 text-end font-medium">المرتب</th>
              <th className="px-3 py-2 text-end font-medium">بدلات ثابتة</th>
              <th className="px-3 py-2 text-end font-medium">العمولة من الربح</th>
              <th className="px-3 py-2 text-start font-medium">نسب خاصة</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const kinds = Object.entries(p.pay?.commission_by_kind ?? {});
              return (
                <tr
                  key={p.user_id}
                  className={cn("border-t", p.pay && !p.pay.is_active && "opacity-60")}
                >
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      <PersonAvatar name={p.name} path={p.avatar_path} size={30} />
                      <span>
                        <span className="block font-medium">{p.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {p.job_title ||
                            p.roles
                              .map((r) => (ACCESS_ROLES as Record<string, string>)[r] ?? r)
                              .join("، ")}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={p.pay?.base_salary ?? 0} zero="—" />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={p.pay?.allowance ?? 0} zero="—" />
                  </td>
                  <td className="px-3 py-2 text-end font-medium tabular-nums">
                    {p.pay?.commission_pct ? `${p.pay.commission_pct}%` : "—"}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {kinds.length === 0
                      ? "—"
                      : kinds.map(([k, v]) => (
                          <span
                            key={k}
                            className="me-1 inline-block rounded bg-muted px-1.5 py-0.5"
                          >
                            {SERVICE_KINDS.find((s) => s.key === k)?.label ?? k} {v}%
                          </span>
                        ))}
                  </td>
                  <td className="px-3 py-2 text-end">
                    {canEdit && (
                      <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>
                        <Pencil className="size-3.5" /> تعديل
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && <PayDialogEdit p={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function PayDialogEdit({ p, onClose }: { p: StaffRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [base, setBase] = useState(String(p.pay?.base_salary ?? ""));
  const [allowance, setAllowance] = useState(String(p.pay?.allowance ?? ""));
  const [pct, setPct] = useState(String(p.pay?.commission_pct ?? ""));
  const [byKind, setByKind] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(p.pay?.commission_by_kind ?? {}).map(([k, v]) => [k, String(v)]),
    ),
  );
  const [active, setActive] = useState(p.pay?.is_active ?? true);
  const [notes, setNotes] = useState(p.pay?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const n = (s: string) => Number(s.replace(/,/g, "")) || 0;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`مرتب وعمولة ${p.name}`}
      description="التعديل بيسري من الشهر اللي لسه ماتعتمدش. الحجوزات اللي اتصرفت عمولتها بتفضل بنسبتها القديمة."
      submitLabel="حفظ"
      busy={busy}
      wide
      onSubmit={async () => {
        setError("");
        setBusy(true);
        try {
          const kinds: Record<string, number> = {};
          for (const [k, v] of Object.entries(byKind)) if (v.trim() !== "") kinds[k] = n(v);
          await savePay({
            user: p.user_id,
            base: n(base),
            allowance: n(allowance),
            pct: n(pct),
            byKind: kinds,
            active,
            notes,
          });
          toast.success("اتحفظ");
          void qc.invalidateQueries({ queryKey: payrollKeys.all });
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر الحفظ");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          label="المرتب الشهري (جنيه)"
          type="number"
          dir="ltr"
          min={0}
          value={base}
          onChange={(e) => setBase(e.target.value)}
        />
        <TextField
          label="بدلات ثابتة كل شهر"
          type="number"
          dir="ltr"
          min={0}
          value={allowance}
          onChange={(e) => setAllowance(e.target.value)}
        />
        <TextField
          label="العمولة من ربح الحجز %"
          type="number"
          dir="ltr"
          min={0}
          max={100}
          step="0.5"
          value={pct}
          onChange={(e) => setPct(e.target.value)}
        />
      </div>
      <div>
        <div className="mb-1 text-xs font-medium text-muted-foreground">
          نسبة مختلفة لنوع خدمة (فاضي = النسبة العامة)
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SERVICE_KINDS.map((k) => (
            <label key={k.key} className="text-xs">
              {k.label}
              <input
                type="number"
                dir="ltr"
                min={0}
                max={100}
                step="0.5"
                placeholder={pct || "0"}
                value={byKind[k.key] ?? ""}
                onChange={(e) => setByKind((o) => ({ ...o, [k.key]: e.target.value }))}
                className="mt-0.5 h-9 w-full rounded-md border bg-background px-2 text-sm"
              />
            </label>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        بياخد مرتب الشهر ده (شيلها لو ساب الشغل — عمولاته اللي لسه مستحقة بتنزل برضه)
      </label>
      <TextField
        label="ملاحظات"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={500}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

// ───────────────────────── advances ─────────────────────────

function AdvancesPanel({
  rows,
  onNew,
}: {
  rows: (StaffRow["advances"][number] & { person: StaffRow })[];
  onNew: () => void;
}) {
  const sorted = useMemo(
    () =>
      [...rows].sort(
        (a, b) => Number(b.left > 0) - Number(a.left > 0) || (a.given_on < b.given_on ? 1 : -1),
      ),
    [rows],
  );
  const left = rows.reduce((x, r) => x + r.left, 0);
  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <span className="text-sm">
          الباقي على الموظفين: <b className="tabular-nums">{fmt(left)}</b> ج
        </span>
        <Button className="ms-auto" variant="outline" onClick={onNew}>
          <HandCoins className="size-4" /> سلفة جديدة
        </Button>
      </div>
      {sorted.length === 0 ? (
        <div className="vx-card px-4 py-10 text-center text-sm text-muted-foreground">
          مفيش سلف. السلفة بتتصرف من خزنة وبتتخصم من المرتب على أقساط شهرية لوحدها.
        </div>
      ) : (
        <div className="vx-card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">الموظف</th>
                <th className="px-3 py-2 text-start font-medium">التاريخ</th>
                <th className="px-3 py-2 text-end font-medium">السلفة</th>
                <th className="px-3 py-2 text-end font-medium">القسط الشهري</th>
                <th className="px-3 py-2 text-end font-medium">الباقي</th>
                <th className="px-3 py-2 text-start font-medium">السبب</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => (
                <tr key={a.id} className={cn("border-t", a.left <= 0 && "text-muted-foreground")}>
                  <td className="px-3 py-2 font-medium">{a.person.name}</td>
                  <td className="px-3 py-2">
                    {dateAr(a.given_on)}{" "}
                    <span className="text-xs text-muted-foreground" dir="ltr">
                      {a.ref}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={a.amount} />
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={a.installment} />
                  </td>
                  <td className="px-3 py-2 text-end font-semibold">
                    {a.left > 0 ? <Amount v={a.left} /> : <span className="text-good">خلصت</span>}
                  </td>
                  <td className="px-3 py-2 text-xs">{a.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function AdvanceDialog({
  people,
  boxes,
  user,
  onClose,
}: {
  people: StaffRow[];
  boxes: CashRow[];
  user: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [who, setWho] = useState(user);
  const [amount, setAmount] = useState("");
  const [inst, setInst] = useState("");
  const [cash, setCash] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [reason, setReason] = useState("");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const a = Number(amount) || 0;
  const i = Number(inst) || 0;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="سلفة لموظف"
      description="بتتصرف دلوقتي من الخزنة وبتتخصم من مرتباته الجاية قسط كل شهر."
      submitLabel="صرف السلفة"
      busy={busy}
      onSubmit={async () => {
        setError("");
        setBusy(true);
        try {
          if (!who) throw new Error("اختار الموظف");
          if (!cash) throw new Error("اختار الخزنة أو الحساب");
          const r = await giveAdvance({
            key,
            user: who,
            amount: a,
            installment: i,
            cash,
            date,
            reason,
            ref,
          });
          toast.success(`اتصرفت السلفة ${r.ref ?? ""}`);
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
        <SelectField label="الموظف" value={who} onChange={(e) => setWho(e.target.value)} required>
          <option value="">اختار</option>
          {people.map((p) => (
            <option key={p.user_id} value={p.user_id}>
              {p.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="من" value={cash} onChange={(e) => setCash(e.target.value)} required>
          <option value="">اختار الخزنة أو الحساب</option>
          {boxes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} — {fmt(Number(b.balance))} ج
            </option>
          ))}
        </SelectField>
        <TextField
          label="مبلغ السلفة (جنيه)"
          type="number"
          dir="ltr"
          min={0}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
        <TextField
          label="القسط الشهري"
          type="number"
          dir="ltr"
          min={0}
          value={inst}
          onChange={(e) => setInst(e.target.value)}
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
        <TextField
          label="رقم التحويل (اختياري)"
          dir="ltr"
          value={ref}
          onChange={(e) => setRef(e.target.value)}
        />
      </div>
      {a > 0 && i > 0 && (
        <p className="text-xs text-muted-foreground">هتخلص في {Math.ceil(a / i)} شهر.</p>
      )}
      <TextField
        label="السبب"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={500}
      />
      <FormError message={error} />
    </FormDialog>
  );
}
