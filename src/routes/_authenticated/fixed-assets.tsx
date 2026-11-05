import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, History, PackagePlus, Pencil, ShoppingCart, Trash2 } from "lucide-react";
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
import { Amount } from "@/features/ledger/components";
import { fmt } from "@/features/ledger/model";
import { monthLabel } from "@/features/kpis/model";
import { TabBar } from "@/features/finance-controls/components";
import {
  addOldAsset,
  assetKeys,
  buyAsset,
  disposeAsset,
  sellAsset,
  overviewQuery,
  registerExpense,
  saveClass,
  scheduleQuery,
  updateAsset,
} from "@/features/fixed-assets/api";
import {
  STATUS_LABEL,
  autoAccum,
  lastMonthEnd,
  lifeLabel,
  monthlyAmount,
  monthsLeft,
  totals,
  usedShare,
  type Asset,
  type AssetClass,
  type Overview,
  type Unregistered,
} from "@/features/fixed-assets/model";

// «الأصول الثابتة والإهلاك»: the asset register, straight-line depreciation posted by itself at the end of every
// month (6800 / 1590), old assets with their past depreciation, scrapping.
type Tab = "assets" | "months" | "classes";
const TABS: Record<Tab, string> = {
  assets: "الأصول",
  months: "الإهلاك الشهري",
  classes: "أنواع الأصول وأعمارها",
};

export const Route = createFileRoute("/_authenticated/fixed-assets")({
  validateSearch: (s: Record<string, unknown>) =>
    typeof s["tab"] === "string" && s["tab"] in TABS ? { tab: s["tab"] as Tab } : {},
  head: () => ({
    meta: [
      { title: "الأصول الثابتة — Valley X" },
      { name: "description", content: "سجل الأصول الثابتة والإهلاك الشهري." },
    ],
  }),
  component: AssetsPage,
});

type CashRow = {
  id: string;
  name: string;
  code: string;
  currency: string;
  balance: number;
  is_active: boolean;
};
type Dialog =
  | { kind: "buy" }
  | { kind: "old" }
  | { kind: "register"; doc: Unregistered }
  | { kind: "view"; id: string }
  | { kind: "edit"; asset: Asset }
  | { kind: "dispose"; asset: Asset }
  | null;

