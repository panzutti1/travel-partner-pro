// «إضافة غرفة» from the hotel view of the «كل الحجوزات» quick panel (owner 2026-12-06: «تاب حلو صغيرة في نص الصفحة …
// ويعمل حفظ على طول»). A small dialog, not the big editor:
//  · an outside hotel: the room, how many, the night's selling price and cost (weekend optional), children's ages;
//  · a contracted hotel: the hotel's room types with today's list price, minimum and cost per night (quote_stay),
//    how many, and a typed night price for a type the booking doesn't have yet.
// It saves through the booking page's own amendment (lineFromDetail → amendPayload / amendExternalPayload →
// hotel_booking_amend / hotel_booking_amend_external): every existing room, name and price stays as booked, the
// server's rules decide (minimum / cost → the GM, re-confirmation by the hotel), nothing is priced here.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BedDouble, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { formatMoney } from "@/features/operations/model";
import { quoteStay, roomSummary } from "@/features/operations/api";
import {
  catalogQuery,
  hbKeys,
  roomTypesOf,
  type BookingDetail,
} from "@/features/hotel-bookings/api";
import { amendExternalHotel, amendHotel } from "@/features/new-booking/api";
import {
  amendExternalPayload,
  amendPayload,
  lineFromDetail,
  paxFromDetail,
} from "@/features/new-booking/amend";
import { nextKey, type ExternalHotelLine, type HotelLine } from "@/features/new-booking/model";
import { hotelDeal } from "./model";

const AR_CSS = `
.ar{display:grid;gap:12px;font-family:"Cairo",var(--font-sans)}
.ar-grid{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.ar-f{display:grid;gap:5px;min-width:0}
.ar-f.wide{grid-column:1/-1}
.ar-l{font-size:12.5px;font-weight:700;color:var(--muted-foreground)}
.ar-l.warn{color:#d97706}
.ar-in{height:40px;width:100%;border:1px solid var(--border);border-radius:10px;background:var(--background);color:var(--foreground);padding:0 12px;font:inherit;font-size:14px}
.ar-in:focus{outline:2px solid var(--primary);outline-offset:0}
.ar-in.num{font-variant-numeric:tabular-nums}
.ar-check{display:flex;align-items:center;gap:8px;font-size:13px}
.ar-sum{font-size:13px;color:var(--muted-foreground)}
.ar-sum b{color:var(--foreground)}
.ar-sum .bad,.ar-type .bad{color:#ef4444}
.ar-load{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted-foreground)}
.ar-types{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(10.5rem,1fr))}
.ar-type{display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:var(--background);text-align:start;cursor:pointer}
.ar-type b{font-size:13.5px}
.ar-type b small{font-weight:400;color:var(--muted-foreground)}
.ar-type span{font-size:13px;font-weight:700;color:var(--primary)}
.ar-type small{font-size:11.5px;color:var(--muted-foreground)}
.ar-type:hover{border-color:var(--primary)}
.ar-type[aria-checked=true]{border-color:var(--primary);box-shadow:inset 0 0 0 1px var(--primary);background:color-mix(in oklab,var(--primary) 10%,var(--background))}
.ar-acts{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;padding-top:4px}
.ar-prob{margin-inline-end:auto;font-size:12px;color:#d97706}
.ar-btn{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 16px;border:1px solid var(--border);border-radius:10px;background:transparent;font-weight:700;font-size:13.5px;cursor:pointer}
.ar-btn.pri{background:var(--primary);border-color:var(--primary);color:var(--primary-foreground)}
.ar-btn:disabled{opacity:.5;cursor:not-allowed}
@media (max-width:520px){.ar-grid{grid-template-columns:minmax(0,1fr)}}
`;

const num = (s: string) => {
  const t = s
    .trim()
    .replace(/,/g, "")
    .replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};
const ages = (s: string) =>
  s
    .replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
    .split(/[,،\s]+/)
    .filter(Boolean)
    .map(Number);

