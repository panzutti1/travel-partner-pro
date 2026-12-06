// Every change to a hotel in the «كل الحجوزات» quick panel is a small dialog in the middle of the page (owner
// 2026-12-06: «كل حاجات التعديلات … تتفتح تاب صغيرة نعدل فيها»; «إضافة غرفة» first, then the row's pencil, «تعديل»,
// «إضافة فترة» and «إضافات وخصومات»). A dialog changes the booking page's own draft of the hotel (`hotel-draft.tsx`:
// the very lines «عدّل الفندق» holds, out of sight) — nothing is saved here. «حفظ التعديلات» at the bottom saves every
// change at once with ONE reason, through the same amendment, minimum / GM, re-confirmation and refund rules.
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BedDouble,
  CalendarDays,
  Check,
  Loader2,
  Percent,
  Plus,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { MEAL_PLANS, addDays, formatMoney } from "@/features/operations/model";
import { quoteStay, roomSummary } from "@/features/operations/api";
import { catalogQuery, roomTypesOf, type BookingDetail } from "@/features/hotel-bookings/api";
import { nextPeriod } from "@/features/new-booking/HotelLineCard";
import {
  emptyAddons,
  nextKey,
  type Addons,
  type ExtRoom,
  type ExternalHotelLine,
  type HotelLine,
  type RoomPick,
} from "@/features/new-booking/model";
import type { DraftLine, HotelDraft } from "@/features/new-booking/hotel-draft";

export const AR_CSS = `
.ar{display:grid;gap:12px;font-family:"Cairo",var(--font-sans)}
.ar-grid{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.ar-f{display:grid;gap:5px;min-width:0}
.ar-f.wide{grid-column:1/-1}
.ar-l{font-size:12.5px;font-weight:700;color:var(--muted-foreground)}
.ar-in{height:40px;width:100%;border:1px solid var(--border);border-radius:10px;background:var(--background);color:var(--foreground);padding:0 12px;font:inherit;font-size:14px}
textarea.ar-in{height:auto;min-height:84px;padding:10px 12px;resize:vertical}
.ar-in:focus{outline:2px solid var(--primary);outline-offset:0}
.ar-in.num{font-variant-numeric:tabular-nums}
.ar-check{display:flex;align-items:center;gap:8px;font-size:13px}
.ar-sum{font-size:13px;color:var(--muted-foreground)}
.ar-sum b{color:var(--foreground)}
.ar .bad{color:#ef4444}
.ar-load{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted-foreground)}
.ar-types{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(10.5rem,1fr))}
.ar-type{display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:var(--background);text-align:start;cursor:pointer}
.ar-type b{font-size:13.5px}
.ar-type b small{font-weight:400;color:var(--muted-foreground)}
.ar-type span{font-size:13px;font-weight:700;color:var(--primary)}
.ar-type small{font-size:11.5px;color:var(--muted-foreground)}
.ar-type:hover{border-color:var(--primary)}
.ar-type[aria-checked=true]{border-color:var(--primary);box-shadow:inset 0 0 0 1px var(--primary);background:color-mix(in oklab,var(--primary) 10%,var(--background))}
.ar-rows{display:grid;gap:8px}
.ar-row{display:grid;gap:8px;grid-template-columns:minmax(0,2fr) repeat(3,minmax(0,1fr)) auto;align-items:end;padding:8px;border:1px solid var(--border);border-radius:12px}
.ar-acts{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;padding-top:4px}
.ar-prob{margin-inline-end:auto;font-size:12px;color:#d97706}
.ar-btn{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 16px;border:1px solid var(--border);border-radius:10px;background:transparent;color:inherit;font-weight:700;font-size:13.5px;cursor:pointer}
.ar-btn.sm{height:32px;padding:0 10px;font-size:12.5px}
.ar-btn.pri{background:var(--primary);border-color:var(--primary);color:var(--primary-foreground)}
.ar-btn.danger{color:#ef4444;border-color:color-mix(in oklab,#ef4444 40%,transparent)}
.ar-btn:disabled{opacity:.5;cursor:not-allowed}
.ar-list{display:grid;gap:4px;margin:0;padding:0;list-style:none;font-size:13px}
.ar-list li{display:flex;gap:6px;align-items:baseline}
.ar-list li::before{content:"•";color:var(--primary)}
@media (max-width:560px){.ar-grid{grid-template-columns:minmax(0,1fr)}.ar-row{grid-template-columns:1fr 1fr}}
`;

const digits = (s: string) => s.replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
/** "" = empty, NaN = not a number */
export const num = (s: string) => {
  const t = digits(s).trim().replace(/,/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};
const ages = (s: string) =>
  digits(s)
    .split(/[,،\s]+/)
    .filter(Boolean)
    .map(Number);
const nightsOf = (a: string, b: string) =>
  a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)) : 0;
