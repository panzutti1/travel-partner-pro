// «إلغاء العميل / المورد» (GM only) on the customer / supplier page, and «الملغيين» on «كل العملاء والموردين»
// to bring one back (owner 2026-12-03). Nothing is deleted.
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, CircleAlert } from "lucide-react";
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
import { Empty, ErrorBox, Loading, TextField } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { partyKeys } from "@/features/master-data/api";
import { customerKeys } from "@/features/customers/api";
import { supplierKeys } from "@/features/suppliers/api";
import { archiveBlockers, archiveKeys, archiveParty, archivedListQuery, restoreParty } from "./api";

export const useCanArchive = () => useAuth().allows("customers.classify");

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: partyKeys.all });
    void qc.invalidateQueries({ queryKey: customerKeys.list });
    void qc.invalidateQueries({ queryKey: supplierKeys.all });
    void qc.invalidateQueries({ queryKey: archiveKeys.list });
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
        <Archive className="size-4" /> {side === "customer" ? "إلغاء العميل" : "إلغاء المورد"}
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
    mutationFn: () => archiveParty(id, reason.trim()),
    onSuccess: () => {
      refresh();
      toast.success(`«${name}» اتلغى — تقدر ترجّعه من «الملغيين» في «كل العملاء والموردين».`);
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
            بيختفي من القوايم والبحث والحجز، ومفيش حاجة بتتمسح — تقدر ترجّعه بعدين. ينفع بس لو
            معملش أي حاجة خالص (ولا حجز ولا فلوس ولا رصيد افتتاحي).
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
              <Archive className="size-4" /> ألغيه
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «الملغيين (n)» on «كل العملاء والموردين» — the general manager brings one back. */
export function ArchivedPartiesButton() {
  const can = useCanArchive();
  const [open, setOpen] = useState(false);
  const list = useQuery({ ...archivedListQuery, enabled: can });
  if (!can) return null;
  const n = list.data?.length ?? 0;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <ArchiveRestore className="size-4" /> الملغيين{n ? ` (${n})` : ""}
      </Button>
      {open && <ArchivedDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ArchivedDialog({ onClose }: { onClose: () => void }) {
  const list = useQuery(archivedListQuery);
  const refresh = useRefresh();
  const back = useMutation({
    mutationFn: (id: string) => restoreParty(id),
    onSuccess: () => {
      refresh();
      toast.success("رجع تاني.");
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>العملاء والموردين الملغيين</DialogTitle>
          <DialogDescription>محدش بيشوفهم في القوايم ولا الحجز. «رجّعه» يرجّعه زي ما كان.</DialogDescription>
        </DialogHeader>
        {list.isPending ? (
          <Loading label="بنحمّل" />
        ) : list.error ? (
          <ErrorBox error={list.error} />
        ) : list.data.length === 0 ? (
          <Empty title="مفيش حد ملغي" />
        ) : (
          <ul className="max-h-[60vh] divide-y overflow-auto rounded-md border">
            {list.data.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {p.name} <span className="text-xs text-muted-foreground">{p.code}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {p.is_customer && p.is_supplier ? "عميل ومورد" : p.is_customer ? "عميل" : "مورد"}
                    {p.archived_at && ` · اتلغى ${new Date(p.archived_at).toLocaleDateString("ar-EG")}`}
                    {p.by && ` · ${p.by}`}
                  </p>
                  {p.reason && <p className="text-xs">السبب: {p.reason}</p>}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={back.isPending}
                  onClick={() => back.mutate(p.id)}
                >
                  <ArchiveRestore className="size-4" /> رجّعه
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
