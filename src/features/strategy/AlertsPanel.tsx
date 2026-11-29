// Executive alerts (P6, owner 2026-11-28) and «التنبيهات والقرارات» (owner 2026-11-29). On /executive the panel is a
// summary (count per alert, open / late decisions) with a link to /alerts-decisions, where `AlertGroups` lists every
// item and the GM records a decision on it. «الحدود» (`SettingsDialog`) sets the thresholds
// (public.strategy_alert_settings_save, audited). GM only (`strategy.alerts`).
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  BellRing,
  ChevronLeft,
  CircleDollarSign,
  ClipboardCheck,
  Settings2,
  Target,
  TrendingDown,
  Truck,
  UserX,
  Wallet,
  Hourglass,
  CalendarX,
  BarChart3,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { alertBoardQuery, saveAlertSettings } from "./api";
import {
  ALERT_DEFAULTS,
  ALERT_FIELDS,
  ALERT_TITLE,
  ALL_KINDS,
  DEBT_REASON,
  LOSS_REASON,
  STAGE_MISSING,
  alertCount,
  decisionCounts,
  demoAlerts,
  itemsOf,
  readSetting,
  type AlertKind,
  type Alerts,
  type CostLossAlert,
  type DebtAlert,
  type MarginAlert,
  type NotExecutedAlert,
  type SalesAlert,
  type StoppedAlert,
  type SupplierOwedAlert,
  type TargetAlert,
  type UnclosedAlert,
} from "./alerts";
import { reasonLabel } from "./completion";
import type { Segment } from "./api";
import type { DrawerTarget } from "./ExplainDrawer";
import { SEGMENT_LABEL, fmtMoney } from "./model";
import { METRIC, fmtTarget, refLabel } from "./plan";

export const ALERT_ICON: Record<AlertKind, typeof UserX> = {
  stopped_customer: UserX,
  debt: Wallet,
  delayed_target: Target,
  falling_margin: TrendingDown,
  unclosed_booking: Hourglass,
  not_executed: CalendarX,
  falling_sales: BarChart3,
  supplier_owed: Truck,
  cost_loss: CircleDollarSign,
};

const segName = (s: string) =>
  s === "company" ? "الشركة كلها" : (SEGMENT_LABEL[s as Segment] ?? s);

// ── /executive: the summary ─────────────────────────────────────────────────────────────────────────
export function AlertsPanel({ asOf, demo }: { asOf: string; demo: boolean }) {
  const live = useQuery(alertBoardQuery(asOf, !demo));
  const data: Alerts | undefined = demo ? demoAlerts() : live.data;
  const n = alertCount(data);
  const dc = !demo && live.data ? decisionCounts(live.data.decisions) : null;

  return (
    <section className="vxe-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="vxe-h2 flex items-center gap-2">
          <BellRing className="size-6 text-[var(--e-accent)]" strokeWidth={1.75} aria-hidden />
          التنبيهات والقرارات
          {data ? (
            <span className={cn("vxe-chip vxe-num", n ? "vxe-warn" : "vxe-good")}>{n}</span>
          ) : null}
        </h2>
        {!demo ? (
          <Link to="/alerts-decisions" className="vxe-btn h-9 px-3 text-sm">
            افتح التنبيهات والقرارات <ChevronLeft className="size-4" aria-hidden />
          </Link>
        ) : null}
      </div>

      {!demo && live.isError ? (
        <p className="vxe-bad text-sm">{(live.error as Error).message}</p>
      ) : !data ? (
        <p className="text-sm text-[var(--e-muted)]">بيحمّل التنبيهات…</p>
      ) : (
        <>
          <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-1">
            {ALL_KINDS.map((k) => {
              const Icon = ALERT_ICON[k];
              const c = itemsOf(data, k).length;
              const off = data.settings[k]?.enabled === false;
              return (
                <div key={k} className="vxe-row items-center rounded-xl border px-3 py-1.5">
                  <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        c ? "text-[var(--e-warn)]" : "text-[var(--e-muted)]",
                      )}
                      aria-hidden
                    />
                    <span className="truncate">{ALERT_TITLE[k]}</span>
                  </span>
                  <span className={cn("vxe-chip vxe-num", c ? "vxe-warn" : "")}>
                    {off ? "مقفول" : c}
                  </span>
                </div>
              );
            })}
          </div>
          {dc ? (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <ClipboardCheck className="size-4 text-[var(--e-accent)]" aria-hidden />
              قرارات مفتوحة <span className="vxe-chip vxe-num">{dc.open}</span>
              {dc.late ? (
                <>
                  · فات موعد مراجعتها <span className="vxe-chip vxe-num vxe-bad">{dc.late}</span>
                </>
              ) : null}
              {dc.solved ? (
                <>
                  · التنبيه بتاعها اختفى (اقفلها){" "}
                  <span className="vxe-chip vxe-num vxe-good">{dc.solved}</span>
                </>
              ) : null}
            </p>
          ) : null}
          <p className="text-xs text-[var(--e-muted)]">
            لحد <span className="vxe-num">{data.as_of}</span>
            {demo ? " · بيانات تجريبية" : " · التفاصيل والقرارات في صفحتها"}
          </p>
        </>
      )}
    </section>
  );
}

