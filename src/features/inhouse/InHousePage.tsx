// «الإقامة الحالية»: who is in the hotels right now, who is coming, and what still waits for the
// supplier. Everything is read from the bookings (server side) and refreshes by itself.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BedDouble,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LogIn,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { bookingsQuery, overviewQuery, reportQuery } from "./api";
import { BookingsTable } from "./BookingsTable";
import {
  WEEKDAYS,
  addDays,
  dayLabel,
  monthEnd,
  monthGrid,
  monthLabel,
  monthStart,
  presetRange,
  weekStart,
  type CalView,
  type DayRow,
  type Preset,
} from "./model";

type Tab = "calendar" | "lists" | "report";

const n = (v: number) => v.toLocaleString("ar-EG");

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  alert,
}: {
  icon: typeof BedDouble;
  label: string;
  value: number;
  hint?: string | undefined;
  tone: string;
  alert?: boolean;
}) {
  return (
    <div className="vx-card relative overflow-hidden rounded-2xl border p-4">
      <div className="flex items-center gap-3">
        <span className={cn("grid size-10 place-items-center rounded-xl", tone)}>
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="font-display text-2xl font-semibold tabular-nums leading-tight">{n(value)}</p>
        </div>
      </div>
      {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
      {alert && value > 0 && <span className="absolute end-3 top-3 size-2.5 animate-pulse rounded-full bg-amber-500" aria-hidden />}
    </div>
  );
}

/** One card with the grand total: rooms and guests, actual + waiting for the supplier. */
function TotalCard({ label, rooms, guests, pendingRooms, pendingGuests }: { label: string; rooms: number; guests: number; pendingRooms: number; pendingGuests: number }) {
  return (
    <div className="vx-card relative overflow-hidden rounded-2xl border border-primary/40 bg-primary/5 p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-primary">
          <Users className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="font-display text-2xl font-semibold tabular-nums leading-tight">
            {n(rooms)} <span className="text-sm font-normal text-muted-foreground">غرفة</span> · {n(guests)}{" "}
            <span className="text-sm font-normal text-muted-foreground">ضيف</span>
          </p>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        شامل {n(pendingRooms)} غرفة · {n(pendingGuests)} ضيف مستنيين تأكيد المورد
      </p>
    </div>
  );
}

export function InHousePage() {
  const today = todayCairo();
  const [hotel, setHotel] = useState("");
  const [preset, setPreset] = useState<Preset>("today");
  const [custom, setCustom] = useState<[string, string]>([today, addDays(today, 6)]);
  const [tab, setTab] = useState<Tab>("calendar");
  const [view, setView] = useState<CalView>("month");
  const [anchor, setAnchor] = useState(today);
  const [openDay, setOpenDay] = useState<string | null>(null);

  const [from, to] = preset === "custom" ? custom : presetRange(preset, today);
  const kpiQ = useQuery(overviewQuery(from, to, hotel));

  // The calendar has its own window (the month grid, the week or the day) around the anchor.
  const [cFrom, cTo] = useMemo((): [string, string] => {
    if (view === "day") return [anchor, anchor];
    if (view === "week") {
      const s = weekStart(anchor);
      return [s, addDays(s, 6)];
    }
    const g = monthGrid(anchor);
    return [g[0]!, g[g.length - 1]!];
  }, [view, anchor]);
  const calQ = useQuery(overviewQuery(cFrom, cTo, hotel));

  // The grand total follows the period and the hotel: every booking that touches the period
  // (seated, coming, or waiting for the supplier), once each — never counted per day.
  const totalQ = useQuery(bookingsQuery(from, to, hotel, ""));
  const tot = useMemo(() => {
    // every booking that isn't cancelled counts (owner 2026-11-27): coming, not checked in, in, finished
    const live = totalQ.data ?? [];
    const pend = live.filter((b) => b.op_status === "pending_supplier" || b.op_status === "awaiting");
    const sum = (xs: typeof live, key: "rooms" | "guests") => xs.reduce((a, b) => a + b[key], 0);
    return { rooms: sum(live, "rooms"), guests: sum(live, "guests"), pRooms: sum(pend, "rooms"), pGuests: sum(pend, "guests") };
  }, [totalQ.data]);
  const k = kpiQ.data?.kpi;
  const hotels = kpiQ.data?.hotels ?? calQ.data?.hotels ?? [];
  const step = (dir: 1 | -1) => {
    if (view === "day") setAnchor(addDays(anchor, dir));
    else if (view === "week") setAnchor(addDays(anchor, 7 * dir));
    else setAnchor(addDays(dir === 1 ? monthEnd(anchor) : monthStart(anchor), dir));
  };
  const hotelName = hotels.find((h) => h.id === hotel)?.name;

  return (
    <div className="space-y-5">
      {/* filters */}
      <div className="vx-card flex flex-wrap items-center gap-2 rounded-2xl border p-3">
        <Building2 className="size-4 text-muted-foreground" />
        <NativeSelect aria-label="الفندق" className="w-auto min-w-44" value={hotel} onChange={(e) => setHotel(e.target.value)}>
          <option value="">كل الفنادق</option>
          {hotels.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </NativeSelect>
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs" role="group" aria-label="الفترة">
          {(
            [
              ["today", "النهارده"],
              ["week", "الأسبوع ده"],
              ["month", "الشهر ده"],
              ["custom", "فترة مخصصة"],
            ] as const
          ).map(([k2, text]) => (
            <button
              key={k2}
              type="button"
              aria-pressed={preset === k2}
              onClick={() => setPreset(k2)}
              className={cn(
                "rounded-md px-3 py-1.5 font-medium transition-colors",
                preset === k2 ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {text}
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <div className="flex items-center gap-1.5 text-xs">
            <Input type="date" aria-label="من" className="h-9 w-36" value={custom[0]} max={custom[1]} onChange={(e) => e.target.value && setCustom([e.target.value, custom[1]])} />
            <span>←</span>
            <Input type="date" aria-label="إلى" className="h-9 w-36" value={custom[1]} min={custom[0]} onChange={(e) => e.target.value && setCustom([custom[0], e.target.value])} />
          </div>
        )}
        <span className="ms-auto text-xs text-muted-foreground">
          {from === to ? dateAr(from) : `${dateAr(from)} ← ${dateAr(to)}`}
        </span>
      </div>

      {/* KPIs */}
      {kpiQ.error ? (
        <ErrorBox error={kpiQ.error} />
      ) : !k ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <TotalCard
            label={from === to ? (from === today ? "المجموع الكلي النهارده" : `المجموع الكلي ${dayLabel(from)}`) : "المجموع الكلي في الفترة"}
            rooms={tot.rooms}
            guests={tot.guests}
            pendingRooms={tot.pRooms}
            pendingGuests={tot.pGuests}
          />
          <Kpi icon={BedDouble} label="غرف ساكنة فعلًا" value={k.rooms_now} tone="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" hint="اللي اتسكّن بس" />
          <Kpi icon={Users} label="ضيوف ساكنين فعلًا" value={k.guests_now} tone="bg-teal-500/12 text-teal-700 dark:text-teal-300" hint={`${n(k.departures_today)} مغادرة النهارده`} />
          <Kpi icon={LogIn} label="وصول متوقع" value={k.arrivals_expected} tone="bg-sky-500/12 text-sky-700 dark:text-sky-300" hint={`${n(k.arrivals_expected_rooms)} غرفة · ${n(k.arrivals_expected_guests)} ضيف (مؤكد من المورد)`} />
          <Kpi icon={Building2} label="فنادق فيها ضيوف" value={k.hotels_now} tone="bg-violet-500/12 text-violet-700 dark:text-violet-300" hint={k.no_show > 0 ? `${n(k.no_show)} حجز لم يسكن في الفترة` : undefined} />
        </div>
      )}

      {/* tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm" role="tablist">
          {(
            [
              ["calendar", "التقويم"],
              ["lists", hotel ? `فندق ${hotelName ?? ""}` : "القوائم"],
              ["report", "التقارير"],
            ] as const
          ).map(([k2, text]) => (
            <button
              key={k2}
              type="button"
              role="tab"
              aria-selected={tab === k2}
              onClick={() => setTab(k2)}
              className={cn("rounded-md px-4 py-1.5 font-medium transition-colors", tab === k2 ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
            >
              {text}
            </button>
          ))}
        </div>
      </div>

      {tab === "calendar" && (
        <section className="vx-card rounded-2xl border p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button size="icon" variant="outline" className="size-8" aria-label="السابق" onClick={() => step(-1)}>
              <ChevronRight className="size-4" />
            </Button>
            <h2 className="font-display min-w-40 text-center text-lg font-semibold">
              {view === "month" ? monthLabel(anchor) : view === "week" ? `${dateAr(cFrom)} ← ${dateAr(cTo)}` : dayLabel(anchor)}
            </h2>
            <Button size="icon" variant="outline" className="size-8" aria-label="التالي" onClick={() => step(1)}>
              <ChevronLeft className="size-4" />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAnchor(today)}>
              النهارده
            </Button>
            <Input
              type="month"
              aria-label="الشهر والسنة"
              className="h-8 w-40"
              value={anchor.slice(0, 7)}
              onChange={(e) => e.target.value && setAnchor(`${e.target.value}-01`)}
            />
            <div className="ms-auto inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs" role="group" aria-label="العرض">
              {(
                [
                  ["day", "يومي"],
                  ["week", "أسبوعي"],
                  ["month", "شهري"],
                ] as const
              ).map(([k2, text]) => (
                <button
                  key={k2}
                  type="button"
                  aria-pressed={view === k2}
                  onClick={() => setView(k2)}
                  className={cn("rounded-md px-3 py-1.5 font-medium", view === k2 ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
          {calQ.error ? (
            <ErrorBox error={calQ.error} />
          ) : !calQ.data ? (
            <Loading label="جارٍ التحميل" />
          ) : view === "day" ? (
            <DayDetail day={anchor} hotel={hotel} today={today} />
          ) : (
            <CalendarGrid
              days={calQ.data.days}
              cells={view === "month" ? monthGrid(anchor) : Array.from({ length: 7 }, (_, i) => addDays(cFrom, i))}
              month={anchor.slice(0, 7)}
              today={today}
              tall={view === "week"}
              onOpen={setOpenDay}
            />
          )}
          <Legend />
        </section>
      )}

      {tab === "lists" && <Lists from={from} to={to} hotel={hotel} today={today} />}
      {tab === "report" && <Reports from={from} to={to} hotel={hotel} today={today} />}

      <Dialog open={openDay !== null} onOpenChange={(o) => !o && setOpenDay(null)}>
        <DialogContent className="max-h-[92vh] w-[96vw] max-w-6xl overflow-y-auto sm:max-w-6xl">
          <DialogTitle>{openDay ? dayLabel(openDay) : ""}</DialogTitle>
          <DialogDescription>{hotelName ? `فندق ${hotelName}` : "كل الفنادق"} — تفاصيل اليوم</DialogDescription>
          {openDay && <DayDetail day={openDay} hotel={hotel} today={today} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Legend() {
  return (
    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span><b className="text-emerald-600">●</b> فعلي (اتسكّن)</span>
      <span><b className="text-sky-600">○</b> متوقع (مؤكد ولسه ما وصلش)</span>
    </p>
  );
}

function CalendarGrid({
  days,
  cells,
  month,
  today,
  tall,
  onOpen,
}: {
  days: DayRow[];
  cells: string[];
  month: string;
  today: string;
  tall: boolean;
  onOpen: (d: string) => void;
}) {
  const by = useMemo(() => new Map(days.map((d) => [d.day, d])), [days]);
  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 pb-1.5 text-center text-xs text-muted-foreground">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((d) => {
          const r = by.get(d);
          const future = d > today;
          const rooms = r ? (future || (d === today && r.rooms === 0) ? Math.max(r.rooms, r.exp_rooms) : r.rooms) + r.pending_rooms : 0;
          const guests = r ? (future || (d === today && r.guests === 0) ? Math.max(r.guests, r.exp_guests) : r.guests) + r.pending_guests : 0;
          const arrivals = r ? r.arrivals + r.exp_arrivals : 0;
          const outside = d.slice(0, 7) !== month && !tall;
          const expected = future || (d === today && r !== undefined && r.rooms === 0 && r.exp_rooms > 0);
          return (
            <button
              key={d}
              type="button"
              onClick={() => onOpen(d)}
              aria-label={dayLabel(d)}
              className={cn(
                "flex flex-col gap-1 rounded-xl border p-1.5 text-start transition-colors hover:border-primary hover:bg-primary/5 sm:p-2",
                tall ? "min-h-40" : "min-h-24",
                outside && "opacity-40",
                d === today && "border-primary ring-1 ring-primary/40",
              )}
            >
              <span className="flex items-center justify-between text-xs">
                <span className="font-medium tabular-nums">{Number(d.slice(8))}</span>
              </span>
              {r && (rooms > 0 || guests > 0) ? (
                <span className={cn("space-y-0.5 text-[11px] leading-tight", expected ? "text-sky-700 dark:text-sky-300" : "text-emerald-700 dark:text-emerald-300")}>
                  <span className="block"><b className="tabular-nums">{n(rooms)}</b> غرفة</span>
                  <span className="block"><b className="tabular-nums">{n(guests)}</b> ضيف</span>
                </span>
              ) : null}
              {arrivals > 0 && <span className="mt-auto text-[10px] text-muted-foreground">وصول {n(arrivals)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DayDetail({ day, hotel, today }: { day: string; hotel: string; today: string }) {
  const q = useQuery(bookingsQuery(day, day, hotel));
  const day1 = useQuery(overviewQuery(day, day, hotel));
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const d = day1.data?.days[0];
  const future = day > today;
  const rows = q.data;
  return (
    <div className="space-y-3">
      {d && (
        <div className="flex flex-wrap gap-2 text-sm">
          <Chip tone="emerald" label={future ? "غرف متوقعة" : "غرف مشغولة"} value={(future ? d.exp_rooms : d.rooms) + d.pending_rooms} />
          <Chip tone="teal" label={future ? "ضيوف متوقعين" : "ضيوف ساكنين"} value={(future ? d.exp_guests : d.guests) + d.pending_guests} />
          <Chip tone="sky" label="وصول" value={d.arrivals + d.exp_arrivals} />
          <Chip tone="slate" label="مغادرة" value={d.departures} />
          <Chip tone="amber" label={`منهم مستنيين المورد (${n(d.pending_rooms)} غرفة)`} value={d.pending} />
        </div>
      )}
      <BookingsTable rows={rows} today={today} empty="مفيش حجوزات في اليوم ده." />
    </div>
  );
}

function Chip({ label, value, tone }: { label: string; value: number; tone: "emerald" | "teal" | "sky" | "slate" | "amber" }) {
  const t = {
    emerald: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    teal: "bg-teal-500/12 text-teal-700 dark:text-teal-300",
    sky: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    slate: "bg-muted text-foreground",
    amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  }[tone];
  return (
    <span className={cn("rounded-full px-3 py-1", t)}>
      {label}: <b className="tabular-nums">{n(value)}</b>
    </span>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="vx-card space-y-3 rounded-2xl border p-4">
      <h3 className="flex items-center gap-2 font-display text-base font-semibold">
        {title}
        <span className="rounded-full bg-muted px-2 text-xs tabular-nums">{n(count)}</span>
      </h3>
      {children}
    </section>
  );
}

function Lists({ from, to, hotel, today }: { from: string; to: string; hotel: string; today: string }) {
  const q = useQuery(bookingsQuery(from, to, hotel));
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const rows = q.data;
  const inHouse = rows.filter((b) => b.op_status === "in_house");
  const upcoming = rows.filter((b) => b.op_status === "upcoming");
  const pending = rows.filter((b) => b.op_status === "pending_supplier" || b.op_status === "awaiting");
  const notIn = rows.filter((b) => b.op_status === "no_show");
  const finished = rows.filter((b) => b.op_status === "checked_out");
  const leaving = inHouse.filter((b) => b.check_out >= from && b.check_out <= to).sort((a, b) => a.check_out.localeCompare(b.check_out));
  const late = pending.filter((b) => b.check_in <= today).length;
  return (
    <div className="space-y-4">
      <Section title="مستنية تأكيد المورد" count={pending.length}>
        {late > 0 && (
          <p className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
            <AlertTriangle className="size-4" />
            {n(late)} حجز موعد وصوله جه ولسه المورد ما أكدش.
          </p>
        )}
        <BookingsTable rows={pending} today={today} empty="مفيش حجوزات مستنية المورد في الفترة دي." />
      </Section>
      <Section title="وصول قادم (المورد أكد)" count={upcoming.length}>
        <BookingsTable rows={upcoming} today={today} empty="مفيش وصول قادم في الفترة دي." />
      </Section>
      <Section title="عدّى ميعاد وصولهم ولسه ماسكنوش" count={notIn.length}>
        <BookingsTable rows={notIn} today={today} empty="مفيش حجوزات عدّى ميعادها ولسه ماسكنتش." />
      </Section>
      <Section title="ساكنين دلوقتي" count={inHouse.length}>
        <BookingsTable rows={inHouse} today={today} empty="مفيش ضيوف ساكنين في الفترة دي." />
      </Section>
      <Section title="خلصت إقامتهم" count={finished.length}>
        <BookingsTable rows={finished} today={today} empty="مفيش حجوزات خلصت في الفترة دي." showSupplier={false} />
      </Section>
      <Section title="مغادرة قادمة" count={leaving.length}>
        <BookingsTable rows={leaving} today={today} empty="مفيش مغادرة في الفترة دي." showSupplier={false} />
      </Section>
    </div>
  );
}

function Reports({ from, to, hotel, today }: { from: string; to: string; hotel: string; today: string }) {
  const q = useQuery(reportQuery(from, to, hotel));
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const r = q.data;
  const t = r.hotels.reduce(
    (a, h) => ({
      rn: a.rn + h.room_nights,
      gn: a.gn + h.guest_nights,
      ern: a.ern + h.exp_room_nights,
      egn: a.egn + h.exp_guest_nights,
      arr: a.arr + h.arrivals,
      dep: a.dep + h.departures,
      pend: a.pend + h.pending,
      ns: a.ns + h.no_show,
    }),
    { rn: 0, gn: 0, ern: 0, egn: 0, arr: 0, dep: 0, pend: 0, ns: 0 },
  );
  const avg = (v: number) => (r.actual_days > 0 ? (v / r.actual_days).toLocaleString("ar-EG", { maximumFractionDigits: 1 }) : "—");
  const head = ["الفندق", "ليالي غرف (فعلي)", "ليالي ضيوف (فعلي)", "متوسط غرف يوميًا", "متوسط ضيوف يوميًا", "ليالي غرف (متوقع)", "ليالي ضيوف (متوقع)", "وصول", "مغادرة", "مستني المورد", "لم يسكن"];
  return (
    <section className="vx-card space-y-3 rounded-2xl border p-4">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CalendarDays className="size-4" />
        {dateAr(r.from)} ← {dateAr(r.to)} · {n(r.days)} يوم {to > today ? `(الفعلي لحد النهارده: ${n(r.actual_days)} يوم)` : ""}
      </p>
      {r.hotels.length === 0 ? (
        <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">مفيش حركة في الفترة دي.</p>
      ) : (
        <div className="vx-scroll overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[60rem] text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                {head.map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 text-start font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y tabular-nums">
              {r.hotels.map((h) => (
                <tr key={h.hotel_id}>
                  <td className="px-3 py-2 font-medium">{h.hotel}</td>
                  <td className="px-3 py-2">{n(h.room_nights)}</td>
                  <td className="px-3 py-2">{n(h.guest_nights)}</td>
                  <td className="px-3 py-2">{n(h.avg_rooms)}</td>
                  <td className="px-3 py-2">{n(h.avg_guests)}</td>
                  <td className="px-3 py-2 text-sky-700 dark:text-sky-300">{n(h.exp_room_nights)}</td>
                  <td className="px-3 py-2 text-sky-700 dark:text-sky-300">{n(h.exp_guest_nights)}</td>
                  <td className="px-3 py-2">{n(h.arrivals)}</td>
                  <td className="px-3 py-2">{n(h.departures)}</td>
                  <td className="px-3 py-2">{n(h.pending)}</td>
                  <td className="px-3 py-2">{n(h.no_show)}</td>
                </tr>
              ))}
              <tr className="bg-muted/30 font-semibold">
                <td className="px-3 py-2">الإجمالي</td>
                <td className="px-3 py-2">{n(t.rn)}</td>
                <td className="px-3 py-2">{n(t.gn)}</td>
                <td className="px-3 py-2">{avg(t.rn)}</td>
                <td className="px-3 py-2">{avg(t.gn)}</td>
                <td className="px-3 py-2 text-sky-700 dark:text-sky-300">{n(t.ern)}</td>
                <td className="px-3 py-2 text-sky-700 dark:text-sky-300">{n(t.egn)}</td>
                <td className="px-3 py-2">{n(t.arr)}</td>
                <td className="px-3 py-2">{n(t.dep)}</td>
                <td className="px-3 py-2">{n(t.pend)}</td>
                <td className="px-3 py-2">{n(t.ns)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        «فعلي» = اللي اتسكّن فعلًا لحد النهارده وبيتحفظ زي ما اتسجل حتى لو الحجز اتعدل بعدين. «متوقع» = مؤكد من المورد ولسه ما وصلش (أو لسه في الإقامة لحد المغادرة).
      </p>
    </section>
  );
}

