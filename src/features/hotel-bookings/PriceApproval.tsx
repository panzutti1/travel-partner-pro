// Selling under the minimum / under cost (owner 2026-11-18): the booking waits for the general manager.
// The booking page shows where it stands; the GM decides right there or from his desk; after a refusal
// the employee changes the price (then it can be sent) or asks again with a new reason.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dateTimeAr, formatMoney } from "@/features/operations/model";
import {
  hbKeys,
  priceApprovalQuery,
  priceDecide,
  priceRequestAgain,
  type PriceApproval,
} from "./api";

/** Sell vs minimum (and cost for those who may see it). */
export function PriceFacts({
  p,
}: {
  p: Pick<PriceApproval, "now"> & Partial<Pick<PriceApproval, "kind" | "proposed">>;
}) {
  // an amendment: the booking is still at «now»; the figures are what it becomes if approved
  const amend = p.kind === "amend" && p.proposed ? p.proposed : null;
  const n = amend ?? p.now;
  const m = (v: number | null | undefined) =>
    v === null || v === undefined ? "—" : formatMoney(Number(v), n.currency);
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {amend && (
        <div className="flex gap-1">
          <dt className="text-muted-foreground">سعره دلوقتي</dt>
          <dd className="tabular-nums">{m(p.now.sell)}</dd>
        </div>
      )}
      <div className="flex gap-1">
        <dt className="text-muted-foreground">{amend ? "بعد التعديل" : "اتباع بـ"}</dt>
        <dd className="font-semibold tabular-nums">{m(n.sell)}</dd>
      </div>
      {n.min !== null && (
        <div className="flex gap-1">
          <dt className="text-muted-foreground">الحد الأدنى</dt>
          <dd className="tabular-nums">{m(n.min)}</dd>
        </div>
      )}
      {"cost" in n && n.cost !== undefined && (
        <div className="flex gap-1">
          <dt className="text-muted-foreground">التكلفة</dt>
          <dd className="tabular-nums">{m(n.cost)}</dd>
        </div>
      )}
      {"cost" in n && n.cost != null && n.sell != null && (
        <div className="flex gap-1">
          <dt className="text-muted-foreground">المكسب</dt>
          <dd
            className={cn(
              "font-semibold tabular-nums",
              n.sell - n.cost < 0 ? "text-bad" : "text-good",
            )}
          >
            {m(n.sell - n.cost)}
          </dd>
        </div>
      )}
    </dl>
  );
}

