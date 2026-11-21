// «تقرير الموظفين» (owner 2026-11-21): the general manager picks any employee and sees everything about him
// since he joined — calls and leads, bookings and money, attendance, month by month — from `staff_overview`.
// Phase 1 after the audit (2026-11-21): a period, the demo switch, bookings after grouping, average, collected,
// what customers still owe (on the bookings he follows), sales by service kind, stages, call outcomes.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BedDouble,
  CalendarCheck,
  Clock,
  FlaskConical,
  HandCoins,
  Hourglass,
  Phone,
  Search,
  UserRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { fold } from "@/features/new-booking/hotel-search";
import { staffListQuery, staffOverviewQuery, type StaffOverview } from "@/features/crm/api";
import { OUTCOME_LABEL, STAGES, pct } from "@/features/crm/model";
import { DemoSwitch } from "@/features/kpis/components";
import {
  KIND_AR,
  PERIODS,
  STAGE_AR,
  STAGE_ORDER,
  collectionRate,
  moneyText as money,
  periodRange,
  tenure,
  type PeriodKey,
} from "./report";

const dayAr = (d: string | null) =>
  d
    ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ar-EG", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

const monthAr = (m: string) =>
  new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("ar-EG", {
    month: "short",
    year: "2-digit",
  });

export function StaffReportPage({
  id,
  onPick,
}: {
  id: string | undefined;
  onPick: (id: string) => void;
}) {
  const list = useQuery(staffListQuery);
  const [q, setQ] = useState("");
  const [off, setOff] = useState(false);
  const staff = useMemo(() => {
    const k = fold(q.trim());
    return (list.data ?? []).filter(
      (s) => (off || s.active) && (!k || fold(`${s.name} ${s.roles.join(" ")}`).includes(k)),
    );
  }, [list.data, q, off]);
  const current = id ?? staff[0]?.id;
  return (
    <>
      <PageHeader
        title="تقرير الموظفين"
        description="اختار أي موظف وشوف كل حاجة عنه من أول ما جه: مكالماته وعملاؤه المحتملين، حجوزاته وفلوسها، حضوره، شهر بشهر."
      />
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="vx-card h-fit p-3 lg:sticky lg:top-4">
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="دوّر على موظف"
                className="ps-9"
              />
            </div>
            <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto lg:max-h-[70vh]">
              {staff.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => onPick(s.id)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-start transition-colors",
                      s.id === current ? "bg-primary/12 ring-1 ring-primary/40" : "hover:bg-muted",
                    )}
                  >
                    <PersonAvatar name={s.name} path={s.avatar_path} size={34} />
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block truncate text-sm font-medium",
                          !s.active && "text-muted-foreground line-through",
                        )}
                      >
                        {s.name}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {s.roles[0] ?? s.job_title}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <label className="mt-2 flex items-center gap-2 px-1 text-xs text-muted-foreground">
              <input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} />
              اعرض اللي مشيوا كمان
            </label>
          </aside>
          {current ? (
            <Overview id={current} />
          ) : (
            <p className="text-muted-foreground">مفيش موظفين.</p>
          )}
        </div>
      )}
    </>
  );
}