// ── /alerts-decisions: every item of every alert ───────────────────────────────────────────────────
type Slot = (kind: AlertKind, item: Record<string, unknown> & { key?: string }) => ReactNode;

export function AlertGroups({
  data,
  kinds = ALL_KINDS,
  open,
  slot,
}: {
  data: Alerts;
  kinds?: AlertKind[];
  open?: ((t: DrawerTarget) => void) | undefined;
  slot?: Slot | undefined;
}) {
  return (
    <div className="space-y-5">
      {kinds.map((k) => (
        <Group key={k} kind={k} data={data} open={open} slot={slot} />
      ))}
    </div>
  );
}

function Group({
  kind,
  data,
  open,
  slot,
}: {
  kind: AlertKind;
  data: Alerts;
  open?: ((t: DrawerTarget) => void) | undefined;
  slot?: Slot | undefined;
}) {
  const Icon = ALERT_ICON[kind];
  const off = data.settings[kind]?.enabled === false;
  const items = itemsOf(data, kind) as (Record<string, unknown> & { key?: string })[];
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Icon
          className={cn("size-4", items.length ? "text-[var(--e-warn)]" : "text-[var(--e-muted)]")}
          aria-hidden
        />
        {ALERT_TITLE[kind]}
        <span className="vxe-chip vxe-num">{items.length}</span>
      </div>
      {off ? (
        <p className="ps-6 text-xs text-[var(--e-muted)]">مقفول من «الحدود».</p>
      ) : kind === "delayed_target" && !data.delayed_target_active ? (
        <p className="ps-6 text-xs text-[var(--e-muted)]">
          هيشتغل لما خطة الأهداف تتعتمد (لسه مفيش خطة معتمدة).
        </p>
      ) : !items.length ? (
        <p className="ps-6 text-xs text-[var(--e-muted)]">مفيش حاجة دلوقتي.</p>
      ) : (
        items.map((it, i) => (
          <div key={it.key ?? i} className="space-y-1 ps-6">
            <Item kind={kind} it={it} open={open} />
            {slot ? slot(kind, it) : null}
          </div>
        ))
      )}
    </div>
  );
}

function BookingLink({ rid, label }: { rid: string | null; label: string | null }) {
  if (!rid) return <span className="vxe-num font-semibold">{label ?? "—"}</span>;
  return (
    <Link
      to="/booking-stages"
      search={{ open: rid } as never}
      className="vxe-num font-semibold underline-offset-4 hover:underline"
    >
      {label ?? "الحجز"}
    </Link>
  );
}

