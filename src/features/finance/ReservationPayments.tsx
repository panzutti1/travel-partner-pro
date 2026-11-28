import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { HandCoins, Hotel, Wallet } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading } from "@/components/app/ui";
import { Badge, SectionCard } from "@/features/operations/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { reservationPaymentsQuery } from "./api";
import { NewDocumentDialog, type NewDocKind, type PickedParty } from "./components";
import { ALLOCATION_SIDE, DOC_KINDS, PAYMENT_STATUS, PAYMENT_STATUS_TONE, label } from "./model";

type Preset = {
  customer?: PickedParty;
  supplier?: PickedParty;
  reservation: string;
  currency: string;
  amount?: number;
};

/** Payment status of one reservation: what the customer owes / paid and what we owe each supplier. */
export function ReservationPayments({
  reservation,
}: {
  reservation: {
    id: string;
    status: string;
    customer: { id: string; code: string; name: string } | null;
  };
}) {
  const { allows } = useAuth();
  const canSee = allows("finance.view") || allows("payment_status.view");
  const q = useQuery({ ...reservationPaymentsQuery(reservation.id), enabled: canSee });
  const [open, setOpen] = useState<{ kind: NewDocKind; preset: Preset } | null>(null);
  if (!canSee) return null;

  const customer: PickedParty | undefined = reservation.customer ?? undefined;
  const live = reservation.status !== "draft";
  return (
    <SectionCard title="السداد والمستحقات">
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !q.data ? (
        <Loading label="جارٍ التحميل" />
      ) : (
        <div className="space-y-4">
          {!live && (
            <p className="rounded-md bg-muted/60 p-2 text-sm text-muted-foreground">
              الحجز مسودة: لا يُستحق عليه شيء حتى يُرسل للتأكيد. أي دفعة الآن تُسجل رصيدًا مقدمًا
              للعميل وتُخصص بعد الإرسال.
            </p>
          )}

          {q.data.customer && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">العميل</h3>
              {q.data.customer.length === 0 && (
                <p className="text-sm text-muted-foreground">لا توجد بنود بعد.</p>
              )}
              {q.data.customer.map((c) => (
                <div
                  key={c.currency}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <span>
                      المستحق{" "}
                      <span className="tabular font-medium">{formatMoney(c.due, c.currency)}</span>
                    </span>
                    <span>
                      المسدد{" "}
                      <span className="tabular font-medium">{formatMoney(c.paid, c.currency)}</span>
                    </span>
                    <span>
                      المتبقي{" "}
                      <span
                        className={cn(
                          "tabular font-semibold",
                          c.outstanding > 0 ? "text-bad" : "text-good",
                        )}
                      >
                        {formatMoney(c.outstanding, c.currency)}
                      </span>
                    </span>
                    <Badge
                      status={PAYMENT_STATUS_TONE[c.status] ?? "draft"}
                      label={label(PAYMENT_STATUS, c.status)}
                    />
                  </div>
                  {live && c.outstanding > 0 && allows("receipts.create") && customer && (
                    <Button
                      size="sm"
                      onClick={() =>
                        setOpen({
                          kind: "receipt",
                          preset: {
                            customer,
                            reservation: reservation.id,
                            currency: c.currency,
                            amount: c.outstanding,
                          },
                        })
                      }
                    >
                      <HandCoins className="size-4" />
                      تحصيل
                    </Button>
                  )}
                </div>
              ))}
              {q.data.customer.some((c) => c.status === "overpaid") && (
                <p className="text-xs text-[oklch(0.45_0.11_65)]">
                  المدفوع أكبر من المستحق (غالبًا بعد إلغاء أو تخفيض). ألغِ جزءًا من التخصيص من
                  السند ليصبح رصيدًا مقدمًا أو يُرد للعميل.
                </p>
              )}
            </div>
          )}

          {q.data.suppliers && q.data.suppliers.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">الموردون</h3>
              {q.data.suppliers.map((s) => {
                const sup: PickedParty = { id: s.supplier_id, code: "", name: s.supplier };
                const outstanding = s.outstanding ?? 0;
                return (
                  <div
                    key={`${s.supplier_id}-${s.currency}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                      <span className="font-medium">
                        <SupplierLink id={s.supplier_id} name={s.supplier} />
                      </span>
                      {s.cost_pending ? (
                        <span className="text-[oklch(0.45_0.11_65)]">
                          التكلفة غير مسجلة بالكامل
                        </span>
                      ) : (
                        <>
                          <span>
                            التكلفة{" "}
                            <span className="tabular">{formatMoney(s.due, s.currency)}</span>
                          </span>
                          <span>
                            المدفوع{" "}
                            <span className="tabular">{formatMoney(s.paid, s.currency)}</span>
                          </span>
                          <span>
                            المتبقي{" "}
                            <span
                              className={cn("tabular font-semibold", outstanding > 0 && "text-bad")}
                            >
                              {formatMoney(outstanding, s.currency)}
                            </span>
                          </span>
                        </>
                      )}
                    </div>
                    {live && !s.cost_pending && outstanding > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {allows("supplier_payments.create") && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setOpen({
                                kind: "supplier_payment",
                                preset: {
                                  supplier: sup,
                                  reservation: reservation.id,
                                  currency: s.currency,
                                  amount: outstanding,
                                },
                              })
                            }
                          >
                            <Wallet className="size-4" />
                            صرف للمورد
                          </Button>
                        )}
                        {!allows("supplier_payments.create") &&
                          allows("payment_requests.create") && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setOpen({
                                  kind: "payment_request",
                                  preset: {
                                    supplier: sup,
                                    reservation: reservation.id,
                                    currency: s.currency,
                                    amount: outstanding,
                                  },
                                })
                              }
                            >
                              <Wallet className="size-4" />
                              طلب صرف
                            </Button>
                          )}
                        {allows("receipts.create") && customer && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setOpen({
                                kind: "direct_payment",
                                preset: {
                                  customer,
                                  supplier: sup,
                                  reservation: reservation.id,
                                  currency: s.currency,
                                },
                              })
                            }
                          >
                            <Hotel className="size-4" />
                            العميل دفع للفندق مباشرة
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {q.data.allocations && q.data.allocations.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">الدفعات المسجلة على الحجز</h3>
              <ul className="space-y-1 text-sm">
                {q.data.allocations.map((a) => (
                  <li
                    key={a.id}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2",
                      a.status === "released" && "opacity-60",
                    )}
                  >
                    <span>
                      <Link
                        to="/vouchers"
                        search={{ doc: a.document_id }}
                        dir="ltr"
                        className="font-medium text-primary hover:underline"
                      >
                        {a.ref}
                      </Link>{" "}
                      — {label(DOC_KINDS, a.kind)} — {dateAr(a.doc_date)}
                      {a.transfer_ref && (
                        <span dir="ltr" className="text-muted-foreground">
                          {" "}
                          ({a.transfer_ref})
                        </span>
                      )}
                      <span className="block text-xs text-muted-foreground">
                        {label(ALLOCATION_SIDE, a.side)}
                        {a.supplier && a.side !== "customer" ? ` — ${a.supplier}` : ""}
                        {a.status === "released" ? ` — أُلغي: ${a.release_reason}` : ""}
                      </span>
                    </span>
                    <span className="tabular font-medium">{formatMoney(a.amount, a.currency)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {open && (
        <NewDocumentDialog kind={open.kind} preset={open.preset} onClose={() => setOpen(null)} />
      )}
    </SectionCard>
  );
}