function Overview({ id }: { id: string }) {
  const [period, setPeriod] = useState<PeriodKey>("all");
  const [custom, setCustom] = useState<[string, string]>(["", ""]);
  const [demo, setDemo] = useState(true);
  const [from, to] =
    period === "custom" ? [custom[0] || null, custom[1] || null] : periodRange(period);
  const q = useQuery({ ...staffOverviewQuery(id, from, to, demo), placeholderData: (x) => x });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ تحميل تقرير الموظف" />;
  const o = q.data;
  const p = o.profile;
  const b = o.bookings;
  const since = p.hire_date ?? p.since;
  const egp = b.money.find((m) => m.currency === "EGP");
  const others = b.money.filter((m) => m.currency !== "EGP");
  const owed = b.owed.find((m) => m.currency === "EGP");
  const rate = egp ? collectionRate(egp) : null;
  const periodText =
    period === "all" ? "من الأول" : `${from ? dayAr(from) : "…"} — ${to ? dayAr(to) : "النهارده"}`;
  return (
    <div className={cn("min-w-0 space-y-5", q.isFetching && "opacity-70 transition-opacity")}>
      <section className="vx-card relative overflow-hidden p-5">
        <div className="flex flex-wrap items-center gap-4">
          <PersonAvatar name={p.name} path={p.avatar_path} size={72} />
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-bold">{p.name}</h2>
            <p className="text-sm text-muted-foreground">
              {[p.job_title, p.department, ...p.roles].filter(Boolean).join(" · ")}
            </p>
            <p className="mt-1 text-sm">
              معانا من <b>{tenure(since)}</b>
              <span className="text-muted-foreground"> — من {dayAr(since)}</span>
              {!p.active && (
                <span className="ms-2 rounded-full bg-bad/15 px-2 py-0.5 text-xs text-bad">
                  موقوف
                </span>
              )}
            </p>
            {!p.hire_date && (
              <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
                تاريخ التعيين مش متسجل في بيانات الموظف — المدة محسوبة من يوم فتح حسابه على السيستم.
              </p>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-x-5 gap-y-1 text-sm">
            {p.employee_no && <Kv k="الرقم الوظيفي" v={p.employee_no} />}
            {p.manager && <Kv k="المدير المباشر" v={p.manager} />}
            {p.phone && <Kv k="التليفون" v={p.phone} ltr />}
            {p.email && <Kv k="الإيميل" v={p.email} ltr />}
          </dl>
        </div>
      </section>

      <section className="vx-card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {PERIODS.map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPeriod(k)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm",
                period === k
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-card hover:bg-muted",
              )}
            >
              {l}
            </button>
          ))}
          <span className="flex items-center gap-1 text-sm">
            <Input
              type="date"
              aria-label="من"
              className="h-9 w-auto"
              value={custom[0]}
              onChange={(e) => {
                setCustom([e.target.value, custom[1]]);
                setPeriod("custom");
              }}
            />
            <span className="text-muted-foreground">لـ</span>
            <Input
              type="date"
              aria-label="إلى"
              className="h-9 w-auto"
              value={custom[1]}
              onChange={(e) => {
                setCustom([custom[0], e.target.value]);
                setPeriod("custom");
              }}
            />
          </span>
          <span className="ms-auto">
            <DemoSwitch on={demo} onChange={setDemo} />
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          الفترة: <b className="text-foreground">{periodText}</b> — الحجوزات بتتحسب بتاريخ إنشائها،
          والبيعة لاللي عمل الحجز.
          {o.data_from && ` أقدم بيانات للموظف ده: ${dayAr(o.data_from)}.`}
        </p>
        {demo && b.demo > 0 && (
          <p className="flex items-center gap-1.5 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
            <FlaskConical className="size-4 shrink-0" />
            {b.demo} من الحجوزات دي لعملاء تجريبيين وداخلين في الأرقام — اقفل «البيانات التجريبية»
            عشان تشوف الحقيقي بس.
          </p>
        )}
      </section>

      <Group title="المبيعات والفلوس">
        <Tile
          icon={BedDouble}
          label="الحجوزات"
          value={String(b.count)}
          sub={`${b.live} شغال · ${b.cancelled} اتلغى · ${b.services} خدمة`}
        />
        <Tile
          icon={BedDouble}
          label="المبيعات"
          value={egp ? money(egp.sold) : "—"}
          sub={others.map((m) => money(m.sold, m.currency)).join(" + ") || "من غير الملغي"}
        />
        {egp?.profit != null && (
          <Tile
            icon={BedDouble}
            label="مكسب الحجوزات"
            value={money(egp.profit)}
            sub={`${pct(egp.profit, egp.sold)}% من المبيعات`}
          />
        )}
        <Tile
          icon={BedDouble}
          label="متوسط قيمة الحجز"
          value={egp?.avg != null ? money(egp.avg) : "—"}
          sub={egp ? `المبيعات ÷ ${egp.bookings} حجز شغال` : undefined}
        />
        <Tile
          icon={HandCoins}
          label="المحصّل من حجوزاته"
          value={egp ? money(egp.paid) : "—"}
          sub={rate != null ? `نسبة التحصيل ${rate}%` : undefined}
        />
        <Tile
          icon={Hourglass}
          label="المتبقي على العملاء (الآن)"
          value={owed ? money(owed.left) : "0"}
          sub={owed ? `على ${owed.bookings} حجز بيتابعها` : "مفيش فلوس متأخرة على حجوزات بيتابعها"}
          warn={Boolean(owed)}
        />
      </Group>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="vx-card p-5">
          <h3 className="mb-3 font-semibold">المبيعات حسب نوع الخدمة</h3>
          {b.kinds.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش مبيعات في الفترة دي.</p>
          ) : (
            <Bars
              rows={b.kinds.map((k) => ({
                key: `${k.kind}-${k.currency}`,
                label: KIND_AR[k.kind] ?? k.kind,
                value: k.sold,
                text: `${money(k.sold, k.currency)} · ${k.services} خدمة`,
              }))}
            />
          )}
        </section>
        <section className="vx-card p-5">
          <h3 className="mb-1 font-semibold">الحجوزات دلوقتي</h3>
          <p className="mb-3 text-xs text-muted-foreground">
            بيتابع {b.following} حجز شغال — منهم {b.waiting_supplier} مستنيين تأكيد المورد. مراحل
            الخدمات اللي عملها في الفترة:
          </p>
          <Bars
            rows={STAGE_ORDER.filter((k) => b.stages[k]).map((k) => ({
              key: k,
              label: STAGE_AR[k] ?? k,
              value: b.stages[k] ?? 0,
              text: `${b.stages[k]} خدمة`,
              tone:
                k === "cancelled"
                  ? "bg-rose-500"
                  : k === "hotel_confirmation"
                    ? "bg-amber-500"
                    : undefined,
            }))}
          />
        </section>
      </div>

      <Group title="العملاء المحتملين والمكالمات">
        <Tile
          icon={Phone}
          label="مكالمات"
          value={String(o.crm.calls)}
          sub={`${o.crm.answered} ردّوا`}
        />
        <Tile
          icon={Phone}
          label="مهتمين / عروض"
          value={`${o.crm.interested} / ${o.crm.quotes}`}
          sub="عدد المكالمات بالنتيجة دي"
        />
        <Tile icon={Phone} label="اتقفلوا وبقوا عملاء" value={String(o.crm.won)} strong />
        <Tile icon={UserRound} label="عملاء محتملين ضافهم" value={String(o.crm.leads_added)} />
        <Tile
          icon={Clock}
          label="متابعات متأخرة (الآن)"
          value={String(o.crm.due)}
          warn={o.crm.due > 0}
        />
        <Tile
          icon={CalendarCheck}
          label="الحضور"
          value={`${o.attendance.days} يوم`}
          sub={`${o.attendance.late} تأخير (${o.attendance.late_min} دقيقة) · ${o.attendance.leave_days} يوم إجازة`}
        />
      </Group>
      <p className="-mt-3 text-xs text-muted-foreground">
        التأخير محسوب من 9:00 الصبح لكل الموظفين (مفيش ورديات لكل موظف لسه).
      </p>

      <section className="vx-card p-5">
        <h3 className="mb-1 font-semibold">شهر بشهر</h3>
        <p className="mb-3 text-xs text-muted-foreground">
          آخر 24 شهر بغض النظر عن الفترة؛ الشهر = شهر إنشاء الحجز، والمبالغ بالجنيه بس.
        </p>
        {o.months.length === 0 ? (
          <p className="text-sm text-muted-foreground">لسه مفيش أرقام.</p>
        ) : (
          <MonthsView months={o.months} />
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="vx-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold">عملاؤه المحتملين</h3>
            <Link to="/crm" className="text-xs text-primary hover:underline">
              افتح القائمة
            </Link>
          </div>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {STAGES.map((s) => (
              <span key={s.key} className={cn("rounded-full px-2.5 py-1 text-xs", s.tone)}>
                {s.label}: <b className="tabular-nums">{o.crm.stages[s.key] ?? 0}</b>
              </span>
            ))}
          </div>
          {Object.keys(o.crm.outcomes).length > 0 && (
            <div className="mb-4">
              <p className="mb-2 text-sm font-medium">نتايج المكالمات في الفترة</p>
              <Bars
                rows={Object.entries(o.crm.outcomes)
                  .sort((x, y) => y[1] - x[1])
                  .map(([k, n]) => ({
                    key: k,
                    label: OUTCOME_LABEL[k] ?? k,
                    value: n,
                    text: String(n),
                  }))}
              />
            </div>
          )}
          {o.crm.reasons.length > 0 && (
            <div className="mb-4">
              <p className="mb-2 text-sm font-medium">ليه مش مهتمين</p>
              <Bars
                rows={o.crm.reasons.map((r) => ({
                  key: r.reason,
                  label: r.reason,
                  value: r.count,
                  text: String(r.count),
                  tone: "bg-rose-500",
                }))}
              />
            </div>
          )}
          <RecentCalls items={o.recent.activities} />
        </section>
        <section className="vx-card p-5">
          <h3 className="mb-3 font-semibold">آخر حجوزاته</h3>
          {o.recent.bookings.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش حجوزات.</p>
          ) : (
            <ul className="divide-y text-sm">
              {o.recent.bookings.map((x) => (
                <li key={x.id}>
                  <Link
                    to="/booking-stages"
                    search={{ open: x.id }}
                    className="flex items-center justify-between gap-3 py-2 hover:text-primary"
                  >
                    <span className="min-w-0">
                      <span className="font-semibold tabular-nums">{x.ref}</span>{" "}
                      <span className="text-muted-foreground">{x.customer ?? ""}</span>
                      {x.demo && (
                        <span className="ms-1 rounded bg-amber-500/15 px-1.5 text-[0.7rem] text-amber-800 dark:text-amber-300">
                          تجريبي
                        </span>
                      )}
                      {x.guest && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {x.guest}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{dayAr(x.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function MonthsView({ months }: { months: StaffOverview["months"] }) {
  const data = [...months].reverse().map((m) => ({ ...m, label: monthAr(m.month) }));
  const hasProfit = months.some((m) => m.profit != null);
  return (
    <>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-sm font-medium">المبيعات{hasProfit ? " والمكسب" : ""} (ج.م)</p>
          <div className="h-60" dir="ltr">
            <ResponsiveContainer>
              <ComposedChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  width={44}
                  tickFormatter={(v: number) =>
                    v >= 1e6
                      ? `${(v / 1e6).toFixed(1)}M`
                      : v >= 1e3
                        ? `${Math.round(v / 1e3)}K`
                        : String(v)
                  }
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)" }}
                  formatter={(v: number) => Math.round(v).toLocaleString("en-US")}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar
                  dataKey="sold"
                  name="مبيعات"
                  fill="var(--primary)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                />
                {hasProfit && (
                  <Line
                    dataKey="profit"
                    name="مكسب"
                    stroke="oklch(0.6 0.15 150)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    type="monotone"
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">الحجوزات والمكالمات</p>
          <div className="h-60" dir="ltr">
            <ResponsiveContainer>
              <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  width={32}
                  allowDecimals={false}
                />
                <Tooltip cursor={{ fill: "var(--muted)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar
                  dataKey="bookings"
                  name="حجوزات"
                  fill="var(--primary)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={20}
                />
                <Bar
                  dataKey="calls"
                  name="مكالمات"
                  fill="var(--gold)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={20}
                />
                <Bar
                  dataKey="won"
                  name="اتقفلوا"
                  fill="oklch(0.6 0.15 150)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={20}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              {[
                "الشهر",
                "حجوزات",
                "اتلغت",
                "مبيعات (ج.م)",
                ...(hasProfit ? ["مكسب (ج.م)"] : []),
                "مكالمات",
                "مهتمين",
                "اتقفلوا",
                "حضور",
                "تأخير",
              ].map((h) => (
                <th key={h} className="whitespace-nowrap px-3 py-2 text-start font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month} className="border-t">
                <td className="whitespace-nowrap px-3 py-1.5 font-medium">{monthAr(m.month)}</td>
                <td className="px-3 py-1.5">{m.bookings}</td>
                <td className="px-3 py-1.5 text-muted-foreground">{m.cancelled}</td>
                <td className="px-3 py-1.5">{Math.round(m.sold).toLocaleString("en-US")}</td>
                {hasProfit && (
                  <td className="px-3 py-1.5">
                    {Math.round(m.profit ?? 0).toLocaleString("en-US")}
                  </td>
                )}
                <td className="px-3 py-1.5">{m.calls}</td>
                <td className="px-3 py-1.5">{m.interested}</td>
                <td className="px-3 py-1.5 font-semibold">{m.won}</td>
                <td className="px-3 py-1.5">{m.present}</td>
                <td className={cn("px-3 py-1.5", m.late > 0 && "text-bad")}>{m.late}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{title}</h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">{children}</div>
    </section>
  );
}

function Bars({
  rows,
}: {
  rows: { key: string; label: string; value: number; text: string; tone?: string | undefined }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} className="text-sm">
          <div className="flex justify-between gap-2">
            <span className="truncate">{r.label}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">{r.text}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", r.tone ?? "bg-primary")}
              style={{ width: `${(100 * r.value) / max}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function RecentCalls({ items }: { items: StaffOverview["recent"]["activities"] }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">مفيش مكالمات لسه.</p>;
  return (
    <ul className="divide-y text-sm">
      {items.map((a, i) => (
        <li key={`${a.lead_id}-${a.at}-${i}`}>
          <Link
            to="/crm"
            search={{ open: a.lead_id }}
            className="flex items-start justify-between gap-3 py-2 hover:text-primary"
          >
            <span className="min-w-0">
              <span className="font-medium">{a.lead}</span>{" "}
              <span className="text-muted-foreground">
                — {OUTCOME_LABEL[a.outcome] ?? (a.kind === "note" ? "ملاحظة" : a.kind)}
              </span>
              {a.note && (
                <span className="block truncate text-xs text-muted-foreground">{a.note}</span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
              <Clock className="size-3" />
              {dayAr(a.at)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Kv({ k, v, ltr }: { k: string; v: string; ltr?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="truncate font-medium" dir={ltr ? "ltr" : undefined}>
        {v}
      </dd>
    </div>
  );
}

function Tile({
  icon: I,
  label,
  value,
  sub,
  strong,
  warn,
}: {
  icon: typeof Phone;
  label: string;
  value: string;
  sub?: string | undefined;
  strong?: boolean;
  warn?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        strong
          ? "border-emerald-600 bg-emerald-600 text-white"
          : warn
            ? "border-amber-500/50 bg-amber-500/10"
            : "bg-card",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-1.5 text-sm",
          strong ? "text-white/85" : "text-muted-foreground",
        )}
      >
        <I className="size-3.5" />
        {label}
      </p>
      <p className="tabular mt-1 truncate text-xl font-bold">{value}</p>
      {sub && (
        <p
          className={cn(
            "mt-0.5 truncate text-xs",
            strong ? "text-white/80" : "text-muted-foreground",
          )}
        >
          {sub}
        </p>
      )}
    </div>
  );
}
