// «إشعار خصم» beside the booking's documents (owner 2026-11-30: any stage of the booking). What was really withheld
// gives a numbered notice; before any payment the employee can still send a preliminary one marked «مبدئي».
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { applyBookingWht, bookingWhtQuery, getNotice, issueNotice, whtKeys } from "./api";
import { newKey } from "@/features/finance/model";
import { WhtNoticeDialog } from "./WhtNoticeDialog";
import { egp, noticeData, type NoticePaperData } from "./model";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

export function BookingWhtButton({ reservation, label = "إشعار خصم" }: { reservation: string; label?: string }) {
  const qc = useQueryClient();
  const q = useQuery({ ...bookingWhtQuery(reservation) });
  const [open, setOpen] = useState(false);
  const [key] = useState(newKey);
  // «طبّق الخصم 3%» now (owner 2026-11-30): the tax is booked on the booking at once, then the final notice follows
  const now = useMutation({
    mutationFn: () => applyBookingWht(key, reservation),
    onSuccess: async (r) => {
      toast.success(`اتسجل خصم ${egp(Number(r.amount))} ج — المورد ليه ${egp(Number(r.net))} على الحجز ده`);
      await qc.invalidateQueries({ queryKey: whtKeys.all });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const [show, setShow] = useState<NoticePaperData | null>(null);
  const w = q.data;
  const issue = useMutation({
    mutationFn: () => issueNotice(w!.supplier_id!, "booking", reservation, null, null),
    onSuccess: (n) => {
      void qc.invalidateQueries({ queryKey: whtKeys.all });
      setOpen(false);
      setShow(noticeData(n));
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!w || !w.supplier_id || (w.cost ?? 0) <= 0) return null;
  const pending = (w.entries ?? []).filter((e) => !e.notice_id);
  const pendingAmount = pending.reduce((s, e) => s + Number(e.amount), 0);
  const pre = w.preliminary;
  function preliminary() {
    if (!pre || !w) return;
    setOpen(false);
    setShow({
      preliminary: true,
      partyId: w.supplier_id ?? undefined,
      no: "",
      date: today(),
      supplier: w.supplier ?? "",
      supplierTaxId: w.tax_id ?? "",
      amount: Number(pre.amount),
      gross: Number(pre.gross),
      rate: Number(pre.rate),
      about: `عن الحجز رقم ${w.ref ?? ""}`,
      entries: [],
      void: false,
    });
  }
  async function openNotice(id: string) {
    try {
      setOpen(false);
      setShow(noticeData(await getNotice(id)));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر فتح الإشعار");
    }
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <ReceiptText className="size-4" /> {label}
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent dir="rtl" className="max-w-md">
            <DialogHeader>
              <DialogTitle>إشعار خصم — {w.supplier}</DialogTitle>
              <DialogDescription>
                {w.can_cost ? (
                  <>
                    تكلفة الحجز <span dir="ltr">{egp(Number(w.cost ?? 0))}</span> ج · اتخصم عليه قبل كده{" "}
                    <span dir="ltr">{egp(Number(w.withheld_gross ?? 0))}</span>
                  </>
                ) : (
                  "إشعار الخصم تحت حساب الضريبة للمورد على الحجز ده"
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 text-sm">
              {(w.notices ?? []).map((n) => (
                <Button key={n.id} variant="ghost" className="w-full justify-between" onClick={() => void openNotice(n.id)}>
                  <span dir="ltr">{n.no}</span>
                  <span>
                    {n.status === "void" ? "ملغي" : `${egp(Number(n.amount))} ج`}
                  </span>
                </Button>
              ))}
              {w.can_now && pre && Number(pre.amount) > 0 && (
                w.open_request ? (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                    فيه طلب تحويل مفتوح للمورد على الحجز ده — علّم «اخصم {Number(pre.rate)}%» على الطلب نفسه.
                  </p>
                ) : (
                  <Button className="w-full" disabled={now.isPending} onClick={() => now.mutate()}>
                    {now.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <ReceiptText className="size-4" />}
                    طبّق الخصم {Number(pre.rate)}% دلوقتي ({egp(Number(pre.amount))} ج)
                  </Button>
                )
              )}
              {pending.length > 0 && (
                <Button className="w-full" disabled={issue.isPending} onClick={() => issue.mutate()}>
                  {issue.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <ReceiptText className="size-4" />}
                  طلّع إشعار نهائي بالخصم اللي اتسجل ({egp(pendingAmount)} ج)
                </Button>
              )}
              {pre && Number(pre.amount) > 0 && (
                <Button variant="outline" className="w-full" onClick={preliminary}>
                  إشعار مبدئي على اللي لسه ({egp(Number(pre.amount))} ج — {Number(pre.rate)}%)
                </Button>
              )}
              <p className="text-xs text-muted-foreground">
                «طبّق الخصم» بيسجّله على الحجز فورًا: المورد ليه الصافي بس، والخصم بيبقى أمانة لصالحه لحد ما يتورّد
                للضرايب — مش مصروف ولا مديونية على الشركة. وبعدها «طلّع إشعار نهائي». الإشعار المبدئي للمراجعة بس ومالوش رقم.
              </p>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {show && <WhtNoticeDialog d={show} onClose={() => setShow(null)} />}
    </>
  );
}
