// «نموذج طلب الفندق» (owner 2026-11-30): send the customer a ready message (WhatsApp / copy), paste his reply,
// check it in a preview (hotel, dates, room types, rooms, children), then fill the hotel card — one period per pair
// of dates. Nothing is booked here; the card is filled and «احجز» books as usual. Logic in `hotel-request.ts`.
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  MessageCircle,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  catalogQuery,
  offersOf,
  quoteHotel,
  roomTypesOf,
  type CatalogHotel,
} from "@/features/hotel-bookings/api";
import { dateAr, todayIso } from "@/features/operations/model";
import { waNumber } from "@/features/documents/model";
import {
  buildContracted,
  buildExternal,
  guessTypes,
  hotelMatches,
  parseRequest,
  requestMessage,
  requestPeriods,
  requestSummary,
  sureMatch,
  writtenTypes,
  type HotelRequest,
} from "./hotel-request";
import type { ExternalHotelLine, HotelLine, Pax, RoomPick } from "./model";

type Card = HotelLine | ExternalHotelLine;

/** the two buttons on a hotel card: send the template, paste the reply */
export function HotelRequestBar({
  line,
  pax,
  onGroup,
  onPax,
  makeExternal,
}: {
  line: Card;
  pax: readonly Pax[];
  onGroup: (lines: Card[]) => void;
  onPax?: ((f: (list: Pax[]) => Pax[]) => void) | undefined;
  /** a fresh outside-hotel line for this card (the card's own constructor) */
  makeExternal: (from: {
    checkIn: string;
    checkOut: string;
    currency: string;
  }) => ExternalHotelLine;
}) {
  const [open, setOpen] = useState<"send" | "paste" | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-primary/30 bg-primary/5 px-3 py-2">
      <span className="flex items-center gap-1.5 text-sm font-medium">
        <MessageCircle className="size-4 text-primary" /> طلب العميل
      </span>
      <span className="text-xs text-muted-foreground">
        ابعت له نموذج يملاه، والصق رده هنا — الكارت يتملى لوحده.
      </span>
      <span className="ms-auto flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen("send")}>
          <Send className="size-4" /> ابعت نموذج للعميل
        </Button>
        <Button type="button" size="sm" onClick={() => setOpen("paste")}>
          <ClipboardPaste className="size-4" /> الصق رد العميل
        </Button>
      </span>
      {open === "send" && <SendDialog line={line} pax={pax} onClose={() => setOpen(null)} />}
      {open === "paste" && (
        <PasteDialog
          line={line}
          pax={pax}
          makeExternal={makeExternal}
          onClose={() => setOpen(null)}
          onApply={(lines, kids) => {
            onGroup(lines);
            if (kids.length && onPax) onPax((list) => [...list, ...kids]);
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ send
function SendDialog({
  line,
  pax,
  onClose,
}: {
  line: Card;
  pax: readonly Pax[];
  onClose: () => void;
}) {
  const catalog = useQuery(catalogQuery);
  const hotel =
    line.type === "hotel" ? (catalog.data?.find((h) => h.id === line.hotelId) ?? null) : null;
  const name = line.type === "hotel" ? (hotel?.name ?? "") : line.hotelName.trim();
  const types = hotel ? roomTypesOf(hotel).map((t) => t.name) : [];
  const text = requestMessage({ hotel: name, types });
  const phone = pax[0]?.phone.trim() ?? "";
  const wa = `https://wa.me/${waNumber(phone) ?? ""}?text=${encodeURIComponent(text)}`;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg" dir="rtl">
        <DialogHeader>
          <DialogTitle>نموذج طلب الفندق</DialogTitle>
          <DialogDescription>
            {hotel || name
              ? "اسم الفندق وأنواع غرفه مكتوبين في الرسالة."
              : "مفيش فندق متحدد — العميل هيكتب اسمه، ولما تلصق الرد هتختار الفندق وأنواع الغرف."}
          </DialogDescription>
        </DialogHeader>
        <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 font-[inherit] text-sm leading-7">
          {text}
        </pre>
        <DialogFooter className="gap-2 sm:justify-start">
          <Button asChild>
            <a href={wa} target="_blank" rel="noreferrer">
              <MessageCircle className="size-4" /> افتح واتساب
              {phone ? ` (${phone})` : ""}
            </a>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              void navigator.clipboard
                .writeText(text)
                .then(() => toast.success("اتنسخت الرسالة"))
                .catch(() => toast.error("مقدرتش أنسخ — حدد الرسالة وانسخها"))
            }
          >
            <Copy className="size-4" /> انسخ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ paste → preview → fill
function PasteDialog({
  line,
  pax,
  makeExternal,
  onClose,
  onApply,
}: {
  line: Card;
  pax: readonly Pax[];
  makeExternal: (from: {
    checkIn: string;
    checkOut: string;
    currency: string;
  }) => ExternalHotelLine;
  onClose: () => void;
  onApply: (lines: Card[], kids: Pax[]) => void;
}) {
  const catalog = useQuery(catalogQuery);
  const [text, setText] = useState("");
  const [req, setReq] = useState<HotelRequest | null>(null);
  /** the hotel decision: a contracted hotel's id, «external», or "" (not decided) */
  const [pick, setPick] = useState("");
  const [types, setTypes] = useState<Record<string, string>>({});
  const hotels = catalog.data ?? [];
  const current = line.type === "hotel" ? hotels.find((h) => h.id === line.hotelId) : undefined;

  const read = () => {
    const r = parseRequest(text, todayIso());
    setReq(r);
    // the hotel: the card's own when the reply names none (or names it), else the best sure match
    const hits = r.hotel ? hotelMatches<CatalogHotel>(r.hotel, hotels) : [];
    const keep = current && (!r.hotel || hits[0]?.hotel.id === current.id);
    const chosen = keep ? current : sureMatch(hits) ? hits[0]!.hotel : undefined;
    setPick(chosen?.id ?? (line.type === "external_hotel" && !hits.length ? "external" : ""));
    setTypes({});
  };

  const hotel = hotels.find((h) => h.id === pick);
  const labels = hotel ? roomTypesOf(hotel).map((t) => t.name) : [];
  const written = req ? writtenTypes(req) : [];
  const guessed = useMemo(() => guessTypes(written, labels), [written.join("|"), labels.join("|")]);
  const typeFor = (w: string) => (types[w] ?? guessed[w] ?? "").trim();

  // does the picked hotel have prices on these dates?
  const dates = req && req.checkIn && req.checkOut && req.checkOut > req.checkIn;
  const offer = hotel ? offersOf(hotel)[0] : undefined;
  const priced = useQuery({
    queryKey: ["nb", "request-price", pick, req?.checkIn, req?.checkOut],
    queryFn: () =>
      quoteHotel({
        hotel: pick,
        checkIn: req!.checkIn,
        checkOut: req!.checkOut,
        meal: offer?.meal_plan ?? "",
        currency: offer?.currency ?? hotel?.from_currency ?? "EGP",
        customer: null,
      }),
    enabled: Boolean(hotel && dates && offer),
  });
  const noPrice =
    priced.data && (priced.data.sell._seasons.length === 0 || priced.data.sell._uncovered > 0);
  const others =
    noPrice && hotel
      ? hotels.filter((h) => h.id !== hotel.id && h.destination_id === hotel.destination_id)
      : [];

  const hits = req?.hotel ? hotelMatches<CatalogHotel>(req.hotel, hotels) : [];
  const external = pick === "external";
  const missingTypes = !external && hotel ? written.filter((w) => !typeFor(w)) : [];
  const blocking = req
    ? [
        ...req.issues.filter((i) => !i.startsWith("اسم الفندق")),
        ...(!pick ? ["اختار الفندق"] : []),
        ...(missingTypes.length ? [`اختار نوع الغرفة لـ: ${missingTypes.join("، ")}`] : []),
      ]
    : [];
  const sum = req ? requestSummary(req) : null;

  const apply = () => {
    if (!req || blocking.length) return;
    if (external) {
      const base =
        line.type === "external_hotel"
          ? line
          : makeExternal({ checkIn: req.checkIn, checkOut: req.checkOut, currency: line.currency });
      onApply(
        buildExternal(
          req,
          base,
          req.hotel || (line.type === "external_hotel" ? line.hotelName : ""),
        ),
        [],
      );
      toast.success("اتملى الفندق الخارجي — اكتب التكلفة والبيع لكل نوع غرفة");
      return;
    }
    if (!hotel) return;
    const offers = offersOf(hotel);
    const currency = offers[0]?.currency ?? hotel.from_currency ?? "EGP";
    const meals = offers.filter((o) => o.currency === currency).map((o) => o.meal_plan);
    const rooms: RoomPick[] = roomTypesOf(hotel).map((t) => ({
      id: t.id,
      name: t.name,
      code: t.code,
      occupancy: t.occupancy,
      qty: 0,
    }));
    const base: HotelLine = {
      ...(line.type === "hotel"
        ? line
        : {
            key: line.key,
            type: "hotel",
            assign: {},
            sold: "",
            quoted: { total: null, min: null, ready: false },
          }),
      type: "hotel",
      hotelId: hotel.id,
      checkIn: req.checkIn,
      checkOut: req.checkOut,
      currency: line.type === "hotel" && line.hotelId === hotel.id ? line.currency : currency,
      meal:
        line.type === "hotel" && line.hotelId === hotel.id && line.meal
          ? line.meal
          : meals.includes("BB")
            ? "BB"
            : (meals[0] ?? ""),
      rooms,
    } as HotelLine;
    const typeOf = (w: string) => rooms.find((r) => r.name === typeFor(w));
    const res = buildContracted(req, base, typeOf, pax);
    onApply(res.lines, res.kids);
    toast.success(
      `اتملى الكارت: ${sum!.rooms} غرفة${sum!.periods > 1 ? ` في ${sum!.periods} فترات` : ""}${res.kids.length ? ` و${res.kids.length} طفل` : ""} — راجع الأسعار`,
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-3xl overflow-y-auto" dir="rtl">
        <DialogHeader>
          <DialogTitle>رد العميل</DialogTitle>
          <DialogDescription>
            الصق رسالة العميل زي ما هي. هتشوف اللي فهمته قبل ما يتملى أي حاجة.
          </DialogDescription>
        </DialogHeader>

        {!req ? (
          <>
            <Textarea
              rows={12}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                "📌 اسم الفندق:\n   ريكسوس شرم الشيخ\n📅 تاريخ الوصول (يوم/شهر/سنة):\n   05/12/2026\n…"
              }
              aria-label="رد العميل"
              className="text-sm leading-7"
            />
            <DialogFooter className="sm:justify-start">
              <Button type="button" disabled={!text.trim() || catalog.isLoading} onClick={read}>
                اقرا الرد
              </Button>
            </DialogFooter>
          </>
        ) : (
          <div className="space-y-4 text-sm">
            {/* the hotel */}
            <section className="space-y-2 rounded-lg border p-3">
              <h3 className="font-semibold">الفندق</h3>
              <p className="text-muted-foreground">
                العميل كتب: <b className="text-foreground">{req.hotel || "—"}</b>
              </p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="الفندق">
                {(hits.length ? hits.map((h) => h.hotel) : current ? [current] : []).map((h) => (
                  <Choice key={h.id} on={pick === h.id} onClick={() => setPick(h.id)}>
                    {h.name}
                    {h.destination ? ` — ${h.destination}` : ""}
                  </Choice>
                ))}
                <Choice on={external} onClick={() => setPick("external")}>
                  خليه فندق خارجي
                </Choice>
              </div>
              {!hits.length && req.hotel && !external && (
                <p className="flex items-center gap-1.5 text-warn">
                  <AlertTriangle className="size-4" /> مش لاقي «{req.hotel}» في الفنادق المتعاقدة —
                  اختار فندق من القايمة أو خليه خارجي.
                </p>
              )}
              {!hits.length && (
                <select
                  className="h-9 w-full rounded-md border bg-background px-2"
                  value={hotel ? hotel.id : ""}
                  onChange={(e) => setPick(e.target.value)}
                  aria-label="اختار فندق متعاقد"
                >
                  <option value="">اختار فندق متعاقد…</option>
                  {hotels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                      {h.destination ? ` — ${h.destination}` : ""}
                    </option>
                  ))}
                </select>
              )}
              {noPrice && (
                <div className="space-y-1.5 rounded-md bg-warn/10 p-2 text-warn">
                  <p className="flex items-center gap-1.5">
                    <AlertTriangle className="size-4" /> «{hotel?.name}» مالوش أسعار بيع كاملة في
                    التواريخ دي.
                  </p>
                  {others.length > 0 && (
                    <OtherHotels hotels={others} req={req} onPick={(id) => setPick(id)} />
                  )}
                </div>
              )}
            </section>

            {/* dates */}
            <section className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg border p-3">
              <span>
                الوصول: <b>{req.checkIn ? dateAr(req.checkIn) : "—"}</b>
              </span>
              <span>
                الخروج: <b>{req.checkOut ? dateAr(req.checkOut) : "—"}</b>
              </span>
              {req.guessedYear && (
                <span className="text-xs text-muted-foreground">
                  (السنة مش مكتوبة — خدت أقرب سنة جاية)
                </span>
              )}
            </section>

            {/* room types (contracted) */}
            {!external && hotel && written.length > 0 && (
              <section className="space-y-2 rounded-lg border p-3">
                <h3 className="font-semibold">أنواع الغرف</h3>
                {written.map((w) => (
                  <label key={w} className="grid items-center gap-2 sm:grid-cols-[12rem_1fr]">
                    <span>
                      العميل كتب: <b>{w}</b>
                    </span>
                    <select
                      className="h-9 rounded-md border bg-background px-2 aria-[invalid=true]:border-bad"
                      value={typeFor(w)}
                      aria-invalid={!typeFor(w)}
                      onChange={(e) => setTypes((t) => ({ ...t, [w]: e.target.value }))}
                    >
                      <option value="">يتحط في أنهي نوع؟</option>
                      {labels.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </section>
            )}

            {/* rooms */}
            <section className="space-y-2">
              <h3 className="font-semibold">
                الغرف ({sum!.rooms}
                {sum!.periods > 1 ? ` — ${sum!.periods} فترات` : ""})
              </h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-start text-sm">
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th className="p-2 text-start">#</th>
                      <th className="p-2 text-start">النوع</th>
                      <th className="p-2 text-start">النزلاء</th>
                      <th className="p-2 text-start">الأطفال</th>
                      <th className="p-2 text-start">التواريخ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {req.rooms.map((r, i) => (
                      <tr key={r.line} className="border-t align-top">
                        <td className="p-2 tabular-nums">{i + 1}</td>
                        <td className="p-2">
                          {r.type || "—"}
                          {!external && hotel && typeFor(r.type) && typeFor(r.type) !== r.type ? (
                            <span className="block text-xs text-muted-foreground">
                              ← {typeFor(r.type)}
                            </span>
                          ) : null}
                        </td>
                        <td className="p-2">{r.names.join(" + ") || "—"}</td>
                        <td className="p-2 tabular-nums">
                          {r.ages.length ? `${r.ages.length} (${r.ages.join("، ")})` : "—"}
                        </td>
                        <td className="p-2">
                          {r.checkIn ? `${dateAr(r.checkIn)} ← ${dateAr(r.checkOut)}` : "زي الطلب"}
                          {r.issues.map((x) => (
                            <span key={x} className="mt-1 block text-xs text-warn">
                              {x}
                            </span>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {sum!.kids > 0 && line.type === "hotel" && !external && (
                <p className="text-xs text-muted-foreground">
                  الأطفال ({sum!.kids}) هيتضافوا لـ«بيانات العميل» وكل طفل في غرفته — سعرهم بسياسة
                  الفندق.
                </p>
              )}
              {requestPeriods(req).length > 1 && (
                <p className="text-xs text-muted-foreground">
                  الغرف اللي تواريخها مختلفة هتبقى فترة تانية جوه نفس الكارت.
                </p>
              )}
            </section>

            {blocking.length > 0 ? (
              <ul className="space-y-1 rounded-lg bg-bad/10 p-3 text-bad">
                {blocking.map((b) => (
                  <li key={b} className="flex items-center gap-1.5">
                    <AlertTriangle className="size-4 shrink-0" /> {b}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-1.5 text-good">
                <CheckCircle2 className="size-4" /> جاهز — اللي في الكارت دلوقتي هيتبدل بالطلب ده.
              </p>
            )}

            <DialogFooter className="gap-2 sm:justify-start">
              <Button type="button" disabled={blocking.length > 0} onClick={apply}>
                املا الحجز
              </Button>
              <Button type="button" variant="outline" onClick={() => setReq(null)}>
                عدّل الرد
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Choice({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className="rounded-full border px-3 py-1 text-sm aria-checked:border-primary aria-checked:bg-primary/10 aria-checked:font-semibold"
    >
      {children}
    </button>
  );
}

/** hotels of the same city that DO have prices on the dates (asked one by one, up to 6) */
function OtherHotels({
  hotels,
  req,
  onPick,
}: {
  hotels: readonly CatalogHotel[];
  req: HotelRequest;
  onPick: (id: string) => void;
}) {
  const list = hotels.slice(0, 6);
  const q = useQuery({
    queryKey: ["nb", "request-others", list.map((h) => h.id).join(","), req.checkIn, req.checkOut],
    queryFn: async () => {
      const out: CatalogHotel[] = [];
      for (const h of list) {
        const o = offersOf(h)[0];
        if (!o) continue;
        try {
          const r = await quoteHotel({
            hotel: h.id,
            checkIn: req.checkIn,
            checkOut: req.checkOut,
            meal: o.meal_plan,
            currency: o.currency,
            customer: null,
          });
          if (r.sell._seasons.length > 0 && r.sell._uncovered === 0) out.push(h);
        } catch {
          // a hotel that can't be quoted is just not suggested
        }
      }
      return out;
    },
  });
  if (q.isLoading) return <p className="text-xs">بدوّر على فنادق في نفس المدينة ليها أسعار…</p>;
  if (!q.data?.length)
    return <p className="text-xs">مفيش فنادق تانية في نفس المدينة ليها أسعار في التواريخ دي.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      فنادق في نفس المدينة ليها أسعار:
      {q.data.map((h) => (
        <button
          key={h.id}
          type="button"
          className="rounded-full border border-warn/40 bg-background px-2.5 py-0.5 text-foreground"
          onClick={() => onPick(h.id)}
        >
          {h.name}
        </button>
      ))}
    </div>
  );
}
