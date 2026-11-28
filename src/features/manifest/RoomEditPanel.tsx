// قلم تعديل الغرفة في «التسكين الفعلي» (owner 2026-11-22): بيانات النزيل ورقم الغرفة، وتغيير تاريخ الغرفة دي بس
// (من غير موافقة المدير العام) بغرامة العميل وغرامة الفندق، ونوع الغرفة والأطفال من محرر الفندق.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { NativeSelect } from "@/components/app/ui";
import { dateAr, formatMoney } from "@/features/operations/model";
import { hbKeys } from "@/features/hotel-bookings/api";
import { REST_WAYS } from "@/features/new-booking/payment";
import { EarlyExitPanel } from "./EarlyExitPanel";
import {
  manifestKeys,
  roomInfoQuery,
  roomMove,
  roomMoveQuote,
  setRoomInfo,
  type RoomArrival,
} from "./api";

export function RoomEditPanel({
  id,
  room,
  checkIn,
  checkOut,
  currency,
  customerId,
  onAmend,
  onClose,
}: {
  id: string;
  customerId: string;
  room: RoomArrival;
  checkIn: string;
  checkOut: string;
  currency: string;
  onAmend: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const info = useQuery(roomInfoQuery(id)).data ?? [];
  const mine = info.find(
    (x) => x.room_type_id === room.room_type_id && x.unit_idx === room.unit_idx,
  );
  const [guest, setGuest] = useState(room.guest);
  const [phone, setPhone] = useState("");
  const [no, setNo] = useState("");
  const [from, setFrom] = useState(checkIn);
  const [to, setTo] = useState(checkOut);
  const [sell, setSell] = useState("");
  const [custFee, setCustFee] = useState("");
  const [hotelFee, setHotelFee] = useState("");
  const [reason, setReason] = useState("");
  const [way, setWay] = useState("transfer");
  const [payDate, setPayDate] = useState("");
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof roomMoveQuote>> | null>(null);
  const [qErr, setQErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (mine) {
      setPhone(mine.phone);
      setNo(mine.room_no);
    }
  }, [mine?.phone, mine?.room_no]); // eslint-disable-line react-hooks/exhaustive-deps
  // فرد في خدمة خارجية (مقعد / تذكرة / تأشيرة…): تاريخ واحد، من غير ليالي ولا خروج مبكر
  const person = room.hotel === false;
  // a room already checked in («قيد التنفيذ», owner 2026-11-28): its arrival stays; a later check-out is an
  // extension from the old check-out (same booking), an earlier one is «خروج مبكر» (below, GM approval)
  const inRoom = room.status === "in" && !person;
  const inMoved = inRoom && from !== checkIn && from < checkOut;
  const shorter = inRoom && !inMoved && to < checkOut;
  // already extended: a new extension starts where the last one ends (owner 2026-11-28)
  const base = room.extended_to && room.extended_to > checkOut ? room.extended_to : checkOut;
  const already = inRoom && !inMoved && to > checkOut && to <= base;
  const extend = inRoom && !inMoved && to > base && from <= checkOut;
  const start = extend ? base : from;
  const end = person ? from : to;
  const moved = person ? from !== checkIn : from !== checkIn || to !== checkOut;
  const ready = moved && !inMoved && !shorter && !already && start && end && (person || end > start);
  useEffect(() => {
    setQuote(null);
    setQErr("");
    if (!ready) return;
    let live = true;
    roomMoveQuote(id, room.room_type_id, room.unit_idx, start, end)
      .then((q) => live && setQuote(q))
      .catch((e: unknown) => live && setQErr(e instanceof Error ? e.message : "تعذر حساب السعر"));
    return () => {
      live = false;
    };
  }, [ready, start, end, id, room.room_type_id, room.unit_idx]);
  const same = quote && quote.nights === quote.old_nights;
  const kept =
    quote && same && quote.list_sell !== null && Math.abs(quote.list_sell - quote.old_sell) < 0.01;

  const done = async (m: string) => {
    toast.success(m);
    await qc.invalidateQueries({ queryKey: manifestKeys.all });
    void qc.invalidateQueries({ queryKey: hbKeys.all });
  };
  async function saveInfo() {
    setBusy(true);
    setError("");
    try {
      await setRoomInfo({
        id,
        room_type_id: room.room_type_id,
        unit_idx: room.unit_idx,
        guest,
        phone,
        room_no: no,
      });
      await done("اتحفظت بيانات الغرفة");
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  }
  async function saveMove() {
    const priceTyped = sell.trim() === "" ? null : Number(sell);
    if (priceTyped !== null && !(priceTyped >= 0)) return setError("سعر البيع غلط");
    if (priceTyped === null && !quote?.priced)
      return setError("مفيش سعر للتواريخ دي — اكتب سعر البيع");
    if (reason.trim().length < 3) return setError("اكتب سبب تغيير التاريخ");
    setBusy(true);
    setError("");
    try {
      const r = await roomMove({
        id,
        room_type_id: room.room_type_id,
        unit: room.unit_idx,
        from: start,
        to: end,
        sell: priceTyped,
        customerFee: Number(custFee || 0),
        hotelFee: Number(hotelFee || 0),
        reason: reason.trim(),
        payWay: way,
        payDate: payDate || null,
      });
      await done(
        r.mode === "extension"
          ? "اتضافت فترة تمديد على نفس الحجز"
          : r.mode === "split"
            ? "اتضافت فترة جديدة على نفس الحجز"
            : "اتغيّر تاريخ الحجز",
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر تغيير التاريخ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent side="right" className="w-full space-y-4 overflow-y-auto sm:max-w-md">
        <SheetTitle>
          تعديل {room.name} #{room.unit_idx + 1}
        </SheetTitle>
        <SheetDescription className="sr-only">بيانات الغرفة وتاريخها</SheetDescription>

        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm font-semibold">{person ? "بيانات الفرد" : "بيانات النزيل"}</p>
          <label className="block space-y-1 text-sm">
            <span>{person ? "الاسم" : "اسم النزيل"}</span>
            <Input value={guest} onChange={(e) => setGuest(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-sm">
              <span>التليفون</span>
              <Input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm">
              <span>{person ? "رقم المقعد / التذكرة" : "رقم الغرفة"}</span>
              <Input dir="ltr" value={no} onChange={(e) => setNo(e.target.value)} />
            </label>
          </div>
          <Button onClick={() => void saveInfo()} disabled={busy}>
            احفظ البيانات
          </Button>
        </div>

        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm font-semibold">{person ? "تغيير تاريخ الفرد ده" : "تغيير تاريخ الغرفة دي"}</p>
          {room.status === "in" && person && (
            <p className="rounded-lg bg-muted/40 p-2 text-xs">الفرد ده اتنفذ — مينفعش تغيّر تاريخه.</p>
          )}
          {room.status === "in" && !person && (
            <div className="space-y-1 rounded-lg bg-muted/40 p-2 text-xs">
              <p>
                الغرفة دي اتسكنت يوم {dateAr(checkIn)}: أخّر تاريخ الخروج للتمديد (الليالي الزيادة بتتضاف على
                نفس الحجز)، ولتقصيرها استخدم «خروج مبكر» تحت.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const d = new Date(`${to > base ? to : base}T00:00:00Z`);
                  d.setUTCDate(d.getUTCDate() + 1);
                  setFrom(checkIn);
                  setTo(d.toISOString().slice(0, 10));
                }}
              >
                مدّد ليلة من تاريخ الخروج
              </Button>
            </div>
          )}
          <div className={cn("grid gap-2", person ? "grid-cols-1" : "grid-cols-2")}>
            <label className="space-y-1 text-sm">
              <span>{person ? "التاريخ الجديد" : "الدخول"}</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} dir="ltr" />
            </label>
            {!person && (
            <label className="space-y-1 text-sm">
              <span>الخروج</span>
              <Input
                type="date"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
                dir="ltr"
              />
            </label>
            )}
          </div>
          {inMoved && (
            <p className="text-sm text-bad">
              الغرفة اتسكنت يوم {dateAr(checkIn)} — تاريخ الدخول مايتغيرش، غيّر تاريخ الخروج بس.
            </p>
          )}
          {shorter && (
            <p className="text-sm text-warn">
              خروج قبل {dateAr(checkOut)} = «خروج مبكر»: سجّله من «خروج مبكر» تحت (بيروح للمدير العام).
            </p>
          )}
          {room.extended_to && (
            <p className="text-sm text-primary">
              الغرفة ممددة بالفعل لحد {dateAr(room.extended_to)}
              {room.extended_ref ? ` (${room.extended_ref})` : ""}.
            </p>
          )}
          {already && (
            <p className="text-sm text-warn">
              الليالي دي ممددة بالفعل — اختار خروج بعد {dateAr(base)} لو عايز تمدد أكتر.
            </p>
          )}
          {extend && (
            <p className="text-sm font-medium">
              تمديد من {dateAr(base)} لـ {dateAr(to)} — السعر تحت للّيالي الزيادة بس.
            </p>
          )}
          {ready && qErr && <p className="text-sm text-bad">{qErr}</p>}
          {ready && quote && (
            <div className="space-y-2 rounded-lg bg-muted/40 p-2 text-sm">
              <p>
                {person
                  ? `السعر الحالي للفرد ${formatMoney(quote.old_sell, currency)}`
                  : `${quote.nights} ليالي · السعر الحالي للغرفة ${formatMoney(quote.old_sell, currency)}`}
                {kept
                  ? " — السعر زي ما هو"
                  : quote.priced
                    ? ` · سعر القائمة ${formatMoney(quote.list_sell ?? 0, currency)} · أقل سعر ${formatMoney(quote.min_sell ?? 0, currency)}`
                    : " · مفيش سعر مسجل للتواريخ دي"}
              </p>
              {!kept && (
                <label className="block space-y-1">
                  <span>{person ? "سعر البيع للفرد (فاضي = نفس سعره)" : "سعر البيع للغرفة (فاضي = سعر القائمة)"}</span>
                  <Input
                    type="number"
                    min={0}
                    value={sell}
                    onChange={(e) => setSell(e.target.value)}
                    dir="ltr"
                  />
                </label>
              )}
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span>غرامة على العميل</span>
                  <Input
                    type="number"
                    min={0}
                    value={custFee}
                    onChange={(e) => setCustFee(e.target.value)}
                    dir="ltr"
                  />
                </label>
                <label className="space-y-1">
                  <span>{person ? "غرامة من المورد" : "غرامة من الفندق"}</span>
                  <Input
                    type="number"
                    min={0}
                    value={hotelFee}
                    onChange={(e) => setHotelFee(e.target.value)}
                    dir="ltr"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span>الباقي هيتدفع إزاي</span>
                  <NativeSelect value={way} onChange={(e) => setWay(e.target.value)}>
                    {REST_WAYS.map((w) => (
                      <option key={w.key} value={w.key}>
                        {w.label}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <label className="space-y-1">
                  <span>وإمتى</span>
                  <Input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    dir="ltr"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span>سبب التغيير</span>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <p className="text-xs text-muted-foreground">
                {extend
                  ? `الليالي من ${dateAr(base)} لـ ${dateAr(to)} بتتضاف على نفس الحجز —`
                  : `من ${dateAr(checkIn)} لـ ${dateAr(from)} —`} {person ? "باقي الأفراد" : "الغرف التانية"} في الحجز مش بتتأثر، والتغيير
                من غير موافقة المدير العام.
              </p>
              <Button onClick={() => void saveMove()} disabled={busy}>
                غيّر التاريخ
              </Button>
            </div>
          )}
        </div>

        {room.status === "in" && !person && (
          <EarlyExitPanel
            id={id}
            room={room}
            checkIn={checkIn}
            checkOut={checkOut}
            currency={currency}
            customerId={customerId}
            onDone={onClose}
          />
        )}

        {!person && (
          <Button variant="outline" onClick={onAmend}>
            تغيير نوع الغرفة / الأطفال / إضافة غرفة
          </Button>
        )}
        {error && <p className="text-sm text-bad">{error}</p>}
      </SheetContent>
    </Sheet>
  );
}
