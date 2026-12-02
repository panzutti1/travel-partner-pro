// One custody in full: the figures, every line with its review, the history. The holder adds / withdraws lines; finance
// or the GM review them; the GM decides on what is left (owner 2026-12-02).
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, FileText, Minus, Plus, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { dateAr, formatMoney } from "@/features/operations/model";
import { ActionDialog } from "@/features/operations/components";
import {
  custodyKeys,
  custodyReceiptUrl,
  reviewCustodyItem,
  withdrawCustodyItem,
  type Custody,
  type CustodyItem,
} from "./api";
import { CustodyDecideDialog, CustodyItemDialog } from "./dialogs";
import { ACTION_LABEL, CATEGORY_LABEL, ITEM_STATUS, STATUS_LABEL, daysLeft, room } from "./model";

const money = (n: number) => formatMoney(n, "EGP");

export function StatusChip({ c }: { c: Pick<Custody, "status" | "overdue"> }) {
  const tone = c.overdue
    ? "bg-bad/12 text-bad"
    : c.status === "open"
      ? "bg-primary/12 text-primary"
      : c.status === "settled"
        ? "bg-good/12 text-good"
        : c.status === "rejected" || c.status === "cancelled"
          ? "bg-muted text-muted-foreground"
          : "bg-amber-500/14 text-amber-800 dark:text-amber-200";
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", tone)}>
      {c.overdue ? "متأخرة" : STATUS_LABEL[c.status]}
    </span>
  );
}

function Fig({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card p-2.5">
      <p className="text-xs text-muted-foreground">{k}</p>
      <p dir="ltr" className={cn("text-end font-bold tabular-nums", tone)}>
        {v}
      </p>
    </div>
  );
}

