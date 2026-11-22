// One rooming sheet for the whole booking (owner, 2026-11-19): when the same booking holds the hotel for
// more than one period («فترة تانية»), the customer fills ONE sheet — every room of every period with its
// dates on the row — and it is uploaded back here once; each period saves its own rooms.
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Download,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "@/features/master-data/components";
import { useAuth } from "@/lib/auth";
import { dateAr, formatMoney } from "@/features/operations/model";
import { hbKeys, importRoomingList, type BookingDetail } from "./api";
import {
  agesText,
  groupViews,
  matchDraftPeriods,
  periodLabel,
  planImport,
  roomCount,
  retypedRooms,
  retypedExternal,
  sheetDates,
  splitGroupRows,
  translateDraftRows,
  typeLabel,
  type SheetDates,
  type ExtRetype,
  type ParsedRow,
  type RoomingPlan,
} from "./rooming";
import { Chip, NewTypePrices, STATUS, pricesFilled } from "./RoomingList";
import { FreeSheetDialog } from "./FreeSheetDialog";
import { assignFreeRows, bookedTypes, freeTypes, type FreeExtra } from "./rooming-free";
import type { ExternalHotelLine, HotelLine } from "@/features/new-booking/model";
import { useHotelTypes } from "./hotel-types";
import { REASON, amendDates, unpricedRooms, type NewTypePrice } from "./rooming-amend";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const OPEN = ["awaiting", "hotel_confirmation", "confirmed"];

export type Planned = {
  v: BookingDetail;
  plan: RoomingPlan;
  dates: SheetDates;
  /** rooms the customer's sheet puts on another room type of the hotel */
  retype: ReturnType<typeof retypedRooms>;
  /** an outside hotel's rooms on another type: not changed from here */
  outsideRetype: string[];
  /** an outside hotel's rooms on another type (a new type is priced by the agent) */
  extRetype: ExtRetype | null;
  /** rooms of the sheet beyond the booked ones on this period's dates (contracted): added by amendment */
  adds: { typeId: string; label: string; name: string; phone: string; notes: string }[];
};

