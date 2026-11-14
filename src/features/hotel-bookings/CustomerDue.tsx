// «العميل هيدفع إمتى» in the booking file: the date (and way) the customer pays what is still owed,
// set in «إنشاء حجز» and changed here by the booking team or finance (public.booking_set_customer_due).
import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { REST_WAYS, restWayLabel } from "@/features/new-booking/payment";
import { shortDay } from "@/features/new-booking/facts";
import { setCustomerDue } from "./api";

export function CustomerDue({
  id,
  due,
  outstanding,
  currency,
  canEdit,
  onDone,
  ids,
}: {
  /** every service of the booking gets the same date (the booking page) */
  ids?: readonly string[];
  id: string;
  due: { date: string | null; way: string } | null | undefined;
  outstanding: number;
  currency: string;
  canEdit: boolean;
  onDone: () => void;
}) {
  const [edit, setEdit] = useState(false);
  const [date, setDate] = useState(due?.date ?? "");
  const [way, setWay] = useState(due?.way ?? "");
  const [busy, setBusy] = useState(false);
  if (outstanding <= 0 && !due?.date) return null;
  const today = todayCairo();
  const late = Boolean(due?.date && due.date < today && outstanding > 0);
  const save = async () => {
    setBusy(true);
    try {
      for (const x of ids?.length ? ids : [id]) await setCustomerDue(x, date || null, way);
      toast.success("اتحفظ ميعاد الدفع");
      setEdit(false);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border p-3 text-sm",
        late ? "border-bad/50 bg-bad/5" : "bg-muted/30",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <CalendarClock className={cn("size-4", late ? "text-bad" : "text-primary")} />
        <span className="font-medium">العميل هيدفع</span>
        {outstanding > 0 && <b className="tabular-nums">{formatMoney(outstanding, currency)}</b>}
        <span>
          {due?.date ? `يوم ${shortDay(due.date)}` : "— مفيش ميعاد متحدد"}
          {due?.way ? ` · ${restWayLabel(due.way)}` : ""}
        </span>
        {late && <span className="font-semibold text-bad">فات ميعاده</span>}
        {canEdit && !edit && (
          <Button size="sm" variant="outline" className="ms-auto h-7" onClick={() => setEdit(true)}>
            غيّر
          </Button>
        )}
      </div>
      {edit && (
        <div className="flex flex-wrap items-end gap-2">
          <Input
            aria-label="تاريخ الدفع"
            type="date"
            dir="ltr"
            min={today}
            className="h-9 w-44"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <NativeSelect
            aria-label="هيدفع إزاي"
            className="h-9 w-40"
            value={way}
            onChange={(e) => setWay(e.target.value)}
          >
            <option value="">من غير تحديد</option>
            {REST_WAYS.map((w) => (
              <option key={w.key} value={w.key}>
                {w.label}
              </option>
            ))}
          </NativeSelect>
          <Button size="sm" className="h-9" disabled={busy} onClick={() => void save()}>
            احفظ
          </Button>
          <Button size="sm" variant="ghost" className="h-9" onClick={() => setEdit(false)}>
            إلغاء
          </Button>
        </div>
      )}
    </div>
  );
}
