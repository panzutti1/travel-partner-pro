// Who is responsible for a booking, and handing it to another employee (the owner or a booking manager).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/app/ui";
import { ActionDialog } from "@/features/operations/components";
import { assignBooking, assigneesQuery, hbKeys, type BookingDetail } from "./api";

export function OwnerAssign({ b, onDone }: { b: BookingDetail; onDone?: () => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const list = useQuery({ ...assigneesQuery, enabled: open });
  return (
    <>
      <span className="inline-flex items-center gap-1.5">
        <b>{b.created_by_name ?? "—"}</b>
        {b.can_assign && (
          <Button type="button" size="sm" variant="outline" className="h-6 gap-1 px-2 text-xs" onClick={() => setOpen(true)}>
            <ArrowLeftRight className="size-3" />
            نقل
          </Button>
        )}
      </span>
      {open && (
        <ActionDialog
          title="نقل الحجز لموظف تاني"
          description={`${b.ref} — هيتنقل لموظف تاني (ومعاه باقي خدمات نفس الحجز لو فيه)، وبعدها هو اللي يشوفه ويتابعه.`}
          submitLabel="نقل"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          extra={
            <NativeSelect value={to} onChange={(e) => setTo(e.target.value)} aria-label="الموظف">
              <option value="">— اختار الموظف —</option>
              {(list.data ?? [])
                .filter((x) => x.id !== b.owner_id)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}{x.job_title ? ` — ${x.job_title}` : ""}
                  </option>
                ))}
            </NativeSelect>
          }
          onSubmit={async (note) => {
            if (!to) throw new Error("اختار الموظف");
            await assignBooking(b.reservation_id, to, note);
            toast.success("اتنقل الحجز");
            void qc.invalidateQueries({ queryKey: hbKeys.all });
            onDone?.();
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
