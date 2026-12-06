// «شيكات الموردين» and «دفاتر الشيكات» (owner 2026-11-30, phase 2): finance writes our cheque from a registered book
// (or endorses a customer's cheque in hand), the GM approves, and the supplier's due goes down only when it clears.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Ban,
  BookOpen,
  CheckCircle2,
  FileText,
  Gavel,
  Plus,
  Printer,
  RotateCcw,
  Search,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading } from "@/components/app/ui";
import { useAuth } from "@/lib/auth";
import { ActionDialog } from "@/features/operations/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { activeAccountsQuery } from "@/features/finance/api";
import { todayCairo } from "@/features/finance/model";
import { useDebounced } from "@/features/master-data/components";
import { gmKeys } from "@/features/gm/api";
import { chqKeys, type Cheque } from "./api";
import {
  addChequeBook,
  bounceSupplierCheque,
  cancelSupplierCheque,
  chequeBooksQuery,
  clearSupplierCheque,
  closeChequeBook,
  decideSupplierBounce,
  decideSupplierCheque,
  endorseCheque,
  findSuppliers,
  issueSupplierCheque,
  scqKeys,
  supplierChequesQuery,
  supplierTargetsQuery,
  voidLeaf,
  type BounceWay,
  type ChequeBook,
  type SupplierCheque,
  type SupplierChequeStatus,
} from "./supplier-api";
import { BOUNCE_WAY_LABEL, bookRoom, SCQ_STATUS_LABEL, SCQ_STATUS_TONE } from "./model";
import { ChequeLeafDialog, HandoverReceiptDialog } from "./SupplierChequePrint";

const TONE: Record<string, string> = {
  info: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  good: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  bad: "bg-red-500/12 text-red-700 dark:text-red-300",
  muted: "bg-muted text-muted-foreground",
};

export function useSupplierChequeRights() {
  const { allows } = useAuth();
  return {
    manage: allows("supplier_payments.create"),
    gm: allows("transfer_requests.approve"),
    view:
      allows("supplier_payments.create") ||
      allows("transfer_requests.approve") ||
      allows("finance.view"),
  };
}

function useRefresh() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      [scqKeys.all, chqKeys.all, gmKeys.inbox, ["fin"], ["hb"], ["rcv"]].map((k) =>
        qc.invalidateQueries({ queryKey: k as readonly unknown[] }),
      ),
    );
}