export function CustodyView({
  c,
  mine,
  reviewer,
  gm,
}: {
  c: Custody;
  /** the holder: may add / withdraw lines */
  mine: boolean;
  /** finance or the GM: accept / refuse lines */
  reviewer: boolean;
  /** the GM: extend / to salary / write off */
  gm: boolean;
}) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState<"expense" | "return" | null>(null);
  const [deciding, setDeciding] = useState<"extend" | "to_salary" | "write_off" | null>(null);
  const [refusing, setRefusing] = useState<CustodyItem | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: custodyKeys.all });
  const accept = useMutation({
    mutationFn: (i: CustodyItem) => reviewCustodyItem(i.id, true, ""),
    onSuccess: () => {
      toast.success("اتقبل");
      void refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر"),
  });
  const withdraw = useMutation({
    mutationFn: (i: CustodyItem) => withdrawCustodyItem(i.id),
    onSuccess: () => void refresh(),
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر"),
  });
  const open = c.status === "open";
  const d = daysLeft(c);
  const openReceipt = async (p: string) => {
    try {
      window.open(await custodyReceiptUrl(p), "_blank", "noopener");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر فتح الفاتورة");
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-lg font-bold">
            <span dir="ltr">{c.ref}</span> · {c.user_name}
          </p>
          <p className="text-sm text-muted-foreground">{c.purpose}</p>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarClock className="size-3.5" /> التسوية قبل {dateAr(c.due_on)}
            {open && (
              <span className={d < 0 ? "font-semibold text-bad" : ""}>
                {d < 0 ? ` — متأخرة ${-d} يوم` : d === 0 ? " — النهارده" : ` — فاضل ${d} يوم`}
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            طلب التحويل <span dir="ltr">{c.request_ref ?? "—"}</span>
            {c.document_ref ? (
              <>
                {" "}
                · سند الصرف <span dir="ltr">{c.document_ref}</span> ({c.given_on ? dateAr(c.given_on) : ""})
              </>
            ) : null}
          </p>
        </div>
        <StatusChip c={c} />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Fig k="العهدة" v={money(c.amount)} />
        <Fig k="اتصرف (مقبول)" v={money(c.spent)} />
        <Fig k="اترجع" v={money(c.returned)} />
        <Fig k="مستني المراجعة" v={money(c.pending)} tone={c.pending > 0 ? "text-amber-600" : ""} />
        <Fig k="الباقي مع الموظف" v={money(c.left)} tone={c.overdue ? "text-bad" : "text-primary"} />
      </div>
      {c.close_note ? <p className="rounded-md bg-muted p-2 text-sm">قرار المدير العام: {c.close_note}</p> : null}
      {open && (mine || gm) && (
        <div className="flex flex-wrap gap-2">
          {mine && (
            <>
              <Button size="sm" disabled={room(c) <= 0} onClick={() => setAdding("expense")}>
                <Minus className="size-4" /> صرفت
              </Button>
              <Button size="sm" variant="outline" disabled={room(c) <= 0} onClick={() => setAdding("return")}>
                <Undo2 className="size-4" /> رجّعت فلوس
              </Button>
            </>
          )}
          {gm && (
            <>
              <Button size="sm" variant="outline" onClick={() => setDeciding("extend")}>
                <Plus className="size-4" /> مدّ الميعاد
              </Button>
              <Button size="sm" variant="outline" disabled={c.left <= 0 || c.pending_count > 0} onClick={() => setDeciding("to_salary")}>
                اخصمها من المرتب
              </Button>
              <Button size="sm" variant="outline" disabled={c.left <= 0 || c.pending_count > 0} onClick={() => setDeciding("write_off")}>
                شيلها على الشركة
              </Button>
            </>
          )}
        </div>
      )}
      <div className="overflow-x-auto rounded-xl border">
        <table className="vx-stack w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="p-2 text-start">التاريخ</th>
              <th className="p-2 text-start">البند</th>
              <th className="p-2 text-start">المبلغ</th>
              <th className="p-2 text-start">الفاتورة</th>
              <th className="p-2 text-start">الحالة</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {(c.items ?? []).length === 0 ? (
              <tr>
                <td colSpan={6} className="p-4 text-center text-muted-foreground">
                  لسه مفيش بنود.
                </td>
              </tr>
            ) : (
              (c.items ?? []).map((i) => (
                <tr key={i.id} className={cn("border-t", i.status === "withdrawn" && "opacity-50")}>
                  <td data-label="التاريخ" className="p-2 whitespace-nowrap">
                    {dateAr(i.item_date)}
                  </td>
                  <td data-label="البند" className="p-2">
                    {i.kind === "expense" ? (
                      <>
                        <p>{i.description}</p>
                        <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[i.category] ?? ""}</p>
                      </>
                    ) : (
                      <>
                        <p>رد فلوس — {i.cash_account}</p>
                        {i.description && <p className="text-xs text-muted-foreground">{i.description}</p>}
                      </>
                    )}
                  </td>
                  <td data-label="المبلغ" className="p-2 font-semibold tabular-nums" dir="ltr">
                    {money(i.amount)}
                  </td>
                  <td data-label="الفاتورة" className="p-2 text-xs">
                    {i.receipt_path ? (
                      <Button size="sm" variant="ghost" onClick={() => void openReceipt(i.receipt_path)}>
                        <FileText className="size-4" /> افتح
                      </Button>
                    ) : i.kind === "expense" ? (
                      <span className="text-muted-foreground">{i.no_receipt_reason || "من غير فاتورة"}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td data-label="الحالة" className="p-2 text-xs">
                    <span
                      className={cn(
                        i.status === "approved" && "text-good",
                        i.status === "rejected" && "text-bad",
                        i.status === "pending" && "text-amber-600",
                      )}
                    >
                      {ITEM_STATUS[i.status]}
                    </span>
                    {i.review_note && <p className="text-muted-foreground">{i.review_note}</p>}
                    {i.reviewed_by && <p className="text-muted-foreground">{i.reviewed_by}</p>}
                  </td>
                  <td className="p-2">
                    {i.status === "pending" && open && (
                      <span className="flex gap-1">
                        {reviewer && (
                          <>
                            <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate(i)}>
                              اقبل
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => setRefusing(i)}>
                              ارفض
                            </Button>
                          </>
                        )}
                        {mine && !reviewer && (
                          <Button size="sm" variant="ghost" onClick={() => withdraw.mutate(i)}>
                            اسحبه
                          </Button>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {(c.events ?? []).length > 0 && (
        <details className="rounded-lg border p-2 text-xs">
          <summary className="cursor-pointer font-medium">السجل</summary>
          <ul className="mt-2 space-y-1">
            {(c.events ?? []).map((e, n) => (
              <li key={n} className="text-muted-foreground">
                {new Date(e.at).toLocaleString("ar-EG", { timeZone: "Africa/Cairo" })} — {ACTION_LABEL[e.action] ?? e.action}
                {e.by ? ` — ${e.by}` : ""}
                {typeof e.details?.["note"] === "string" && e.details["note"] ? ` — ${String(e.details["note"])}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
      {adding && <CustodyItemDialog c={c} kind={adding} onClose={() => setAdding(null)} />}
      {deciding && <CustodyDecideDialog c={c} action={deciding} onClose={() => setDeciding(null)} />}
      {refusing && (
        <ActionDialog
          title="ترفض البند ده؟"
          description={`${money(refusing.amount)} — ${refusing.description || "رد فلوس"}. المبلغ هيفضل على الموظف.`}
          submitLabel="ارفض"
          destructive
          needReason
          reasonLabel="سبب الرفض"
          onSubmit={async (reason) => {
            await reviewCustodyItem(refusing.id, false, reason);
            toast.success("اترفض");
            await refresh();
          }}
          onClose={() => setRefusing(null)}
        />
      )}
    </div>
  );
}