function AssetsPage() {
  const { allows } = useAuth();
  const canView = allows("finance.view");
  const q = useQuery({ ...overviewQuery, enabled: canView });
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = s.tab ?? "assets";
  const [dlg, setDlg] = useState<Dialog>(null);
  const [show, setShow] = useState<"active" | "all">("active");
  if (!canView) return <NoAccess what="الأصول الثابتة" />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const d = q.data;
  const t = totals(d.assets);
  const rows = d.assets.filter((a) => show === "all" || a.status === "active");

  return (
    <>
      <PageHeader
        title="الأصول الثابتة"
        description="الأجهزة والأثاث والعربيات اللي الشركة بتملكها. الإهلاك بقسط ثابت وبيتسجل لوحده في الدفاتر آخر كل شهر."
        actions={
          d.can_manage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setDlg({ kind: "old" })}>
                <Archive className="size-4" /> أصل موجود قبل السيستم
              </Button>
              <Button onClick={() => setDlg({ kind: "buy" })}>
                <ShoppingCart className="size-4" /> شراء أصل
              </Button>
            </div>
          )
        }
      />

      {d.unregistered.length > 0 && (
        <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <div className="mb-2 font-medium text-amber-900">
            {d.unregistered.length === 1
              ? "فيه مشتريات أصول من «المصروفات» لسه متسجلتش كأصل — مش هتتهلك غير لما تتسجل:"
              : `فيه ${d.unregistered.length} مشتريات أصول من «المصروفات» لسه متسجلتش كأصل — مش هتتهلك غير لما تتسجل:`}
          </div>
          <ul className="space-y-1.5">
            {d.unregistered.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span dir="ltr" className="text-xs text-muted-foreground">
                  {u.ref}
                </span>
                <span>{u.category}</span>
                <span className="text-muted-foreground">{u.notes || u.payee}</span>
                <span className="text-muted-foreground">{dateAr(u.date)}</span>
                <Amount v={u.amount} className="font-semibold" />
                {d.can_manage && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ms-auto"
                    onClick={() => setDlg({ kind: "register", doc: u })}
                  >
                    <PackagePlus className="size-3.5" /> سجّله أصل
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label={`تكلفة الأصول (${t.count})`} value={t.cost} />
        <Card label="اتهلك لحد دلوقتي" value={-t.accum} tone="bad" />
        <Card label="القيمة الدفترية" value={t.book} strong />
        <Card label="إهلاك الشهر الجاي" value={t.monthly} hint="بيتسجل لوحده آخر الشهر" />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <TabBar tabs={TABS} value={tab} onChange={(x) => void navigate({ search: { tab: x } })} />
        {tab === "assets" && d.assets.some((a) => a.status !== "active") && (
          <label className="ms-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={show === "all"}
              onChange={(e) => setShow(e.target.checked ? "all" : "active")}
            />
            اعرض اللي اتشالت أو اتلغت
          </label>
        )}
      </div>

      {tab === "assets" && (
        <AssetsTable
          rows={rows}
          onOpen={(id) => setDlg({ kind: "view", id })}
          canManage={d.can_manage}
          onBuy={() => setDlg({ kind: "buy" })}
          onOld={() => setDlg({ kind: "old" })}
        />
      )}
      {tab === "months" && <MonthsTable data={d} />}
      {tab === "classes" && <ClassesPanel classes={d.classes} canManage={d.can_manage} />}

      {dlg?.kind === "buy" && <BuyDialog data={d} onClose={() => setDlg(null)} />}
      {dlg?.kind === "old" && <OldDialog data={d} onClose={() => setDlg(null)} />}
      {dlg?.kind === "register" && (
        <RegisterDialog data={d} doc={dlg.doc} onClose={() => setDlg(null)} />
      )}
      {dlg?.kind === "view" && (
        <ViewDialog
          id={dlg.id}
          canManage={d.can_manage}
          onClose={() => setDlg(null)}
          onEdit={(a) => setDlg({ kind: "edit", asset: a })}
          onDispose={(a) => setDlg({ kind: "dispose", asset: a })}
        />
      )}
      {dlg?.kind === "edit" && (
        <EditDialog
          data={d}
          asset={dlg.asset}
          onClose={() => setDlg({ kind: "view", id: dlg.asset.id })}
        />
      )}
      {dlg?.kind === "dispose" && (
        <DisposeDialog asset={dlg.asset} today={d.today} onClose={() => setDlg(null)} />
      )}
    </>
  );
}

function Card({
  label,
  value,
  tone,
  strong,
  hint,
}: {
  label: string;
  value: number;
  tone?: "bad";
  strong?: boolean;
  hint?: string;
}) {
  return (
    <div className={cn("vx-card p-4", strong && "border-primary/40 bg-lime/15")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-1 text-xl font-semibold tabular-nums",
          tone === "bad" && value !== 0 && "text-bad",
        )}
        dir="ltr"
      >
        {fmt(value)}
      </div>
      <div className="text-xs text-muted-foreground">جنيه{hint ? ` · ${hint}` : ""}</div>
    </div>
  );
}

function AssetsTable({
  rows,
  onOpen,
  canManage,
  onBuy,
  onOld,
}: {
  rows: Asset[];
  onOpen: (id: string) => void;
  canManage: boolean;
  onBuy: () => void;
  onOld: () => void;
}) {
  if (rows.length === 0)
    return (
      <div className="vx-card px-4 py-10 text-center text-sm text-muted-foreground">
        <p>مفيش أصول متسجلة.</p>
        {canManage && (
          <p className="mt-3 flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={onOld}>
              سجّل الأصول اللي عندك (لابتوبات، أثاث، عربيات)
            </Button>
            <Button onClick={onBuy}>شراء أصل جديد</Button>
          </p>
        )}
      </div>
    );
  return (
    <div className="vx-card overflow-x-auto">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-start font-medium">الأصل</th>
            <th className="px-3 py-2 text-start font-medium">النوع</th>
            <th className="px-3 py-2 text-start font-medium">من</th>
            <th className="px-3 py-2 text-end font-medium">التكلفة</th>
            <th className="px-3 py-2 text-start font-medium">اتهلك</th>
            <th className="px-3 py-2 text-end font-medium">القيمة الدفترية</th>
            <th className="px-3 py-2 text-end font-medium">كل شهر</th>
            <th className="px-3 py-2 text-start font-medium">مع مين</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const share = usedShare(a);
            return (
              <tr
                key={a.id}
                className={cn(
                  "cursor-pointer border-t hover:bg-lime/10",
                  a.status !== "active" && "text-muted-foreground",
                )}
                onClick={() => onOpen(a.id)}
              >
                <td className="px-3 py-2">
                  <span className="block font-medium">{a.name}</span>
                  <span className="text-xs text-muted-foreground" dir="ltr">
                    {a.code}
                    {a.serial ? ` · ${a.serial}` : ""}
                  </span>
                  {a.status !== "active" && (
                    <span className="ms-2 rounded bg-muted px-1.5 py-0.5 text-xs">
                      {STATUS_LABEL[a.status]}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">{a.category}</td>
                <td className="px-3 py-2">
                  {dateAr(a.in_service)}
                  <span className="block text-xs text-muted-foreground">
                    عمره {lifeLabel(a.life_months)}
                  </span>
                </td>
                <td className="px-3 py-2 text-end">
                  <Amount v={a.cost} />
                </td>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2">
                    <span className="h-1.5 w-20 overflow-hidden rounded bg-muted">
                      <span
                        className="block h-full bg-primary"
                        style={{ width: `${Math.round(share * 100)}%` }}
                      />
                    </span>
                    <span className="text-xs tabular-nums">{Math.round(share * 100)}%</span>
                  </span>
                </td>
                <td className="px-3 py-2 text-end font-semibold">
                  <Amount v={a.book_value} zero="—" />
                </td>
                <td className="px-3 py-2 text-end">
                  <Amount v={a.next_amount} zero="—" />
                </td>
                <td className="px-3 py-2 text-xs">
                  {a.custodian ?? "—"}
                  {a.location && <span className="block text-muted-foreground">{a.location}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MonthsTable({ data }: { data: Overview }) {
  if (data.months.length === 0)
    return (
      <div className="vx-card px-4 py-10 text-center text-sm text-muted-foreground">
        لسه ما اتسجلش إهلاك. أول ما شهر يخلص، إهلاكه بيتسجل لوحده بتاريخ آخر يوم فيه (من حساب 6800
        «إهلاك» لـ 1590 «مجمع الإهلاك»).
      </div>
    );
  return (
    <div className="vx-card overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-start font-medium">الشهر</th>
            <th className="px-3 py-2 text-end font-medium">عدد الأصول</th>
            <th className="px-3 py-2 text-end font-medium">الإهلاك</th>
            <th className="px-3 py-2 text-start font-medium">القيد</th>
          </tr>
        </thead>
        <tbody>
          {data.months.map((m) => (
            <tr key={m.month} className="border-t">
              <td className="px-3 py-2 font-medium">{monthLabel(m.month)}</td>
              <td className="px-3 py-2 text-end tabular-nums">{m.assets}</td>
              <td className="px-3 py-2 text-end font-semibold">
                <Amount v={m.amount} />
              </td>
              <td className="px-3 py-2 text-xs" dir="ltr">
                {m.entry_ref ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ClassesPanel({ classes, canManage }: { classes: AssetClass[]; canManage: boolean }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <>
      <p className="mb-3 text-xs text-muted-foreground">
        العمر الافتراضي بيتحط لوحده لما تسجّل أصل جديد من النوع ده، وتقدر تغيّره لكل أصل لوحده.
        لإضافة نوع جديد ضيف حساب تحت «الأصول الثابتة» (15) من «دليل الحسابات».
      </p>
      <div className="vx-card divide-y">
        {classes.map((c) => {
          const v = edit[c.account_id] ?? String(c.life_months);
          const changed = Number(v) !== c.life_months;
          return (
            <div key={c.account_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-48 font-medium">{c.name}</span>
              <span className="text-xs text-muted-foreground" dir="ltr">
                {c.code}
              </span>
              <span className="ms-auto flex items-center gap-2 text-sm">
                {canManage ? (
                  <>
                    <input
                      type="number"
                      dir="ltr"
                      min={1}
                      max={600}
                      value={v}
                      onChange={(e) => setEdit((o) => ({ ...o, [c.account_id]: e.target.value }))}
                      className="h-9 w-20 rounded-md border bg-background px-2 text-sm"
                      aria-label={`عمر ${c.name} بالشهور`}
                    />
                    <span className="w-28 text-muted-foreground">
                      شهر ({lifeLabel(Number(v) || 1)})
                    </span>
                    <Button
                      size="sm"
                      variant={changed ? "default" : "ghost"}
                      disabled={!changed || busy === c.account_id}
                      onClick={async () => {
                        setBusy(c.account_id);
                        try {
                          await saveClass(c.account_id, Number(v));
                          toast.success("اتحفظ");
                          void qc.invalidateQueries({ queryKey: assetKeys.all });
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      حفظ
                    </Button>
                  </>
                ) : (
                  <span>{lifeLabel(c.life_months)}</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ───────────────────────── dialogs ─────────────────────────

type Fields = {
  name: string;
  account: string;
  life: string;
  salvage: string;
  serial: string;
  location: string;
  custodian: string;
  notes: string;
};
const n = (s: string) => Number(String(s).replace(/,/g, "")) || 0;

function useFields(init: Partial<Fields>) {
  const [f, setF] = useState<Fields>({
    name: "",
    account: "",
    life: "",
    salvage: "",
    serial: "",
    location: "",
    custodian: "",
    notes: "",
    ...init,
  });
  const set = (k: keyof Fields) => (e: { target: { value: string } }) =>
    setF((o) => ({ ...o, [k]: e.target.value }));
  return { f, setF, set };
}

function CommonFields({
  f,
  set,
  setF,
  data,
  fixedClass,
}: {
  f: Fields;
  set: (k: keyof Fields) => (e: { target: { value: string } }) => void;
  setF: (u: (o: Fields) => Fields) => void;
  data: Overview;
  fixedClass?: string;
}) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="اسم الأصل"
          value={f.name}
          onChange={set("name")}
          maxLength={200}
          required
        />
        {fixedClass ? (
          <TextField label="النوع" value={fixedClass} disabled />
        ) : (
          <SelectField
            label="النوع"
            value={f.account}
            required
            onChange={(e) => {
              const c = data.classes.find((x) => x.account_id === e.target.value);
              setF((o) => ({
                ...o,
                account: e.target.value,
                life: c ? String(c.life_months) : o.life,
              }));
            }}
          >
            <option value="">اختار</option>
            {data.classes.map((c) => (
              <option key={c.account_id} value={c.account_id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          label="العمر بالشهور"
          type="number"
          dir="ltr"
          min={1}
          max={600}
          value={f.life}
          onChange={set("life")}
          required
          hint={n(f.life) > 0 ? lifeLabel(n(f.life)) : undefined}
        />
        <TextField
          label="قيمة الخردة في الآخر (اختياري)"
          type="number"
          dir="ltr"
          min={0}
          value={f.salvage}
          onChange={set("salvage")}
          placeholder="0"
        />
        <TextField
          label="سيريال / رقم اللوحة (اختياري)"
          dir="ltr"
          value={f.serial}
          onChange={set("serial")}
          maxLength={120}
        />
        <TextField
          label="مكانه (اختياري)"
          value={f.location}
          onChange={set("location")}
          maxLength={120}
        />
        <SelectField label="مع مين (اختياري)" value={f.custodian} onChange={set("custodian")}>
          <option value="">—</option>
          {data.staff.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
        <TextField label="ملاحظات" value={f.notes} onChange={set("notes")} maxLength={1000} />
      </div>
    </>
  );
}

const details = (f: Fields) => ({
  serial: f.serial,
  location: f.location,
  custodian: f.custodian || null,
  notes: f.notes,
});

function Preview({ cost, f }: { cost: number; f: Fields }) {
  const m = monthlyAmount(cost, n(f.salvage), n(f.life));
  if (!m) return null;
  return (
    <p className="rounded-md bg-muted/60 px-3 py-2 text-sm">
      هيتهلك <b className="tabular-nums">{fmt(m)}</b> ج كل شهر لمدة {lifeLabel(n(f.life))}، وأول
      إهلاك بيتسجل آخر شهر الشراء.
    </p>
  );
}

function BuyDialog({ data, onClose }: { data: Overview; onClose: () => void }) {
  const qc = useQueryClient();
  const cash = useQuery(accountSummaryQuery);
  const boxes = ((cash.data ?? []) as unknown as CashRow[]).filter(
    (a) => a.is_active && a.currency === "EGP" && !a.code.startsWith("NET-"),
  );
  const [key] = useState(newKey);
  const { f, setF, set } = useFields({});
  const [amount, setAmount] = useState("");
  const [box, setBox] = useState("");
  const [date, setDate] = useState(todayCairo());
  const [payee, setPayee] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="شراء أصل"
      description="بيتصرف الفلوس من الخزنة أو البنك ويتسجل الأصل في نفس الخطوة."
      submitLabel="تسجيل الشراء"
      busy={busy}
      wide
      onSubmit={async () => {
        setError("");
        if (!f.account) return setError("اختار نوع الأصل");
        if (!box) return setError("اختار الخزنة أو الحساب");
        setBusy(true);
        try {
          const r = await buyAsset({
            key,
            cash: box,
            account: f.account,
            name: f.name,
            amount: n(amount),
            date,
            life: n(f.life),
            salvage: n(f.salvage),
            payee,
            ...details(f),
          });
          toast.success(`اتسجل ${r.code} — سند ${r.document_ref}`);
          void qc.invalidateQueries();
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر التسجيل");
        } finally {
          setBusy(false);
        }
      }}
    >
      <CommonFields f={f} set={set} setF={setF} data={data} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="سعر الشراء (جنيه)"
          type="number"
          dir="ltr"
          min={0}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
        <TextField
          label="تاريخ الشراء"
          type="date"
          dir="ltr"
          value={date}
          max={todayCairo()}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <SelectField label="اتدفع من" value={box} onChange={(e) => setBox(e.target.value)} required>
          <option value="">اختار الخزنة أو الحساب</option>
          {boxes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} — {fmt(Number(b.balance))} ج
            </option>
          ))}
        </SelectField>
        <TextField
          label="اشتريناه من (اختياري)"
          value={payee}
          onChange={(e) => setPayee(e.target.value)}
          maxLength={200}
        />
      </div>
      <Preview cost={n(amount)} f={f} />
      <FormError message={error} />
    </FormDialog>
  );
}

function RegisterDialog({
  data,
  doc,
  onClose,
}: {
  data: Overview;
  doc: Unregistered;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const life = data.classes.find((c) => c.account_id === doc.account_id)?.life_months ?? 60;
  const { f, setF, set } = useFields({
    account: doc.account_id,
    life: String(life),
    name: doc.notes,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`تسجيل أصل من المصروف ${doc.ref}`}
      description={`${doc.category} · ${fmt(doc.amount)} ج · ${dateAr(doc.date)}. الفلوس اتصرفت خلاص؛ هنا بنكمّل بيانات الأصل عشان يتهلك.`}
      submitLabel="تسجيل الأصل"
      busy={busy}
      wide
      onSubmit={async () => {
        setError("");
        setBusy(true);
        try {
          const r = await registerExpense({
            doc: doc.id,
            name: f.name,
            life: n(f.life),
            salvage: n(f.salvage),
            ...details(f),
          });
          toast.success(`اتسجل ${r.code}`);
          void qc.invalidateQueries({ queryKey: assetKeys.all });
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر التسجيل");
        } finally {
          setBusy(false);
        }
      }}
    >
      <CommonFields f={f} set={set} setF={setF} data={data} fixedClass={doc.category} />
      <Preview cost={doc.amount} f={f} />
      <FormError message={error} />
    </FormDialog>
  );
}

function OldDialog({ data, onClose }: { data: Overview; onClose: () => void }) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const { f, setF, set } = useFields({});
  const [cost, setCost] = useState("");
  const [date, setDate] = useState("");
  const [accum, setAccum] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const today = data.today;
  const auto = autoAccum(n(cost), n(f.salvage), n(f.life), date, today);
  const acc = accum === null ? auto : n(accum);
  const left = monthsLeft(n(f.life), date, today);
  const book = n(cost) - acc;
  const monthly = left > 0 ? (n(cost) - n(f.salvage) - acc) / left : 0;
  const asOf = lastMonthEnd(today);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="أصل موجود قبل السيستم"
      description="لابتوب أو أثاث أو عربية الشركة بتملكها من قبل كده. بنسجّل تكلفته والإهلاك اللي اتعمل عليه لحد آخر الشهر اللي فات، ومن الشهر ده الإهلاك بيكمل لوحده."
      submitLabel="تسجيل الأصل"
      busy={busy}
      wide
      onSubmit={async () => {
        setError("");
        if (!f.account) return setError("اختار نوع الأصل");
        if (!date) return setError("اكتب تاريخ الشراء");
        setBusy(true);
        try {
          const r = await addOldAsset({
            key,
            account: f.account,
            name: f.name,
            cost: n(cost),
            inService: date,
            life: n(f.life),
            salvage: n(f.salvage),
            accum: accum === null ? null : n(accum),
            ...details(f),
          });
          toast.success(`اتسجل ${r.code}`);
          void qc.invalidateQueries();
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر التسجيل");
        } finally {
          setBusy(false);
        }
      }}
    >
      <CommonFields f={f} set={set} setF={setF} data={data} />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          label="اتشرى بكام (جنيه)"
          type="number"
          dir="ltr"
          min={0}
          value={cost}
          onChange={(e) => setCost(e.target.value)}
          required
        />
        <TextField
          label="تاريخ الشراء"
          type="date"
          dir="ltr"
          value={date}
          max={today}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <TextField
          label={`اتهلك لحد ${dateAr(asOf)}`}
          type="number"
          dir="ltr"
          min={0}
          value={accum ?? String(auto)}
          onChange={(e) => setAccum(e.target.value)}
          hint={accum === null ? "محسوب بقسط ثابت — غيّره لو المحاسب عنده رقم تاني" : undefined}
          disabled={!date || date > asOf}
        />
      </div>
      {n(cost) > 0 && n(f.life) > 0 && date && (
        <p className="rounded-md bg-muted/60 px-3 py-2 text-sm">
          قيمته الدفترية دلوقتي <b className="tabular-nums">{fmt(book)}</b> ج
          {left > 0 && monthly > 0 ? (
            <>
              {" "}
              — وهيكمل يتهلك <b className="tabular-nums">
                {fmt(Math.round(monthly * 100) / 100)}
              </b>{" "}
              ج كل شهر لمدة {left} شهر.
            </>
          ) : (
            <> — خلص عمره، مش هيتهلك تاني.</>
          )}
        </p>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

function ViewDialog({
  id,
  canManage,
  onClose,
  onEdit,
  onDispose,
}: {
  id: string;
  canManage: boolean;
  onClose: () => void;
  onEdit: (a: Asset) => void;
  onDispose: (a: Asset) => void;
}) {
  const q = useQuery(scheduleQuery(id));
  const a = q.data?.asset;
  const [all, setAll] = useState(false);
  const rows = useMemo(() => q.data?.rows ?? [], [q.data]);
  const posted = rows.filter((r) => r.posted);
  const coming = rows.filter((r) => !r.posted);
  const shown = all ? coming : coming.slice(0, 6);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={a ? `${a.name}` : "الأصل"}
      {...(a ? { description: `${a.code} · ${a.category}` } : {})}
      submitLabel="إغلاق"
      onSubmit={onClose}
      wide
    >
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !a ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <Item
              k="الحالة"
              v={
                STATUS_LABEL[a.status] +
                (a.disposed_on ? ` ${dateAr(a.disposed_on)} — ${a.disposal_reason}` : "")
              }
            />
            <Item
              k={a.source === "opening" ? "اتشرى (قبل السيستم)" : "اتشرى"}
              v={
                <>
                  {dateAr(a.in_service)}
                  {a.document_ref && (
                    <span className="block text-xs text-muted-foreground" dir="ltr">
                      {a.document_ref}
                    </span>
                  )}
                </>
              }
            />
            <Item k="العمر" v={`${lifeLabel(a.life_months)} — لحد ${dateAr(a.ends_on)}`} />
            <Item k="التكلفة" v={`${fmt(a.cost)} ج`} />
            <Item k="اتهلك" v={`${fmt(a.accum)} ج`} />
            <Item k="القيمة الدفترية" v={`${fmt(a.book_value)} ج`} />
            {a.sale_price ? (
              <Item
                k="اتباع بـ"
                v={`${fmt(a.sale_price)} ج${a.sale_ref ? ` · ${a.sale_ref}` : ""}`}
              />
            ) : null}
            {a.salvage > 0 && <Item k="قيمة الخردة" v={`${fmt(a.salvage)} ج`} />}
            {a.serial && <Item k="سيريال" v={a.serial} />}
            {(a.custodian || a.location) && (
              <Item k="مع / في" v={[a.custodian, a.location].filter(Boolean).join(" — ")} />
            )}
            {a.notes && <Item k="ملاحظات" v={a.notes} />}
          </dl>
          {a.source === "opening" && a.opening_accum > 0 && (
            <p className="text-xs text-muted-foreground">
              منهم {fmt(a.opening_accum)} ج إهلاك قبل السيستم لحد{" "}
              {a.opening_as_of ? dateAr(a.opening_as_of) : ""}.
            </p>
          )}
          <section>
            <h3 className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <History className="size-3.5" /> جدول الإهلاك
            </h3>
            {rows.length === 0 ? (
              <p className="text-xs text-muted-foreground">لسه مفيش.</p>
            ) : (
              <div className="max-h-72 overflow-auto rounded-md border">
                <table className="w-full text-xs">
                  <tbody>
                    {posted.map((r, i) => (
                      <tr key={`p${i}`} className="border-t first:border-t-0">
                        <td className="px-3 py-1.5">
                          {r.kind === "reversal"
                            ? "عكس الإهلاك (الشراء اتلغى)"
                            : monthLabel(r.month)}
                        </td>
                        <td className="px-3 py-1.5 text-end">
                          <Amount v={r.amount} />
                        </td>
                        <td className="px-3 py-1.5 text-good">
                          اتسجل{" "}
                          <span dir="ltr" className="text-muted-foreground">
                            {r.entry_ref}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {shown.map((r) => (
                      <tr key={r.month} className="border-t text-muted-foreground first:border-t-0">
                        <td className="px-3 py-1.5">{monthLabel(r.month)}</td>
                        <td className="px-3 py-1.5 text-end">
                          <Amount v={r.amount} />
                        </td>
                        <td className="px-3 py-1.5">جاي</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {coming.length > shown.length && (
                  <button
                    type="button"
                    className="w-full border-t py-1.5 text-xs text-primary hover:underline"
                    onClick={() => setAll(true)}
                  >
                    اعرض الـ {coming.length - shown.length} شهر الباقيين
                  </button>
                )}
              </div>
            )}
          </section>
          {canManage && a.status === "active" && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => onEdit(a)}>
                <Pencil className="size-4" /> تعديل
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="text-bad"
                onClick={() => onDispose(a)}
              >
                <Trash2 className="size-4" /> بيع أو استبعاد
              </Button>
            </div>
          )}
        </>
      )}
    </FormDialog>
  );
}

function Item({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="font-medium">{v}</dd>
    </div>
  );
}

function EditDialog({
  data,
  asset,
  onClose,
}: {
  data: Overview;
  asset: Asset;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { f, setF, set } = useFields({
    name: asset.name,
    account: asset.account_id,
    life: String(asset.life_months),
    salvage: asset.salvage ? String(asset.salvage) : "",
    serial: asset.serial,
    location: asset.location,
    custodian: asset.custodian_id ?? "",
    notes: asset.notes,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lifeChanged = n(f.life) !== asset.life_months || n(f.salvage) !== asset.salvage;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`تعديل ${asset.code}`}
      submitLabel="حفظ"
      busy={busy}
      wide
      onSubmit={async () => {
        setError("");
        setBusy(true);
        try {
          await updateAsset({
            id: asset.id,
            name: f.name,
            life: n(f.life),
            salvage: n(f.salvage),
            ...details(f),
          });
          toast.success("اتحفظ");
          void qc.invalidateQueries({ queryKey: assetKeys.all });
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر الحفظ");
        } finally {
          setBusy(false);
        }
      }}
    >
      <CommonFields f={f} set={set} setF={setF} data={data} fixedClass={asset.category} />
      {lifeChanged && (
        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-900">
          الشهور اللي اتسجلت مش هتتغير؛ اللي فاضل من التكلفة هيتوزع على باقي العمر الجديد من الشهر
          الجاي.
        </p>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}

function DisposeDialog({
  asset,
  today,
  onClose,
}: {
  asset: Asset;
  today: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const cash = useQuery(accountSummaryQuery);
  const boxes = ((cash.data ?? []) as unknown as CashRow[]).filter(
    (a) => a.is_active && a.currency === "EGP" && !a.code.startsWith("NET-"),
  );
  const [key] = useState(newKey);
  const [mode, setMode] = useState<"sell" | "scrap">("sell");
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [price, setPrice] = useState("");
  const [box, setBox] = useState("");
  const [buyer, setBuyer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const min =
    asset.last_month && asset.last_month > asset.in_service ? asset.last_month : asset.in_service;
  const p = Number(price.replace(/,/g, "")) || 0;
  // this month's depreciation is still to come; the gain/loss here is a guide, the server has the final one
  const book = asset.book_value - asset.next_amount;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={mode === "sell" ? `بيع ${asset.name}` : `استبعاد ${asset.name}`}
      description={
        mode === "sell"
          ? "الأصل بيتهلك لحد شهر البيع، والفلوس بتدخل الخزنة أو البنك. الفرق بين السعر والقيمة الدفترية ربح (4920) أو خسارة (6850). مينفعش يترجع."
          : "لو اتكهن أو اتكسر أو ضاع. الأصل بيتهلك لحد شهر الاستبعاد، وباقي قيمته الدفترية بتتسجل خسارة (6850). مينفعش يترجع."
      }
      submitLabel={mode === "sell" ? "تسجيل البيع" : "استبعاد"}
      destructive
      busy={busy}
      onSubmit={async () => {
        setError("");
        if (mode === "sell" && !box)
          return setError("اختار الخزنة أو الحساب اللي دخلت عليه الفلوس");
        if (mode === "sell" && !(p > 0)) return setError("اكتب سعر البيع");
        setBusy(true);
        try {
          if (mode === "sell") {
            const r = await sellAsset({
              key,
              id: asset.id,
              date,
              price: p,
              cash: box,
              buyer,
              notes: reason,
            });
            const g = Number(r.gain);
            toast.success(
              `اتباع — ${g >= 0 ? "ربح" : "خسارة"} ${fmt(Math.abs(g))} ج · سند ${r.document_ref}`,
            );
          } else {
            const r = await disposeAsset(asset.id, date, reason);
            toast.success(`اتشال — خسارة ${fmt(Number(r.book_value))} ج`);
          }
          void qc.invalidateQueries();
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذر التسجيل");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
        {(
          [
            ["sell", "اتباع بفلوس"],
            ["scrap", "اتكهن / ضاع"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setMode(k)}
            className={cn(
              "flex-1 rounded-md px-3 py-1.5",
              mode === k ? "bg-card font-semibold shadow-sm" : "text-muted-foreground",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="التاريخ"
          type="date"
          dir="ltr"
          value={date}
          min={min}
          max={today}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        {mode === "sell" ? (
          <>
            <TextField
              label="سعر البيع (جنيه)"
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
            />
            <SelectField
              label="الفلوس دخلت على"
              value={box}
              onChange={(e) => setBox(e.target.value)}
              required
            >
              <option value="">اختار الخزنة أو الحساب</option>
              {boxes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectField>
            <TextField
              label="المشتري (اختياري)"
              value={buyer}
              onChange={(e) => setBuyer(e.target.value)}
              maxLength={200}
            />
            <TextField
              label="ملاحظات (اختياري)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
            />
          </>
        ) : (
          <TextField
            label="السبب"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            required
            placeholder="اتكسر ومش بيتصلح"
          />
        )}
      </div>
      {mode === "sell" && p > 0 && (
        <p className="rounded-md bg-muted/60 px-3 py-2 text-sm">
          القيمة الدفترية حوالي <b className="tabular-nums">{fmt(book)}</b> ج بعد إهلاك الشهر ده →{" "}
          {p >= book ? "ربح" : "خسارة"} حوالي{" "}
          <b className="tabular-nums">{fmt(Math.abs(p - book))}</b> ج.
        </p>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}
