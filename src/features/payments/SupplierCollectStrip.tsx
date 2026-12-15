// «الدفع عند المورد» on every service of a booking (owner 2026-11-22: «في أي خدمة خارجي أو داخلي … ممكن
// يكون فيه دفع عند المورد، المبلغ كامل أو جزء»): a strip on the service card that says what the customer
// pays / paid the hotel or supplier directly, and lets the team plan it (recorded with «تم التسكين / التنفيذ»)
// or record it now («العميل دفع للمورد خلاص»). The server posts it to the supplier's account: up to his cost it
// pays the booking; above it, the difference is ours with him (off his other bookings, else «رصيدنا عنده»).
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormError } from "@/features/master-data/components";
import { formatMoney } from "@/features/operations/model";
import { readPlan, recordSupplierCollected, setSupplierCollect } from "./api";
import { readCollected } from "./SupplierCollect";
import { useAuth } from "@/lib/auth";

export type CollectState =
  | { kind: "hidden" }
  | { kind: "recorded"; amount: number; ref: string; date: string }
  | { kind: "planned"; amount: number; canRecord: boolean }
  | { kind: "none"; canRecord: boolean };

const SENT = ["hotel_confirmation", "confirmed", "checked_in"];

/** What the strip shows for a booking (pure, tested). */
export function collectState(b: {
  stage: string;
  outstanding: number;
  payment_plan?: unknown;
}): CollectState {
  const plan = readPlan(b.payment_plan);
  if (plan?.hotel_recorded)
    return {
      kind: "recorded",
      amount: Number(plan.hotel_recorded.amount),
      ref: plan.hotel_recorded.ref,
      date: plan.hotel_recorded.date,
    };
  if (b.stage === "cancelled" || b.outstanding <= 0) return { kind: "hidden" };
  const canRecord = SENT.includes(b.stage);
  if (plan && plan.hotel_amount > 0)
    return { kind: "planned", amount: plan.hotel_amount, canRecord };
  // after check-in nothing is planned any more: only «دفع خلاص»
  if (b.stage === "checked_in") return { kind: "none", canRecord: true };
  return { kind: "none", canRecord };
}

/**
 * What is left for US to collect: the part planned at the supplier is collected by him (owner test 2026-11-22: the
 * booking page showed 14,000 «المتبقي» and an open «سجّل دفعة» while the supplier was to collect it → double collection).
 */
export function ourShare(b: { stage: string; outstanding: number; payment_plan?: unknown }): {
  atSupplier: number;
  ours: number;
} {
  const st = collectState(b);
  const out = Math.max(b.outstanding, 0);
  const atSupplier = st.kind === "planned" ? Math.min(st.amount, out) : 0;
  return { atSupplier, ours: Math.round((out - atSupplier) * 100) / 100 };
}

export function SupplierCollectStrip({
  b,
  word,
  canEdit,
  onDone,
}: {
  b: {
    reservation_id: string;
    stage: string;
    outstanding: number;
    currency: string;
    payment_plan?: unknown;
  };
  /** «الفندق» or «المورد» */
  word: string;
  canEdit: boolean;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const s = collectState(b);
  // recording what the hotel / supplier ACTUALLY collected (owner 2026-11-24): its own permission
  const cashOk = useAuth().allows("checkin.supplier_cash_confirm");
  if (s.kind === "hidden") return null;
  if (s.kind === "recorded") {
    // after an increase (more nights, a room…) he may pay the rest there too: parts add up (owner 2026-11-28)
    const more = canEdit && cashOk && b.outstanding > 0.005 && SENT.includes(b.stage);
    return (
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-good/10 px-3 py-2 text-xs">
        <CheckCircle2 className="size-3.5 text-good" />
        العميل دفع عند {word} <b className="tabular-nums">{formatMoney(s.amount, b.currency)}</b> —
        اتسجل في حساب {word}
        {s.ref ? (
          <span dir="ltr" className="text-muted-foreground">
            ({s.ref})
          </span>
        ) : null}
        {more && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ms-auto h-7 px-2 text-xs"
            onClick={() => setOpen(true)}
          >
            دفع تاني عند {word}
          </Button>
        )}
        {open && (
          <CollectDialog
            b={b}
            word={word}
            planned={0}
            canRecord
            canPlan={false}
            onClose={() => setOpen(false)}
            onDone={() => {
              setOpen(false);
              onDone();
            }}
          />
        )}
      </div>
    );
  }
  if (!canEdit && s.kind === "none") return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs">
      <Building2 className="size-3.5 text-muted-foreground" />
      {s.kind === "planned" ? (
        <span>
          متفق إن العميل يدفع عند {word}{" "}
          <b className="tabular-nums">{formatMoney(s.amount, b.currency)}</b>
          {b.stage === "checked_in" ? "" : " — بيتسجل مع «تم التسكين / التنفيذ»"}
        </span>
      ) : (
        <span className="text-muted-foreground">العميل ممكن يدفع كله أو جزء عند {word}</span>
      )}
      {canEdit && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ms-auto h-7 px-2 text-xs"
          onClick={() => setOpen(true)}
        >
          {s.kind === "planned" ? "عدّل / سجّل إنه دفع" : `الدفع عند ${word}`}
        </Button>
      )}
      {open && (
        <CollectDialog
          b={b}
          word={word}
          planned={s.kind === "planned" ? s.amount : 0}
          canRecord={s.canRecord && cashOk}
          canPlan={b.stage !== "checked_in"}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            onDone();
          }}
        />
      )}
    </div>
  );
}

