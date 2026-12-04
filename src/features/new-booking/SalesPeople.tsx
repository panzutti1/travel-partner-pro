// «مين باع ومين جاب الحجز» (owner 2026-11-28: «يزود سكشن يقوله مين من المبيعات اللي باع ده … ومين اللي جاب الحجز
// … عشان تتسجل في KPIs الموظفين وأداءهم»). Since 2026-11-29: the seller is optional (empty = the employee creating
// the booking), and «مين جاب الحجز» is no longer asked — it is always whoever creates the booking (server `ub_people`). The seller takes the booking KPIs
// and the commission; whoever brought it gets «حجوزات جابها» / «قيمة الحجوزات اللي جابها». Afterwards only the GM /
// reservations manager changes them (`BookingPeople`).
import { useState } from "react";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Handshake, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type StaffMember = { id: string; full_name: string; job: string };

export const bookingStaffQuery = queryOptions({
  queryKey: ["booking-staff"] as const,
  queryFn: async (): Promise<StaffMember[]> => {
    const r = await supabase.rpc("booking_staff" as never);
    if (r.error) throw new Error(r.error.message || "تعذر تحميل الموظفين.");
    return (r.data ?? []) as unknown as StaffMember[];
  },
  staleTime: 5 * 60_000,
});

function StaffSelect({
  id,
  label,
  value,
  onChange,
  staff,
  missing,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  staff: readonly StaffMember[];
  missing: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label} <span className="text-xs font-normal text-muted-foreground">(اختياري)</span>
      </Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-10 w-full rounded-md border bg-background px-3 text-sm",
          missing && "border-bad/60 bg-bad/5",
        )}
      >
        <option value="">— أنا (اللي بعمل الحجز) —</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.full_name}
            {s.job ? ` — ${s.job}` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

/** «إنشاء حجز»: who sold it (optional — empty = me). Who brought it = whoever creates the booking (owner 2026-11-29). */
export function SalesPeople({ soldBy, onSold }: { soldBy: string; onSold: (v: string) => void }) {
  const staff = useQuery(bookingStaffQuery);
  const list = staff.data ?? [];
  return (
    <section
      id="nb-sales"
      aria-label="مين باع الحجز"
      className="vx-card scroll-mt-24 rounded-2xl border border-primary/15 bg-card p-5 shadow-sm"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <Handshake className="size-4" />
        </span>
        <h2 className="font-semibold">مين باع الحجز</h2>
      </div>
      {staff.error ? (
        <p className="text-sm text-bad">تعذر تحميل الموظفين.</p>
      ) : (
        <div className="max-w-md">
          <StaffSelect
            id="nb-sold-by"
            label="مين من المبيعات باع الحجز ده"
            value={soldBy}
            onChange={onSold}
            staff={list}
            missing={false}
          />
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        اللي بيعمل الحجز هو اللي جابه. لو سبت «باع» فاضي يتحسب ليك إنت كمان. اللي باع بيتحسبله الحجز في
        مؤشراته وعمولته.
      </p>
    </section>
  );
}

type People = {
  sold_by: string | null;
  sold_name: string | null;
  sourced_by: string | null;
  sourced_name: string | null;
  created_name: string | null;
  can_edit: boolean;
  /** written on paper on a day off and entered later (owner 2026-12-05) */
  late_note?: string | null;
  late_at?: string | null;
};

/** The booking page: who sold / brought it; the GM / reservations manager may change them (whole booking). */
export function BookingPeople({ reservation }: { reservation: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["booking-people", reservation],
    queryFn: async (): Promise<People | null> => {
      const r = await supabase.rpc(
        "booking_people" as never,
        { _reservation: reservation } as never,
      );
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? null) as People | null;
    },
  });
  const [edit, setEdit] = useState(false);
  const [sold, setSold] = useState("");
  const [sourced, setSourced] = useState("");
  const [note, setNote] = useState("");
  const staff = useQuery({ ...bookingStaffQuery, enabled: edit });
  const save = useMutation({
    mutationFn: async () => {
      const r = await supabase.rpc(
        "booking_people_set" as never,
        {
          _reservation: reservation,
          _sold_by: sold,
          _sourced_by: sourced,
          _note: note.trim(),
        } as never,
      );
      if (r.error) throw new Error(r.error.message || "تعذر الحفظ.");
    },
    onSuccess: () => {
      toast.success("اتغيّر اللي باع على الحجز كله");
      setEdit(false);
      void qc.invalidateQueries({ queryKey: ["booking-people"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر الحفظ."),
  });
  const p = q.data;
  if (!p) return null;
  if (!edit)
    return (
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span>
          <span className="text-muted-foreground">باعه:</span> <b>{p.sold_name ?? "—"}</b>
        </span>
        <span>
          <span className="text-muted-foreground">جابه (عمل الحجز):</span>{" "}
          <b>{p.sourced_name ?? p.created_name ?? "—"}</b>
        </span>
        {p.late_at && (
          <span
            className="rounded-md border border-warn/50 bg-warn/10 px-2 py-0.5 text-xs text-warn"
            title={p.late_note ?? ""}
          >
            اتسجل متأخر ({p.late_at.slice(0, 10)}): {p.late_note}
          </span>
        )}
        {p.can_edit && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1 text-xs"
            onClick={() => {
              setSold(p.sold_by ?? "");
              setSourced(p.sourced_by ?? "");
              setNote("");
              setEdit(true);
            }}
          >
            <Pencil className="size-3" /> تغيير
          </Button>
        )}
      </p>
    );
  const list = staff.data ?? [];
  return (
    <div className="space-y-3 rounded-xl border bg-muted/30 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <StaffSelect
          id="bp-sold"
          label="مين باع الحجز"
          value={sold}
          onChange={setSold}
          staff={list}
          missing={!sold}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="bp-note">السبب (اختياري)</Label>
        <Input
          id="bp-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
        />
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!sold || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? "جارٍ الحفظ…" : "احفظ"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEdit(false)}>
          إلغاء
        </Button>
      </div>
    </div>
  );
}