function Item({
  kind,
  it,
  open,
}: {
  kind: AlertKind;
  it: Record<string, unknown>;
  open?: ((t: DrawerTarget) => void) | undefined;
}) {
  if (kind === "debt") {
    const d = it as unknown as DebtAlert;
    return (
      <div className="vxe-row">
        <span className="min-w-0">
          <Link
            to="/customer"
            search={{ id: d.customer_id } as never}
            className="font-semibold underline-offset-4 hover:underline"
          >
            {d.customer}
          </Link>
          <span className="block text-xs text-[var(--e-muted)]">
            {DEBT_REASON[d.reason]}
            {d.mode === "credit" && d.credit_limit ? (
              <>
                {" "}
                · الحد <span className="vxe-num">{fmtMoney(d.credit_limit)}</span>
              </>
            ) : null}
            {d.opening_owed ? (
              <>
                {" "}
                · منها رصيد افتتاحي <span className="vxe-num">{fmtMoney(d.opening_owed)}</span>
              </>
            ) : null}
            {d.overdue ? (
              <>
                {" "}
                · فات ميعاده <span className="vxe-num">{fmtMoney(d.overdue)}</span> من{" "}
                <span className="vxe-num">{d.oldest_due}</span> ({d.overdue_bookings} حجز)
              </>
            ) : null}
          </span>
        </span>
        {open ? (
          <button
            type="button"
            className="vxe-num vxe-bad font-semibold"
            onClick={() =>
              open({
                key: "receivables",
                value: fmtMoney(d.owed),
                filter: { customer: d.customer_id },
                slice: d.customer,
              })
            }
          >
            {fmtMoney(d.owed)}
          </button>
        ) : (
          <span className="vxe-num vxe-bad font-semibold">{fmtMoney(d.owed)}</span>
        )}
      </div>
    );
  }
  if (kind === "delayed_target") {
    const t = it as unknown as TargetAlert;
    return (
      <div className="vxe-row">
        <span className="min-w-0">
          <Link to="/strategy-plan" className="font-semibold underline-offset-4 hover:underline">
            {t.title || METRIC[t.metric].label}
            {t.dim
              ? ` — ${refLabel({ dim: t.dim, ref: t.ref ?? "", label: t.label ?? "" })}`
              : " — الشركة كلها"}
          </Link>
          <span className="block text-xs text-[var(--e-muted)]">
            {t.plan} · الفعلي {fmtTarget(t.actual, t.metric)} من {fmtTarget(t.target_cum, t.metric)}
          </span>
        </span>
        <span className="vxe-num vxe-bad font-semibold">{t.pct}%</span>
      </div>
    );
  }
  if (kind === "stopped_customer") {
    const c = it as unknown as StoppedAlert;
    return (
      <div className="vxe-row">
        <span className="min-w-0">
          <Link
            to="/customer"
            search={{ id: c.customer_id } as never}
            className="font-semibold underline-offset-4 hover:underline"
          >
            {c.customer}
          </Link>
          <span className="block text-xs text-[var(--e-muted)]">
            {SEGMENT_LABEL[c.segment] ?? ""} · آخر حجز{" "}
            <span className="vxe-num">{c.last_booking}</span> · كان حاجز{" "}
            <span className="vxe-num">{c.bookings}</span> قبلها
          </span>
        </span>
        <span className="vxe-num vxe-warn font-semibold">{c.days} يوم</span>
      </div>
    );
  }
  if (kind === "falling_margin") {
    const m = it as unknown as MarginAlert;
    return (
      <div className="vxe-row">
        <span className="min-w-0">
          {open ? (
            <button
              type="button"
              className="font-semibold underline-offset-4 hover:underline"
              onClick={() =>
                open({
                  key: "margin",
                  value: `${m.margin}%`,
                  ...(m.segment === "company" ? {} : { filter: { segment: m.segment } }),
                  slice: segName(m.segment),
                  inputs: [
                    ["الهامش دلوقتي", `${m.margin}%`],
                    ["الهامش الفترة اللي فاتت", `${m.previous}%`],
                  ],
                })
              }
            >
              {segName(m.segment)}
            </button>
          ) : (
            <span className="font-semibold">{segName(m.segment)}</span>
          )}
          <span className="block text-xs text-[var(--e-muted)]">
            <span className="vxe-num">{m.previous}%</span> ←{" "}
            <span className="vxe-num">{m.margin}%</span> · من{" "}
            <span className="vxe-num">{m.from}</span> مقارنة بـ{" "}
            <span className="vxe-num">
              {m.previous_from} – {m.previous_to}
            </span>
          </span>
        </span>
        <span className="vxe-num vxe-bad font-semibold">−{m.drop} نقطة</span>
      </div>
    );
  }
  if (kind === "falling_sales") {
    const s = it as unknown as SalesAlert;
    return (
      <div className="vxe-row">
        <span className="min-w-0">
          <span className="font-semibold">{segName(s.segment)}</span>
          <span className="block text-xs text-[var(--e-muted)]">
            <span className="vxe-num">{fmtMoney(s.previous)}</span> ←{" "}
            <span className="vxe-num">{fmtMoney(s.sales)}</span> · من{" "}
            <span className="vxe-num">{s.from}</span> مقارنة بـ{" "}
            <span className="vxe-num">
              {s.previous_from} – {s.previous_to}
            </span>
          </span>
        </span>
        <span className="vxe-num vxe-bad font-semibold">−{s.drop_pct}%</span>
      </div>
    );
  }
  if (kind === "unclosed_booking") {
    const u = it as unknown as UnclosedAlert;
    return (
      <div className="vxe-row">
        <span className="min-w-0">
          <BookingLink rid={u.rid} label={u.ref} />
          <span className="block text-xs text-[var(--e-muted)]">
            {u.customer ?? "—"} · {u.seller ?? "—"} · {u.reasons.map(reasonLabel).join("، ")}
            {u.customer_owed ? (
              <>
                {" "}
                · على العميل <span className="vxe-num">{fmtMoney(u.customer_owed)}</span>
              </>
            ) : null}
            {u.supplier_payable ? (
              <>
                {" "}
                · علينا للمورد <span className="vxe-num">{fmtMoney(u.supplier_payable)}</span>
              </>
            ) : null}
          </span>
        </span>
        <span className="vxe-num vxe-warn font-semibold">
          {u.days === 0 ? "النهارده" : `من ${u.days} يوم`}
        </span>
      </div>
    );
  }
  if (kind === "not_executed") {
    const u = it as unknown as NotExecutedAlert;
    return (
      <div className="vxe-row">
        <span className="min-w-0">
          <BookingLink rid={u.rid} label={u.ref} />
          <span className="block text-xs text-[var(--e-muted)]">
            {u.customer ?? "—"} · {u.seller ?? "—"} · آخر يوم{" "}
            <span className="vxe-num">{u.last_day}</span> ·{" "}
            {u.stages.map((s) => STAGE_MISSING[s] ?? s).join("، ")}
          </span>
        </span>
        <span className="vxe-num vxe-warn font-semibold">
          {u.days === 0 ? "النهارده" : `من ${u.days} يوم`}
        </span>
      </div>
    );
  }
  if (kind === "supplier_owed") {
    const s = it as unknown as SupplierOwedAlert;
    return (
      <div className="vxe-row">
        <span className="min-w-0">
          <Link
            to="/suppliers"
            search={{ id: s.supplier_id } as never}
            className="font-semibold underline-offset-4 hover:underline"
          >
            {s.supplier}
          </Link>
          <span className="block text-xs text-[var(--e-muted)]">
            <span className="vxe-num">{s.bookings}</span> حجز خلص · أقدمها خلص{" "}
            <span className="vxe-num">{s.oldest_end}</span>
            {s.by_currency.length > 1 || s.by_currency[0]?.currency !== "EGP" ? (
              <>
                {" "}
                ·{" "}
                <span className="vxe-num">
                  {s.by_currency.map((c) => `${fmtMoney(c.amount)} ${c.currency}`).join(" + ")}
                </span>
              </>
            ) : null}
            {s.fx_missing?.length ? (
              <span className="vxe-warn">
                {" "}
                · مفيش سعر صرف النهارده لـ {s.fx_missing.join("، ")} (مش محسوبة في المبلغ)
              </span>
            ) : null}
          </span>
        </span>
        <span className="vxe-num vxe-bad font-semibold">{fmtMoney(s.owed)}</span>
      </div>
    );
  }
  const c = it as unknown as CostLossAlert;
  return (
    <div className="vxe-row">
      <span className="min-w-0">
        <BookingLink rid={c.rid} label={c.ref} />
        <span className="block text-xs text-[var(--e-muted)]">
          {c.customer ?? "—"} · {c.seller ?? "—"} · {LOSS_REASON[c.reason]}
          {c.missing ? (
            <>
              {" "}
              · <span className="vxe-num">{c.missing}</span> خدمة من غير تكلفة
            </>
          ) : null}
        </span>
      </span>
      <span className="vxe-num vxe-bad font-semibold">
        {c.loss ? `−${fmtMoney(c.loss)}` : "من غير تكلفة"}
      </span>
    </div>
  );
}

