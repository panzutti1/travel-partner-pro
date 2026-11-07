// «لم يسكن»: confirmed bookings whose arrival day passed and nobody checked in (found by themselves),
// plus the ones flagged by hand. From here: check them in late, cancel, or note / clear the flag.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, StickyNote, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { ActionDialog } from "@/features/operations/components";
import { todayCairo } from "@/features/finance/model";
import { useAuth } from "@/lib/auth";
import { cancelBooking, hbKeys } from "@/features/hotel-bookings/api";
import { setNoShow } from "@/features/manifest/api";
import { bookingsQuery, inhouseKeys, overviewQuery } from "./api";
import { BookingsTable } from "./BookingsTable";
import { addDays, type InHouseBooking } from "./model";

export function NoShowPage() {
  const today = todayCairo();
  const { allows } = useAuth();
  const canAct = allows("hotel_bookings.manage");
  const qc = useQueryClient();
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [hotel, setHotel] = useState("");
  const [dlg, setDlg] = useState<{ kind: "note" | "clear" | "cancel"; b: InHouseBooking } | null>(null);
  const list = useQuery(bookingsQuery(from, to, hotel, "no_show"));
  const hotels = useQuery(overviewQuery(today, today, "")).data?.hotels ?? [];
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: inhouseKeys.all });
    void qc.invalidateQueries({ queryKey: hbKeys.all });
    void qc.invalidateQueries({ queryKey: ["manifest"] });
  };
  const rows = list.data ?? [];
  const guests = rows.reduce((s, b) => s + b.guests, 0);
  const roomsN = rows.reduce((s, b) => s + b.rooms, 0);
  return (
    <div className="space-y-4">
      <div className="vx-card flex flex-wrap items-center gap-2 rounded-2xl border p-3 text-sm">
        <NativeSelect aria-label="الفندق" className="w-auto min-w-44" value={hotel} onChange={(e) => setHotel(e.target.value)}>
          <option value="">كل الفنادق</option>
          {hotels.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </NativeSelect>
        <span className="text-xs text-muted-foreground">يوم الوصول من</span>
        <Input type="date" aria-label="من" className="h-9 w-36" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <span className="text-xs text-muted-foreground">إلى</span>
        <Input type="date" aria-label="إلى" className="h-9 w-36" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        <span className="ms-auto rounded-full bg-rose-500/12 px-3 py-1 text-rose-700 dark:text-rose-300">
          {rows.length.toLocaleString("ar-EG")} حجز · {roomsN.toLocaleString("ar-EG")} غرفة · {guests.toLocaleString("ar-EG")} ضيف
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        أي حجز المورد أكده وموعد وصوله عدّى ومحدش اتسكّن فيه بيظهر هنا لوحده، وبيتشال من «الإقامة الحالية». لو الضيف وصل متأخر اضغط «تسكين» وهيرجع للساكنين.
      </p>
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : !list.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <BookingsTable
          rows={rows}
          today={today}
          empty="مفيش حجوزات «لم يسكن» في الفترة دي."
          extraActions={(b) =>
            canAct ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => setDlg({ kind: "note", b })}>
                  <StickyNote className="size-3.5" />
                  ملاحظة
                </Button>
                {b.no_show_at && (
                  <Button size="sm" variant="ghost" onClick={() => setDlg({ kind: "clear", b })}>
                    <Undo2 className="size-3.5" />
                    شيل العلامة
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="text-bad" onClick={() => setDlg({ kind: "cancel", b })}>
                  <Ban className="size-3.5" />
                  إلغاء
                </Button>
              </>
            ) : null
          }
        />
      )}
      {dlg && (
        <ActionDialog
          title={dlg.kind === "note" ? `ملاحظة على ${dlg.b.ref}` : dlg.kind === "clear" ? `شيل علامة «لم يسكن» من ${dlg.b.ref}` : `إلغاء ${dlg.b.ref}`}
          description={
            dlg.kind === "cancel"
              ? "الحجز هيتلغي وهيتشال من «لم يسكن» ومن الإقامة. الفلوس بتتحدد من الحسابات."
              : dlg.kind === "clear"
                ? "العلامة بتتشال، لكن لو موعد الوصول عدّى ولسه محدش اتسكّن هيفضل ظاهر هنا تلقائيًا."
                : "اكتب سبب عدم السكن (مثلًا: العميل اتصل وأجّل)."
          }
          submitLabel={dlg.kind === "cancel" ? "إلغاء الحجز" : "حفظ"}
          destructive={dlg.kind === "cancel"}
          needReason={dlg.kind !== "clear"}
          reasonLabel={dlg.kind === "cancel" ? "سبب الإلغاء" : "الملاحظة"}
          onClose={() => setDlg(null)}
          onSubmit={async (text) => {
            try {
              if (dlg.kind === "cancel") await cancelBooking(dlg.b.reservation_id, text);
              else await setNoShow(dlg.b.reservation_id, dlg.kind === "note", text);
              toast.success("تم الحفظ");
            } finally {
              refresh();
            }
          }}
        />
      )}
    </div>
  );
}
