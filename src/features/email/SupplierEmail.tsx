// «ابعت للمورد يأكّد» beside «تم التأكيد من المورد» (owner 2026-11-25): an email with the whole booking spelled
// out (dates, rooms, names…) asking for the confirmation number — and, once it went, a warning whenever the
// booking changes after it: «انت غيرت حاجة في الحجز — ابعت للمورد تاني / اتأكد منه تاني».
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Mail, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { hbKeys } from "@/features/hotel-bookings/api";
import { linkQuery, linkUrl } from "@/features/booking-docs/api";
import { EmailComposer } from "./EmailComposer";
import { bookingContext, supplierDetails } from "./context";
import { emailKeys, supplierStateQuery } from "./api";

const EVENT_AR: Record<string, string> = {
  hotel_amended: "اتعدّل الفندق (تواريخ / غرف / وجبات)",
  rooms_changed: "الغرف اتغيّرت",
  rooming_list_imported: "شيت التسكين اتحدّث",
  guest_names_saved: "الأسماء اتغيّرت",
  guest_removed: "اتشال مسافر",
  room_moved: "غرفة اتنقلت",
  room_extended: "غرفة اتمدّت",
  units_removed: "غرف / أفراد اتشالوا",
  hotel_switched: "الفندق اتغيّر",
};

const when = (v: string) =>
  new Date(v).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The supplier's email for this booking: request (first time) or amendment (after a confirmation or an email). */
export function SupplierEmailButton({
  d,
  size = "sm",
  onlyIfChanged = false,
}: {
  d: BookingDetail;
  size?: "sm" | "default";
  /** a confirmed booking: the button shows only once something changed after the last email */
  onlyIfChanged?: boolean;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const state = useQuery(supplierStateQuery(d.reservation_id)).data;
  // the supplier's upload link is made only when the email is written (it creates a token)
  const token = useQuery({ ...linkQuery(d.reservation_id), enabled: open });
  const link = token.data ? linkUrl(token.data) : undefined;
  const amend = !!state?.sent_at || !!d.hotel_confirmed_at;
  const changed = (state?.changes.length ?? 0) > 0;
  if (d.stage === "cancelled" || d.stage === "checked_in") return null;
  if (onlyIfChanged && !changed) return null;
  return (
    <>
      <Button
        type="button"
        size={size}
        variant={changed ? "default" : "outline"}
        onClick={() => setOpen(true)}
        title="يبعت للمورد إيميل بتفاصيل الحجز كلها عشان يأكّد"
      >
        <Mail className="size-4" />
        {changed ? "ابعت التعديل للمورد" : state?.sent_at ? "ابعت للمورد تاني" : "إيميل للمورد يأكّد"}
      </Button>
      {open && !token.isLoading && (
        <EmailComposer
          req={{
            kind: amend ? "supplier_amendment" : "supplier_request",
            reservationId: d.reservation_id,
            docRef: d.ref,
            context: (lang) => ({
              ...bookingContext(d)(lang),
              dueDate: undefined,
              details: supplierDetails(d, lang),
              link,
            }),
          }}
          onClose={() => setOpen(false)}
          onSent={() => {
            void qc.invalidateQueries({ queryKey: emailKeys.supplier(d.reservation_id) });
            void qc.invalidateQueries({ queryKey: hbKeys.all });
          }}
        />
      )}
    </>
  );
}

/** Shown on the service card: when the supplier got the booking, and what changed after it. */
export function SupplierEmailState({ d }: { d: BookingDetail }) {
  const state = useQuery(supplierStateQuery(d.reservation_id)).data;
  if (!state?.sent_at || d.stage === "cancelled") return null;
  const changes = state.changes;
  if (!changes.length)
    return (
      <p className="flex items-center gap-1.5 px-4 pt-2 text-xs text-good">
        <MailCheck className="size-3.5" />
        اتبعت للمورد إيميل {when(state.sent_at)}
        {state.to?.length ? (
          <span dir="ltr" className="text-muted-foreground">
            ({state.to.join(", ")})
          </span>
        ) : null}
      </p>
    );
  const kinds = [...new Set(changes.map((c) => EVENT_AR[c.event] ?? c.event))];
  return (
    <div className="mx-4 mt-3 flex items-start gap-2 rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-3 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" />
      <div>
        <p className="font-semibold text-amber-900 dark:text-amber-200">
          انت غيرت حاجة في الحجز بعد ما بعت للمورد ({when(state.sent_at)})
        </p>
        <p className="text-xs">{kinds.join(" · ")}</p>
        <p className="mt-1 text-xs">ابعت للمورد إيميل بالتعديل واتأكد منه تاني قبل ما تعتمد التأكيد القديم.</p>
      </div>
    </div>
  );
}
