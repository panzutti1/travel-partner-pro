// «تنبيهات تنفيذية» on /executive (P6, owner 2026-11-28): four informational alerts, GM only. Each item opens
// its details (the customer page, or «إزاي اتحسب؟» with the records); nothing is assigned, approved or closed.
// «الحدود» opens the thresholds the GM sets (public.strategy_alert_settings_save, audited).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BellRing, Settings2, UserX, Wallet, Target, TrendingDown } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { alertsQuery, saveAlertSettings } from "./api";
import {
  ALERT_DEFAULTS,
  ALERT_FIELDS,
  ALERT_TITLE,
  DEBT_REASON,
  alertCount,
  demoAlerts,
  readSetting,
  type AlertKind,
  type Alerts,
} from "./alerts";
import type { DrawerTarget } from "./ExplainDrawer";
import { SEGMENT_LABEL, fmtMoney } from "./model";
import { METRIC, fmtTarget, refLabel } from "./plan";

const ICON: Record<AlertKind, typeof UserX> = {
  stopped_customer: UserX,
  debt: Wallet,
  delayed_target: Target,
  falling_margin: TrendingDown,
};
const ORDER: AlertKind[] = ["debt", "stopped_customer", "falling_margin", "delayed_target"];

export function AlertsPanel({
  asOf,
  demo,
  open,
}: {
  asOf: string;
  demo: boolean;
  open: (t: DrawerTarget) => void;
}) {
  const live = useQuery(alertsQuery(asOf, !demo));
  const data: Alerts | undefined = demo ? demoAlerts() : live.data;
  const [edit, setEdit] = useState(false);
  const n = alertCount(data);

  return (
    <section className="vxe-card space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="vxe-h2 flex items-center gap-2">
          <BellRing className="size-6 text-[var(--e-accent)]" strokeWidth={1.75} aria-hidden />
          تنبيهات تنفيذية
          {data ? (
            <span className={cn("vxe-chip vxe-num", n ? "vxe-warn" : "vxe-good")}>{n}</span>
          ) : null}
        </h2>
        {data && !demo ? (
          <button type="button" className="vxe-btn h-9 px-3 text-sm" onClick={() => setEdit(true)}>
            <Settings2 className="size-4" aria-hidden />
            الحدود
          </button>
        ) : null}
      </div>

      {!demo && live.isError ? (
        <p className="vxe-bad text-sm">{(live.error as Error).message}</p>
      ) : !data ? (
        <p className="text-sm text-[var(--e-muted)]">بيحمّل التنبيهات…</p>
      ) : (
        <div className="space-y-4">
          {ORDER.map((k) => (
            <Group key={k} kind={k} data={data} open={open} />
          ))}
          <p className="text-xs text-[var(--e-muted)]">
            لحد <span className="vxe-num">{data.as_of}</span> · للعلم بس: كل تنبيه بيفتح تفاصيله،
            ومفيش تكليف أو قفل.
          </p>
        </div>
      )}

      {data && edit ? <SettingsDialog data={data} onClose={() => setEdit(false)} /> : null}
    </section>
  );
}

function Group({
  kind,
  data,
  open,
}: {
  kind: AlertKind;
  data: Alerts;
  open: (t: DrawerTarget) => void;
}) {
  const Icon = ICON[kind];
  const off = data.settings[kind]?.enabled === false;
  const items =
    kind === "debt"
      ? data.debt.length
      : kind === "stopped_customer"
        ? data.stopped_customer.length
        : kind === "falling_margin"
          ? data.falling_margin.length
          : data.delayed_target.length;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Icon
          className={cn("size-4", items ? "text-[var(--e-warn)]" : "text-[var(--e-muted)]")}
          aria-hidden
        />
        {ALERT_TITLE[kind]}
        <span className="vxe-chip vxe-num">{items}</span>
      </div>
      {off ? (
        <p className="ps-6 text-xs text-[var(--e-muted)]">مقفول من «الحدود».</p>
      ) : kind === "delayed_target" && !data.delayed_target_active ? (
        <p className="ps-6 text-xs text-[var(--e-muted)]">
          هيشتغل لما خطة الأهداف تتعتمد (لسه مفيش خطة معتمدة).
        </p>
      ) : !items ? (
        <p className="ps-6 text-xs text-[var(--e-muted)]">مفيش حاجة دلوقتي.</p>
      ) : kind === "debt" ? (
        data.debt.map((d) => (
          <div key={d.customer_id} className="vxe-row ps-6">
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
          </div>
        ))
      ) : kind === "delayed_target" ? (
        data.delayed_target.map((t) => (
          <div key={`${t.metric}:${t.dim ?? ""}:${t.ref ?? ""}`} className="vxe-row ps-6">
            <span className="min-w-0">
              <Link
                to="/strategy-plan"
                className="font-semibold underline-offset-4 hover:underline"
              >
                {t.title || METRIC[t.metric].label}
                {t.dim
                  ? ` — ${refLabel({ dim: t.dim, ref: t.ref ?? "", label: t.label ?? "" })}`
                  : " — الشركة كلها"}
              </Link>
              <span className="block text-xs text-[var(--e-muted)]">
                {t.plan} · الفعلي {fmtTarget(t.actual, t.metric)} من{" "}
                {fmtTarget(t.target_cum, t.metric)}
              </span>
            </span>
            <span className="vxe-num vxe-bad font-semibold">{t.pct}%</span>
          </div>
        ))
      ) : kind === "stopped_customer" ? (
        data.stopped_customer.map((c) => (
          <div key={c.customer_id} className="vxe-row ps-6">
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
        ))
      ) : (
        data.falling_margin.map((m) => (
          <div key={m.segment} className="vxe-row ps-6">
            <span className="min-w-0">
              <button
                type="button"
                className="font-semibold underline-offset-4 hover:underline"
                onClick={() =>
                  open({
                    key: "margin",
                    value: `${m.margin}%`,
                    ...(m.segment === "company" ? {} : { filter: { segment: m.segment } }),
                    slice: m.segment === "company" ? "الشركة كلها" : SEGMENT_LABEL[m.segment],
                    inputs: [
                      ["الهامش دلوقتي", `${m.margin}%`],
                      ["الهامش الفترة اللي فاتت", `${m.previous}%`],
                    ],
                  })
                }
              >
                {m.segment === "company" ? "الشركة كلها" : SEGMENT_LABEL[m.segment]}
              </button>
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
        ))
      )}
    </div>
  );
}

function SettingsDialog({ data, onClose }: { data: Alerts; onClose: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<AlertKind>("debt");
  const [form, setForm] = useState<Record<AlertKind, Record<string, string>>>(() => {
    const out = {} as Record<AlertKind, Record<string, string>>;
    for (const k of ORDER) {
      const v = { ...ALERT_DEFAULTS[k], ...(data.settings[k]?.settings ?? {}) };
      out[k] = Object.fromEntries(Object.entries(v).map(([a, b]) => [a, String(b)]));
    }
    return out;
  });
  const [on, setOn] = useState<Record<AlertKind, boolean>>(() => {
    const out = {} as Record<AlertKind, boolean>;
    for (const k of ORDER) out[k] = data.settings[k]?.enabled !== false;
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
          {ORDER.map((k) => (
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