export function AddRoomDialog({ d, onClose }: { d: BookingDetail; onClose: () => void }) {
  const outside = hotelDeal(d) !== "contracted";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="vx-addroom max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogTitle className="flex items-center gap-2">
          <BedDouble className="size-5 text-primary" /> إضافة غرفة
        </DialogTitle>
        <DialogDescription>
          {outside
            ? "اكتب الغرفة وعددها وسعر الليلة — الغرف اللي في الحجز بتفضل زي ما هي."
            : "اختار نوع الغرفة وعددها — نوع جديد بيتسعر بأسعار الفندق النهارده، والغرف اللي في الحجز بتفضل بسعرها."}
        </DialogDescription>
        <style>{AR_CSS}</style>
        {outside ? <Outside d={d} onClose={onClose} /> : <Contracted d={d} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

/** Saving: the amendment's reason (prefilled), and the GM's reason when the server asks for it. */
function useSave(d: BookingDetail, onClose: () => void) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("إضافة غرفة");
  const [below, setBelow] = useState<{ msg: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (
    send: (reason: string, belowReason: string | null) => Promise<{ held?: boolean }>,
  ) => {
    if (reason.trim().length < 3) {
      toast.error("اكتب سبب التعديل");
      return;
    }
    if (below && below.text.trim().length < 3) {
      toast.error("اكتب السبب للمدير العام");
      return;
    }
    setBusy(true);
    try {
      const r = await send(reason.trim(), below ? below.text.trim() : null);
      await qc.invalidateQueries({ queryKey: hbKeys.all });
      toast.success(
        r.held
          ? "اتبعت للمدير العام يوافق — الحجز فاضل زي ما هو لحد ما يوافق"
          : "الغرفة اتضافت للحجز",
        { duration: r.held ? 9000 : 4000 },
      );
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "تعذر حفظ التعديل";
      // under the minimum / cost: the server names it; the next save sends the reason to the GM
      if (/المدير العام/.test(msg) && !below) setBelow({ msg, text: "" });
      else toast.error(msg);
    } finally {
      setBusy(false);
    }
  };
  const fields = (
    <>
      {below && (
        <label className="ar-f">
          <span className="ar-l warn">{below.msg}</span>
          <input
            className="ar-in"
            placeholder="السبب للمدير العام"
            value={below.text}
            onChange={(e) => setBelow({ ...below, text: e.target.value })}
          />
        </label>
      )}
      <label className="ar-f">
        <span className="ar-l">سبب التعديل</span>
        <input className="ar-in" value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
    </>
  );
  return { run, busy, fields };
}

// ------------------------------------------------------------------ an outside hotel
function Outside({ d, onClose }: { d: BookingDetail; onClose: () => void }) {
  const base = useMemo(
    () => lineFromDetail(d, [], paxFromDetail(d).assign) as ExternalHotelLine,
    [d],
  );
  const names = [...new Set(base.rooms.map((r) => r.room).filter(Boolean))];
  const [room, setRoom] = useState("");
  const [qty, setQty] = useState("1");
  const [sell, setSell] = useState("");
  const [cost, setCost] = useState("");
  const [weekend, setWeekend] = useState(false);
  const [sellW, setSellW] = useState("");
  const [costW, setCostW] = useState("");
  const [kids, setKids] = useState("");
  const { run, busy, fields } = useSave(d, onClose);
  const n = Math.floor(num(qty) ?? 0);
  const kidAges = ages(kids);
  const problem =
    room.trim().length < 2
      ? "اكتب الغرفة اللي هتتضاف"
      : !(n >= 1)
        ? "عدد الغرف لازم يكون 1 أو أكتر"
        : num(sell) === null || Number.isNaN(num(sell))
          ? "اكتب سعر بيع الليلة"
          : num(cost) === null || Number.isNaN(num(cost))
            ? "اكتب تكلفة الليلة"
            : [sellW, costW].some((v) => Number.isNaN(num(v)))
              ? "سعر الويك إند مش رقم"
              : kidAges.some((a) => !Number.isFinite(a) || a < 0 || a > 17)
                ? "سن الأطفال لازم يكون من 0 لـ 17"
                : kidAges.length > 0 && !base.childPolicy
                  ? "سعر الأطفال بيتحسب من سياسة أطفال الفندق — ضيفها من «تعديل» الأول"
                  : null;
  const nights = d.nights || 0;
  const sellN = num(sell) ?? 0;
  const costN = num(cost) ?? 0;
  const save = () =>
    run((reason, belowReason) => {
      const line: ExternalHotelLine = {
        ...base,
        rooms: [
          ...base.rooms,
          {
            key: nextKey(),
            room: room.trim(),
            qty: n,
            sell: String(sellN),
            cost: String(costN),
            ...(weekend && sellW.trim() ? { sellWeekend: String(num(sellW)) } : {}),
            ...(weekend && costW.trim() ? { costWeekend: String(num(costW)) } : {}),
            ...(kidAges.length ? { children: Array.from({ length: n }, () => kidAges) } : {}),
          },
        ],
      };
      return amendExternalHotel(
        d.reservation_id,
        {
          ...amendExternalPayload(line, false),
          ...(belowReason ? { below_reason: belowReason } : {}),
        },
        reason,
      );
    });
  return (
    <div className="ar">
      <div className="ar-grid">
        <label className="ar-f wide">
          <span className="ar-l">الغرفة اللي هتتضاف *</span>
          <input
            className="ar-in"
            list="ar-rooms"
            placeholder="دبل، تربل، سويت…"
            maxLength={60}
            value={room}
            onChange={(e) => setRoom(e.target.value)}
          />
          <datalist id="ar-rooms">
            {names.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </label>
        <label className="ar-f">
          <span className="ar-l">عدد الغرف *</span>
          <input
            className="ar-in num"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </label>
        <label className="ar-f">
          <span className="ar-l">سعر بيع الليلة ({d.currency}) *</span>
          <input
            className="ar-in num"
            inputMode="decimal"
            value={sell}
            onChange={(e) => setSell(e.target.value)}
          />
        </label>
        <label className="ar-f">
          <span className="ar-l">تكلفة الليلة ({d.currency}) *</span>
          <input
            className="ar-in num"
            inputMode="decimal"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
          />
        </label>
        <label className="ar-f">
          <span className="ar-l">سن الأطفال في كل غرفة (لو فيه)</span>
          <input
            className="ar-in num"
            placeholder="مثلًا 5، 8"
            value={kids}
            onChange={(e) => setKids(e.target.value)}
          />
        </label>
      </div>
      <label className="ar-check">
        <input type="checkbox" checked={weekend} onChange={(e) => setWeekend(e.target.checked)} />{" "}
        سعر مختلف لليالي الويك إند
      </label>
      {weekend && (
        <div className="ar-grid">
          <label className="ar-f">
            <span className="ar-l">بيع ليلة الويك إند</span>
            <input
              className="ar-in num"
              placeholder={sell || "نفس العادي"}
              value={sellW}
              onChange={(e) => setSellW(e.target.value)}
            />
          </label>
          <label className="ar-f">
            <span className="ar-l">تكلفة ليلة الويك إند</span>
            <input
              className="ar-in num"
              placeholder={cost || "نفس العادي"}
              value={costW}
              onChange={(e) => setCostW(e.target.value)}
            />
          </label>
        </div>
      )}
      {n >= 1 && sellN > 0 && nights > 0 && (
        <p className="ar-sum">
          تقريبًا: بيع <b className="num">{formatMoney(sellN * nights * n, d.currency)}</b> · تكلفة{" "}
          <b className="num">{formatMoney(costN * nights * n, d.currency)}</b> ({nights} ليالي × {n}{" "}
          غرفة
          {weekend ? " بسعر الأيام العادية" : ""})
        </p>
      )}
      {fields}
      <Actions busy={busy} problem={problem} onSave={save} onClose={onClose} />
    </div>
  );
}

// ------------------------------------------------------------------ a contracted hotel
function Contracted({ d, onClose }: { d: BookingDetail; onClose: () => void }) {
  const { allows } = useAuth();
  const seeCost = allows("supplier_costs.view");
  const catalog = useQuery(catalogQuery).data;
  const hotel = catalog?.find((h) => h.id === d.hotel.id);
  const types = hotel ? roomTypesOf(hotel) : [];
  const quote = useQuery({
    queryKey: ["ws", "add-room-quote", d.reservation_id, d.check_in, d.check_out, d.meal_plan],
    queryFn: () =>
      quoteStay({
        accommodation: d.hotel.id,
        supplier: null,
        customer: d.customer.id,
        checkIn: d.check_in,
        checkOut: d.check_out,
        mealPlan: d.meal_plan,
        currency: d.currency,
      }),
  });
  const [typeId, setTypeId] = useState("");
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState("");
  const { run, busy, fields } = useSave(d, onClose);
  const booked = new Set(d.rooms.map((r) => r.room_type_id));
  const picked = types.find((t) => t.id === typeId);
  const isNew = Boolean(picked && !booked.has(picked.id));
  const n = Math.floor(num(qty) ?? 0);
  const nights = quote.data?.nights || d.nights || 0;
  const per = (code: string, side: "sell" | "cost") => {
    const s = roomSummary(side === "sell" ? quote.data?.sell : quote.data?.cost, code);
    return s && s.complete ? s : null;
  };
  const sel = picked ? per(picked.code, "sell") : null;
  const typed = num(price);
  const minNight = sel?.min_avg ?? null;
  const problem = !picked
    ? "اختار نوع الغرفة"
    : !(n >= 1)
      ? "عدد الغرف لازم يكون 1 أو أكتر"
      : typed !== null && Number.isNaN(typed)
        ? "سعر الليلة مش رقم"
        : isNew && !sel && typed === null
          ? "النوع ده مالوش سعر بيع على التواريخ دي — اكتب سعر الليلة"
          : null;
  const save = () =>
    run((reason, belowReason) => {
      const { pax, assign } = paxFromDetail(d);
      const base = lineFromDetail(d, types, assign) as HotelLine;
      const has = base.rooms.some((r) => r.id === picked!.id);
      const line: HotelLine = {
        ...base,
        rooms: has
          ? base.rooms.map((r) => (r.id === picked!.id ? { ...r, qty: r.qty + n } : r))
          : [
              ...base.rooms,
              {
                id: picked!.id,
                name: picked!.name,
                code: picked!.code,
                occupancy: picked!.occupancy,
                qty: n,
              },
            ],
        // a typed night price only for a type the booking doesn't have (the booked rooms keep theirs)
        ...(isNew && typed !== null
          ? { units: { ...(base.units ?? {}), [picked!.id]: String(typed) } }
          : {}),
      };
      return amendHotel(
        d.reservation_id,
        {
          ...amendPayload(line, pax, false),
          ...(belowReason ? { below_reason: belowReason } : {}),
        },
        reason,
      );
    });
  return (
    <div className="ar">
      {!catalog || quote.isLoading ? (
        <p className="ar-load">
          <Loader2 className="size-4 animate-spin" /> بنجيب غرف الفندق وأسعارها…
        </p>
      ) : (
        <div className="ar-types" role="radiogroup" aria-label="نوع الغرفة">
          {types.map((t) => {
            const s = per(t.code, "sell");
            const c = seeCost ? per(t.code, "cost") : null;
            const av = quote.data?.availability?.[t.code];
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={t.id === typeId}
                className="ar-type"
                onClick={() => setTypeId(t.id)}
              >
                <b>
                  {t.name}
                  {booked.has(t.id) && <small> · في الحجز</small>}
                </b>
                <span className="num">
                  {s
                    ? `${formatMoney(s.avg ?? 0, d.currency)} / ليلة`
                    : "مفيش سعر بيع على التواريخ دي"}
                </span>
                {s?.min_avg != null && (
                  <small className="num">الحد الأدنى {formatMoney(s.min_avg, d.currency)}</small>
                )}
                {c && <small className="num">التكلفة {formatMoney(c.avg ?? 0, d.currency)}</small>}
                {av?.stop_sale && <small className="bad">موقوف البيع</small>}
                {av?.tracked && av.available !== null && <small>متاح {av.available}</small>}
              </button>
            );
          })}
          {types.length === 0 && <p className="ar-load">الفندق مالوش أنواع غرف متسجلة.</p>}
        </div>
      )}
      <div className="ar-grid">
        <label className="ar-f">
          <span className="ar-l">عدد الغرف *</span>
          <input
            className="ar-in num"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </label>
        {isNew && (
          <label className="ar-f">
            <span className="ar-l">
              سعر بيع الليلة ({d.currency}){sel ? " — اختياري" : " *"}
            </span>
            <input
              className="ar-in num"
              inputMode="decimal"
              placeholder={sel?.avg != null ? String(sel.avg) : ""}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
        )}
      </div>
      {picked && !isNew && (
        <p className="ar-sum">النوع ده في الحجز: الغرف الزيادة بتاخد نفس سعر النوع ده في الحجز.</p>
      )}
      {picked && n >= 1 && nights > 0 && (sel || typed) && (
        <p className="ar-sum">
          تقريبًا:{" "}
          <b className="num">{formatMoney(((typed ?? sel?.avg) || 0) * nights * n, d.currency)}</b>{" "}
          ({nights} ليالي × {n} غرفة)
          {typed !== null && minNight !== null && typed < minNight && (
            <span className="bad"> — أقل من الحد الأدنى، هيروح للمدير العام</span>
          )}
        </p>
      )}
      {fields}
      <Actions busy={busy} problem={problem} onSave={save} onClose={onClose} />
    </div>
  );
}

function Actions({
  busy,
  problem,
  onSave,
  onClose,
}: {
  busy: boolean;
  problem: string | null;
  onSave: () => void;
  onClose: () => void;
}) {
  return (
    <div className="ar-acts">
      {problem && <small className="ar-prob">{problem}</small>}
      <button type="button" className="ar-btn" onClick={onClose} disabled={busy}>
        إلغاء
      </button>
      <button
        type="button"
        className="ar-btn pri"
        onClick={onSave}
        disabled={busy || Boolean(problem)}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} احفظ
        الغرفة
      </button>
    </div>
  );
}
