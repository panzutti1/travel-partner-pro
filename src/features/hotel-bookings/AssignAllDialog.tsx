// «نقل حجوزات موظف» (owner 2026-11-15): every live booking of one employee (not cancelled / completed,
// each with the services booked with it) moves to another at once — leave, resignation. A booking
// manager (reservations.assign) picks anyone; an employee moves only his own. The commission stays
// with whoever made each booking.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/app/ui";
import { useAuth } from "@/lib/auth";
import { assignAll, assigneesQuery, hbKeys, ownersQuery } from "./api";

export function AssignAllButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <Users className="size-4" /> نقل حجوزات موظف
      </Button>
      {open && <AssignAllDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function AssignAllDialog({ onClose }: { onClose: () => void }) {
  const { allows, profile } = useAuth();
  const manager = allows("reservations.assign");
  const me = profile?.id ?? "";
  const qc = useQueryClient();
  const staff = useQuery(assigneesQuery);
  const owners = useQuery({ ...ownersQuery, enabled: manager });
  const [from, setFrom] = useState(manager ? "" : me);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [count, setCount] = useState<{ count: number; bookings: number } | null>(null);

  useEffect(() => {
    setCount(null);
    if (!from) return;
    let live = true;
    assignAll(from, null, "", true)
      .then((c) => live && setCount(c))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "تعذر العد."));
    return () => {
      live = false;
    };
  }, [from]);

  const submit = async () => {
    setError("");
    if (!from || !to) return setError("اختار الموظفين الاتنين");
    setBusy(true);
    try {
      const r = await assignAll(from, to, note.trim(), false);
      toast.success(`اتنقل ${r.count} خدمة`);
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر نقل الحجوزات.");
    } finally {
      setBusy(false);
    }
  };
  const list = staff.data ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>نقل حجوزات موظف</DialogTitle>
          <DialogDescription>
            كل الحجوزات الشغالة (مش ملغية ولا مكتملة) هتتنقل للموظف التاني مرة واحدة، وهو اللي
            يتابعها. العمولة بتفضل للي عمل كل حجز.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">من</span>
            {manager ? (
              <NativeSelect
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                aria-label="من موظف"
              >
                <option value="">— اختار الموظف —</option>
                {(owners.data ?? []).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.active ? "" : " (موقوف)"} — {x.bookings} حجز
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <p className="rounded-md border bg-muted/40 px-3 py-2">حجوزاتي أنا</p>
            )}
          </label>
          {from && (
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
              {count === null
                ? "بنعد الحجوزات…"
                : count.count === 0
                  ? "مفيش حجوزات شغالة عند الموظف ده."
                  : `${count.bookings} حجز شغال (${count.count} خدمة) هيتنقلوا.`}
            </p>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-medium">لـ</span>
            <NativeSelect value={to} onChange={(e) => setTo(e.target.value)} aria-label="لموظف">
              <option value="">— اختار الموظف —</option>
              {list
                .filter((x) => x.id !== from)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.job_title ? ` — ${x.job_title}` : ""}
                  </option>
                ))}
            </NativeSelect>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">ملاحظة (اختياري)</span>
            <Input
              value={note}
              maxLength={300}
              onChange={(e) => setNote(e.target.value)}
              placeholder="أجازة / استقالة…"
            />
          </label>
          {error && <p className="text-sm text-bad">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            type="button"
            disabled={busy || !from || !to || !count || count.count === 0}
            onClick={() => void submit()}
          >
            انقل الحجوزات
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
