// طلب إجازة — for yourself, or (owner 2026-12-02) for an employee without an account you are responsible for.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { todayCairo } from "@/features/finance/model";
import { hrKeys, requestLeave, requestLeaveFor } from "./api";
import { LEAVE_LABEL, type LeaveKind } from "./model";

export function LeaveDialog({ onClose, staff }: { onClose: () => void; staff?: { user_id: string; name: string }[] }) {
  const qc = useQueryClient();
  const today = todayCairo();
  const forOther = !!staff && staff.length > 0;
  const [who, setWho] = useState(staff?.[0]?.user_id ?? "");
  const [kind, setKind] = useState<LeaveKind>(forOther ? "casual" : "annual");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={forOther ? "طلب إجازة لموظف" : "طلب إجازة"}
      description={
        forOther
          ? "الطلب بيروح للمدير العام / الموارد البشرية يوافقوا عليه. الجمعة والعطلات الرسمية مش بتتحسب من الرصيد."
          : "الطلب بيروح لمديرك المباشر. الجمعة والعطلات الرسمية مش بتتحسب من الرصيد."
      }
      submitLabel="ابعت الطلب"
      busy={busy}
      onSubmit={async () => {
        setBusy(true);
        try {
          const end = to < from ? from : to;
          if (forOther) await requestLeaveFor(who, kind, from, end, reason);
          else await requestLeave(kind, from, end, reason);
          toast.success("اتبعت الطلب");
          void qc.invalidateQueries({ queryKey: hrKeys.all });
          onClose();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "تعذر إرسال الطلب");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3">
        {forOther && (
          <div className="space-y-1.5"><Label>الموظف</Label>
            <NativeSelect value={who} onChange={(e) => setWho(e.target.value)}>
              {staff!.map((s) => <option key={s.user_id} value={s.user_id}>{s.name}</option>)}
            </NativeSelect></div>
        )}
        <div className="space-y-1.5"><Label>النوع</Label>
          <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as LeaveKind)}>
            {(Object.keys(LEAVE_LABEL) as LeaveKind[]).map((k) => <option key={k} value={k}>{LEAVE_LABEL[k]}</option>)}
          </NativeSelect></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label>من</Label><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></div>
          <div className="space-y-1.5"><Label>إلى</Label><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        <div className="space-y-1.5"><Label>السبب (اختياري)</Label><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      </div>
    </FormDialog>
  );
}