const shortDate = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "—");

function Shell({
  title,
  sub,
  icon,
  onClose,
  children,
}: {
  title: string;
  sub?: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <style>{AR_CSS}</style>
        <DialogTitle className="flex items-center gap-2">
          {icon ?? <BedDouble className="size-5 text-primary" />} {title}
        </DialogTitle>
        <DialogDescription>
          {sub ?? "التعديل بيتحط مع باقي التعديلات، وبيتحفظ كله مرة واحدة من «حفظ التعديلات» تحت."}
        </DialogDescription>
        <div className="ar">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

function Actions({
  problem,
  ok = "تمام",
  onOk,
  onClose,
  left,
}: {
  problem: string | null;
  ok?: string;
  onOk: () => void;
  onClose: () => void;
  left?: ReactNode;
}) {
  return (
    <div className="ar-acts">
      {problem && <small className="ar-prob">{problem}</small>}
      {left}
      <button type="button" className="ar-btn" onClick={onClose}>
        رجوع
      </button>
      <button type="button" className="ar-btn pri" onClick={onOk} disabled={Boolean(problem)}>
        <Check className="size-4" /> {ok}
      </button>
    </div>
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`ar-f${wide ? " wide" : ""}`}>
      <span className="ar-l">{label}</span>
      {children}
    </label>
  );
}

const lineOf = (draft: HotelDraft, id: string) => {
  const i = draft.ids.indexOf(id);
  return i < 0 ? null : { now: draft.lines[i]!, start: draft.start[i]! };
};

/** the room slots `<type>#n` beyond the type's new count lose their traveller */
function trimAssign(l: HotelLine, typeId: string, qty: number): HotelLine["assign"] {
  return Object.fromEntries(
    Object.entries(l.assign).filter(([, slot]) => {
      const [t, n] = slot.split("#");
      return t !== typeId || Number(n) <= qty;
    }),
  );
}

// ------------------------------------------------------------------ a room: add, or change one from its row
export function RoomDialog({
  d,
  draft,
  rowKey,
  onClose,
}: {
  d: BookingDetail;
  draft: HotelDraft;
  /** the row's key (`hotelRows`): a contracted room type id, or `x<index>` of an outside hotel; none = add */
  rowKey?: string;
  onClose: () => void;
}) {
  const pair = lineOf(draft, d.reservation_id);
  if (!pair) return null;
  return pair.now.type === "hotel" ? (
    <ContractedRoom
      d={d}
      line={pair.now}
      typeId={rowKey}
      onApply={(fn) =>
        draft.setLine(d.reservation_id, fn as unknown as (l: DraftLine) => DraftLine)
      }
      onClose={onClose}
    />
  ) : (
    <OutsideRoom
      d={d}
      line={pair.now}
      roomKey={
        rowKey ? (pair.start as ExternalHotelLine).rooms[Number(rowKey.slice(1))]?.key : undefined
      }
      onApply={(fn) =>
        draft.setLine(d.reservation_id, fn as unknown as (l: DraftLine) => DraftLine)
      }
      onClose={onClose}
    />
  );
}

function OutsideRoom({
  d,
  line,
  roomKey,
  onApply,
  onClose,
}: {
  d: BookingDetail;
  line: ExternalHotelLine;
  roomKey: number | undefined;
  onApply: (fn: (l: ExternalHotelLine) => ExternalHotelLine) => void;
  onClose: () => void;
}) {
  const editing = roomKey !== undefined;
  const was = editing ? line.rooms.find((r) => r.key === roomKey) : undefined;
  const sameKids =
    was?.children &&
    was.children.length > 0 &&
    was.children.every((k) => k.join() === was.children![0]!.join());
  const [room, setRoom] = useState(was?.room ?? "");
  const [qty, setQty] = useState(String(was?.qty ?? 1));
  const [sell, setSell] = useState(was?.sell ?? "");
  const [cost, setCost] = useState(was?.cost ?? "");
  const [weekend, setWeekend] = useState(Boolean(was?.sellWeekend || was?.costWeekend));
  const [sellW, setSellW] = useState(was?.sellWeekend ?? "");
  const [costW, setCostW] = useState(was?.costWeekend ?? "");
  const [kids, setKids] = useState(sameKids ? was!.children![0]!.join("، ") : "");
  const kidsMixed = Boolean(was?.children?.some((k) => k.length > 0)) && !sameKids;
  const [kidsTouched, setKidsTouched] = useState(false);
  if (editing && !was)
    return (
      <Shell title="تعديل الغرفة" onClose={onClose}>
        <p className="ar-sum">الغرفة دي اتشالت من التعديلات — رجّعها بـ «تراجع» تحت.</p>
      </Shell>
    );
  const names = [...new Set(line.rooms.map((r) => r.room).filter(Boolean))];
  const n = Math.floor(num(qty) ?? 0);
  const kidAges = ages(kids);
  const problem =
    room.trim().length < 2
      ? "اكتب الغرفة"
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
                : kidAges.length > 0 && !line.childPolicy
                  ? "سعر الأطفال بيتحسب من سياسة أطفال الفندق — والفندق ده مالوش سياسة متسجلة"
                  : null;
  const nights = nightsOf(line.checkIn, line.checkOut);
  const children = (): number[][] | undefined => {
    if (kidsTouched || !editing)
      return kidAges.length ? Array.from({ length: n }, () => kidAges) : undefined;
    const old = was?.children ?? [];
    const out = Array.from({ length: n }, (_, i) => old[i] ?? []);
    return out.some((k) => k.length) ? out : undefined;
  };
  const make = (): ExtRoom => {
    const kidsNow = children();
    return {
      key: was?.key ?? nextKey(),
      room: room.trim(),
      qty: n,
      sell: String(num(sell)),
      cost: String(num(cost)),
      ...(weekend && sellW.trim() ? { sellWeekend: String(num(sellW)) } : {}),
      ...(weekend && costW.trim() ? { costWeekend: String(num(costW)) } : {}),
      ...(kidsNow ? { children: kidsNow } : {}),
    };
  };
  const apply = () => {
    const r = make();
    onApply((l) => ({
      ...l,
      rooms: editing ? l.rooms.map((x) => (x.key === r.key ? r : x)) : [...l.rooms, r],
    }));
    onClose();
  };
  const remove = () => {
    if (line.rooms.length <= 1) {
      toast.error("دي آخر غرفة في الفترة — لإلغاء الفترة استخدم «إلغاء الحجز»");
      return;
    }
    onApply((l) => ({ ...l, rooms: l.rooms.filter((x) => x.key !== roomKey) }));
    onClose();
  };
  return (
    <Shell title={editing ? `تعديل ${was!.room}` : "إضافة غرفة"} onClose={onClose}>
      <div className="ar-grid">
        <Field label="الغرفة *" wide>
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
        </Field>
        <Field label="عدد الغرف *">
          <input
            className="ar-in num"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </Field>
        <Field label={`سعر بيع الليلة (${line.currency}) *`}>
          <input
            className="ar-in num"
            inputMode="decimal"
            value={sell}
            onChange={(e) => setSell(e.target.value)}
          />
        </Field>
        <Field label={`تكلفة الليلة (${line.currency}) *`}>
          <input
            className="ar-in num"
            inputMode="decimal"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
          />
        </Field>
        <Field label="سن الأطفال في كل غرفة (لو فيه)">
          <input
            className="ar-in num"
            placeholder={kidsMixed ? "كل غرفة ليها أطفالها — سيبها تفضل زي ما هي" : "مثلًا 5، 8"}
            value={kids}
            onChange={(e) => {
              setKids(e.target.value);
              setKidsTouched(true);
            }}
          />
        </Field>
      </div>
      <label className="ar-check">
        <input type="checkbox" checked={weekend} onChange={(e) => setWeekend(e.target.checked)} />{" "}
        سعر مختلف لليالي الويك إند
      </label>
      {weekend && (
        <div className="ar-grid">
          <Field label="بيع ليلة الويك إند">
            <input
              className="ar-in num"
              placeholder={sell || "نفس العادي"}
              value={sellW}
              onChange={(e) => setSellW(e.target.value)}
            />
          </Field>
          <Field label="تكلفة ليلة الويك إند">
            <input
              className="ar-in num"
              placeholder={cost || "نفس العادي"}
              value={costW}
              onChange={(e) => setCostW(e.target.value)}
            />
          </Field>
        </div>
      )}
      {n >= 1 && (num(sell) ?? 0) > 0 && nights > 0 && (
        <p className="ar-sum">
          تقريبًا: بيع{" "}
          <b className="num">{formatMoney((num(sell) ?? 0) * nights * n, d.currency)}</b> · تكلفة{" "}
          <b className="num">{formatMoney((num(cost) ?? 0) * nights * n, d.currency)}</b> ({nights}{" "}
          ليالي × {n} غرفة
          {weekend ? " بسعر الأيام العادية" : ""})
        </p>
      )}
      <Actions
        problem={problem}
        ok={editing ? "تمام" : "ضيف الغرفة"}
        onOk={apply}
        onClose={onClose}
        left={
          editing ? (
            <button type="button" className="ar-btn danger" onClick={remove}>
              <Trash2 className="size-4" /> شيل الغرفة
            </button>
          ) : undefined
        }
      />
    </Shell>
  );
}

function ContractedRoom({
  d,
  line,
  typeId,
  onApply,
  onClose,
}: {
  d: BookingDetail;
  line: HotelLine;
  typeId: string | undefined;
  onApply: (fn: (l: HotelLine) => HotelLine) => void;
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const seeCost = allows("supplier_costs.view");
  const catalog = useQuery(catalogQuery).data;
  const hotel = catalog?.find((h) => h.id === line.hotelId);
  const types = hotel ? roomTypesOf(hotel) : [];
  const quote = useQuery({
    queryKey: [
      "ws",
      "room-quote",
      line.hotelId,
      line.checkIn,
      line.checkOut,
      line.meal,
      d.customer.id,
    ],
    queryFn: () =>
      quoteStay({
        accommodation: line.hotelId,
        supplier: null,
        customer: d.customer.id,
        checkIn: line.checkIn,
        checkOut: line.checkOut,
        mealPlan: line.meal,
        currency: line.currency,
      }),
  });
  const editing = typeId !== undefined;
  const was = editing ? line.rooms.find((r) => r.id === typeId) : undefined;
  const [pick, setPick] = useState(typeId ?? "");
  const [qty, setQty] = useState(editing ? String(was?.qty ?? 1) : "1");
  const [price, setPrice] = useState(editing ? (line.units?.[typeId!] ?? "") : "");
  const inLine = new Set(line.rooms.filter((r) => r.qty > 0).map((r) => r.id));
  const picked = types.find((t) => t.id === pick) ?? (was ? { ...was } : undefined);
  const has = Boolean(picked && inLine.has(picked.id));
  const n = Math.floor(num(qty) ?? 0);
  const nights = quote.data?.nights || nightsOf(line.checkIn, line.checkOut);
  const per = (code: string, side: "sell" | "cost") => {
    const s = roomSummary(side === "sell" ? quote.data?.sell : quote.data?.cost, code);
    return s && s.complete ? s : null;
  };
  const sel = picked ? per(picked.code, "sell") : null;
  const typed = num(price);
  // a booked type keeps its agreed night price; a typed price is for every room of the type
  const priceField = editing || !has;
  const problem = !picked
    ? "اختار نوع الغرفة"
    : !(n >= 1)
      ? "عدد الغرف لازم يكون 1 أو أكتر"
      : typed !== null && Number.isNaN(typed)
        ? "سعر الليلة مش رقم"
        : !has && !sel && typed === null
          ? "النوع ده مالوش سعر بيع على التواريخ دي — اكتب سعر الليلة"
          : null;
  const apply = () => {
    const t = picked!;
    onApply((l) => {
      const there = l.rooms.some((r) => r.id === t.id);
      const qtyNow = editing ? n : (l.rooms.find((r) => r.id === t.id)?.qty ?? 0) + n;
      const rooms = there
        ? l.rooms.map((r) => (r.id === t.id ? { ...r, qty: qtyNow } : r))
        : [...l.rooms, { id: t.id, name: t.name, code: t.code, occupancy: t.occupancy, qty: n }];
      const units = { ...(l.units ?? {}) };
      if (priceField) {
        if (typed !== null) units[t.id] = String(typed);
        else if (editing) delete units[t.id];
      }
      return { ...l, rooms, units, assign: trimAssign(l, t.id, qtyNow) };
    });
    onClose();
  };
  const remove = () => {
    if (line.rooms.filter((r) => r.qty > 0 && r.id !== typeId).length === 0) {
      toast.error("ده آخر نوع غرف في الفترة — لإلغاء الفترة استخدم «إلغاء الحجز»");
      return;
    }
    onApply((l) => ({
      ...l,
      rooms: l.rooms.map((r) => (r.id === typeId ? { ...r, qty: 0 } : r)),
      assign: trimAssign(l, typeId!, 0),
    }));
    onClose();
  };
  const shown =
    editing && was
      ? [{ id: was.id, name: was.name, code: was.code, occupancy: was.occupancy }]
      : types;
  return (
    <Shell title={editing ? `تعديل ${was?.name ?? "الغرفة"}` : "إضافة غرفة"} onClose={onClose}>
      {!catalog || quote.isLoading ? (
        <p className="ar-load">
          <Loader2 className="size-4 animate-spin" /> بنجيب غرف الفندق وأسعارها…
        </p>
      ) : (
        <div className="ar-types" role="radiogroup" aria-label="نوع الغرفة">
          {shown.map((t) => {
            const s = per(t.code, "sell");
            const c = seeCost ? per(t.code, "cost") : null;
            const av = quote.data?.availability?.[t.code];
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={t.id === pick}
                className="ar-type"
                onClick={() => !editing && setPick(t.id)}
              >
                <b>
                  {t.name}
                  {inLine.has(t.id) && <small> · في الحجز</small>}
                </b>
                <span className="num">
                  {s
                    ? `${formatMoney(s.avg ?? 0, line.currency)} / ليلة`
                    : "مفيش سعر بيع على التواريخ دي"}
                </span>
                {s?.min_avg != null && (
                  <small className="num">الحد الأدنى {formatMoney(s.min_avg, line.currency)}</small>
                )}
                {c && (
                  <small className="num">التكلفة {formatMoney(c.avg ?? 0, line.currency)}</small>
                )}
                {av?.stop_sale && <small className="bad">موقوف البيع</small>}
                {av?.tracked && av.available !== null && <small>متاح {av.available}</small>}
              </button>
            );
          })}
          {shown.length === 0 && <p className="ar-load">الفندق مالوش أنواع غرف متسجلة.</p>}
        </div>
      )}
      <div className="ar-grid">
        <Field label={editing ? "عدد الغرف *" : "عدد الغرف اللي هتتضاف *"}>
          <input
            className="ar-in num"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </Field>
        {priceField && (
          <Field label={`سعر بيع الليلة (${line.currency})${sel || editing ? " — اختياري" : " *"}`}>
            <input
              className="ar-in num"
              inputMode="decimal"
              placeholder={sel?.avg != null ? String(sel.avg) : ""}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </Field>
        )}
      </div>
      {picked && has && !editing && (
        <p className="ar-sum">النوع ده في الحجز: الغرف الزيادة بتاخد نفس سعر النوع ده في الحجز.</p>
      )}
      {editing && (
        <p className="ar-sum">
          السعر اللي هتكتبه بيبقى لكل غرف النوع ده؛ فاضي = السعر المتفق عليه.
        </p>
      )}
      {picked && n >= 1 && nights > 0 && (typed || sel) && (
        <p className="ar-sum">
          تقريبًا:{" "}
          <b className="num">
            {formatMoney(((typed ?? sel?.avg) || 0) * nights * n, line.currency)}
          </b>{" "}
          ({nights} ليالي × {n} غرفة)
          {typed !== null && sel?.min_avg != null && typed < sel.min_avg && (
            <span className="bad"> — أقل من الحد الأدنى، هيروح للمدير العام</span>
          )}
        </p>
      )}
      <Actions
        problem={problem}
        ok={editing ? "تمام" : "ضيف الغرفة"}
        onOk={apply}
        onClose={onClose}
        left={
          editing ? (
            <button type="button" className="ar-btn danger" onClick={remove}>
              <Trash2 className="size-4" /> شيل النوع ده
            </button>
          ) : undefined
        }
      />
    </Shell>
  );
}

// ------------------------------------------------------------------ the stay: dates and meal plan
export function StayDialog({
  d,
  draft,
  onClose,
}: {
  d: BookingDetail;
  draft: HotelDraft;
  onClose: () => void;
}) {
  const pair = lineOf(draft, d.reservation_id);
  const l = pair?.now;
  const [checkIn, setIn] = useState(l?.checkIn ?? "");
  const [checkOut, setOut] = useState(l?.checkOut ?? "");
  const [meal, setMeal] = useState(l?.meal ?? "");
  const [name, setName] = useState(l?.type === "external_hotel" ? l.hotelName : "");
  if (!l) return null;
  const nights = nightsOf(checkIn, checkOut);
  const problem =
    !checkIn || !checkOut ? "اختار التاريخين" : nights < 1 ? "الخروج لازم يكون بعد الدخول" : null;
  const apply = () => {
    draft.setLine(d.reservation_id, (x) =>
      x.type === "external_hotel"
        ? { ...x, checkIn, checkOut, meal, ...(name.trim() ? { hotelName: name.trim() } : {}) }
        : { ...x, checkIn, checkOut, meal },
    );
    onClose();
  };
  return (
    <Shell
      title="تعديل الإقامة"
      icon={<CalendarDays className="size-5 text-primary" />}
      onClose={onClose}
    >
      <div className="ar-grid">
        {l.type === "external_hotel" && (
          <Field label="اسم الفندق" wide>
            <input className="ar-in" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        <Field label="تاريخ الدخول">
          <input
            className="ar-in num"
            type="date"
            dir="ltr"
            value={checkIn}
            onChange={(e) => setIn(e.target.value)}
          />
        </Field>
        <Field label="تاريخ الخروج">
          <input
            className="ar-in num"
            type="date"
            dir="ltr"
            value={checkOut}
            onChange={(e) => setOut(e.target.value)}
          />
        </Field>
        <Field label="نوع الإقامة" wide>
          <select className="ar-in" value={meal} onChange={(e) => setMeal(e.target.value)}>
            {Object.entries(MEAL_PLANS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p className="ar-sum">
        {nights > 0 ? `${nights} ليالي. ` : ""}الليالي اللي اتحجزت بتفضل بسعرها المتفق عليه،
        والليالي الجديدة بتتسعر بأسعار النهارده. لو الحجز متأكد هيرجع «مستني المورد» لحد ما الفندق
        يأكد.
      </p>
      <Actions problem={problem} onOk={apply} onClose={onClose} />
    </Shell>
  );
}

// ------------------------------------------------------------------ a new period of the same hotel
export function PeriodDialog({ draft, onClose }: { draft: HotelDraft; onClose: () => void }) {
  const main = draft.lines[0]!;
  const last = (draft.fresh[draft.fresh.length - 1] ?? draft.lines[draft.lines.length - 1])!;
  const base = useMemo(() => nextPeriod(main, nextKey()), [main]);
  const [checkIn, setIn] = useState(last.checkOut);
  const [checkOut, setOut] = useState(addDays(last.checkOut, 2));
  type Row = { key: string; name: string; qty: string; sell: string; cost: string };
  const [rows, setRows] = useState<Row[]>(() =>
    base.type === "hotel"
      ? base.rooms
          .filter((r) => (main.rooms as RoomPick[]).some((m) => m.id === r.id && m.qty > 0))
          .map((r) => ({ key: r.id, name: r.name, qty: "1", sell: "", cost: "" }))
      : base.rooms.map((r) => ({
          key: String(r.key),
          name: r.room,
          qty: "1",
          sell: r.sell,
          cost: r.cost,
        })),
  );
  const nights = nightsOf(checkIn, checkOut);
  const set = (k: string, p: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === k ? { ...r, ...p } : r)));
  const outside = base.type === "external_hotel";
  const used = rows.filter((r) => (num(r.qty) ?? 0) >= 1);
  const problem =
    !checkIn || !checkOut
      ? "اختار التاريخين"
      : nights < 1
        ? "الخروج لازم يكون بعد الدخول"
        : used.length === 0
          ? "الفترة محتاجة غرفة واحدة على الأقل"
          : rows.some((r) => Number.isNaN(num(r.qty)))
            ? "عدد الغرف مش رقم"
            : outside &&
                used.some(
                  (r) =>
                    num(r.sell) === null ||
                    num(r.cost) === null ||
                    Number.isNaN(num(r.sell)) ||
                    Number.isNaN(num(r.cost)),
                )
              ? "اكتب سعر البيع والتكلفة لكل غرفة"
              : null;
  const apply = () => {
    draft.addPeriod((_, m) => {
      const p = { ...nextPeriod(m, nextKey()), periodOf: m.key, checkIn, checkOut };
      if (p.type === "hotel")
        return {
          ...p,
          rooms: (base as HotelLine).rooms
            .map((r) => ({
              ...r,
              qty: Math.floor(num(rows.find((x) => x.key === r.id)?.qty ?? "0") ?? 0),
            }))
            .filter((r) => r.qty > 0),
        } as DraftLine;
      return {
        ...p,
        rooms: (base as ExternalHotelLine).rooms
          .map((r) => {
            const x = rows.find((y) => y.key === String(r.key))!;
            return {
              ...r,
              key: nextKey(),
              qty: Math.floor(num(x.qty) ?? 0),
              sell: String(num(x.sell) ?? ""),
              cost: String(num(x.cost) ?? ""),
            };
          })
          .filter((r) => r.qty > 0),
      } as DraftLine;
    });
    onClose();
  };
  return (
    <Shell
      title="إضافة فترة"
      icon={<CalendarDays className="size-5 text-primary" />}
      sub="فترة تانية لنفس الفندق بتتحجز كخدمة مستقلة بسعرها وتأكيدها — بتتحفظ مع باقي التعديلات من «حفظ التعديلات»."
      onClose={onClose}
    >
      <div className="ar-grid">
        <Field label="تاريخ الدخول">
          <input
            className="ar-in num"
            type="date"
            dir="ltr"
            value={checkIn}
            onChange={(e) => setIn(e.target.value)}
          />
        </Field>
        <Field label="تاريخ الخروج">
          <input
            className="ar-in num"
            type="date"
            dir="ltr"
            value={checkOut}
            onChange={(e) => setOut(e.target.value)}
          />
        </Field>
      </div>
      <div className="ar-rows">
        {rows.map((r) => (
          <div className="ar-row" key={r.key}>
            <Field label="الغرفة">
              <input className="ar-in" value={r.name} disabled />
            </Field>
            <Field label="العدد">
              <input
                className="ar-in num"
                inputMode="numeric"
                value={r.qty}
                onChange={(e) => set(r.key, { qty: e.target.value })}
              />
            </Field>
            {outside ? (
              <>
                <Field label="بيع الليلة">
                  <input
                    className="ar-in num"
                    inputMode="decimal"
                    value={r.sell}
                    onChange={(e) => set(r.key, { sell: e.target.value })}
                  />
                </Field>
                <Field label="تكلفة الليلة">
                  <input
                    className="ar-in num"
                    inputMode="decimal"
                    value={r.cost}
                    onChange={(e) => set(r.key, { cost: e.target.value })}
                  />
                </Field>
              </>
            ) : (
              <span className="ar-sum" style={{ gridColumn: "span 2" }}>
                بسعر الفندق للتواريخ دي
              </span>
            )}
            <span />
          </div>
        ))}
      </div>
      <p className="ar-sum">
        {nights > 0 ? `${nights} ليالي · ` : ""}0 = مش في الفترة دي. لو عايز نوع تاني ضيفه بـ «إضافة
        غرفة» بعد ما الفترة تتحفظ.
      </p>
      <Actions problem={problem} ok="ضيف الفترة" onOk={apply} onClose={onClose} />
    </Shell>
  );
}

// ------------------------------------------------------------------ extras and discounts
export function AddonsDialog({
  d,
  draft,
  seed,
  onClose,
}: {
  d: BookingDetail;
  draft: HotelDraft;
  /** what the refused request asked (the GM said no → «عدّل الخصم») */
  seed?: Addons | undefined;
  onClose: () => void;
}) {
  const { allows } = useAuth();
  const seeCost = allows("supplier_costs.view");
  const pair = lineOf(draft, d.reservation_id);
  const a0 = seed ?? pair?.now.addons ?? emptyAddons();
  const [a, setA] = useState<Addons>(() => ({ ...a0, extras: a0.extras.map((x) => ({ ...x })) }));
  if (!pair) return null;
  const cur = pair.now.currency;
  const bad = (v: string) => Number.isNaN(num(v));
  const problem = a.extras.some((x) => !x.name.trim())
    ? "اكتب اسم كل إضافة"
    : a.extras.some((x) => bad(x.sell) || bad(x.cost)) ||
        bad(a.customerDiscount) ||
        bad(a.supplierDiscount)
      ? "فيه مبلغ مش رقم"
      : null;
  const setX = (k: number, p: Partial<Addons["extras"][number]>) =>
    setA((v) => ({ ...v, extras: v.extras.map((x) => (x.key === k ? { ...x, ...p } : x)) }));
  const apply = () => {
    draft.setLine(d.reservation_id, (l) => ({ ...l, addons: a }));
    onClose();
  };
  return (
    <Shell
      title="إضافات وخصومات"
      icon={<Percent className="size-5 text-primary" />}
      onClose={onClose}
    >
      <div className="ar-rows">
        {a.extras.map((x) => (
          <div className="ar-row" key={x.key}>
            <Field label="الإضافة">
              <input
                className="ar-in"
                value={x.name}
                placeholder="مثلًا: عشا جالا"
                onChange={(e) => setX(x.key, { name: e.target.value })}
              />
            </Field>
            <Field label={`البيع (${cur})`}>
              <input
                className="ar-in num"
                inputMode="decimal"
                value={x.sell}
                onChange={(e) => setX(x.key, { sell: e.target.value })}
              />
            </Field>
            {seeCost ? (
              <Field label={`التكلفة (${cur})`}>
                <input
                  className="ar-in num"
                  inputMode="decimal"
                  value={x.cost}
                  onChange={(e) => setX(x.key, { cost: e.target.value })}
                />
              </Field>
            ) : (
              <span />
            )}
            <span />
            <button
              type="button"
              className="ar-btn sm danger"
              aria-label="شيل الإضافة"
              onClick={() =>
                setA((v) => ({ ...v, extras: v.extras.filter((y) => y.key !== x.key) }))
              }
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="ar-btn sm"
          onClick={() =>
            setA((v) => ({
              ...v,
              extras: [...v.extras, { key: nextKey(), name: "", sell: "", cost: "" }],
            }))
          }
        >
          <Plus className="size-4" /> ضيف إضافة
        </button>
      </div>
      <div className="ar-grid">
        <Field label={`خصم للعميل (${cur})`}>
          <input
            className="ar-in num"
            inputMode="decimal"
            value={a.customerDiscount}
            onChange={(e) => setA({ ...a, customerDiscount: e.target.value })}
          />
        </Field>
        <Field label="سبب خصم العميل">
          <input
            className="ar-in"
            value={a.customerDiscountReason ?? ""}
            onChange={(e) => setA({ ...a, customerDiscountReason: e.target.value })}
          />
        </Field>
        {seeCost && (
          <>
            <Field label={`خصم من الفندق / المورد (${cur})`}>
              <input
                className="ar-in num"
                inputMode="decimal"
                value={a.supplierDiscount}
                onChange={(e) => setA({ ...a, supplierDiscount: e.target.value })}
              />
            </Field>
            <Field label="سببه">
              <input
                className="ar-in"
                value={a.supplierDiscountReason ?? ""}
                onChange={(e) => setA({ ...a, supplierDiscountReason: e.target.value })}
              />
            </Field>
          </>
        )}
      </div>
      <Actions problem={problem} onOk={apply} onClose={onClose} />
    </Shell>
  );
}

// ------------------------------------------------------------------ what is waiting for «حفظ التعديلات»
/** The changes of one period in a few words (draft vs booked). */
export function changesOf(start: DraftLine, now: DraftLine): string[] {
  const out: string[] = [];
  if (start.checkIn !== now.checkIn || start.checkOut !== now.checkOut)
    out.push(`التواريخ: ${shortDate(now.checkIn)} → ${shortDate(now.checkOut)}`);
  if (start.meal !== now.meal)
    out.push(`نوع الإقامة: ${MEAL_PLANS[now.meal as keyof typeof MEAL_PLANS] ?? now.meal}`);
  if (now.type === "external_hotel" && start.type === "external_hotel") {
    if (now.hotelName !== start.hotelName) out.push(`اسم الفندق: ${now.hotelName}`);
    for (const r of now.rooms) {
      const o = start.rooms.find((x) => x.key === r.key);
      if (!o) out.push(`+ ${r.qty} ${r.room} (بيع ${r.sell} / تكلفة ${r.cost} لليلة)`);
      else if (JSON.stringify(o) !== JSON.stringify(r))
        out.push(
          `${r.room}: ${o.qty !== r.qty ? `${o.qty} ← ${r.qty} غرف` : "اتعدلت"}${o.sell !== r.sell ? ` · بيع ${r.sell}` : ""}${o.cost !== r.cost ? ` · تكلفة ${r.cost}` : ""}`,
        );
    }
    for (const o of start.rooms)
      if (!now.rooms.some((x) => x.key === o.key)) out.push(`شيل ${o.room}`);
  }
  if (now.type === "hotel" && start.type === "hotel") {
    for (const r of now.rooms) {
      const o = start.rooms.find((x) => x.id === r.id);
      const was = o?.qty ?? 0;
      if (r.qty !== was)
        out.push(
          r.qty === 0
            ? `شيل ${r.name}`
            : was === 0
              ? `+ ${r.qty} ${r.name}`
              : `${r.name}: ${was} ← ${r.qty} غرف`,
        );
      const u0 = start.units?.[r.id] ?? "";
      const u1 = now.units?.[r.id] ?? "";
      if (r.qty > 0 && u0 !== u1 && u1) out.push(`${r.name}: سعر الليلة ${u1}`);
    }
  }
  if (JSON.stringify(start.addons ?? null) !== JSON.stringify(now.addons ?? null))
    out.push("الإضافات والخصومات اتعدلت");
  return out;
}

export function PendingChanges({ draft, at }: { draft: HotelDraft; at: number }) {
  const mine = draft.lines[at] ? changesOf(draft.start[at]!, draft.lines[at]!) : [];
  const others = draft.lines.reduce(
    (a, l, i) => (i === at ? a : a + changesOf(draft.start[i]!, l).length),
    0,
  );
  const periods = draft.fresh;
  if (mine.length === 0 && periods.length === 0 && others === 0 && !draft.problem) return null;
  return (
    <section className="ws-card hv-pend">
      <style>{AR_CSS}</style>
      <header>
        <b>تعديلات لسه ما اتحفظتش</b>
        <button type="button" className="ar-btn sm" onClick={draft.reset}>
          <Undo2 className="size-4" /> الغي تعديلات الفندق ده
        </button>
      </header>
      <ul className="ar-list">
        {mine.map((t) => (
          <li key={t}>{t}</li>
        ))}
        {others > 0 && <li>{others} تعديل في فترات تانية</li>}
        {periods.map((p) => (
          <li key={p.key}>
            فترة جديدة {shortDate(p.checkIn)} → {shortDate(p.checkOut)}:{" "}
            {(p.rooms as { qty: number }[])
              .map(
                (r) =>
                  `${r.qty} ${"room" in r ? (r as ExtRoom).room : (r as unknown as { name: string }).name}`,
              )
              .join("، ")}
            <button
              type="button"
              className="ar-btn sm danger"
              onClick={() => draft.dropFresh(p.key)}
            >
              شيلها
            </button>
          </li>
        ))}
      </ul>
      {draft.problem && <p className="bad hv-pend-prob">{draft.problem}</p>}
      <small className="muted">
        بتتحفظ كلها مرة واحدة من «حفظ التعديلات» تحت، وبتكتب السبب مرة واحدة.
      </small>
    </section>
  );
}