function CollectDialog({
  b,
  word,
  planned,
  canRecord,
  canPlan,
  onClose,
  onDone,
}: {
  b: { reservation_id: string; outstanding: number; currency: string };
  word: string;
  planned: number;
  canRecord: boolean;
  canPlan: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [value, setValue] = useState(planned > 0 ? String(planned) : "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async (mode: "plan" | "record") => {
      // planned or done, more than what is left is fine (owner 2026-12-07 / 2026-12-15): the extra is his balance
      const n = readCollected(value, b.outstanding, b.currency, true);
      if (mode === "record") {
        if (!n) throw new Error("اكتب المبلغ اللي العميل دفعه");
        await recordSupplierCollected(b.reservation_id, n);
      } else {
        await setSupplierCollect(b.reservation_id, n ?? 0);
      }
      return mode;
    },
    onSuccess: (mode) => {
      toast.success(
        mode === "record"
          ? `اتسجل اللي اتدفع عند ${word} في حسابه`
          : `اتحفظ — بيتسجل مع «تم التسكين / التنفيذ»`,
      );
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const n = Number(value || 0);
  const ok = Number.isFinite(n) && n > 0 && n <= b.outstanding + 0.005;
  // what actually happened may be more (owner 2026-12-07): the extra is the customer's balance
  const extra = Number.isFinite(n) ? Math.round((n - Math.max(b.outstanding, 0)) * 100) / 100 : 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>الدفع عند {word}</DialogTitle>
          <DialogDescription>
            المبلغ اللي العميل دفعه (أو هيدفعه) لـ{word} مباشرة، كله أو جزء منه. الباقي على العميل
            دلوقتي {formatMoney(b.outstanding, b.currency)}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-sm font-medium">المبلغ</span>
            <Input
              aria-label={`المبلغ اللي هيتدفع عند ${word}`}
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              className="h-9 tabular-nums"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="text-xs text-primary hover:underline"
            onClick={() => setValue(String(b.outstanding))}
          >
            المبلغ كامل ({formatMoney(b.outstanding, b.currency)})
          </button>
          <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">
            بيتسجل في حساب {word} كأنه اتدفع له من عندنا. لو اللي دفعه العميل أكتر من تكلفة الخدمة،
            الفرق بيفضل لينا عنده: بيتخصم من اللي علينا له في حجوزات تانية، والباقي يفضل رصيدنا
            عنده. المكسب ما بيتغيرش (سعر البيع − التكلفة).
            {ok ? ` هيفضل على العميل لينا ${formatMoney(b.outstanding - n, b.currency)}.` : ""}
          </p>
          {extra > 0.005 && (
            <p className="rounded-md bg-warn/15 p-2 text-xs">
              فيه <b className="tabular-nums">{formatMoney(extra, b.currency)}</b> زيادة على الباقي
              — لو العميل دفعها خلاص هتتحط رصيد للعميل عندنا، و{word} يبقى عليه المبلغ ده لينا. ولو
              لسه هيدفع، الزيادة بتتسجل متوقعة وبتبقى رصيد له لما يدفعها.
            </p>
          )}
          <FormError message={error} />
          <div className="flex flex-wrap justify-end gap-2">
            {canPlan && (
              <Button
                type="button"
                variant="outline"
                disabled={save.isPending}
                onClick={() => {
                  setError("");
                  save.mutate("plan");
                }}
              >
                لسه هيدفع (مع التسكين / التنفيذ)
              </Button>
            )}
            {canRecord && (
              <Button
                type="button"
                disabled={save.isPending || !(Number.isFinite(n) && n > 0)}
                onClick={() => {
                  setError("");
                  save.mutate("record");
                }}
              >
                <CheckCircle2 className="size-4" /> العميل دفع خلاص
              </Button>
            )}
          </div>
          {!canRecord && (
            <p className="text-xs text-muted-foreground">
              «دفع خلاص» بيتفتح بعد ما الحجز يتبعت لـ{word}، ولمين عنده صلاحية «تأكيد تحصيل الكاش
              عند المورد».
            </p>
          )}
          {canRecord && (
            <p className="text-xs text-muted-foreground">
              لو {word} حصّل أقل من المتفق، الفرق بيفضل بين العميل و{word} — مش بيرجع علينا.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