// ── «الحدود» ───────────────────────────────────────────────────────────────────────────────────────
export function SettingsDialog({ data, onClose }: { data: Alerts; onClose: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<AlertKind>("debt");
  const [form, setForm] = useState<Record<AlertKind, Record<string, string>>>(() => {
    const out = {} as Record<AlertKind, Record<string, string>>;
    for (const k of ALL_KINDS) {
      const v = { ...ALERT_DEFAULTS[k], ...(data.settings[k]?.settings ?? {}) };
      out[k] = Object.fromEntries(Object.entries(v).map(([a, b]) => [a, String(b)]));
    }
    return out;
  });
  const [on, setOn] = useState<Record<AlertKind, boolean>>(() => {
    const out = {} as Record<AlertKind, boolean>;
    for (const k of ALL_KINDS) out[k] = data.settings[k]?.enabled !== false;
    return out;
  });
  const fields = ALERT_FIELDS[kind];
  const read = fields.map((f) => [f, readSetting(form[kind]?.[f.key] ?? "", f)] as const);
  const problem = read.find(([, v]) => typeof v === "string")?.[1] as string | undefined;

  const save = useMutation({
    mutationFn: () =>
      saveAlertSettings(
        kind,
        Object.fromEntries(read.map(([f, v]) => [f.key, v as number])),
        on[kind],
      ),
    onSuccess: () => {
      toast.success(`اتحفظت حدود «${ALERT_TITLE[kind]}»`);
      void qc.invalidateQueries({ queryKey: ["strategy", "alerts"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const set = data.settings[kind];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="vxe-drawer max-w-lg" dir="rtl">
        <DialogTitle>حدود التنبيهات</DialogTitle>
        <DialogDescription>
          إنت بس اللي بتحددها. الأرقام دي بتقرر إمتى التنبيه يظهر، ومش بتغيّر أي حاجة في الحسابات.
        </DialogDescription>
        <div className="flex flex-wrap gap-2">
          {ALL_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={cn("vxe-btn h-9 px-3 text-sm", k === kind && "on")}
              onClick={() => setKind(k)}
            >
              {ALERT_TITLE[k]}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={on[kind]}
            onChange={(e) => setOn({ ...on, [kind]: e.target.checked })}
          />
          التنبيه ده شغال
        </label>
        <div className="space-y-3">
          {fields.map((f) => (
            <label key={f.key} className="grid gap-1 text-sm">
              <span className="text-[var(--e-tx2)]">{f.label}</span>
              <span className="flex items-center gap-2">
                <input
                  className="vxe-field vxe-num w-36"
                  inputMode="decimal"
                  value={form[kind]?.[f.key] ?? ""}
                  onChange={(e) =>
                    setForm({ ...form, [kind]: { ...form[kind], [f.key]: e.target.value } })
                  }
                />
                <span className="text-[var(--e-muted)]">{f.unit}</span>
                <span className="text-xs text-[var(--e-muted)]">
                  (الأساسي <span className="vxe-num">{ALERT_DEFAULTS[kind][f.key]}</span>)
                </span>
              </span>
            </label>
          ))}
        </div>
        {kind === "delayed_target" ? (
          <p className="text-xs text-[var(--e-muted)]">
            بيقارن الفعلي بهدف الخطة المعتمدة لحد النهارده — للشركة ولكل توزيع.
          </p>
        ) : kind === "not_executed" ? (
          <p className="text-xs text-[var(--e-muted)]">
            صاحب الحجز (اللي باعه) بيجيله إشعار واحد في الجرس إنه يسجّل التنفيذ، من غير أرقام — لو
            آخر يوم فيه في آخر 30 يوم ومش «لم يسكن».
          </p>
        ) : kind === "unclosed_booking" || kind === "supplier_owed" ? (
          <p className="text-xs text-[var(--e-muted)]">
            بيتحسب من «اكتمال الحجوزات» لحد النهارده، من آخر يوم في الحجز.
          </p>
        ) : kind === "cost_loss" ? (
          <p className="text-xs text-[var(--e-muted)]">
            الأسعار اللي مستنية موافقتك مش هنا — موجودة في مكتب المدير العام.
          </p>
        ) : null}
        {set?.updated_at && set.by ? (
          <p className="text-xs text-[var(--e-muted)]">
            آخر تعديل: {set.by} · <span className="vxe-num">{set.updated_at.slice(0, 10)}</span>
          </p>
        ) : null}
        {problem ? <p className="vxe-bad text-sm">{problem}</p> : null}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="vxe-btn"
            onClick={() =>
              setForm({
                ...form,
                [kind]: Object.fromEntries(
                  Object.entries(ALERT_DEFAULTS[kind]).map(([a, b]) => [a, String(b)]),
                ),
              })
            }
          >
            رجّع الأساسي
          </button>
          <button
            type="button"
            className="vxe-btn on"
            disabled={!!problem || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "بيحفظ…" : "احفظ"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
