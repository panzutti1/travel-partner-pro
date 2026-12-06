// A hotel amendment under the minimum / cost waits for the GM (owner 2026-11-25): the booking stays as it
// was until he approves. Waiting → «اسحب الطلب» (or the GM decides here); refused → «عدّل الخصم» (the editor
// opens with what was asked) or «إلغي الخصم» (the request closes, the booking keeps its old price).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, ShieldX } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { dateTimeAr } from "@/features/operations/model";
import {
  amendApprovalQuery,
  amendWithdraw,
  hbKeys,
  type BookingDetail,
} from "@/features/hotel-bookings/api";
import { PriceDecide, PriceFacts } from "@/features/hotel-bookings/PriceApproval";
import { HotelAmendDialog, canAmendHotel } from "./HotelAmend";
import type { AddonsPayload } from "./amend";

export function AmendApprovalBanner({
  d,
  onEdit,
}: {
  d: BookingDetail;
  /** «عدّل الخصم» somewhere else than the big editor (the quick panel's small dialog) */
  onEdit?: (addons: AddonsPayload | null) => void;
}) {
  const q = useQuery(amendApprovalQuery(d.reservation_id));
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  // the editor stays open after the refused request closes (the banner itself goes away then)
  const [editing, setEditing] = useState<{ addons: AddonsPayload | null } | null>(null);
  const p = q.data;
  const dialog = editing && (
    <HotelAmendDialog
      d={d}
      {...(editing.addons
        ? { seed: { reservationId: d.reservation_id, addons: editing.addons } }
        : {})}
      onClose={() => setEditing(null)}
    />
  );
  if (!p) return dialog || null;
  const pending = p.status === "pending";
  const close = async (msg: string) => {
    setBusy(true);
    try {
      await amendWithdraw(p.id);
      toast.success(msg);
      await qc.invalidateQueries({ queryKey: hbKeys.all });
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
      return false;
    } finally {
      setBusy(false);
    }
  };
  // «عدّل الخصم»: the refused request closes, then the editor opens with what was asked
  const edit = async () => {
    const addons = (p.addons ?? null) as AddonsPayload | null;
    if (await close("غيّر الخصم وابعت تاني")) {
      if (onEdit) onEdit(addons);
      else setEditing({ addons });
    }
  };
  return (
    <div
      className={cn(
        "mx-4 mt-4 space-y-2 rounded-xl border p-3 text-sm",
        pending ? "border-warn/50 bg-warn/10" : "border-bad/50 bg-bad/10",
      )}
      aria-label="تعديل مستني المدير العام"
    >
      <p
        className={cn(
          "flex items-center gap-1.5 font-semibold",
          pending ? "text-warn" : "text-bad",
        )}
      >
        {pending ? <ShieldAlert className="size-4" /> : <ShieldX className="size-4" />}
        {pending
          ? "تعديل مستني موافقة المدير العام — الحجز فاضل على سعره القديم لحد ما يوافق"
          : "المدير العام رفض التعديل — الحجز فاضل على سعره القديم"}
      </p>
      {p.issues && <p className="text-xs text-muted-foreground">{p.issues}</p>}
      <PriceFacts p={p} />
      <p className="text-xs">
        <span className="text-muted-foreground">سبب الموظف:</span> {p.reason}
        <span className="text-muted-foreground">
          {" "}
          — {p.by ?? ""} · {dateTimeAr(p.at)}
        </span>
      </p>
      {!pending && p.note && (
        <p className="text-xs">
          <span className="text-muted-foreground">رد المدير:</span> <b>{p.note}</b>
        </p>
      )}
      {pending && p.can_decide && <PriceDecide p={p} />}
      {p.can_withdraw && (
        <div className="flex flex-wrap gap-2">
          {pending ? (
            <Button
              size="sm"
              variant="outline"
              className="h-9"
              disabled={busy}
              onClick={() => void close("الطلب اتسحب — الحجز على سعره القديم")}
            >
              اسحب الطلب
            </Button>
          ) : (
            <>
              {canAmendHotel(d) && (
                <Button size="sm" className="h-9" disabled={busy} onClick={() => void edit()}>
                  عدّل الخصم
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                className="h-9"
                disabled={busy}
                onClick={() => void close("الخصم اتلغى — الحجز على سعره القديم")}
              >
                إلغي الخصم
              </Button>
            </>
          )}
        </div>
      )}
      {dialog}
    </div>
  );
}