// ------------------------------------------------------------------ picking the supplier and what we pay
function SupplierPicker({
  value,
  onChange,
}: {
  value: { id: string; name: string } | null;
  onChange: (v: { id: string; name: string } | null) => void;
}) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300).trim();
  const hits = useQuery({
    queryKey: ["scq", "find", dq],
    queryFn: () => findSuppliers(dq),
    enabled: dq.length >= 2 && !value,
  });
  if (value)
    return (
      <div className="flex items-center gap-2 rounded-lg border p-2 text-sm">
        <b className="flex-1">{value.name}</b>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
          غيّر
        </Button>
      </div>
    );
  return (
    <div className="space-y-1">
      <label className="relative block">
        <Search className="absolute start-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="ps-8"
          placeholder="اسم المورد أو الكود أو التليفون"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      {(hits.data ?? []).length > 0 && (
        <ul className="max-h-48 overflow-auto rounded-lg border">
          {(hits.data ?? []).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full px-3 py-1.5 text-start text-sm hover:bg-muted"
                onClick={() => onChange({ id: p.id, name: p.name })}
              >
                {p.name} <span className="num text-xs text-muted-foreground">{p.code}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {dq.length >= 2 && hits.data && hits.data.length === 0 && (
        <p className="text-xs text-muted-foreground">مفيش مورد بالاسم ده</p>
      )}
    </div>
  );
}

/** The booking (or «حساب المورد كله») the cheque pays, in one currency. */
function TargetPick({
  party,
  currency,
  value,
  onChange,
}: {
  party: string;
  currency: string | null;
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useQuery(supplierTargetsQuery(party));
  const items = (t.data?.items ?? []).filter((x) => !currency || x.currency === currency);
  const cur = currency ?? items[0]?.currency ?? "";
  const all = t.data?.whole[cur] ?? 0;
  if (t.isLoading) return <Loading label="بنجيب اللي علينا للمورد" />;
  if (items.length === 0)
    return (
      <p className="text-sm text-bad">
        مفيش فلوس علينا للمورد ده{currency ? ` بـ ${currency}` : ""}.
      </p>
    );
  return (
    <label className="block space-y-1 text-sm">
      <span>عن إيه؟</span>
      <select
        className="h-9 w-full rounded-md border bg-background px-2"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">حساب المورد كله (أقدم حجز الأول) — متاح {formatMoney(all, cur)}</option>
        {items.map((x) => (
          <option key={x.reservation} value={x.reservation}>
            الحجز {x.ref} — علينا {formatMoney(x.owed, x.currency)} · متاح بشيك{" "}
            {formatMoney(x.room, x.currency)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function NewSupplierChequeDialog({
  party,
  onClose,
}: {
  party?: { id: string; name: string } | undefined;
  onClose: () => void;
}) {
  const refresh = useRefresh();
  const books = useQuery(chequeBooksQuery);
  const [sup, setSup] = useState<{ id: string; name: string } | null>(party ?? null);
  const active = (books.data ?? []).filter((b) => b.status === "active" && b.next);
  const [bookId, setBookId] = useState("");
  const book = active.find((b) => b.id === bookId) ?? active[0] ?? null;
  const [target, setTarget] = useState("");
  const [leaf, setLeaf] = useState("");
  const [amount, setAmount] = useState("");
  const [due, setDue] = useState(todayCairo());
  const [payee, setPayee] = useState("");
  const n = Number(amount) || 0;
  const left = book ? bookRoom(book) : 0;
  return (
    <ActionDialog
      title="شيك جديد لمورد"
      description="الشيك بيروح للمدير العام يوافق عليه، واللي علينا للمورد بيقل لما الشيك يتصرف من البنك بس."
      submitLabel="ابعته للمدير العام"
      needReason={false}
      reasonLabel="ملاحظة (اختياري)"
      submitDisabled={!sup || !book || n <= 0 || !due}
      extra={
        <div className="space-y-3">
          <SupplierPicker value={sup} onChange={(v) => setSup(v)} />
          {active.length === 0 ? (
            <p className="text-sm text-bad">مفيش دفتر شيكات شغال — سجّل دفتر من «دفاتر الشيكات».</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span>الدفتر</span>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2"
                  value={book?.id ?? ""}
                  onChange={(e) => {
                    setBookId(e.target.value);
                    setTarget("");
                  }}
                >
                  {active.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.account} ({b.currency}) — {b.first}…{b.last}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>رقم الشيك</span>
                <Input
                  className="num"
                  inputMode="numeric"
                  placeholder={book?.next ?? ""}
                  value={leaf}
                  onChange={(e) => setLeaf(e.target.value.replace(/\D/g, ""))}
                />
                <span className="block text-xs text-muted-foreground">
                  فاضي = الرقم الجاي ({book?.next})
                </span>
              </label>
            </div>
          )}
          {sup && book && (
            <TargetPick
              party={sup.id}
              currency={book.currency}
              value={target}
              onChange={setTarget}
            />
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span>المبلغ ({book?.currency ?? ""})</span>
              <Input
                className="num"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span>تاريخ الشيك</span>
              <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm">
              <span>يُصرف لأمر</span>
              <Input
                placeholder={sup?.name ?? ""}
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
              />
            </label>
          </div>
          {book && n > 0 && n > left && (
            <p className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">
              رصيد {book.account} دلوقتي {formatMoney(book.balance, book.currency)}، وعليه شيكات لسه
              ما اتصرفتش بـ {formatMoney(book.outstanding, book.currency)}. جهّز الفلوس قبل ميعاد
              الشيك.
            </p>
          )}
        </div>
      }
      onSubmit={async (note) => {
        const r = await issueSupplierCheque({
          party: sup!.id,
          reservation: target || null,
          book: book!.id,
          leaf,
          amount: n,
          due,
          payee,
          note,
        });
        toast.success(`الشيك رقم ${r.cheque_no} اتبعت للمدير العام`);
        await refresh();
      }}
      onClose={onClose}
    />
  );
}

/** Endorse a customer's cheque in the wallet to a supplier (finance → GM). */
export function EndorseDialog({ c, onClose }: { c: Cheque; onClose: () => void }) {
  const refresh = useRefresh();
  const [sup, setSup] = useState<{ id: string; name: string } | null>(null);
  const [target, setTarget] = useState("");
  return (
    <ActionDialog
      title={`تظهير شيك ${c.cheque_no} لمورد`}
      description={`${c.party} — ${formatMoney(c.amount, c.currency)} — ${c.bank} — تاريخه ${dateAr(c.due_date)}. مديونية العميل واللي علينا للمورد بيقلوا لما المورد يصرف الشيك؛ ولو ارتد بيرجعلنا والاتنين بيفضلوا زي ما هما.`}
      submitLabel="ابعته للمدير العام"
      needReason={false}
      reasonLabel="ملاحظة (اختياري)"
      submitDisabled={!sup}
      extra={
        <div className="space-y-3">
          <SupplierPicker value={sup} onChange={setSup} />
          {sup && (
            <TargetPick party={sup.id} currency={c.currency} value={target} onChange={setTarget} />
          )}
        </div>
      }
      onSubmit={async (note) => {
        await endorseCheque(c.id, sup!.id, target || null, note);
        toast.success("طلب التظهير اتبعت للمدير العام");
        await refresh();
      }}
      onClose={onClose}
    />
  );
}

/** «شيك للمورد» on the supplier page (finance only). */
export function SupplierChequeButton({ party }: { party: { id: string; name: string } }) {
  const r = useSupplierChequeRights();
  const [open, setOpen] = useState(false);
  if (!r.manage) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> شيك للمورد
      </Button>
      {open && <NewSupplierChequeDialog party={party} onClose={() => setOpen(false)} />}
    </>
  );
}

// ------------------------------------------------------------------ one supplier cheque's buttons
type Kind = "approve" | "reject" | "clear" | "bounce" | "cancel" | "decide" | "leaf" | "handover";

export function SupplierChequeActions({
  s,
  size = "sm",
}: {
  s: SupplierCheque;
  size?: "sm" | "default";
}) {
  const r = useSupplierChequeRights();
  const refresh = useRefresh();
  const [open, setOpen] = useState<Kind | null>(null);
  const [date, setDate] = useState(todayCairo());
  const b = (
    k: Kind,
    label: string,
    Icon: typeof Ban,
    variant: "default" | "outline" | "ghost" = "outline",
  ) => (
    <Button key={k} size={size} variant={variant} onClick={() => setOpen(k)}>
      <Icon className="size-4" /> {label}
    </Button>
  );
  const btns = [];
  if (s.status === "pending" && r.gm)
    btns.push(b("approve", "وافق", CheckCircle2, "default"), b("reject", "ارفض", XCircle));
  if (s.status === "issued" && r.manage)
    btns.push(b("clear", "اتصرف", CheckCircle2, "default"), b("bounce", "ارتد", RotateCcw));
  // a bounced cheque is the GM's to decide (owner 2026-12-01): present again / replace / transfer / close
  if (s.status === "bounced" && r.gm) btns.push(b("decide", "قرار الارتداد", Gavel, "default"));
  if ((s.status === "pending" || s.status === "issued") && r.manage)
    btns.push(b("cancel", s.kind === "endorsed" ? "رجع لينا" : "إلغاء", Ban, "ghost"));
  // the leaf printed on the bank's form (only once the GM approved it), and the paper the supplier signs when he takes it
  if (s.kind === "own" && s.status === "issued" && r.manage)
    btns.push(b("leaf", "اطبع الشيك", Printer, "ghost"));
  if ((s.status === "issued" || s.status === "cleared") && (r.manage || r.gm))
    btns.push(b("handover", "إيصال تسليم", FileText, "ghost"));
  const money = formatMoney(s.amount, s.currency);
  const dateField = (label: string) => (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
    </label>
  );
  return (
    <>
      <div className="flex flex-wrap gap-1.5">{btns}</div>
      {open === "approve" && (
        <ActionDialog
          title={`موافقة على ${s.kind === "endorsed" ? "تظهير" : ""} شيك ${s.cheque_no}`}
          description={`${s.party} — ${money}${s.booking ? ` — الحجز ${s.booking}` : ""}${s.kind === "endorsed" ? ` — شيك العميل ${s.customer ?? ""}` : ` — من ${s.account ?? ""}`}. اللي علينا للمورد بيقل لما يتصرف.`}
          submitLabel="موافق"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={async (n) => {
            await decideSupplierCheque(s.id, true, n);
            toast.success("وافقت — الحسابات تسلّم الشيك للمورد");
            await refresh();
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "reject" && (
        <ActionDialog
          title={`رفض شيك ${s.cheque_no}`}
          submitLabel="ارفض"
          destructive
          needReason
          onSubmit={async (n) => {
            await decideSupplierCheque(s.id, false, n);
            toast.success("اترفض");
            await refresh();
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "clear" && (
        <ActionDialog
          title={`${s.cheque_no} اتصرف`}
          description={
            s.kind === "own"
              ? `${money} بتخرج من ${s.account ?? "البنك"} كسند صرف للمورد ${s.party}، واللي علينا له بيقل.`
              : `المورد صرف شيك العميل: مديونية ${s.customer ?? "العميل"} بتقل ${money}، واللي علينا لـ ${s.party} بيقل بنفس المبلغ.`
          }
          submitLabel="اتصرف"
          extra={dateField("تاريخ الصرف")}
          onSubmit={async () => {
            const x = await clearSupplierCheque(s.id, date || null);
            toast.success(`اتصرف — سند ${x.document}${x.receipt ? ` + قبض ${x.receipt}` : ""}`);
            await refresh();
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "bounce" && (
        <ActionDialog
          title={`${s.cheque_no} ارتد`}
          description={
            s.kind === "own"
              ? "مفيش حاجة بتتسجل — اللي علينا للمورد بيفضل زي ما هو، والمدير العام بيقرر: يتقدّم تاني، شيك بديل، تحويل، أو يتقفل."
              : "شيك العميل بيرجعلنا «مرتد» والمدير العام بيقرر فيه؛ مديونية العميل واللي علينا للمورد بيفضلوا زي ما هما."
          }
          submitLabel="ارتد"
          destructive
          needReason
          reasonLabel="سبب الارتداد"
          extra={dateField("تاريخ الارتداد")}
          onSubmit={async (n) => {
            await bounceSupplierCheque(s.id, n, date || null);
            toast.success("اتسجل الارتداد");
            await refresh();
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "cancel" && (
        <ActionDialog
          title={
            s.kind === "endorsed"
              ? `شيك العميل ${s.cheque_no} رجع لينا`
              : `إلغاء الشيك ${s.cheque_no}`
          }
          description={
            s.kind === "endorsed"
              ? "شيك العميل بيرجع الحافظة."
              : "رقم الورقة بيفضل مستخدم في الدفتر (ملغي)، ومفيش حاجة بتتسجل في الحسابات."
          }
          submitLabel={s.kind === "endorsed" ? "رجّعه الحافظة" : "الغي الشيك"}
          destructive
          needReason
          onSubmit={async (n) => {
            await cancelSupplierCheque(s.id, n);
            toast.success("تم");
            await refresh();
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "decide" && <BounceDecideDialog s={s} onClose={() => setOpen(null)} />}
      {open === "leaf" && <ChequeLeafDialog s={s} onClose={() => setOpen(null)} />}
      {open === "handover" && <HandoverReceiptDialog s={s} onClose={() => setOpen(null)} />}
    </>
  );
}

const WAY_HINT: Record<BounceWay, string> = {
  represent:
    "نفس الشيك يتقدّم للبنك تاني (اختار التاريخ). لازم الفلوس تكون في الحساب — هيظهر في «توقع الكاش» يومها.",
  replace: "الشيك ده يتقفل، والحسابات تكتب شيك جديد من الدفتر (بيجيلك للموافقة زي أي شيك).",
  transfer: "الشيك يتقفل، والحسابات تعمل طلب تحويل للمورد بالمبلغ ده.",
  close: "الشيك يتقفل ومفيش بديل دلوقتي — اللي علينا للمورد بيفضل زي ما هو.",
};

/** The GM's decision on a bounced cheque (ours, or a customer's we endorsed). */
export function BounceDecideDialog({ s, onClose }: { s: SupplierCheque; onClose: () => void }) {
  const refresh = useRefresh();
  const ways: BounceWay[] =
    s.kind === "own"
      ? ["represent", "replace", "transfer", "close"]
      : ["replace", "transfer", "close"];
  const [way, setWay] = useState<BounceWay>(ways[0] as BounceWay);
  const [date, setDate] = useState(todayCairo());
  return (
    <ActionDialog
      title={`الشيك ${s.cheque_no} ارتد — قرارك`}
      description={`${s.party} — ${formatMoney(s.amount, s.currency)}${s.booking ? ` — الحجز ${s.booking}` : ""}${s.status_note ? ` — السبب: ${s.status_note}` : ""}${s.bounce_count > 1 ? ` — ارتد ${s.bounce_count} مرات` : ""}. مفيش فلوس اتحركت؛ اللي علينا للمورد لسه زي ما هو.`}
      submitLabel="احفظ القرار"
      needReason={false}
      reasonLabel="ملاحظة (اختياري)"
      extra={
        <div className="space-y-2 text-sm">
          <div className="grid gap-1.5 sm:grid-cols-2">
            {ways.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWay(w)}
                className={cn(
                  "rounded-lg border p-2 text-start",
                  way === w ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted",
                )}
              >
                <b>{BOUNCE_WAY_LABEL[w]}</b>
              </button>
            ))}
          </div>
          <p className="rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground">
            {WAY_HINT[way]}
          </p>
          {s.kind === "endorsed" && (
            <p className="text-xs text-muted-foreground">
              شيك العميل نفسه رجع «مرتد» وقراره من صفحة الشيكات (شيكات العملاء).
            </p>
          )}
          {way === "represent" && (
            <label className="block space-y-1">
              <span>يتقدّم يوم</span>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          )}
        </div>
      }
      onSubmit={async (n) => {
        await decideSupplierBounce(s.id, way, way === "represent" ? date || null : null, n);
        toast.success(`اتسجل: ${BOUNCE_WAY_LABEL[way]}`);
        await refresh();
      }}
      onClose={onClose}
    />
  );
}

// ------------------------------------------------------------------ the list
const TABS: { key: string; label: string }[] = [
  { key: "", label: "الشغالة" },
  { key: "pending", label: "مستنية المدير" },
  { key: "issued", label: "مع المورد" },
  { key: "bounced", label: "مرتدة" },
  { key: "cleared", label: "اتصرفت" },
  { key: "all", label: "الكل" },
];

export function SupplierChequesView() {
  const rights = useSupplierChequeRights();
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const list = useQuery({ ...supplierChequesQuery(status, "", q), enabled: rights.view });
  const live = useQuery({ ...supplierChequesQuery(""), enabled: rights.view });
  const [adding, setAdding] = useState(false);
  const cards = useMemo(() => {
    const by = (st: SupplierChequeStatus[]) => {
      const m = new Map<string, { n: number; amount: number }>();
      for (const s of live.data ?? []) {
        if (!st.includes(s.status)) continue;
        const x = m.get(s.currency) ?? { n: 0, amount: 0 };
        m.set(s.currency, { n: x.n + 1, amount: x.amount + s.amount });
      }
      return [...m.entries()];
    };
    return [
      { key: "pending", label: "مستنية موافقة المدير", rows: by(["pending"]) },
      { key: "issued", label: "مع الموردين ولسه ما اتصرفتش", rows: by(["issued"]) },
      { key: "bounced", label: "مرتدة", rows: by(["bounced"]), bad: true },
    ];
  }, [live.data]);
  if (!rights.view) return null;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setStatus(c.key)}
            className={cn(
              "rounded-xl border bg-card p-3 text-start transition hover:border-primary",
              status === c.key && "border-primary ring-1 ring-primary",
            )}
          >
            <p className="text-sm text-muted-foreground">{c.label}</p>
            {c.rows.length === 0 ? (
              <p className="mt-1 text-xl font-semibold">0</p>
            ) : (
              c.rows.map(([cur, v]) => (
                <p
                  key={cur}
                  className={cn(
                    "mt-1 text-xl font-semibold",
                    c.bad && "text-red-600 dark:text-red-400",
                  )}
                >
                  <span className="num">{formatMoney(v.amount, cur)}</span>{" "}
                  <span className="text-sm font-normal text-muted-foreground">({v.n} شيك)</span>
                </p>
              ))
            )}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <nav
          className="flex flex-wrap gap-1 rounded-xl border bg-card p-1"
          aria-label="حالة شيكات الموردين"
        >
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatus(t.key)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm",
                t.key === status ? "bg-primary-solid text-primary-foreground" : "hover:bg-muted",
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <label className="relative min-w-56 flex-1">
          <Search className="absolute start-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="ps-8"
            placeholder="رقم الشيك، المورد، الحجز…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {rights.manage && (
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" /> شيك جديد لمورد
          </Button>
        )}
      </div>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="بنجيب الشيكات" />
      ) : list.data.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          مفيش شيكات هنا.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.data.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-start gap-3 rounded-xl border bg-card p-3 text-sm"
            >
              <div className="min-w-48 flex-1">
                <p>
                  <b className="num">{s.cheque_no}</b> ·{" "}
                  {s.kind === "endorsed" ? `شيك عميل مظهّر — ${s.customer ?? ""}` : s.account}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span className="num">{s.ref}</span> · {s.party}
                  {s.booking ? (
                    <>
                      {" "}
                      · الحجز <span className="num">{s.booking}</span>
                    </>
                  ) : (
                    " · حساب المورد"
                  )}
                </p>
                {s.status_note && <p className="text-xs text-muted-foreground">{s.status_note}</p>}
                {s.bounce_count > 0 && (
                  <p className="text-xs text-red-600">
                    ارتد {s.bounce_count > 1 ? `${s.bounce_count} مرات` : "مرة"}
                    {s.bounced_on ? ` · آخر مرة ${dateAr(s.bounced_on)}` : ""}
                    {s.status === "bounced" ? " · مستني قرار المدير" : ""}
                  </p>
                )}
                {s.document && (
                  <p className="num text-xs text-muted-foreground">سند {s.document}</p>
                )}
              </div>
              <div className="text-end">
                <b className="num">{formatMoney(s.amount, s.currency)}</b>
                <p className="text-xs text-muted-foreground">تاريخه {dateAr(s.due_date)}</p>
                {s.alert === "fund_it" && (
                  <p className="text-xs font-medium text-amber-700">ميعاده قرّب — جهّز فلوسه</p>
                )}
              </div>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-medium",
                  TONE[SCQ_STATUS_TONE[s.status]],
                )}
              >
                {SCQ_STATUS_LABEL[s.status]}
              </span>
              <div className="w-full">
                <SupplierChequeActions s={s} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && <NewSupplierChequeDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ cheque books
export function ChequeBooksView() {
  const rights = useSupplierChequeRights();
  const refresh = useRefresh();
  const books = useQuery({ ...chequeBooksQuery, enabled: rights.view });
  const accounts = useQuery({ ...activeAccountsQuery, enabled: rights.manage });
  const banks = (accounts.data ?? []).filter(
    (a) => a.kind === "bank" && !a.code.startsWith("NET-"),
  );
  const [adding, setAdding] = useState(false);
  const [acc, setAcc] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [voiding, setVoiding] = useState<ChequeBook | null>(null);
  const [closing, setClosing] = useState<ChequeBook | null>(null);
  const [leaf, setLeaf] = useState("");
  if (!rights.view) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm text-muted-foreground">
          كل دفتر بأرقامه على حساب البنك بتاعه. السيستم بيقترح الرقم الجاي، وما بيكتبش نفس الرقم
          مرتين، والورقة اللي اتلغت بتفضل متسجلة.
        </p>
        {rights.manage && (
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" /> دفتر جديد
          </Button>
        )}
      </div>
      {books.error ? (
        <ErrorBox error={books.error} />
      ) : !books.data ? (
        <Loading label="بنجيب الدفاتر" />
      ) : books.data.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          لسه مفيش دفاتر.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {books.data.map((b) => (
            <div
              key={b.id}
              className={cn(
                "rounded-xl border bg-card p-3 text-sm",
                b.status === "closed" && "opacity-60",
              )}
            >
              <p className="flex items-center gap-2 font-semibold">
                <BookOpen className="size-4 text-primary" /> {b.account} ({b.currency})
                {b.status === "closed" && (
                  <span className="rounded bg-muted px-1.5 text-xs">مقفول</span>
                )}
              </p>
              <p className="num mt-1">
                {b.first} ← {b.last} · {b.leaves} ورقة
              </p>
              <p className="text-xs text-muted-foreground">
                اتكتب {b.used} · اتلغى {b.voided} · الرقم الجاي{" "}
                <span className="num">{b.next ?? "الدفتر خلص"}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                رصيد الحساب {formatMoney(b.balance, b.currency)} · شيكات لسه ما اتصرفتش{" "}
                {formatMoney(b.outstanding, b.currency)}
              </p>
              {b.voids.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  ورق ملغي: {b.voids.map((v) => `${v.leaf} (${v.reason})`).join("، ")}
                </p>
              )}
              {rights.manage && b.status === "active" && (
                <div className="mt-2 flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => setVoiding(b)}>
                    <Ban className="size-4" /> الغي ورقة
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setClosing(b)}>
                    اقفل الدفتر
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {adding && (
        <ActionDialog
          title="دفتر شيكات جديد"
          submitLabel="سجّل الدفتر"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          submitDisabled={!(acc || banks[0]) || !first || !last}
          extra={
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="space-y-1 text-sm sm:col-span-3">
                <span>حساب البنك</span>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2"
                  value={acc || banks[0]?.id || ""}
                  onChange={(e) => setAcc(e.target.value)}
                >
                  {banks.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({String(a.currency)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>أول رقم</span>
                <Input
                  className="num"
                  inputMode="numeric"
                  value={first}
                  onChange={(e) => setFirst(e.target.value.replace(/\D/g, ""))}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span>آخر رقم</span>
                <Input
                  className="num"
                  inputMode="numeric"
                  value={last}
                  onChange={(e) => setLast(e.target.value.replace(/\D/g, ""))}
                />
              </label>
            </div>
          }
          onSubmit={async (note) => {
            const r = await addChequeBook(acc || banks[0]!.id, first, last, note);
            toast.success(`الدفتر اتسجل — ${r.leaves} ورقة`);
            setFirst("");
            setLast("");
            await refresh();
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {voiding && (
        <ActionDialog
          title={`إلغاء ورقة من دفتر ${voiding.first}…${voiding.last}`}
          description="الورقة بتفضل متسجلة ملغية وما تتكتبش تاني."
          submitLabel="الغيها"
          destructive
          needReason
          extra={
            <label className="block space-y-1 text-sm">
              <span>رقم الورقة</span>
              <Input
                className="num"
                inputMode="numeric"
                value={leaf}
                onChange={(e) => setLeaf(e.target.value.replace(/\D/g, ""))}
              />
            </label>
          }
          submitDisabled={!leaf}
          onSubmit={async (n) => {
            await voidLeaf(voiding.id, leaf, n);
            toast.success("الورقة اتلغت");
            setLeaf("");
            await refresh();
          }}
          onClose={() => setVoiding(null)}
        />
      )}
      {closing && (
        <ActionDialog
          title={`قفل دفتر ${closing.first}…${closing.last}`}
          submitLabel="اقفله"
          needReason
          onSubmit={async (n) => {
            await closeChequeBook(closing.id, n);
            toast.success("الدفتر اتقفل");
            await refresh();
          }}
          onClose={() => setClosing(null)}
        />
      )}
    </div>
  );
}
