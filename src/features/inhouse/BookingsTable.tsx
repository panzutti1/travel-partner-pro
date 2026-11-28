// A table of in-house bookings with the row actions (check-in, early check-out). Used by the day
// breakdown, the lists tab and the «لم يسكن» page.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { CheckInGuardPanel, restNote, useCheckInGuard } from "@/features/hotel-bookings/CheckInGuard";
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { LogIn, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ActionDialog } from "@/features/operations/components";
import { dateAr } from "@/features/operations/model";
import { checkIn, hbKeys } from "@/features/hotel-bookings/api";
import { checkOut, inhouseKeys } from "./api";
import { OP_LABEL, OP_TONE, type InHouseBooking } from "./model";

const SUPPLIER: Record<InHouseBooking["supplier_status"], string> = {
  pending: "مستني المورد",
  confirmed: "المورد أكد",
  not_sent: "لسه ما اتبعتش",
};

export function StatusBadge({ b }: { b: InHouseBooking }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", OP_TONE[b.op_status])}>
      {b.op_status === "no_show" && b.auto_no_show ? "لم يسكن (تلقائي)" : OP_LABEL[b.op_status]}
    </span>
  );
}

export function BookingsTable({
  rows,
  today,
  empty = "مفيش حجوزات.",
  extraActions,
  showSupplier = true,
}: {
  rows: InHouseBooking[];
  today: string;
  empty?: string;
  extraActions?: (b: InHouseBooking) => ReactNode;
  showSupplier?: boolean;
}) {
  const { allows } = useAuth();
  const canAct = allows("hotel_bookings.manage");
  const qc = useQueryClient();
  const [dlg, setDlg] = useState<{ kind: "in" | "out"; b: InHouseBooking } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: inhouseKeys.all });
    void qc.invalidateQueries({ queryKey: hbKeys.all });
  };
  if (rows.length === 0)
    return <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <>
      <div className="vx-scroll overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr className="text-start">
              {["الفندق", "الحجز", "العميل", "نوع الغرف", "غرف", "ضيوف", "دخول", "خروج", "الحالة", ...(showSupplier ? ["المورد"] : []), ""].map(
                (h, i) => (
                  <th key={i} className="whitespace-nowrap px-3 py-2 text-start font-medium">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((b) => (
              <tr key={b.reservation_id} className="align-top">
                <td className="px-3 py-2 font-medium">{b.hotel_name}</td>
                <td className="px-3 py-2">
                  <Link to="/booking-stages" search={{ open: b.reservation_id }} className="text-primary hover:underline" dir="ltr">
                    {b.ref}
                  </Link>
                </td>
                <td className="px-3 py-2">{b.customer_name ? <CustomerLink reservation={b.reservation_id} name={b.customer_name} /> : (b.lead_guest ?? "—")}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{b.room_types || "—"}</td>
                <td className="px-3 py-2 tabular-nums">{b.rooms}</td>
                <td className="px-3 py-2 tabular-nums">{b.guests}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {dateAr(b.in_date ?? b.check_in)}
                  {b.in_date && b.in_date !== b.check_in ? <span className="block text-[10px] text-muted-foreground">فعلي</span> : null}
                </td>
                <td className="whitespace-nowrap px-3 py-2">{dateAr(b.out_date ?? b.check_out)}</td>
                <td className="px-3 py-2">
                  <StatusBadge b={b} />
                  {b.no_show_note ? <span className="mt-1 block text-xs text-muted-foreground">{b.no_show_note}</span> : null}
                </td>
                {showSupplier && (
                  <td className="px-3 py-2 text-xs">
                    <span className="block">{b.supplier_name ?? "—"}</span>
                    <span className={b.supplier_status === "pending" ? "text-amber-600" : "text-muted-foreground"}>
                      {SUPPLIER[b.supplier_status]}
                      {b.confirmation_no ? ` · ${b.confirmation_no}` : ""}
                    </span>
                  </td>
                )}
                <td className="px-3 py-2">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {canAct && (b.op_status === "upcoming" || b.op_status === "no_show") && b.check_in <= today && (
                      <Button size="sm" variant="outline" onClick={() => setDlg({ kind: "in", b })}>
                        <LogIn className="size-3.5" />
                        تسكين
                      </Button>
                    )}
                    {canAct && b.op_status === "in_house" && (
                      <Button size="sm" variant="outline" onClick={() => setDlg({ kind: "out", b })}>
                        <LogOut className="size-3.5" />
                        مغادرة
                      </Button>
                    )}
                    {extraActions?.(b)}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dlg?.kind === "in" && (
        <InDialog b={dlg.b} onClose={() => setDlg(null)} onDone={refresh} />
      )}
      {dlg?.kind === "out" && (
        <ActionDialog
          title={`تسجيل مغادرة ${dlg.b.ref}`}
          description="الضيف غادر قبل موعده: الغرف والضيوف يخرجوا من الساكنين من اليوم. (المغادرة في موعدها بتتسجل لوحدها.)"
          submitLabel="سجّل المغادرة"
          reasonLabel="ملاحظة (اختياري)"
          onClose={() => setDlg(null)}
          onSubmit={async (note) => {
            try {
              await checkOut(dlg.b.reservation_id, note);
              toast.success("اتسجلت المغادرة");
            } finally {
              refresh();
            }
          }}
        />
      )}
    </>
  );
}

/** «تسكين» from the in-house list: the same money gate as the booking page. */
function InDialog({
  b,
  onClose,
  onDone,
}: {
  b: { reservation_id: string; ref: string };
  onClose: () => void;
  onDone: () => void;
}) {
  const guard = useCheckInGuard(b.reservation_id);
  return (
    <ActionDialog
      title={`تسكين ${b.ref}`}
      description="الضيوف وصلوا وتم تسكينهم: الغرف والضيوف هتتحسب ساكنين من اليوم."
      submitLabel="أكّد التسكين"
      reasonLabel="ملاحظة (اختياري)"
      submitDisabled={!guard.gate.ok}
      extra={<CheckInGuardPanel g={guard} word="الفندق" />}
      onClose={onClose}
      onSubmit={async (note) => {
        try {
          await checkIn(
            b.reservation_id,
            [note, restNote(guard)].filter(Boolean).join(" — "),
            guard.atMoradAmount > 0 ? guard.atMoradAmount : null,
          );
          toast.success("تم التسكين");
        } finally {
          onDone();
        }
      }}
    />
  );
}