export function GroupRoomingPanel({
  members,
  onAddLines,
}: {
  members: readonly (BookingDetail | undefined)[];
  /** rooms on dates the booking doesn't have: new lines for «ضيف خدمة على الحجز» (booked by the agent) */
  onAddLines?: ((lines: (HotelLine | ExternalHotelLine)[]) => void) | undefined;
}) {
  const views = groupViews(members);
  const { allows } = useAuth();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "sheet" | "read">("");
  const [plans, setPlans] = useState<Planned[] | null>(null);
  const [fresh, setFresh] = useState<FreeExtra[]>([]);
  const [free, setFree] = useState<string[][] | null>(null);
  const first = views[0];
  const ht = useHotelTypes(
    first?.kind === "hotel" ? first.hotel.id : "",
    Boolean(first) && first?.kind !== "hotel",
  );
  if (views.length < 1) return null;
  const show = (byPeriod: Map<string, ParsedRow[]>, extra: FreeExtra[] = []) => {
    const open = views.filter((v) => OPEN.includes(v.stage));
    // extra rooms on a booked period are added to it by amendment, contracted or outside alike (owner 2026-11-22)
    const addsOf = (v: BookingDetail) =>
      extra
        .filter((x) => x.period === v.reservation_id)
        .map((x) => ({
          typeId:
            (v.kind === "hotel" ? ht.byLabel(x.label)?.id : undefined) ??
            v.rooms.find((r) => typeLabel(r) === x.label)?.room_type_id ??
            v.rooms[0]!.room_type_id,
          label: x.label || typeLabel(v.rooms[0]!),
          name: x.name,
          phone: x.phone,
          notes: x.notes,
        }));
    // rooms on dates no booked period has: new lines the agent books
    setFresh(extra.filter((x) => !open.some((o) => o.reservation_id === x.period)));
    setPlans(
      open
        .filter((v) => byPeriod.has(v.reservation_id) || addsOf(v).length > 0)
        .map((v) => {
          const rows = byPeriod.get(v.reservation_id) ?? [];
          const plan = planImport(v.rooms, rows);
          return {
            v,
            plan,
            dates: sheetDates(v, rows),
            retype:
              v.kind === "hotel" ? retypedRooms(v, plan, rows, (l) => ht.byLabel(l)?.id) : null,
            outsideRetype: [],
            extRetype: v.kind === "hotel" ? null : retypedExternal(v, plan, rows),
            adds: addsOf(v),
          };
        }),
    );
  };

  const canImport = allows("hotel_bookings.manage") && views.some((v) => OPEN.includes(v.stage));
  const total = views.reduce((s, v) => s + roomCount(v.rooms), 0);
  const filled = views.reduce(
    (s, v) =>
      s +
      v.rooms.reduce((a, r) => a + r.guest_names.slice(0, r.qty).filter((n) => n.trim()).length, 0),
    0,
  );

  const download = async () => {
    setBusy("sheet");
    try {
      await (await import("./rooming-excel")).downloadGroupSheet(views);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الشيت");
    } finally {
      setBusy("");
    }
  };

  const read = async (file: File) => {
    setBusy("read");
    try {
      const { readRoomingSheet, readTable } = await import("./rooming-excel");
      const t = await readTable(file);
      if (!t.ours) {
        setFree(t.table); // the customer's own sheet: which column is which first
        return;
      }
      const sheet = await readRoomingSheet(await file.arrayBuffer());
      if (!sheet.group)
        throw new Error("ده شيت فترة واحدة — ارفعه من كارت الفترة بتاعته، أو نزّل شيت الحجز كله");
      let byPeriod = splitGroupRows(sheet.rows);
      if (sheet.periods) {
        // made in «إنشاء حجز» before booking: each period finds its booked service by hotel + dates
        const match = matchDraftPeriods(sheet.periods, views);
        const out = new Map<string, ParsedRow[]>();
        for (const [id, rows] of byPeriod) {
          const v = match.get(id);
          if (v) out.set(v.reservation_id, translateDraftRows(rows, v));
        }
        const lost = sheet.periods.filter((p) => !match.has(p.id));
        if (match.size === 0) throw new Error("تواريخ الشيت مش زي تواريخ فترات الحجز ده");
        if (lost.length)
          toast.warning(
            `فترة مش لاقيينها في الحجز (اتغيرت تواريخها؟): ${lost.map((p) => `${p.hotel} ${dateAr(p.check_in)}`).join("، ")}`,
          );
        byPeriod = out;
      } else if (!views.some((v) => sheet.group!.includes(v.reservation_id)))
        throw new Error("الشيت ده بتاع حجز تاني");
      show(byPeriod);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر قراية الشيت");
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="rounded-xl border border-lime/70 bg-lime/15 p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-semibold">
            <CalendarRange className="size-4 text-primary" />
            شيت المستلمين للحجز كله{views.length > 1 ? ` — ${views.length} فترات` : ""}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            شيت واحد فيه كل الغرف، وكل صف عليه تاريخ دخوله وخروجه. العميل يكتب الأسماء ويغيّر أي
            تاريخ، ولما ترفعه هنا كل فترة تاخد أساميها — وفترة اتغيرت تواريخها كلها بتتعدّل في
            الحجز.
          </p>
          <ul className="mt-1.5 space-y-0.5 text-xs">
            {views.map((v, i) => (
              <li key={v.reservation_id} className="tabular-nums">
                <b>{i + 1})</b> {v.hotel.name} · {periodLabel(v, dateAr)} · {roomCount(v.rooms)}{" "}
                غرفة{" "}
                <span className="text-muted-foreground" dir="ltr">
                  {v.ref}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
            filled === total ? "bg-primary text-primary-foreground" : "bg-background",
          )}
        >
          {filled} / {total} اسم
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy !== ""} onClick={download}>
          {busy === "sheet" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          تنزيل شيت الحجز كله
        </Button>
        {canImport && (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy !== ""}
              onClick={() => input.current?.click()}
            >
              {busy === "read" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Upload className="size-4" />
              )}
              رفع الشيت بعد ما يتملي
            </Button>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              aria-label="ملف شيت المستلمين للحجز كله"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void read(f);
              }}
            />
          </>
        )}
      </div>
      {free && (
        <FreeSheetDialog
          table={free}
          types={freeTypes(
            bookedTypes(
              views.map((v) => ({
                id: v.reservation_id,
                hotel: v.hotel.name,
                check_in: v.check_in,
                check_out: v.check_out,
                rooms: v.rooms,
                grouped: true,
              })),
            ),
            ht.labels,
          )}
          onClose={() => setFree(null)}
          onDone={(rows, typeMap) => {
            setFree(null);
            const r = assignFreeRows(
              views.map((v) => ({
                id: v.reservation_id,
                hotel: v.hotel.name,
                check_in: v.check_in,
                check_out: v.check_out,
                rooms: v.rooms,
                grouped: true,
              })),
              rows,
              typeMap,
            );
            r.issues.forEach((i) => toast.warning(i));
            show(splitGroupRows(r.rows), r.extra);
          }}
        />
      )}
      {plans && (
        <GroupPreview
          plans={plans}
          fresh={fresh}
          onFresh={
            onAddLines && fresh.length
              ? async () => {
                  const { linesFromSheet } = await import("@/features/new-booking/amend");
                  const base = views[0]!;
                  onAddLines(linesFromSheet(base, fresh, ht.list));
                }
              : undefined
          }
          onClose={() => setPlans(null)}
          onSaved={() => {
            setPlans(null);
            void qc.invalidateQueries({ queryKey: hbKeys.all });
          }}
        />
      )}
    </div>
  );
}

