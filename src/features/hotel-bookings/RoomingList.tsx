// Rooming list panel inside the booking file: download the sheet for the customer, upload it back
// with a preview before anything is saved, and a clean list for the hotel.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "@/features/master-data/components";
import { formatMoney } from "@/features/operations/model";
import { importRoomingList, type BookingDetail } from "./api";
import { FreeSheetDialog } from "./FreeSheetDialog";
import { RoomingEditor } from "./RoomingEditor";
import { assignFreeRows, bookedTypes, freeTypes } from "./rooming-free";
import { useHotelTypes } from "./hotel-types";
import { amendDates, amendPricePeriod, type NewTypePrice } from "./rooming-amend";
import { SheetPricing } from "./SheetPricing";
import { pricingState, unitsOf, type PricePeriod } from "./sheet-pricing";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  agesText,
  isGroup,
  planImport,
  roomCount,
  matchDraftPeriods,
  roomingView,
  retypedRooms,
  retypedExternal,
  splitGroupRows,
  type ExtRetype,
  translateDraftRows,
  type RoomingPlan,
} from "./rooming";

export const STATUS: Record<
  RoomingPlan["rooms"][number]["status"],
  { label: string; cls: string }
> = {
  new: { label: "جديد", cls: "bg-lime/40 text-primary" },
  changed: { label: "اتغير", cls: "bg-warn/20 text-[oklch(0.45_0.12_65)]" },
  same: { label: "زي ما هو", cls: "bg-muted text-muted-foreground" },
  empty: { label: "فاضي", cls: "bg-bad/10 text-bad" },
  added: { label: "غرفة زيادة", cls: "bg-primary-solid text-primary-foreground" },
};

