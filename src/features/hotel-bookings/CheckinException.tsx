// «اطلب استثناء من المدير العام» at check-in (owner 2026-11-27): a check-in refused for money becomes a request
// on the GM desk with the very check-in that was tried (the rooms or the whole booking, the note); approved →
// the server checks them in at once; refused → nothing changes and the booking stays in «كشف الوصول».
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, ShieldX } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { dateTimeAr, formatMoney } from "@/features/operations/model";

export type CheckinExMark = { room_type_id: string; unit_idx: number };
export type CheckinEx = {
  id: string;
  reservation_id: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  whole: boolean;
  reason: string;
  note: string;
  short: number | null;
  currency: string | null;
  at: string;
  decided_at: string | null;
  decision_note: string;
  result: string;
  by: string | null;
  decided_by: string | null;
  ref: string;
  customer: string | null;
  title: string | null;
  start: string | null;
  rooms: string[];
  can_decide: boolean;
};

type RpcResult = { data: unknown; error: { message?: string } | null };
const rpc = supabase.rpc.bind(supabase) as unknown as (
  fn: string,
  args: Record<string, unknown>,
) => Promise<RpcResult>;
const ok = (r: RpcResult, fallback: string) => {
  if (r.error) {
    const m = r.error.message ?? "";
    throw new Error(/[؀-ۿ]/.test(m) ? m : fallback);
  }
  return r.data;
};

export const checkinExKeys = { all: ["hb", "checkin-ex"] as const };
export const checkinExQuery = (id: string) =>
  queryOptions({
    queryKey: [...checkinExKeys.all, id],
    queryFn: async () => {
      const r = await rpc("checkin_exception_get", { _reservation: id });
      if (r.error) return null; // server not updated yet
      const d = r.data as CheckinEx | null;
      return d && typeof d === "object" && "id" in d ? d : null;
    },
  });
/** Bookings with a request waiting (for the manifest's chip). */
export const checkinExWaitingQuery = queryOptions({
  queryKey: [...checkinExKeys.all, "waiting"],
  queryFn: async () => {
    const r = await rpc("checkin_exceptions_waiting", {});
    if (r.error || !Array.isArray(r.data)) return new Set<string>();
    return new Set((r.data as string[]).map(String));
  },
  staleTime: 30_000,
});

export async function requestCheckinEx(
  id: string,
  marks: CheckinExMark[] | null,
  reason: string,
  note = "",
  collected: number | null = null,
) {
  return ok(
    await rpc("checkin_exception_request", {
      _reservation: id,
      _marks: marks && marks.length ? marks : null,
      _reason: reason,
      _note: note,
      _collected: collected,
    }),
    "تعذر إرسال الطلب للمدير العام",
  ) as CheckinEx;
}
export async function decideCheckinEx(id: string, approve: boolean, note: string) {
  return ok(
    await rpc("checkin_exception_decide", { _id: id, _approve: approve, _note: note }),
    "تعذر حفظ القرار",
  ) as { status: string; checked_in: boolean; result: string };
}
export async function withdrawCheckinEx(id: string) {
  ok(await rpc("checkin_exception_withdraw", { _id: id }), "تعذر سحب الطلب");
}

/** The reason box that sends the request (rooms = those marks; none = the whole booking). */
export function CheckinExAsk({
  id,
  marks,
  note,
  what,
  onDone,
  onCancel,
}: {
  id: string;
  marks: CheckinExMark[] | null;
  note?: string;
  what?: string;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await requestCheckinEx(id, marks, reason.trim(), note ?? "");
      toast.success("اتبعت للمدير العام — أول ما يوافق التسكين بيتعمل لوحده", { duration: 8000 });
      await qc.invalidateQueries({ queryKey: checkinExKeys.all });
      void qc.invalidateQueries({ queryKey: ["gm"] });
      onDone?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر إرسال الطلب");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-md border border-warn/50 bg-warn/10 p-3 text-sm">
      <p className="font-medium">
        اطلب استثناء من المدير العام{what ? ` — ${what}` : marks?.length ? "" : " للحجز كله"}
      </p>
      <p className="text-xs text-muted-foreground">
        المدير لو وافق الغرف بتتسكن على طول، ولو رفض الحجز بيفضل في كشف الوصول. الفلوس اللي على
        العميل بتفضل عليه زي ما هي.
      </p>
      <Textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="السبب للمدير العام (مطلوب) — مثلًا: العميل هيحوّل بكرة"
        rows={2}
        aria-label="سبب طلب الاستثناء"
      />
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || reason.trim().length < 3} onClick={() => void send()}>
          ابعت للمدير العام
        </Button>
        {onCancel && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
            رجوع
          </Button>
        )}
      </div>
    </div>
  );
}

