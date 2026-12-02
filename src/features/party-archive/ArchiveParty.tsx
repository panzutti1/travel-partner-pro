// «إلغاء العميل / المورد» (GM only) on the customer / supplier page (owner 2026-12-03): a party that never had any
// movement is deleted for good with its own details («يتحذف من السيستم تمامًا»); only a line stays in the audit log.
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorBox, Loading, TextField } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { partyKeys } from "@/features/master-data/api";
import { customerKeys } from "@/features/customers/api";
import { supplierKeys } from "@/features/suppliers/api";
import { archiveBlockers, deleteParty } from "./api";

export const useCanArchive = () => useAuth().allows("customers.classify");

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: partyKeys.all });
    void qc.invalidateQueries({ queryKey: customerKeys.list });
    void qc.invalidateQueries({ queryKey: supplierKeys.all });
  };
}

/** «إلغاء العميل» / «إلغاء المورد» — shown to the general manager only. */
export function ArchivePartyButton({
  id,
  name,
  side,
}: {
  id: string;
  name: string;
  side: "customer" | "supplier";
}) {
  const can = useCanArchive();
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <>
      <Button variant="ghost" className="text-bad hover:text-bad" onClick={() => setOpen(true)}>
        <Trash2 className="size-4" /> {side === "customer" ? "إلغاء العميل" : "إلغاء المورد"}
      </Button>
      {open && <ArchiveDialog id={id} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function ArchiveDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const navigate = useNavigate();
  const refresh = useRefresh();
  const [reason, setReason] = useState("");
  const check = useQuery({
    queryKey: ["party-archive", "check", id],
    queryFn: () => archiveBlockers(id),
    staleTime: 0,
  });
  const save = useMutation({
    mutationFn: () => deleteParty(id, reason.trim()),
    onSuccess: () => {
      refresh();
      toast.success(`«${name}» اتمسح من السيستم.`);
      onClose();
      void navigate({ to: "/partners" });
    },
  });
  const blockers = check.data ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>إلغاء «{name}»</DialogTitle>
          <DialogDescription>
            هيتمسح من السيستم نهائي هو وأرقامه وخدماته وملاحظاته — ومش هيرجع تاني. ينفع بس لو
            معملش أي حاجة خالص (ولا حجز ولا فلوس ولا رصيد افتتاحي). بيفضل سطر بس في سجل التغييرات.
          </DialogDescription>
        </DialogHeader>
        {check.isPending ? (
          <Loading label="بنشوف حسابه" />
        ) : check.error ? (
          <ErrorBox error={check.error} />
        ) : blockers.length > 0 ? (
          <div className="space-y-2 rounded-md border border-bad/40 bg-bad/5 p-3 text-sm">
            <p className="flex items-center gap-1.5 font-semibold text-bad">
              <CircleAlert className="size-4" /> مينفعش يتلغي:
            </p>
            <ul className="list-disc space-y-1 ps-5">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-3">
            <TextField
              label="سبب الإلغاء"
              value={reason}
              maxLength={500}
              placeholder="مثلًا: متسجل مرتين / اتسجل غلط"
              onChange={(e) => setReason(e.target.value)}
            />
            <FormError message={save.error ? (save.error as Error).message : ""} />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            رجوع
          </Button>
          {blockers.length === 0 && !check.isPending && !check.error && (
            <Button
              variant="destructive"
              disabled={reason.trim().length < 3 || save.isPending}
              onClick={() => save.mutate()}
            >
              <Trash2 className="size-4" /> امسحه نهائي
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