export function RoomingListPanel({
  b,
  canImport,
  onSaved,
}: {
  b: BookingDetail;
  canImport: boolean;
  onSaved: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "customer" | "hotel" | "read">("");
  const [plan, setPlan] = useState<RoomingPlan | null>(null);
  const [free, setFree] = useState<string[][] | null>(null);
  const [typing, setTyping] = useState(false);
  const [retype, setRetype] = useState<ReturnType<typeof retypedRooms>>(null);
  const [extRetype, setExtRetype] = useState<ExtRetype | null>(null);
  const ht = useHotelTypes(b.kind === "hotel" ? b.hotel.id : "", b.kind !== "hotel");
  const total = roomCount(b.rooms);
  const filled = b.rooms.reduce(
    (s, r) => s + r.guest_names.slice(0, r.qty).filter((n) => n.trim()).length,
    0,
  );
  const group = b.is_group ?? isGroup(b.rooms);

  const run = async (kind: "customer" | "hotel") => {
    setBusy(kind);
    try {
      const x = await import("./rooming-excel");
      await (kind === "customer" ? x.downloadCustomerSheet(b) : x.downloadHotelSheet(b));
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
      if (sheet.reservationId && sheet.reservationId !== b.reservation_id)
        throw new Error(`الشيت ده بتاع حجز ${sheet.ref ?? "تاني"}، مش ${b.ref}`);
      // the whole-booking sheet (every period) also works here: only this period's rows are read
      if (sheet.periods) {
        const [id, v] = [...matchDraftPeriods(sheet.periods, [b])][0] ?? [];
        if (!id || !v) throw new Error(`الشيت مفيهوش فترة ${b.hotel.name} بتواريخ ${b.ref}`);
        setPlan(
          planImport(b.rooms, translateDraftRows(splitGroupRows(sheet.rows).get(id) ?? [], v)),
        );
        return;
      }
      if (sheet.group) {
        if (!sheet.group.includes(b.reservation_id))
          throw new Error(`الشيت ده بتاع حجز تاني، مش ${b.ref}`);
        setPlan(planImport(b.rooms, splitGroupRows(sheet.rows).get(b.reservation_id) ?? []));
        return;
      }
      setPlan(planImport(b.rooms, sheet.rows));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر قراية الشيت");
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div
      className={cn(
        "mb-4 rounded-xl border p-3",
        group ? "border-lime/70 bg-lime/15" : "border-dashed bg-muted/20",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-semibold">
            <Users className="size-4 text-primary" />
            {group ? `حجز مجموعة — ${total} غرفة` : "شيت المستلمين (Rooming List)"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {group
              ? "نزّل الشيت وابعته للشركة تكتب مستلم كل غرفة، وارفعه هنا لما يرجع. الحجز يتبعت للفندق من غير ما يستنى الأسماء، والتسكين محتاجها."
              : "لأي عدد غرف: شيت Excel بغرفة في كل صف — اسم المستلم، تليفونه، عدد الأطفال وسن كل طفل، وملاحظات. ابعته للعميل أو املاه إنت وارفعه."}
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
            filled === total ? "bg-primary-solid text-primary-foreground" : "bg-background",
          )}
        >
          {filled} / {total} اسم
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={group ? "default" : "outline"}
          disabled={busy !== ""}
          onClick={() => run("customer")}
        >
          {busy === "customer" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          تنزيل الشيت للشركة
        </Button>
        {canImport && (
          <>
            <Button
              type="button"
              size="sm"
              disabled={busy !== "" || total === 0}
              onClick={() => setTyping(true)}
            >
              <Pencil className="size-4" /> اكتب الأسماء هنا
            </Button>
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
              aria-label="ملف شيت المستلمين"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void read(f);
              }}
            />
          </>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy !== "" || filled === 0}
          onClick={() => run("hotel")}
        >
          {busy === "hotel" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <FileSpreadsheet className="size-4" />
          )}
          شيت للفندق
        </Button>
      </div>
      {typing && <RoomingTyping members={[b]} onClose={() => setTyping(false)} onSaved={onSaved} />}
      {free && (
        <FreeSheetDialog
          table={free}
          types={freeTypes(
            bookedTypes([
              {
                id: b.reservation_id,
                hotel: b.hotel.name,
                check_in: b.check_in,
                check_out: b.check_out,
                rooms: b.rooms,
                grouped: false,
              },
            ]),
            ht.labels,
          )}
          onClose={() => setFree(null)}
          onDone={(rows, typeMap) => {
            setFree(null);
            const r = assignFreeRows(
              [
                {
                  id: b.reservation_id,
                  hotel: b.hotel.name,
                  check_in: b.check_in,
                  check_out: b.check_out,
                  rooms: b.rooms,
                  grouped: false,
                },
              ],
              rows,
              typeMap,
            );
            r.issues.forEach((i) => toast.warning(i));
            if (r.extra.length)
              toast.warning(
                `فيه ${r.extra.length} غرفة في الشيت مش في الحجز — ارفعه من «شيت المستلمين للحجز كله» فوق عشان تتضاف`,
              );
            const p = planImport(b.rooms, r.rows);
            if (b.kind === "hotel") setRetype(retypedRooms(b, p, r.rows, (l) => ht.byLabel(l)?.id));
            else setExtRetype(retypedExternal(b, p, r.rows));
            setPlan(p);
          }}
        />
      )}
      {plan && (
        <ImportPreview
          b={b}
          plan={plan}
          retype={retype}
          extRetype={extRetype}
          onClose={() => {
            setPlan(null);
            setRetype(null);
            setExtRetype(null);
          }}
          onSaved={() => {
            setPlan(null);
            onSaved();
          }}
        />
      )}
    </div>
  );
}

/**
 * «اكتب الأسماء هنا»: the typed sheet (one period, or every period of a hotel) goes through the same
 * preview as the Excel upload, one period after the other; nothing is saved before it is checked.
 */
export function RoomingTyping({
  members: booked,
  onClose,
  onSaved,
}: {
  members: readonly BookingDetail[];
  onClose: () => void;
  onSaved: () => void;
}) {
  // an outside hotel is typed the same way, through its room lines (owner 2026-11-22)
  const members = useMemo(
    () => booked.map((m) => roomingView(m)).filter((m): m is BookingDetail => m !== null),
    [booked],
  );
  const [queue, setQueue] = useState<{ b: BookingDetail; plan: RoomingPlan }[] | null>(null);
  const [saved, setSaved] = useState(0);
  const close = () => {
    if (saved > 0) onSaved();
    onClose();
  };
  if (members.length === 0) return null;
  if (!queue)
    return (
      <RoomingEditor
        members={members}
        onClose={onClose}
        onReview={(items) => {
          const q = items
            .map(({ b, rows }) => ({ b, plan: planImport(b.rooms, rows) }))
            .filter((x) => x.plan.ok);
          if (q.length === 0) {
            toast.info("مفيش تغيير يتحفظ");
            onClose();
            return;
          }
          setQueue(q);
        }}
      />
    );
  const cur = queue[0]!;
  return (
    <ImportPreview
      key={cur.b.reservation_id}
      b={cur.b}
      plan={cur.plan}
      retype={null}
      onClose={close}
      onSaved={() => {
        const rest = queue.slice(1);
        if (rest.length) {
          setSaved((n) => n + 1);
          setQueue(rest);
        } else {
          onSaved();
          onClose();
        }
      }}
    />
  );
}

function ImportPreview({
  b,
  plan,
  retype,
  extRetype,
  onClose,
  onSaved,
}: {
  b: BookingDetail;
  plan: RoomingPlan;
  /** rooms the customer's sheet puts on another room type: saved as a hotel amendment */
  retype?: ReturnType<typeof retypedRooms>;
  /** outside hotel: the same, a new type comes with the night prices the agent types */
  extRetype?: ExtRetype | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [error, setError] = useState("");
  const [prices, setPrices] = useState<Record<string, NewTypePrice>>({});
  // another room type of the hotel: the amendment priced like «إنشاء حجز» (owner 2026-11-22)
  const [period, setPeriod] = useState<PricePeriod | null | undefined>(
    b.kind === "hotel" && retype?.moves.length ? undefined : null,
  );
  const [units, setUnits] = useState<Record<string, string>>({});
  const [belowReason, setBelowReason] = useState("");
  const [needReason, setNeedReason] = useState(false);
  useEffect(() => {
    if (b.kind !== "hotel" || !retype?.moves.length) return;
    let live = true;
    amendPricePeriod(b, plan, b.check_in, b.check_out, retype.rooms)
      .then((x) => live && setPeriod(x))
      .catch(() => live && setPeriod(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b.reservation_id]);
  const pricing = pricingState(period ? [period] : [], units);
  const askReason = needReason || pricing.under.length > 0;
  const pricesOk =
    period !== undefined &&
    pricesFilled(extRetype?.newLabels ?? [], prices) &&
    pricing.missing.length === 0 &&
    (!askReason || belowReason.trim().length >= 3);
  const belowOpts = belowReason.trim() ? { belowReason: belowReason.trim() } : undefined;
  const save = useMutation({
    mutationFn: async () => {
      if (extRetype?.moves.length) {
        await amendDates(
          b,
          plan,
          b.check_in,
          b.check_out,
          undefined,
          [],
          { move: extRetype, prices },
          belowOpts,
        );
        return { filled: plan.filled, rooms: plan.total, added: {} } as Awaited<
          ReturnType<typeof importRoomingList>
        >;
      }
      if (retype?.moves.length) {
        await amendDates(b, plan, b.check_in, b.check_out, retype.rooms, [], undefined, {
          sellUnits: unitsOf(b.reservation_id, units),
          ...(belowReason.trim() ? { belowReason: belowReason.trim() } : {}),
        });
        return { filled: plan.filled, rooms: plan.total, added: {} } as Awaited<
          ReturnType<typeof importRoomingList>
        >;
      }
      if (b.kind !== "hotel" && (plan.kidsChanged > 0 || plan.added.length > 0)) {
        // outside hotel: extra rooms / changed children are an amendment, like a contracted one
        await amendDates(b, plan, b.check_in, b.check_out, undefined, [], undefined, belowOpts);
        return { filled: plan.filled, rooms: plan.total, added: {} } as Awaited<
          ReturnType<typeof importRoomingList>
        >;
      }
      return importRoomingList(b.reservation_id, plan.lines);
    },
    onSuccess: (r) => {
      const extra = Object.values(r.added ?? {}).reduce((s, n) => s + n, 0);
      toast.success(
        `اتحفظت أسماء ${r.filled} من ${r.rooms} غرفة${extra ? ` واتضاف ${extra} غرفة` : ""}`,
      );
      onSaved();
    },
    onError: (e) => {
      if (e instanceof Error && e.message.includes("محتاج موافقة المدير العام"))
        setNeedReason(true);
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
    },
  });
  const errors = plan.issues.filter((i) => i.level === "error");
  const warns = plan.issues.filter((i) => i.level === "warn");

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <div className="border-b p-5">
          <DialogTitle>مراجعة شيت المستلمين — {b.ref}</DialogTitle>
          <DialogDescription className="mt-1">
            ده اللي هيتحفظ في الحجز. مفيش حاجة اتغيرت لحد ما تضغط «حفظ».
          </DialogDescription>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Chip ok={plan.filled === plan.total}>
              {plan.filled} / {plan.total} غرفة ليها اسم
            </Chip>
            <Chip>{plan.changed} غرفة جديدة أو اتغيرت</Chip>
            {plan.kidsChanged > 0 && <Chip strong>{plan.kidsChanged} غرفة اتغير أطفالها</Chip>}
            {plan.added.map((a) => (
              <Chip key={a.type} strong>
                +{a.count} {a.type}
                {a.value > 0 ? ` · ${formatMoney(a.value, b.currency)}` : ""}
              </Chip>
            ))}
          </div>
          {askReason && (
            <div className="mt-3 space-y-1 rounded-lg border bg-bad/10 p-3 text-xs">
              <p className="font-semibold">
                السعر أقل من المسموح — اكتب سبب لطلب موافقة المدير العام
              </p>
              {pricing.under.length > 0 && (
                <ul className="list-inside list-disc text-bad">
                  {pricing.under.map((u) => (
                    <li key={u}>{u}</li>
                  ))}
                </ul>
              )}
              <Textarea
                value={belowReason}
                onChange={(e) => setBelowReason(e.target.value)}
                placeholder="سبب البيع بالسعر ده"
              />
            </div>
          )}
          {plan.added.length > 0 && b.kind !== "hotel" && (
            <p className="mt-2 text-xs text-muted-foreground">
              الغرف الزيادة بتتضاف بنفس سعر الغرفة المسجل في الحجز
              {b.stage !== "awaiting" &&
                " — ولو الحجز مؤكد بيرجع يستنى تأكيد الفندق، والزيادة تتحصّل من العميل"}
              .
            </p>
          )}
          {plan.added.length > 0 && b.kind === "hotel" && (
            <p className="mt-2 text-xs text-muted-foreground">
              الغرف الزيادة بتتضاف بنفس سعر الغرفة في الحجز، والإجمالي يبقى{" "}
              <b className="tabular-nums">{formatMoney(b.due + plan.addedValue, b.currency)}</b>
              {b.stage !== "awaiting" && " — والزيادة تتحصّل من العميل"}.
            </p>
          )}
        </div>
        {retype && retype.moves.length > 0 && (
          <p className="border-b bg-warn/10 px-5 py-2 text-xs">
            نوع الغرف هيتغير: <b>{retype.moves.map((m) => `${m.from} ← ${m.to}`).join("، ")}</b> —
            الغرف الجديدة بسعر النهارده، ولو الحجز مؤكد بيرجع يستنى تأكيد الفندق.
          </p>
        )}
        {period !== null && (
          <div className="max-h-[40vh] overflow-y-auto border-b px-5 py-3">
            <SheetPricing
              periods={period ? [period] : []}
              units={units}
              onUnits={setUnits}
              loading={period === undefined}
            />
          </div>
        )}
        {extRetype && extRetype.moves.length > 0 && (
          <div className="space-y-2 border-b bg-warn/10 px-5 py-2 text-xs">
            <p>
              نوع الغرف هيتغير:{" "}
              <b>{extRetype.moves.map((m) => `${m.from} ← ${m.to}`).join("، ")}</b> — لو الحجز مؤكد
              بيرجع يستنى تأكيد الفندق.
            </p>
            <NewTypePrices
              labels={extRetype.newLabels}
              value={prices}
              onChange={setPrices}
              currency={b.currency}
            />
          </div>
        )}
        {plan.kidsChanged > 0 && (
          <p className="border-b px-5 py-2 text-xs text-muted-foreground">
            الأطفال بيتحسبوا تاني بسنهم حسب سياسة الفندق — لو فيه زيادة بتتضاف على اللي على العميل.
          </p>
        )}
        {(errors.length > 0 || warns.length > 0) && (
          <ul className="max-h-32 space-y-1 overflow-y-auto border-b bg-muted/30 px-5 py-3 text-sm">
            {[...errors, ...warns].map((i, k) => (
              <li
                key={k}
                className={cn(
                  "flex items-start gap-2",
                  i.level === "error" ? "text-bad" : "text-[oklch(0.45_0.12_65)]",
                )}
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {i.message}
              </li>
            ))}
          </ul>
        )}
        <div className="max-h-[45vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-3 py-2 text-start font-medium">الغرفة</th>
                <th className="px-3 py-2 text-start font-medium">المستلم</th>
                <th className="px-3 py-2 text-start font-medium">التليفون</th>
                <th className="px-3 py-2 text-start font-medium">الأطفال</th>
                <th className="px-3 py-2 text-start font-medium">ملاحظات</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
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
                    {r.kids.length ? `${r.kids.length} (${agesText(r.kids)})` : "—"}
                  </td>
                  <td className="px-3 py-1.5 text-muted-foreground">{r.notes}</td>
                  <td className="px-3 py-1.5 text-end">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs", STATUS[r.status].cls)}>
                      {STATUS[r.status].label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          <Button onClick={() => save.mutate()} disabled={!plan.ok || save.isPending || !pricesOk}>
            {save.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CheckCircle2 className="size-4" />
            )}
            حفظ في الحجز
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            إلغاء
          </Button>
          <FormError message={error} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Chip({
  children,
  ok,
  strong,
}: {
  children: React.ReactNode;
  ok?: boolean;
  strong?: boolean;
}) {
  return (
    <span
      className={cn(
        "rounded-full border px-2.5 py-1 tabular-nums",
        ok && "border-primary bg-primary-solid text-primary-foreground",
        strong && "border-lime bg-lime/40 font-semibold text-primary",
      )}
    >
      {children}
    </span>
  );
}

/** All the night prices of the new room types are typed (sell, cost: both above 0). */
export const pricesFilled = (
  labels: readonly string[],
  v: Readonly<Record<string, NewTypePrice>>,
) => labels.every((l) => Number(v[l]?.sell) > 0 && Number(v[l]?.cost) > 0);

/** «سعر الغرفة الجديدة»: the agent prices a room type the outside booking didn't have, per night. */
export function NewTypePrices({
  labels,
  value,
  onChange,
  currency,
}: {
  labels: readonly string[];
  value: Record<string, NewTypePrice>;
  onChange: (v: Record<string, NewTypePrice>) => void;
  currency: string;
}) {
  if (labels.length === 0) return null;
  const set = (l: string, p: Partial<NewTypePrice>) =>
    onChange({ ...value, [l]: { cost: "", sell: "", ...value[l], ...p } });
  return (
    <div className="space-y-1.5">
      <p className="font-medium">اكتب سعر الليلة للغرف الجديدة ({currency}):</p>
      {labels.map((l) => (
        <div key={l} className="flex flex-wrap items-center gap-2">
          <span className="min-w-24 font-semibold">{l}</span>
          <label className="flex items-center gap-1">
            سعر الشركة
            <Input
              aria-label={`سعر الشركة — ${l}`}
              type="number"
              dir="ltr"
              min={0}
              className="h-8 w-28 tabular-nums"
              value={value[l]?.cost ?? ""}
              onChange={(e) => set(l, { cost: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-1">
            سعر البيع
            <Input
              aria-label={`سعر البيع — ${l}`}
              type="number"
              dir="ltr"
              min={0}
              className="h-8 w-28 tabular-nums"
              value={value[l]?.sell ?? ""}
              onChange={(e) => set(l, { sell: e.target.value })}
            />
          </label>
        </div>
      ))}
    </div>
  );
}
