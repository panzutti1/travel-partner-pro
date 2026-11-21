// «تقرير الموظفين» (owner 2026-11-21): the general manager picks any employee and sees everything about him
// since he joined — calls and leads, bookings and money, attendance, month by month — from `staff_overview`.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BedDouble, CalendarCheck, Clock, Phone, Search, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { fold } from "@/features/new-booking/hotel-search";
import { staffListQuery, staffOverviewQuery, type StaffOverview } from "@/features/crm/api";
import { OUTCOME_LABEL, STAGES, pct } from "@/features/crm/model";

const money = (n: number, cur = "EGP") =>
  `${Math.round(n).toLocaleString("en-US")} ${cur === "EGP" ? "ج.م" : cur}`;

const dayAr = (d: string | null) =>
  d
    ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ar-EG", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

/** «سنة و3 شهور» / «5 شهور» / «12 يوم» since a day. */
export function tenure(since: string, now = new Date()): string {
  const s = new Date(`${since.slice(0, 10)}T00:00:00Z`);
  let months =
    (now.getUTCFullYear() - s.getUTCFullYear()) * 12 + now.getUTCMonth() - s.getUTCMonth();
  if (now.getUTCDate() < s.getUTCDate()) months -= 1;
  if (months < 1) {
    const days = Math.max(0, Math.floor((now.getTime() - s.getTime()) / 86_400_000));
    return days <= 1 ? "من النهارده" : days === 2 ? "يومين" : `${days} يوم`;
  }
  const y = Math.floor(months / 12);
  const m = months % 12;
  const ys = y === 0 ? "" : y === 1 ? "سنة" : y === 2 ? "سنتين" : `${y} سنين`;
  const ms =
    m === 0 ? "" : m === 1 ? "شهر" : m === 2 ? "شهرين" : m <= 10 ? `${m} شهور` : `${m} شهر`;
  return [ys, ms].filter(Boolean).join(" و");
}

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
  const q = useQuery(staffOverviewQuery(id));
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ تحميل تقرير الموظف" />;
  const o = q.data;
  const p = o.profile;
  const since = p.hire_date ?? p.since;
  const egp = o.bookings.money.find((m) => m.currency === "EGP");
  const others = o.bookings.money.filter((m) => m.currency !== "EGP");
  return (
    <div className="min-w-0 space-y-5">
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
          </div>
          <dl className="grid grid-cols-2 gap-x-5 gap-y-1 text-sm">
            {p.employee_no && <Kv k="الرقم الوظيفي" v={p.employee_no} />}
            {p.manager && <Kv k="المدير المباشر" v={p.manager} />}
            {p.phone && <Kv k="التليفون" v={p.phone} ltr />}
            {p.email && <Kv k="الإيميل" v={p.email} ltr />}
          </dl>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile
          icon={BedDouble}
          label="حجوزات عملها"
          value={String(o.bookings.count)}
          sub={`${o.bookings.cancelled} اتلغت`}
        />
        <Tile
          icon={BedDouble}
          label="مبيعات"
          value={egp ? money(egp.sold) : "—"}
          sub={
            others.map((m) => money(m.sold, m.currency)).join(" + ") ||
            `${o.bookings.customers} عميل`
          }
        />
        {egp?.profit != null ? (
          <Tile
            icon={BedDouble}
            label="مكسب الحجوزات"
            value={money(egp.profit)}
            sub={`${pct(egp.profit, egp.sold)}% من المبيعات`}
          />
        ) : (
          <Tile icon={UserRound} label="عملاء حجز لهم" value={String(o.bookings.customers)} />
        )}
        <Tile
          icon={BedDouble}
          label="بيتابع دلوقتي"
          value={String(o.bookings.following)}
          sub="حجز شغال"
        />
        <Tile
          icon={Phone}
          label="مكالمات"
          value={String(o.crm.calls)}
          sub={`${o.crm.answered} ردّوا`}
        />
        <Tile icon={Phone} label="مهتمين / عروض" value={`${o.crm.interested} / ${o.crm.quotes}`} />
        <Tile
          icon={Phone}
          label="عملاء محتملين اتقفلوا"
          value={String(o.crm.won)}
          sub={`${o.crm.due} متابعة متأخرة`}
          strong
        />
        <Tile
          icon={CalendarCheck}
          label="الحضور"
          value={`${o.attendance.days} يوم`}
          sub={`${o.attendance.late} تأخير (${o.attendance.late_min} دقيقة) · ${o.attendance.leave_days} يوم إجازة`}
        />
      </div>

      <section className="vx-card p-5">
        <h3 className="mb-3 font-semibold">شهر بشهر</h3>
        {o.months.length === 0 ? (
          <p className="text-sm text-muted-foreground">لسه مفيش أرقام.</p>
        ) : (
          <>
            <div className="h-64" dir="ltr">
              <ResponsiveContainer>
                <BarChart
                  data={o.months.map((m) => ({ ...m, label: monthAr(m.month) }))}
                  margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
                >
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
                    maxBarSize={22}
                  />
                  <Bar
                    dataKey="calls"
                    name="مكالمات"
                    fill="var(--gold)"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={22}
                  />
                  <Bar
                    dataKey="won"
                    name="اتقفلوا"
                    fill="oklch(0.6 0.15 150)"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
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
                  {[...o.months].reverse().map((m) => (
                    <tr key={m.month} className="border-t">
                      <td className="whitespace-nowrap px-3 py-1.5 font-medium">
                        {monthAr(m.month)}
                      </td>
                      <td className="px-3 py-1.5">{m.bookings}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{m.cancelled}</td>
                      <td className="px-3 py-1.5">{Math.round(m.sold).toLocaleString("en-US")}</td>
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
          <RecentCalls items={o.recent.activities} />
        </section>
        <section className="vx-card p-5">
          <h3 className="mb-3 font-semibold">آخر حجوزاته</h3>
          {o.recent.bookings.length === 0 ? (
            <p className="text-sm text-muted-foreground">مفيش حجوزات.</p>
          ) : (
            <ul className="divide-y text-sm">
              {o.recent.bookings.map((b) => (
                <li key={b.id}>
                  <Link
                    to="/booking-stages"
                    search={{ open: b.id }}
                    className="flex items-center justify-between gap-3 py-2 hover:text-primary"
                  >
                    <span className="min-w-0">
                      <span className="font-semibold tabular-nums">{b.ref}</span>{" "}
                      <span className="text-muted-foreground">{b.customer ?? ""}</span>
                      {b.guest && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {b.guest}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{dayAr(b.at)}</span>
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
}: {
  icon: typeof Phone;
  label: string;
  value: string;
  sub?: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        strong ? "border-emerald-600 bg-emerald-600 text-white" : "bg-card",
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