/** The same box in a window (the manifest's quick «تم التسكين»). */
export function CheckinExDialog({
  id,
  marks,
  blocked,
  onClose,
}: {
  id: string;
  marks: CheckinExMark[] | null;
  blocked: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle>التسكين محتاج فلوس الأول</DialogTitle>
        <DialogDescription className="text-sm">{blocked}</DialogDescription>
        <CheckinExAsk id={id} marks={marks} onDone={onClose} onCancel={onClose} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Where the booking's request stands: waiting (withdraw), refused (the GM's reason, ask again), or — with
 * `askable` — the button to ask. Nothing when there is nothing to show.
 */
export function CheckinExStatus({
  id,
  askable = false,
  marks = null,
  className,
}: {
  id: string;
  askable?: boolean;
  marks?: CheckinExMark[] | null;
  className?: string;
}) {
  const qc = useQueryClient();
  const q = useQuery(checkinExQuery(id));
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const x = q.data;
  const ask = asking ? (
    <CheckinExAsk
      id={id}
      marks={marks}
      onDone={() => setAsking(false)}
      onCancel={() => setAsking(false)}
    />
  ) : null;
  if (x?.status === "pending") {
    return (
      <div
        className={cn(
          "space-y-1 rounded-md border border-warn/50 bg-warn/10 p-3 text-sm",
          className,
        )}
      >
        <p className="flex items-center gap-1.5 font-semibold text-warn">
          <ShieldAlert className="size-4" /> مستني موافقة المدير العام على التسكين
          {x.rooms.length ? ` (${x.rooms.join("، ")})` : " (الحجز كله)"}
        </p>
        <p className="text-xs">
          <span className="text-muted-foreground">السبب:</span> {x.reason} —{" "}
          <span className="text-muted-foreground">
            {x.by ?? ""} · {dateTimeAr(x.at)}
          </span>
        </p>
        <Button
          size="sm"
          variant="outline"
          className="h-8"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void withdrawCheckinEx(x.id)
              .then(() => {
                toast.success("الطلب اتسحب");
                return qc.invalidateQueries({ queryKey: checkinExKeys.all });
              })
              .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "تعذر السحب"))
              .finally(() => setBusy(false));
          }}
        >
          اسحب الطلب
        </Button>
      </div>
    );
  }
  if (x?.status === "rejected") {
    return (
      <div className={cn("space-y-2", className)}>
        <div className="space-y-1 rounded-md border border-bad/50 bg-bad/10 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-bad">
            <ShieldX className="size-4" /> المدير العام رفض استثناء التسكين — الحجز فاضل في كشف
            الوصول
          </p>
          {x.decision_note && (
            <p className="text-xs">
              <span className="text-muted-foreground">رد المدير:</span> <b>{x.decision_note}</b>
            </p>
          )}
          {askable && !asking && (
            <Button size="sm" variant="outline" className="h-8" onClick={() => setAsking(true)}>
              اطلب تاني بسبب جديد
            </Button>
          )}
        </div>
        {ask}
      </div>
    );
  }
  if (x?.status === "approved" && x.result && x.result !== "اتسكن") {
    return (
      <p className={cn("rounded-md bg-warn/10 p-2 text-xs", className)}>
        المدير وافق على الاستثناء — {x.result}
      </p>
    );
  }
  if (!askable) return null;
  return (
    <div className={className}>
      {ask ?? (
        <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
          <ShieldAlert className="size-4" /> اطلب استثناء من المدير العام
        </Button>
      )}
    </div>
  );
}

/** The GM desk's card. */
export function CheckinExCard({ x }: { x: CheckinEx }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function go(approve: boolean) {
    if (!approve && !note.trim()) {
      toast.error("اكتب سبب الرفض للموظف");
      return;
    }
    setBusy(true);
    try {
      const r = await decideCheckinEx(x.id, approve, note.trim());
      if (!approve) toast.success("اترفض — الحجز فاضل في كشف الوصول والموظف اتبعتله");
      else if (r.result === "اتسكن") toast.success("اتوافق — واتسكن");
      else toast.warning(r.result || "اتوافق", { duration: 9000 });
      await qc.invalidateQueries({ queryKey: ["gm"] });
      void qc.invalidateQueries({ queryKey: ["hb"] });
      void qc.invalidateQueries({ queryKey: ["manifest"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 text-sm shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            {x.ref} · {x.title ?? "—"}
          </p>
          <p className="font-semibold">{x.customer ? <CustomerLink reservation={x.reservation_id} name={x.customer} /> : "—"}</p>
        </div>
        <p className="text-xs text-muted-foreground">
          {x.by ?? "—"} · {dateTimeAr(x.at)}
        </p>
      </div>
      <p>
        <span className="text-muted-foreground">عايز يسكّن: </span>
        {x.rooms.length ? x.rooms.join("، ") : "الحجز كله"}
        {x.short != null && x.short > 0 && (
          <span className="text-bad">
            {" "}
            — ناقص {formatMoney(Number(x.short), x.currency ?? "EGP")} من نصيبنا
          </span>
        )}
      </p>
      <p>
        <span className="text-muted-foreground">سبب الموظف: </span>
        {x.reason}
      </p>
      <p className="text-xs text-muted-foreground">
        لو وافقت الغرف بتتسكن على طول والفلوس بتفضل على العميل زي ما هي؛ لو رفضت الحجز بيفضل في كشف
        الوصول.
      </p>
      {x.can_decide ? (
        <div className="flex flex-wrap items-center gap-2">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="ملاحظة للموظف (لازمة لو هترفض)"
            rows={1}
            className="min-h-9 min-w-48 flex-1"
            aria-label="ملاحظة للموظف"
          />
          <Button size="sm" className="h-9" disabled={busy} onClick={() => void go(true)}>
            وافق وسكّن
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-9"
            disabled={busy}
            onClick={() => void go(false)}
          >
            ارفض
          </Button>
        </div>
      ) : (
        <p className="text-xs text-warn">
          مستني موافقة المدير العام.
        </p>
      )}
    </div>
  );
}