/** Approve / refuse (GM). Refusing needs a reason for the employee. */
export function PriceDecide({ p, onDone }: { p: PriceApproval; onDone?: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const go = async (approve: boolean) => {
    if (!approve && !note.trim()) {
      toast.error("اكتب سبب الرفض للموظف");
      return;
    }
    setBusy(true);
    try {
      const r = await priceDecide(p.id, approve, note.trim());
      if (r.status === "stale")
        toast.warning(
          "الحجز اتغير من وقت الطلب (دفعة أو تعديل) — التعديل ماتنفذش ورجع للموظف يبعته تاني",
          {
            duration: 9000,
          },
        );
      else
        toast.success(
          p.kind === "amend"
            ? approve
              ? "اتوافق — التعديل اتنفذ على الحجز"
              : "اترفض — الحجز فاضل على سعره القديم، والموظف اتبعتله"
            : approve
              ? r.sent
                ? "اتوافق — والحجز اتبعت للمورد"
                : "اتوافق على السعر"
              : "اترفض — رجع للموظف يعدّل السعر",
        );
      await qc.invalidateQueries({ queryKey: hbKeys.all });
      await qc.invalidateQueries({ queryKey: ["gm"] });
      onDone?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        aria-label="ملاحظة للموظف"
        placeholder="ملاحظة للموظف (لازمة لو هترفض)"
        className="h-9 min-w-48 flex-1"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button size="sm" className="h-9" disabled={busy} onClick={() => void go(true)}>
        <ShieldCheck className="size-4" />{" "}
        {p.kind === "amend" ? "وافق ونفّذ التعديل" : "وافق وابعته للمورد"}
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-9"
        disabled={busy}
        onClick={() => void go(false)}
      >
        <ShieldX className="size-4" /> ارفض
      </Button>
    </div>
  );
}

/** On the booking page: where the price approval stands. Nothing when there is none. */
export function PriceApprovalBanner({
  reservation,
  onEdit,
  onCancel,
}: {
  reservation: string;
  /** refused: open the service's editor to change the price (owner 2026-11-28) */
  onEdit?: () => void;
  /** refused: cancel the booking the usual way (fees, refund) */
  onCancel?: () => void;
}) {
  const { allows } = useAuth();
  const q = useQuery(priceApprovalQuery(reservation));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const p = q.data;
  if (!p || p.status === "cleared") return null;
  if (p.status === "approved")
    return (
      <p className="flex flex-wrap items-center gap-1.5 rounded-lg bg-good/10 px-3 py-2 text-xs text-good">
        <ShieldCheck className="size-4" /> المدير العام وافق على السعر
        {p.decided_by ? ` (${p.decided_by})` : ""} · {p.decided_at ? dateTimeAr(p.decided_at) : ""}
      </p>
    );
  const again = async () => {
    setBusy(true);
    try {
      await priceRequestAgain(reservation, reason.trim());
      toast.success("اتبعت للمدير العام تاني");
      setReason("");
      await qc.invalidateQueries({ queryKey: hbKeys.all });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الإرسال");
    } finally {
      setBusy(false);
    }
  };
  const pending = p.hold === "pending";
  return (
    <div
      className={cn(
        "space-y-2 rounded-xl border p-3 text-sm",
        pending ? "border-warn/50 bg-warn/10" : "border-bad/50 bg-bad/10",
      )}
      aria-label="موافقة المدير على السعر"
    >
      <p
        className={cn(
          "flex items-center gap-1.5 font-semibold",
          pending ? "text-warn" : "text-bad",
        )}
      >
        {pending ? <ShieldAlert className="size-4" /> : <ShieldX className="size-4" />}
        {pending
          ? "مستني موافقة المدير العام على السعر — مش هيتبعت للمورد قبل ما يوافق"
          : p.hold === "rejected"
            ? "المدير العام رفض السعر — عدّل السعر أو اطلب الموافقة تاني"
            : "المدير العام رفض السعر"}
      </p>
      {p.issues && <p className="text-xs text-muted-foreground">{p.issues}</p>}
      <p className="text-xs">
        السعر ده مش محسوب على العميل، والفاوتشر وبيان الحساب وعرض السعر مش بيطلعوا لحد ما المدير
        العام يوافق.
      </p>
      <PriceFacts p={p} />
      <p className="text-xs">
        <span className="text-muted-foreground">سبب الموظف:</span> {p.reason}
        <span className="text-muted-foreground">
          {" "}
          — {p.by ?? ""} · {dateTimeAr(p.at)}
        </span>
      </p>
      {p.status === "rejected" && p.note && (
        <p className="text-xs">
          <span className="text-muted-foreground">رد المدير:</span> <b>{p.note}</b>
        </p>
      )}
      {pending && p.can_decide && <PriceDecide p={p} />}
      {p.hold === "rejected" && allows("hotel_bookings.manage") && (onEdit || onCancel) && (
        <div className="flex flex-wrap gap-2">
          {onEdit && (
            <Button size="sm" className="h-9" onClick={onEdit}>
              عدّل السعر
            </Button>
          )}
          {onCancel && (
            <Button size="sm" variant="outline" className="h-9 text-bad" onClick={onCancel}>
              إلغي الحجز
            </Button>
          )}
        </div>
      )}
      {p.hold === "rejected" && allows("hotel_bookings.manage") && (
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label="سبب جديد للمدير"
            placeholder="سبب جديد للمدير العام"
            className="h-9 min-w-48 flex-1"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            className="h-9"
            disabled={busy || reason.trim().length < 3}
            onClick={() => void again()}
          >
            اطلب الموافقة تاني
          </Button>
        </div>
      )}
    </div>
  );
}