/** A period with a real error in its sheet rows blocks the save (an unchanged period does not). */
export const hasError = (p: Planned) => p.plan.issues.some((i) => i.level === "error");

/** Does this period have anything to save? (names, children, extra rooms, new dates, another room type) */
export const hasWork = (p: Planned) =>
  p.plan.changed > 0 ||
  p.plan.kidsChanged > 0 ||
  p.plan.added.length > 0 ||
  p.adds.length > 0 ||
  p.dates.kind === "period" ||
  Boolean(p.retype?.moves.length) ||
  Boolean(p.extRetype);

function GroupPreview({
  plans,
  fresh,
  onFresh,
  onClose,
  onSaved,
}: {
  plans: Planned[];
  fresh: readonly FreeExtra[];
  onFresh?: (() => Promise<void>) | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [prices, setPrices] = useState<Record<string, NewTypePrice>>({});
  // contracted periods whose new dates / rooms have no selling price: the agent types the night price here
  const [unpriced, setUnpriced] = useState<Record<string, { typeId: string; name: string }[]>>({});
  const [sell, setSell] = useState<Record<string, string>>({});
  const [belowReason, setBelowReason] = useState("");
  const [needReason, setNeedReason] = useState(false);
  const amendArgs = (p: Planned) => {
    const moves = p.retype?.moves.length ? p.retype.rooms : undefined;
    const needs = p.dates.kind === "period" || !!moves || p.adds.length > 0;
    return {
      moves,
      needs,
      ci: p.dates.kind === "period" ? p.dates.checkIn : p.v.check_in,
      co: p.dates.kind === "period" ? p.dates.checkOut : p.v.check_out,
    };
  };
  useEffect(() => {
    let live = true;
    void (async () => {
      const out: Record<string, { typeId: string; name: string }[]> = {};
      for (const p of plans) {
        const a = amendArgs(p);
        if (p.v.kind !== "hotel" || !a.needs) continue;
        try {
          const miss = await unpricedRooms(p.v, p.plan, a.ci, a.co, a.moves, p.adds);
          if (miss.length) out[p.v.reservation_id] = miss;
        } catch {
          /* the save itself will report it */
        }
      }
      if (live) setUnpriced(out);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plans]);
  const missing = Object.entries(unpriced).flatMap(([res, rs]) =>
    rs.map((r) => ({ key: `${res}:${r.typeId}`, res, ...r })),
  );
  const sellOk = missing.every((m) => Number(sell[m.key]) > 0);
  const newLabels = [...new Set(plans.flatMap((p) => p.extRetype?.newLabels ?? []))];
  const ok =
    plans.every((p) => !hasError(p)) &&
    (fresh.length > 0 || plans.some(hasWork)) &&
    pricesFilled(newLabels, prices) &&
    sellOk &&
    (!needReason || belowReason.trim().length > 0);
  const save = async () => {
    setSaving(true);
    setError("");
    let done = 0;
    try {
      for (const { v, plan, dates, retype, adds, extRetype } of plans) {
        const moves = retype?.moves.length ? retype.rooms : undefined;
        const extChange = v.kind !== "hotel" && (plan.kidsChanged > 0 || plan.added.length > 0);
        if (dates.kind === "period" || moves || adds.length || extChange || extRetype) {
          await amendDates(
            v,
            plan,
            dates.kind === "period" ? dates.checkIn : v.check_in,
            dates.kind === "period" ? dates.checkOut : v.check_out,
            moves,
            adds,
            extRetype ? { move: extRetype, prices } : undefined,
            {
              sellUnits: Object.fromEntries(
                (unpriced[v.reservation_id] ?? []).map((m) => [
                  m.typeId,
                  Number(sell[`${v.reservation_id}:${m.typeId}`]),
                ]),
              ),
              ...(belowReason.trim() ? { belowReason: belowReason.trim() } : {}),
            },
          );
          done++;
          continue;
        }
        if (plan.changed === 0 && plan.kidsChanged === 0 && plan.added.length === 0) continue;
        await importRoomingList(v.reservation_id, plan.lines);
        done++;
      }
      if (onFresh) await onFresh();
      toast.success(
        [
          done ? `اتحفظت الأسماء في ${done} فترة` : "",
          onFresh
            ? `اتضافت ${fresh.length} غرفة جديدة تحت «ضيف خدمة على الحجز» — راجع السعر واحجزها`
            : "",
        ]
          .filter(Boolean)
          .join(" · ") || "مفيش حاجة اتغيرت",
      );
      onSaved();
    } catch (e) {
      if (e instanceof Error && e.message.includes("محتاج موافقة المدير العام"))
        setNeedReason(true);
      setError(
        (e instanceof Error ? e.message : "تعذر الحفظ") +
          (done ? ` — اتحفظ ${done} فترة قبل الغلطة` : ""),
      );
      if (done) onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <div className="border-b p-5">
          <DialogTitle>مراجعة شيت المستلمين — الحجز كله</DialogTitle>
          <DialogDescription className="mt-1">
            كل فترة بأساميها. مفيش حاجة اتغيرت لحد ما تضغط «حفظ».
          </DialogDescription>
          {plans.length === 0 && (
            <p className="mt-2 text-sm text-bad">مفيش فترة مفتوحة للتعديل في الشيت ده.</p>
          )}
        </div>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto p-4">
          {missing.length > 0 && (
            <section className="space-y-2 rounded-lg border bg-warn/10 p-3 text-xs">
              <p className="font-semibold">
                فترات/غرف مالهاش سعر بيع — اكتب «سعر بيعك في الليلة» لكل غرفة
              </p>
              {missing.map((m) => (
                <label key={m.key} className="flex items-center justify-between gap-2">
                  <span>
                    {m.name} · {plans.find((p) => p.v.reservation_id === m.res)?.v.check_in}
                  </span>
                  <Input
                    inputMode="decimal"
                    className="w-32"
                    placeholder="سعر الليلة"
                    value={sell[m.key] ?? ""}
                    onChange={(e) => setSell((x) => ({ ...x, [m.key]: e.target.value }))}
                  />
                </label>
              ))}
              <p className="text-muted-foreground">
                لو السعر أقل من الحد الأدنى أو التكلفة، التعديل بيتحفظ ويستنى موافقة المدير العام.
              </p>
            </section>
          )}
          {needReason && (
            <section className="space-y-1 rounded-lg border bg-bad/10 p-3 text-xs">
              <p className="font-semibold">
                السعر أقل من المسموح — اكتب سبب لطلب موافقة المدير العام
              </p>
              <Textarea
                value={belowReason}
                onChange={(e) => setBelowReason(e.target.value)}
                placeholder="سبب الخصم"
              />
              <p className="text-muted-foreground">
                بعد الحفظ الحجز بيرجع «مستني المورد» لحد ما المدير العام يوافق.
              </p>
            </section>
          )}
          {newLabels.length > 0 && (
            <section className="rounded-lg border bg-warn/10 p-3 text-xs">
              <NewTypePrices
                labels={newLabels}
                value={prices}
                onChange={setPrices}
                currency={plans[0]?.v.currency ?? ""}
              />
            </section>
          )}
          {fresh.length > 0 && (
            <section className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
              <p className="font-semibold">{fresh.length} غرفة في الشيت مش في الحجز</p>
              <ul className="mt-1 space-y-0.5 text-xs">
                {fresh.map((x, k) => (
                  <li key={k} className="tabular-nums">
                    {x.name || "—"} · {x.label || "غرفة"} · {x.checkIn} ← {x.checkOut}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">
                {onFresh
                  ? "بعد الحفظ بتتضاف لوحدها تحت «ضيف خدمة على الحجز» بنفس الفندق وتواريخها والأسماء — تراجع سعرها وتدفع وتحجزها زي أي خدمة."
                  : "ضيفها من «ضيف خدمة على الحجز»."}
              </p>
            </section>
          )}
          {plans.map(({ v, plan, dates, retype, outsideRetype, adds, extRetype }, i) => {
            const issues = [...plan.issues].sort((a) => (a.level === "error" ? -1 : 1));
            return (
              <section key={v.reservation_id} className="rounded-lg border">
                <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2 text-sm">
                  <b>
                    الفترة {i + 1} — {v.hotel.name}
                  </b>
                  <span className="tabular-nums text-muted-foreground">
                    {periodLabel(v, dateAr)}
                  </span>
                  <span className="ms-auto flex flex-wrap gap-1.5 text-xs">
                    <Chip ok={plan.filled === plan.total}>
                      {plan.filled} / {plan.total}
                    </Chip>
                    <Chip>{plan.changed} اتغير</Chip>
                    {plan.added.map((a) => (
                      <Chip key={a.type} strong>
                        +{a.count} {a.type} · {formatMoney(a.value, v.currency)}
                      </Chip>
                    ))}
                  </span>
                </div>
                {dates.kind === "period" && (
                  <p className="border-b bg-warn/10 px-3 py-2 text-xs">
                    التواريخ هتتغير لـ{" "}
                    <b className="tabular-nums">
                      {periodLabel(
                        {
                          check_in: dates.checkIn,
                          check_out: dates.checkOut,
                          nights: Math.round(
                            (Date.parse(dates.checkOut) - Date.parse(dates.checkIn)) / 86400000,
                          ),
                        },
                        dateAr,
                      )}
                    </b>{" "}
                    — الليالي اللي فضلت بسعرها والجديدة بسعر النهارده، ولو الحجز مؤكد بيرجع يستنى
                    تأكيد الفندق. السبب: «{REASON}».
                  </p>
                )}
                {retype && retype.moves.length > 0 && (
                  <p className="border-b bg-warn/10 px-3 py-2 text-xs">
                    نوع الغرف هيتغير:{" "}
                    <b>{retype.moves.map((m) => `${m.from} ← ${m.to}`).join("، ")}</b> — الغرف
                    الجديدة بسعر النهارده، ولو الحجز مؤكد بيرجع يستنى تأكيد الفندق.
                  </p>
                )}
                {adds.length > 0 && (
                  <p className="border-b bg-warn/10 px-3 py-2 text-xs">
                    هيتضاف للفترة دي {adds.length} غرفة:{" "}
                    <b>{adds.map((a) => `${a.label}${a.name ? ` (${a.name})` : ""}`).join("، ")}</b>{" "}
                    — بسعر النهارده، ولو الحجز مؤكد بيرجع يستنى تأكيد الفندق.
                  </p>
                )}
                {extRetype && (
                  <p className="border-b bg-warn/10 px-3 py-2 text-xs">
                    نوع الغرف هيتغير:{" "}
                    <b>{extRetype.moves.map((m) => `${m.from} ← ${m.to}`).join("، ")}</b> — لو الحجز
                    مؤكد بيرجع يستنى تأكيد الفندق.
                  </p>
                )}
                {(outsideRetype.length > 0 || (retype?.unknown.length ?? 0) > 0) && (
                  <p className="border-b bg-bad/10 px-3 py-2 text-xs text-bad">
                    نوع غرفة مش هيتغير من هنا (
                    {[...outsideRetype, ...(retype?.unknown ?? [])].join("، ")}) — غيّره من «عدّل
                    الفندق».
                  </p>
                )}
                {dates.kind === "partial" && (
                  <p className="border-b bg-bad/10 px-3 py-2 text-xs text-bad">
                    تواريخ {dates.rooms.join("، ")} اتغيرت لوحدها — غرفة مش بتتنقل لوحدها بعد الحجز:
                    غيّرها من «عدّل الفندق» أو ضيف فترة بالتواريخ دي. الأسماء هتتحفظ والتواريخ لأ.
                  </p>
                )}
                {issues.length > 0 && (
                  <ul className="space-y-1 border-b px-3 py-2 text-xs">
                    {issues.map((x, k) => (
                      <li
                        key={k}
                        className={cn(
                          "flex items-start gap-1.5",
                          x.level === "error" ? "text-bad" : "text-[oklch(0.45_0.12_65)]",
                        )}
                      >
                        <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                        {x.message}
                      </li>
                    ))}
                  </ul>
                )}
                <table className="w-full text-sm">
                  <tbody>
                    {plan.rooms.map((r) => (
                      <tr key={`${r.typeId}-${r.number}`} className="border-b last:border-0">
                        <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">
                          {r.type} {r.number}
                        </td>
                        <td className="px-3 py-1.5 font-medium">{r.name || "—"}</td>
                        <td dir="ltr" className="px-3 py-1.5 text-end tabular-nums">
                          {r.phone}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">
                          {r.kids.length ? `${r.kids.length} (${agesText(r.kids)})` : ""}
                        </td>
                        <td className="px-3 py-1.5 text-end">
                          <span
                            className={cn("rounded-full px-2 py-0.5 text-xs", STATUS[r.status].cls)}
                          >
                            {STATUS[r.status].label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          <Button onClick={save} disabled={!ok || saving}>
            {saving ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CheckCircle2 className="size-4" />
            )}
            حفظ في الحجز
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            إلغاء
          </Button>
          <FormError message={error} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
