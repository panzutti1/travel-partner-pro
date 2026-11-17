// Hide / show / delete a hotel (owner 2026-11-18). Contracting (hotels.manage) hides and shows; only the
// general manager (hotels.delete) deletes — a delete is status «archived»: gone from every list, booking and the
// website, bookings already made keep it, and the general manager can bring it back. Never a row delete.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { accommodationKeys } from "@/features/master-data/api";

export type HotelStatus = "active" | "inactive" | "archived";
export const HOTEL_STATUS: Record<HotelStatus, string> = {
  active: "ظاهر",
  inactive: "مخفي",
  archived: "محذوف",
};

const BADGE: Record<string, string> = {
  active: "bg-good/12 text-good ring-good/25",
  inactive: "bg-warn/14 text-[oklch(0.45_0.11_65)] ring-warn/30",
  archived: "bg-bad/10 text-bad ring-bad/25",
};

export function hotelStatusLabel(status: string): string {
  return HOTEL_STATUS[status as HotelStatus] ?? status;
}

export function HotelStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        BADGE[status] ?? BADGE["inactive"],
      )}
    >
      {hotelStatusLabel(status)}
    </span>
  );
}

/** Which statuses a user may list: the deleted ones only for the general manager. */
export function visibleHotelStatuses(canDelete: boolean): HotelStatus[] {
  return canDelete ? ["active", "inactive", "archived"] : ["active", "inactive"];
}

type Check = { status: string; live_bookings: number; published: boolean };

async function setStatus(hotel: string, status: HotelStatus, dry: boolean): Promise<Check> {
  const r = await supabase.rpc("hotel_set_status", { _hotel: hotel, _status: status, _dry: dry });
  if (r.error) {
    const msg = r.error.message ?? "";
    throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(r.error, "تعذر تغيير حالة الفندق."));
  }
  return r.data as unknown as Check;
}

const WORDS: Record<
  HotelStatus,
  { title: string; button: string; done: string; text: string; danger?: boolean }
> = {
  inactive: {
    title: "إخفاء الفندق",
    button: "اخفيه",
    done: "الفندق اتخفى",
    text: "مش هيظهر في «إنشاء حجز» ولا في البحث ولا على موقع الشركات. صفحته وأسعاره فاضلين، وتقدر تظهره تاني في أي وقت.",
  },
  active: {
    title: "إظهار الفندق",
    button: "اظهره",
    done: "الفندق ظاهر تاني",
    text: "هيرجع يظهر في «إنشاء حجز» والبحث (وعلى الموقع لو كان منشور).",
  },
  archived: {
    title: "حذف الفندق",
    button: "احذفه",
    done: "الفندق اتحذف",
    danger: true,
    text: "هيختفي من كل القوايم والحجز والموقع، ومحدش هيشوفه غير المدير العام. الحجوزات اللي اتعملت عليه قبل كده مش هتتأثر، وتقدر ترجّعه من فلتر «المحذوفة».",
  },
};

/** Buttons for one hotel: hide / show (contracting) and delete / restore (general manager). */
export function HotelStatusActions({
  hotel,
  status,
  size = "sm",
  afterDelete = false,
}: {
  hotel: { id: string; name: string };
  status: string;
  size?: "sm" | "icon";
  /** go back to the hotels list after a delete */
  afterDelete?: boolean;
}) {
  const { allows } = useAuth();
  const canHide = allows("hotels.manage") || allows("hotels.delete");
  const canDelete = allows("hotels.delete");
  const [target, setTarget] = useState<HotelStatus | null>(null);
  if (!canHide && !canDelete) return null;
  const icon = size === "icon";
  const buttons: { to: HotelStatus; label: string; Icon: typeof Eye; danger?: boolean }[] = [];
  if (status === "archived") {
    if (canDelete) buttons.push({ to: "active", label: "استرجاع الفندق", Icon: RotateCcw });
  } else {
    if (canHide)
      buttons.push(
        status === "active"
          ? { to: "inactive", label: "إخفاء", Icon: EyeOff }
          : { to: "active", label: "إظهار", Icon: Eye },
      );
    if (canDelete) buttons.push({ to: "archived", label: "حذف", Icon: Trash2, danger: true });
  }
  return (
    <>
      {buttons.map((b) => (
        <Button
          key={b.to}
          type="button"
          variant="outline"
          size={icon ? "icon" : "sm"}
          title={icon ? `${b.label} — ${hotel.name}` : undefined}
          aria-label={`${b.label} ${hotel.name}`}
          className={b.danger ? "text-bad hover:bg-bad/10 hover:text-bad" : undefined}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setTarget(b.to);
          }}
        >
          <b.Icon className="size-4" />
          {!icon && b.label}
        </Button>
      ))}
      {target && (
        <ConfirmStatus
          hotel={hotel}
          to={target}
          afterDelete={afterDelete}
          onClose={() => setTarget(null)}
        />
      )}
    </>
  );
}

function ConfirmStatus({
  hotel,
  to,
  afterDelete,
  onClose,
}: {
  hotel: { id: string; name: string };
  to: HotelStatus;
  afterDelete: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const check = useQuery({
    queryKey: ["hotel-status-check", hotel.id, to],
    queryFn: () => setStatus(hotel.id, to, true),
    staleTime: 0,
  });
  const w = WORDS[to];
  const go = async () => {
    setBusy(true);
    setError("");
    try {
      await setStatus(hotel.id, to, false);
      await qc.invalidateQueries({ queryKey: accommodationKeys.all });
      toast.success(w.done);
      onClose();
      if (to === "archived" && afterDelete) void navigate({ to: "/accommodations" });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const live = check.data?.live_bookings ?? 0;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        className="max-w-md"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <DialogTitle>
          {w.title}: {hotel.name}
        </DialogTitle>
        <DialogDescription className="leading-relaxed">{w.text}</DialogDescription>
        {check.error ? (
          <p className="rounded-md border border-bad/40 bg-bad/5 p-3 text-sm text-bad">
            {(check.error as Error).message}
          </p>
        ) : !check.data ? (
          <p className="text-sm text-muted-foreground">بنشوف الحجوزات اللي عليه…</p>
        ) : (
          to !== "active" &&
          (live > 0 || check.data.published) && (
            <ul className="space-y-1 rounded-md border border-warn/40 bg-warn/5 p-3 text-sm">
              {live > 0 && (
                <li>
                  عليه {live === 1 ? "حجز واحد" : `${live} حجوزات`} لسه ماخلصتش — هتفضل زي ما هي
                  وتتابع عادي.
                </li>
              )}
              {check.data.published && <li>منشور على موقع الشركات — هيختفي من الموقع.</li>}
            </ul>
          )
        )}
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            رجوع
          </Button>
          <Button
            variant={w.danger ? "destructive" : "default"}
            onClick={() => void go()}
            disabled={busy || !!check.error || !check.data}
          >
            {busy ? "لحظة…" : w.button}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
