// Who works on a booking (owner's decisions 2026-11-15): the owner, handed to another employee with
// «نقل», and extra employees («معاه») who see and follow it too. The commission always stays with
// whoever made the booking. Owner or a booking manager (reservations.assign) change both; the server
// applies it to every service booked together.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/app/ui";
import { ActionDialog } from "@/features/operations/components";
import { assignBooking, assigneesQuery, hbKeys, setBookingHelper, type BookingDetail } from "./api";

export function OwnerAssign({ b, onDone }: { b: BookingDetail; onDone?: () => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<"" | "move" | "add">("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState("");
  const list = useQuery({ ...assigneesQuery, enabled: open !== "" });
  const helpers = b.helpers ?? [];
  const can = Boolean(b.can_assign);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: hbKeys.all });
    onDone?.();
  };
  const remove = async (id: string) => {
    setBusy(id);
    try {
      await setBookingHelper(b.reservation_id, id, false);
      toast.success("اتشال من الحجز");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر شيل الموظف.");
    } finally {
      setBusy("");
    }
  };
  const taken = new Set([b.owner_id ?? "", ...helpers.map((h) => h.id)]);
  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <b>{b.owner_name ?? b.created_by_name ?? "—"}</b>
        {can && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 gap-1 px-2 text-xs"
            onClick={() => {
              setTo("");
              setOpen("move");
            }}
          >
            <ArrowLeftRight className="size-3" />
            نقل
          </Button>
        )}
        {helpers.length > 0 && <span className="text-xs text-muted-foreground">ومعاه</span>}
        {helpers.map((h) => (
          <span
            key={h.id}
            className="inline-flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 ps-2 pe-1 text-xs"
          >
            {h.name ?? "—"}
            {can && (
              <button
                type="button"
                aria-label={`شيل ${h.name ?? "الموظف"} من الحجز`}
                disabled={busy === h.id}
                onClick={() => void remove(h.id)}
                className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-bad/15 hover:text-bad"
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        ))}
        {can && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 gap-1 px-2 text-xs"
            onClick={() => {
              setTo("");
              setOpen("add");
            }}
          >
            <UserPlus className="size-3" />
            ضيف موظف
          </Button>
        )}
      </span>
      {open && (
        <ActionDialog
          title={open === "move" ? "نقل الحجز لموظف تاني" : "ضيف موظف على الحجز"}
          description={
            open === "move"
              ? `${b.ref} — هيتنقل لموظف تاني (ومعاه باقي خدمات نفس الحجز لو فيه)، وبعدها هو اللي يشوفه ويتابعه. العمولة بتفضل للي عمل الحجز.`
              : `${b.ref} — الموظف هيشوف الحجز ويتابعه ويشتغل عليه (ومعاه باقي خدمات نفس الحجز). العمولة بتفضل للي عمل الحجز.`
          }
          submitLabel={open === "move" ? "نقل" : "ضيف"}
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          extra={
            <NativeSelect value={to} onChange={(e) => setTo(e.target.value)} aria-label="الموظف">
              <option value="">— اختار الموظف —</option>
              {(list.data ?? [])
                .filter((x) => (open === "move" ? x.id !== b.owner_id : !taken.has(x.id)))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.job_title ? ` — ${x.job_title}` : ""}
                  </option>
                ))}
            </NativeSelect>
          }
          onSubmit={async (note) => {
            if (!to) throw new Error("اختار الموظف");
            if (open === "move") {
              await assignBooking(b.reservation_id, to, note);
              toast.success("اتنقل الحجز");
            } else {
              await setBookingHelper(b.reservation_id, to, true);
              toast.success("اتضاف على الحجز");
            }
            refresh();
          }}
          onClose={() => setOpen("")}
        />
      )}
    </>
  );
}
