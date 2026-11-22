// «تسكين الغرف» (owner 2026-11-22): every room of the booking gets its own «سكن» / «لم يسكن» (+ why). The rooms
// that did not check in are settled in ONE request to the general manager — what the customer paid, what the
// rooms that checked in cost, the hotel's fee and the customer's fee, and what goes back (to which account, with
// the employee's pledge). Nothing moves money here: the manager decides.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, LoaderCircle, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { detailQuery, hbKeys } from "@/features/hotel-bookings/api";
import {
  RefundPanel,
  emptyRefund,
  refundPayload,
  refundProblem,
  type RefundInput,
} from "@/features/new-booking/RefundPanel";
import {
  manifestKeys,
  markRooms,
  requestRoomNoShow,
  roomArrivalsQuery,
  roomSettlementQuery,
  type RoomArrival,
} from "./api";
import type { ManifestRow } from "./model";

type Draft = { status: "in" | "no_show" | null; note: string };
const keyOf = (r: Pick<RoomArrival, "room_type_id" | "unit_idx">) =>
  `${r.room_type_id}:${r.unit_idx}`;

export function RoomArrivalsDialog({ row, onClose }: { row: ManifestRow; onClose: () => void }) {
  const qc = useQueryClient();
  const rooms = useQuery(roomArrivalsQuery(row.reservation_id));
  const settle = useQuery(roomSettlementQuery(row.reservation_id));
  const detail = useQuery(detailQuery(row.reservation_id));
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hotelFee, setHotelFee] = useState("");
  const [customerFee, setCustomerFee] = useState("");
  const [reason, setReason] = useState("");
  const [refund, setRefund] = useState<RefundInput>(emptyRefund);

  const list = rooms.data ?? [];
  const cur = (r: RoomArrival): Draft => draft[keyOf(r)] ?? { status: r.status, note: r.note };
  const set = (r: RoomArrival, p: Partial<Draft>) =>
    setDraft((d) => ({ ...d, [keyOf(r)]: { ...cur(r), ...p } }));
  const changed = list.filter((r) => {
    const c = cur(r);
    return c.status !== r.status || (c.status === "no_show" && c.note !== r.note);
  });
  const missingNote = changed.find((r) => cur(r).status === "no_show" && cur(r).note.trim() === "");
  const s = settle.data;
  const open = s?.open ?? null;
  const allMarked = list.length > 0 && list.every((r) => cur(r).status !== null);
  const anyNo = list.some((r) => cur(r).status === "no_show");
  const saved = changed.length === 0;

  const cf = Number(customerFee) || 0;
  const hf = Number(hotelFee) || 0;
  const back = s ? Math.max(0, s.paid - s.kept_sell - cf) : 0;

  async function save() {
    if (missingNote) {
      setError("اكتب سبب «لم يسكن» لكل غرفة");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await markRooms(
        row.reservation_id,
        changed.map((r) => {
          const c = cur(r);
          return {
            room_type_id: r.room_type_id,
            unit_idx: r.unit_idx,
            status: c.status ?? "clear",
            note: c.note,
          };
        }),
      );
      setDraft({});
      await Promise.all([rooms.refetch(), settle.refetch()]);
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      toast.success("اتحفظ تسكين الغرف");
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const p =
      (reason.trim().length < 3 ? "اكتب سبب التسوية" : null) ??
      (back > 0.005 ? refundProblem(refund) : null);
    if (p) {
      setError(p);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await requestRoomNoShow(row.reservation_id, {
        hotelFee: hf,
        customerFee: cf,
        refund: back > 0.005 ? refundPayload(refund) : null,
        reason: reason.trim(),
      });
      toast.success("اتبعتت التسوية للمدير العام");
      await Promise.all([settle.refetch(), qc.invalidateQueries({ queryKey: manifestKeys.all })]);
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر إرسال التسوية");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto" dir="rtl">
        <DialogTitle>تسكين الغرف — {row.ref}</DialogTitle>
        <DialogDescription>
          علّم كل غرفة «سكن» أو «لم يسكن» (واكتب السبب). الغرف اللي لم تسكن بتتسوّى في طلب واحد
          للمدير العام.
        </DialogDescription>
        {rooms.isLoading || settle.isLoading ? (
          <Loading />
        ) : rooms.error ? (
          <ErrorBox error={rooms.error} />
        ) : (
          <div className="space-y-4">
            <ul className="divide-y rounded-xl border">
              {list.map((r) => {
                const c = cur(r);
                return (
                  <li key={keyOf(r)} className="space-y-2 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>
                        <b>
                          {r.name} #{r.unit_idx + 1}
                        </b>
                        {r.guest && <span className="text-muted-foreground"> — {r.guest}</span>}
                        <span className="ms-2 text-xs text-muted-foreground tabular-nums">
                          {formatMoney(r.sell, row.currency)}
                        </span>
                      </span>
                      <span className="flex gap-1">
                        <Button
                          type="button"
                          size="sm"
                          disabled={!!open}
                          variant={c.status === "in" ? "default" : "outline"}
                          className="h-7"
                          onClick={() => set(r, { status: c.status === "in" ? null : "in" })}
                        >
                          <CheckCircle2 className="size-3.5" /> سكن
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!!open}
                          variant={c.status === "no_show" ? "destructive" : "outline"}
                          className="h-7"
                          onClick={() =>
                            set(r, { status: c.status === "no_show" ? null : "no_show" })
                          }
                        >
                          <UserX className="size-3.5" /> لم يسكن
                        </Button>
                      </span>
                    </div>
                    {c.status === "no_show" && (
                      <Input
                        value={c.note}
                        disabled={!!open}
                        onChange={(e) => set(r, { note: e.target.value })}
                        placeholder="سبب «لم يسكن» (مثلًا: العميل أجّل لبكرة)"
                      />
                    )}
                  </li>
                );
              })}
            </ul>

            {!open && (
              <div className="flex justify-end">
                <Button onClick={() => void save()} disabled={busy || saved}>
                  {busy && <LoaderCircle className="size-4 animate-spin" />} احفظ التسكين
                </Button>
              </div>
            )}

            {open ? (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                التسوية عند المدير العام — غرامة الفندق {formatMoney(open.hotel_fee, row.currency)}،
                غرامة العميل {formatMoney(open.customer_fee, row.currency)}، والراجع للعميل{" "}
                {formatMoney(open.refund_amount, row.currency)}.
              </p>
            ) : (
              saved &&
              allMarked &&
              anyNo &&
              s &&
              s.rooms.length > 0 && (
                <div className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-3 text-sm">
                  <h4 className="font-display font-semibold">تسوية الغرف اللي لم تسكن</h4>
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-1 tabular-nums">
                    <dt>العميل دفع</dt>
                    <dd>{formatMoney(s.paid, s.currency)}</dd>
                    <dt>الغرف اللي سكنت ({list.length - s.rooms.length})</dt>
                    <dd>{formatMoney(s.kept_sell, s.currency)}</dd>
                    <dt>الغرف اللي لم تسكن ({s.rooms.length})</dt>
                    <dd>{formatMoney(s.ns_sell, s.currency)}</dd>
                    {s.ns_cost > 0 && (
                      <>
                        <dt>تكلفتها علينا</dt>
                        <dd>{formatMoney(s.ns_cost, s.currency)}</dd>
                      </>
                    )}
                  </dl>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label>
                      غرامة الفندق علينا
                      <Input
                        type="number"
                        min={0}
                        value={hotelFee}
                        onChange={(e) => setHotelFee(e.target.value)}
                      />
                    </label>
                    <label>
                      غرامة العميل
                      <Input
                        type="number"
                        min={0}
                        max={s.ns_sell}
                        value={customerFee}
                        onChange={(e) => setCustomerFee(e.target.value)}
                      />
                    </label>
                  </div>
                  <p className="font-medium">
                    اللي يرجع للعميل:{" "}
                    <b className="tabular-nums">{formatMoney(back, s.currency)}</b>
                  </p>
                  {back > 0.005 && detail.data && (
                    <RefundPanel
                      customerId={detail.data.customer.id}
                      amount={back}
                      currency={s.currency}
                      value={refund}
                      onChange={setRefund}
                    />
                  )}
                  <label className="block">
                    سبب التسوية
                    <Input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="مثلًا: غرفتين اتأجلوا لبكرة"
                    />
                  </label>
                  <div className="flex justify-end">
                    <Button onClick={() => void send()} disabled={busy}>
                      {busy && <LoaderCircle className="size-4 animate-spin" />} ابعت للمدير العام
                    </Button>
                  </div>
                </div>
              )
            )}
            {error && <p className="text-sm text-bad">{error}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
