// «كشف الوصول»: every booking that isn't cancelled by hotel / company and date, as a sheet grouped by
// hotel or company. Search by anything, export Excel / PDF for the hotel (no selling prices), send it
// on WhatsApp, and mark «تأكيد التسكين» or «لم يسكن» from the arrival day.
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { OffscreenStage } from "@/components/app/OffscreenStage";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ClipboardList,
  CalendarDays,
  Clock,
  Briefcase,
  Bus,
  CheckCircle2,
  Download,
  FileText,
  Hotel as HotelIcon,
  LoaderCircle,
  DoorOpen,
  MessageCircle,
  Pencil,
  Phone,
  Plane,
  Search,
  Undo2,
  UserX,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { ActionDialog } from "@/features/operations/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { useCompany } from "@/features/company/api";
import { hbKeys } from "@/features/hotel-bookings/api";
import { downloadBlob, shareOnWhatsApp } from "@/features/documents/pdf";
import { manifestKeys, manifestQuery, setNoShow } from "./api";
import { internalXlsx, manifestXlsx } from "./excel";
import { ManifestSheet } from "./ManifestSheet";
import { HotelAmendById } from "@/features/new-booking/HotelAmend";
import { CancelById, CheckInDialog } from "./RowActions";
import { RoomArrivalsDialog } from "./RoomArrivals";
import {
  STATUS_LABEL,
  byProvider,
  canCancel,
  canCheckIn,
  canNoShow,
  detailText,
  agentList,
  emptyFilters,
  filterManifest,
  guestLines,
  inPhase,
  manifestFileName,
  statusOf,
  typeLabel,
  typeOf,
  type DateMode,
  type ManifestFilters,
  type ManifestRow,
  type Phase,
  type Status,
  kidsText,
} from "./model";

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const monthEnd = (d: string) => {
  const x = new Date(`${d.slice(0, 7)}-01T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + 1);
  x.setUTCDate(0);
  return x.toISOString().slice(0, 10);
};

const STATUS_TONE: Record<Status, string> = {
  awaiting: "bg-muted text-muted-foreground",
  sent: "bg-warn/15 text-[oklch(0.45_0.12_65)]",
  coming: "bg-primary/10 text-primary",
  today: "bg-primary text-primary-foreground",
  late: "bg-bad/10 text-bad",
  in: "bg-good/15 text-good",
  no_show: "bg-bad text-white",
};

function TypeIcon({ t }: { t: string }) {
  const I = t.startsWith("hotel")
    ? HotelIcon
    : t === "transport"
      ? Bus
      : t === "flight"
        ? Plane
        : Briefcase;
  return <I className="size-4 shrink-0" />;
}

function Seg<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <div>
      <span className="mb-1 block text-xs text-muted-foreground">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="inline-flex rounded-lg border p-0.5 text-sm"
      >
        {options.map(([k, v]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={value === k}
            onClick={() => onChange(k)}
            className={cn(
              "rounded-md px-3 py-1.5",
              value === k ? "bg-primary text-primary-foreground" : "hover:bg-muted",
            )}
          >
            {v}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ManifestPage({ phase = "arrivals" }: { phase?: Phase } = {}) {
  const { allows } = useAuth();
  const canAct = allows("hotel_bookings.manage");
  const company = useCompany();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const today = todayCairo();
  const [from, setFrom] = useState(
    phase === "done" ? addDays(today, -30) : phase === "running" ? addDays(today, -14) : today,
  );
  const [to, setTo] = useState(phase === "done" ? today : addDays(today, 7));
  const [f, setF] = useState<ManifestFilters>(() => ({
    ...emptyFilters(),
    mode: phase === "arrivals" ? "arrival" : "stay",
  }));
  const [act, setAct] = useState<{ kind: "in" | "no" | "undo" | "rooms"; row: ManifestRow } | null>(
    null,
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "xlsx" | "internal" | "pdf" | "wa">("");
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);

  // stays that began before the period still matter for «موجودين»: load a little earlier
  const q = useQuery(manifestQuery(f.mode === "stay" ? addDays(from, -60) : from, to));
  const all = useMemo(
    () => (q.data ?? []).filter((r) => inPhase(r, today, phase)),
    [q.data, today, phase],
  );
  const rows = filterManifest(all, f, from, to, today);
  const groups = byProvider(rows);
  const providers = useMemo(() => byProvider(all), [all]);
  const agents = useMemo(() => agentList(all), [all]);
  const types = useMemo(() => [...new Set(all.map(typeOf))], [all]);
  const set = (p: Partial<ManifestFilters>) => setF((x) => ({ ...x, ...p }));
  const range = (a: string, b: string) => {
    setFrom(a);
    setTo(b);
  };
  const base = useMemo(
    () => filterManifest(all, { ...f, status: "" }, from, to, today),
    [all, f, from, to, today],
  );
  const countOf = (s: string) => base.filter((r) => statusOf(r, today) === s).length;
  const roomsAll = groups.reduce((n, g) => n + g.rooms, 0);
  const one = groups.length === 1 ? groups[0]! : null;
  const fileBase = manifestFileName(one ? one.provider : "كل الفنادق", from, to);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: manifestKeys.all });
    void qc.invalidateQueries({ queryKey: hbKeys.all });
  };

  async function exportAs(kind: "xlsx" | "internal" | "pdf" | "wa") {
    setBusy(kind);
    try {
      if (kind === "xlsx") {
        downloadBlob(await manifestXlsx(groups, company, from, to), `${fileBase}.xlsx`);
      } else if (kind === "internal") {
        downloadBlob(
          await internalXlsx(rows, company, from, to),
          `${fileBase.replace("كشف وصول", "كشف داخلي")}.xlsx`,
        );
      } else {
        if (!sheet) throw new Error("الكشف لسه بيتجهز");
        // one A4 image per laid-out page, so no row is cut between two pages
        const pages = Array.from(sheet.querySelectorAll<HTMLElement>("[data-pdf-page]"));
        const { pagesToPdf } = await import("@/features/vouchers/pdf");
        const blob = await pagesToPdf(pages);
        if (kind === "pdf") downloadBlob(blob, `${fileBase}.pdf`);
        else {
          const msg = `أهلاً ${one?.provider ?? ""}، ده كشف الوصول ${from === to ? `يوم ${from}` : `من ${from} إلى ${to}`} (${rows.length} حجز). برجاء التأكيد.\n— ${company.name}`;
          const r = await shareOnWhatsApp(blob, `${fileBase}.pdf`, msg, one?.phone ?? null);
          if (r === "downloaded")
            toast.success("الملف اتنزل — اسحبه في محادثة الواتساب اللي اتفتحت", { duration: 7000 });
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <section
        aria-label="ملخص الكشف"
        className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-l from-primary/15 via-card to-card p-4 shadow-lg sm:p-5"
      >
        <div className="pointer-events-none absolute -end-16 -top-16 size-56 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs text-muted-foreground">
              {from === to ? dateAr(from) : `${dateAr(from)} ← ${dateAr(to)}`}
            </p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums">
              {rows.length} <span className="text-base font-medium text-muted-foreground">حجز</span>
              <span className="mx-2 text-muted-foreground/50">·</span>
              {roomsAll}{" "}
              <span className="text-base font-medium text-muted-foreground">غرفة / فرد</span>
            </p>
          </div>
          {phase === "arrivals" && (
            <p className="text-xs text-muted-foreground">دوس على أي كارت يفلتر الكشف</p>
          )}
        </div>
        {phase === "arrivals" && (
          <div className="relative mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {(
              [
                ["", "الكل", base.length, "border-border bg-background/40", "", ClipboardList],
                [
                  "today",
                  "وصوله النهارده",
                  countOf("today"),
                  "border-primary/40 bg-primary/10",
                  "text-primary",
                  DoorOpen,
                ],
                [
                  "coming",
                  "مؤكد — جاي",
                  countOf("coming"),
                  "border-nile/40 bg-nile/10",
                  "text-nile",
                  CalendarDays,
                ],
                [
                  "late",
                  "اتأخر التسكين",
                  countOf("late"),
                  "border-gold/40 bg-gold/10",
                  "text-gold",
                  Clock,
                ],
                [
                  "in",
                  "اتسكن",
                  countOf("in"),
                  "border-good/40 bg-good/10",
                  "text-good",
                  CheckCircle2,
                ],
                [
                  "no_show",
                  "لم يسكن",
                  countOf("no_show"),
                  "border-bad/40 bg-bad/10",
                  "text-bad",
                  UserX,
                ],
              ] as [string, string, number, string, string, typeof DoorOpen][]
            ).map(([k, l, n, box, txt, I]) => (
              <button
                key={l}
                type="button"
                onClick={() => set({ status: k as ManifestFilters["status"] })}
                aria-pressed={f.status === k}
                className={cn(
                  "flex items-center justify-between rounded-xl border px-3 py-3 text-start transition hover:-translate-y-0.5 hover:shadow-md",
                  box,
                  f.status === k && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                )}
              >
                <span>
                  <span className={cn("block font-display text-2xl font-bold tabular-nums", txt)}>
                    {n}
                  </span>
                  <span className="text-xs text-muted-foreground">{l}</span>
                </span>
                <I className={cn("size-6 opacity-70", txt)} />
              </button>
            ))}
          </div>
        )}
      </section>
      {/* period and filters */}
      <section className="space-y-3 rounded-2xl border bg-card/70 p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div
            role="radiogroup"
            aria-label="التاريخ"
            className="inline-flex rounded-lg border p-0.5 text-sm"
          >
            {(
              [
                ["arrival", "الوصول في الفترة"],
                ["stay", "موجودين في الفترة"],
                ["departure", "المغادرة في الفترة"],
              ] as [DateMode, string][]
            ).map(([k, v]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={f.mode === k}
                onClick={() => set({ mode: k })}
                className={cn(
                  "rounded-md px-3 py-1.5",
                  f.mode === k ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {v}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">من يوم</span>
            <Input
              type="date"
              dir="ltr"
              className="h-9 w-40"
              value={from}
              onChange={(e) =>
                e.target.value && range(e.target.value, e.target.value > to ? e.target.value : to)
              }
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">لحد يوم</span>
            <Input
              type="date"
              dir="ltr"
              className="h-9 w-40"
              value={to}
              min={from}
              onChange={(e) =>
                e.target.value && setTo(e.target.value < from ? from : e.target.value)
              }
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["النهارده", today, today],
                ["بكره", addDays(today, 1), addDays(today, 1)],
                ["7 أيام", today, addDays(today, 7)],
                ["الشهر ده", today, monthEnd(today)],
              ] as [string, string, string][]
            ).map(([l, a, b]) => (
              <Button
                key={l}
                type="button"
                size="sm"
                variant={from === a && to === b ? "default" : "outline"}
                onClick={() => range(a, b)}
              >
                {l}
              </Button>
            ))}
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <label className="relative block">
            <span className="sr-only">بحث</span>
            <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={f.q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="اسم ضيف، تليفون، رقم حجز، رقم تأكيد، عميل…"
              className="h-9 pe-9"
            />
          </label>
          <NativeSelect
            aria-label="الفندق / الشركة"
            value={f.provider}
            onChange={(e) => set({ provider: e.target.value })}
          >
            <option value="">كل الفنادق والشركات</option>
            {providers.map((p) => (
              <option key={p.key} value={p.key}>
                {p.provider} (
                {typeLabel(
                  p.type === "hotel_external" ? "hotel" : p.type,
                  p.type === "hotel_external",
                )}
                )
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="النوع"
            value={f.type}
            onChange={(e) => set({ type: e.target.value })}
          >
            <option value="">كل الأنواع</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {typeLabel(t === "hotel_external" ? "hotel" : t, t === "hotel_external")}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="الحالة"
            value={f.status}
            onChange={(e) => set({ status: e.target.value as ManifestFilters["status"] })}
          >
            <option value="">كل الحالات</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Seg
            label="الفندق"
            value={f.source}
            onChange={(v) => set({ source: v })}
            options={[
              ["", "الكل"],
              ["internal", "داخلي (متعاقد)"],
              ["external", "خارجي"],
            ]}
          />
          <Seg
            label="الحجز جه"
            value={f.channel}
            onChange={(v) => set({ channel: v, agent: v === "agent" ? f.agent : "" })}
            options={[
              ["", "الكل"],
              ["direct", "مباشر"],
              ["agent", "عن طريق وسيط"],
            ]}
          />
          {f.channel === "agent" && (
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">شركة الوسيط</span>
              <NativeSelect
                aria-label="شركة الوسيط"
                value={f.agent}
                onChange={(e) => set({ agent: e.target.value })}
                className="h-9 w-64"
              >
                <option value="">كل الشركات ({agents.length})</option>
                {agents.map((a) => (
                  <option key={a.name} value={a.name}>
                    {a.name} ({a.count})
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm">
          <span className="text-muted-foreground">
            <b className="tabular-nums text-foreground">{rows.length}</b> حجز في{" "}
            <b className="tabular-nums text-foreground">{groups.length}</b>{" "}
            {groups.length === 1 ? "فندق / شركة" : "فنادق وشركات"}
          </span>
          <span className="ms-auto flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!rows.length || !!busy}
              onClick={() => void exportAs("xlsx")}
            >
              {busy === "xlsx" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Excel للفندق
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!rows.length || !!busy}
              title="كل التفاصيل + اللي بيدفعه العميل في الفندق + كاش الخزنة عند الوصول"
              onClick={() => void exportAs("internal")}
            >
              {busy === "internal" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Excel داخلي
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!rows.length || !!busy}
              onClick={() => void exportAs("pdf")}
            >
              {busy === "pdf" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <FileText className="size-4" />
              )}
              PDF للفندق
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!one || !!busy}
              title={one ? `ابعت الكشف لـ ${one.provider}` : "اختار فندق أو شركة واحدة الأول"}
              className="bg-good text-primary-foreground hover:bg-good/90"
              onClick={() => void exportAs("wa")}
            >
              {busy === "wa" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <MessageCircle className="size-4" />
              )}
              {one ? `واتساب لـ ${one.provider}` : "واتساب للفندق"}
            </Button>
          </span>
        </div>
      </section>

      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label="جارٍ تحميل الكشف" />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed py-12 text-center text-muted-foreground">
          مفيش حجوزات في الفترة دي بالفلاتر دي — غيّر التاريخ أو الفلاتر.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card/70 shadow-sm">
          <table className="w-full min-w-[1040px] border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-primary/10 text-xs text-muted-foreground backdrop-blur">
              <tr>
                {[
                  "الوصول ← المغادرة",
                  "رقم الحجز",
                  "الضيوف",
                  "التفاصيل",
                  "العميل",
                  "يدفع في الفندق",
                  "المتبقي على العميل",
                  "الحالة",
                ].map((h, i) => (
                  <th
                    key={i}
                    className={cn(
                      "whitespace-nowrap border-b px-3 py-3 text-start font-semibold",
                      (i === 5 || i === 6) && "text-end",
                    )}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.key}>
                <tr className="border-y border-primary/20 bg-gradient-to-l from-primary/15 to-transparent">
                  <td colSpan={8} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="flex items-center gap-2 font-display text-base font-bold">
                        <TypeIcon t={g.type} />{" "}
                        {g.type === "hotel" && g.rows[0]?.provider_id ? (
                          <Link
                            to="/hotel"
                            search={{ id: g.rows[0].provider_id }}
                            className="underline-offset-2 hover:text-primary hover:underline"
                          >
                            {g.provider}
                          </Link>
                        ) : g.rows[0]?.kind === "service" && !g.rows[0].external ? (
                          <SupplierLink id={g.rows[0].provider_id} name={g.provider} />
                        ) : (
                          g.provider
                        )}
                      </span>
                      <span className="rounded-full border bg-background/60 px-2.5 py-0.5 text-xs text-muted-foreground">
                        {g.rows.length} حجز · {g.rooms}{" "}
                        {g.type.startsWith("hotel") ? "غرفة" : "فرد"}
                      </span>
                      {g.phone && (
                        <a
                          href={`tel:${g.phone}`}
                          dir="ltr"
                          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                        >
                          <Phone className="size-3" /> {g.phone}
                        </a>
                      )}
                      {Object.entries(g.atHotel).map(([c, v]) => (
                        <span key={c} className="text-xs font-semibold text-[oklch(0.45_0.12_65)]">
                          يتحصّل في الفندق {formatMoney(v, c)}
                        </span>
                      ))}
                      {f.provider !== g.key && groups.length > 1 && (
                        <button
                          type="button"
                          className="ms-auto text-xs text-primary hover:underline"
                          onClick={() => set({ provider: g.key })}
                        >
                          الكشف ده بس
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                {g.rows.map((r) => {
                  const st = statusOf(r, today);
                  const lines = guestLines(r);
                  const isReturn = r.leg === "return";
                  return (
                    <tr
                      key={`${r.reservation_id}${r.leg ?? ""}`}
                      className="cursor-pointer border-b align-top transition-colors even:bg-muted/15 hover:bg-primary/10"
                      onClick={() =>
                        void navigate({
                          to: "/rooming",
                          search: { id: r.reservation_id, ...(r.leg ? { leg: r.leg } : {}) },
                        })
                      }
                    >
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                        {r.leg && (
                          <span className="mb-0.5 block text-[11px] font-semibold text-primary">
                            {r.leg === "return" ? "رحلة العودة" : "رحلة الذهاب"}
                          </span>
                        )}
                        {dateAr(r.start)}
                        {r.end && r.end !== r.start && (
                          <span className="block text-xs text-muted-foreground">
                            ← {dateAr(r.end)}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span dir="ltr" className="font-display font-bold text-primary">
                          {r.ref}
                        </span>
                        {r.confirmation_no && (
                          <span dir="ltr" className="block text-xs text-muted-foreground">
                            #{r.confirmation_no}
                          </span>
                        )}
                      </td>
                      <td className="min-w-56 px-3 py-3">
                        <ul className="space-y-1">
                          {lines.map((x, i) => (
                            <li key={i} className="leading-snug">
                              {x.room && (
                                <span className="text-xs text-muted-foreground">{x.room}: </span>
                              )}
                              <bdi className="font-medium">{x.names || "— من غير اسم —"}</bdi>
                              {x.kids && (
                                <span className="text-xs text-muted-foreground"> · {x.kids}</span>
                              )}
                              {x.phone && (
                                <span className="text-xs text-muted-foreground">
                                  {" · "}
                                  <span dir="ltr">{x.phone}</span>
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                        {kidsText(r) && (
                          <span className="mt-1 inline-block rounded-full bg-amber-500/14 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                            {kidsText(r)}
                          </span>
                        )}
                      </td>
                      <td className="min-w-44 max-w-64 px-3 py-3 text-xs">
                        {detailText(r)}
                        {r.notes && <span className="block text-muted-foreground">{r.notes}</span>}
                      </td>
                      <td className="max-w-44 px-3 py-3">
                        <p className="truncate">
                          <bdi>{r.customer}</bdi>
                        </p>
                        {r.customer_phone && (
                          <p dir="ltr" className="text-end text-xs text-muted-foreground">
                            {r.customer_phone}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-end tabular-nums">
                        {r.at_hotel > 0 ? (
                          <b
                            className={
                              r.at_hotel_recorded ? "text-good" : "text-[oklch(0.45_0.12_65)]"
                            }
                          >
                            {formatMoney(r.at_hotel, r.currency)}
                            {r.at_hotel_recorded && (
                              <span className="block text-[11px] font-normal">اتسجل</span>
                            )}
                          </b>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-3 py-3 text-end tabular-nums",
                          r.outstanding > 0 && "font-semibold text-bad",
                        )}
                      >
                        {r.outstanding > 0 ? formatMoney(r.outstanding, r.currency) : "—"}
                        {r.on_arrival > 0 && r.outstanding > 0 && (
                          <span className="block text-[11px] font-normal text-muted-foreground">
                            عند الوصول في {r.arrival_account ?? "الخزنة"}
                          </span>
                        )}
                      </td>
                      <td className="min-w-40 px-3 py-2">
                        <span
                          className={cn(
                            "inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium",
                            STATUS_TONE[st],
                          )}
                        >
                          {STATUS_LABEL[st]}
                        </span>
                        {r.no_show_note && (
                          <span className="mt-1 block max-w-44 text-[11px] text-muted-foreground">
                            {r.no_show_note}
                          </span>
                        )}
                        {canAct && phase === "arrivals" && (
                          <div
                            className="mt-1.5 flex flex-col items-start gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {(r.kind === "hotel" && !r.external
                              ? canNoShow(r, today)
                              : canCheckIn(r, today) || canNoShow(r, today)) && (
                              <Link
                                to="/rooming"
                                search={{ id: r.reservation_id, ...(r.leg ? { leg: r.leg } : {}) }}
                                className={cn(buttonVariants({ size: "sm" }), "h-7")}
                              >
                                <DoorOpen className="size-3.5" />{" "}
                                {r.kind === "hotel" ? "التسكين الفعلي" : "التنفيذ الفعلي"}
                                {!!r.rooms_total && !!r.rooms_marked && (
                                  <span className="ms-1 rounded bg-primary-foreground/20 px-1 tabular-nums">
                                    {r.rooms_marked}/{r.rooms_total}
                                  </span>
                                )}
                              </Link>
                            )}
                            {!isReturn &&
                              !(r.kind === "hotel" && !r.external) &&
                              canCheckIn(r, today) && (
                                <Button
                                  type="button"
                                  size="sm"
                                  className="h-7"
                                  onClick={() => setAct({ kind: "in", row: r })}
                                >
                                  <CheckCircle2 className="size-3.5" />{" "}
                                  {r.kind === "hotel" ? "تم التسكين" : "تم التنفيذ"}
                                </Button>
                              )}
                            {!isReturn &&
                              !(r.kind === "hotel" && !r.external) &&
                              canNoShow(r, today) && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-bad"
                                  onClick={() => setAct({ kind: "no", row: r })}
                                >
                                  <UserX className="size-3.5" /> لم يسكن
                                </Button>
                              )}
                            {!isReturn &&
                              (r.kind === "hotel" || r.service_kind === "hotel") &&
                              ["awaiting", "hotel_confirmation", "confirmed"].includes(r.stage) && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7"
                                  onClick={() => setEditing(r.reservation_id)}
                                >
                                  <Pencil className="size-3.5" /> تعديل
                                </Button>
                              )}
                            {!isReturn && canCancel(r) && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-bad"
                                onClick={() => setCancelling(r.reservation_id)}
                              >
                                <XCircle className="size-3.5" /> إلغاء
                              </Button>
                            )}
                            {r.no_show_at && r.stage !== "checked_in" && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7"
                                onClick={() => setAct({ kind: "undo", row: r })}
                              >
                                <Undo2 className="size-3.5" /> شيل «لم يسكن»
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}

      {editing && (
        <HotelAmendById reservationId={editing} requireReason onClose={() => setEditing(null)} />
      )}
      {cancelling && <CancelById reservationId={cancelling} onClose={() => setCancelling(null)} />}

      {/* the page that becomes the PDF (off-screen) */}
      <OffscreenStage width={794}>
        <div ref={setSheet}>
          {rows.length > 0 && (
            <ManifestSheet groups={groups} company={company} from={from} to={to} />
          )}
        </div>
      </OffscreenStage>

      {act?.kind === "rooms" && <RoomArrivalsDialog row={act.row} onClose={() => setAct(null)} />}
      {act?.kind === "in" && <CheckInDialog row={act.row} onClose={() => setAct(null)} />}
      {act?.kind === "no" && (
        <ActionDialog
          title="لم يسكن (No-show)"
          description={`${act.row.ref} · ${act.row.provider ?? ""}. ده علامة بس: الحجز وفلوسه زي ما هم، والحسابات هتقرر رد أو غرامة.`}
          submitLabel="سجّل «لم يسكن»"
          destructive
          needReason
          reasonLabel="الفندق / الشركة بلّغ بإيه؟"
          onSubmit={async (note) => {
            await setNoShow(act.row.reservation_id, true, note);
            toast.success("اتسجل «لم يسكن»");
            refresh();
          }}
          onClose={() => setAct(null)}
        />
      )}
      {act?.kind === "undo" && (
        <ActionDialog
          title="شيل «لم يسكن»"
          description={`${act.row.ref} — لو الفندق رجع وقال إن الضيف وصل.`}
          submitLabel="شيل العلامة"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={async (note) => {
            await setNoShow(act.row.reservation_id, false, note);
            toast.success("اتشالت العلامة");
            refresh();
          }}
          onClose={() => setAct(null)}
        />
      )}
    </div>
  );
}
