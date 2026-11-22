// «ردود الطلبات» (owner 2026-11-22): كل طلب الموظف اتردّ عليه — مع اللي يكمل بيه الشغل.
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { dateAr } from "@/features/operations/model";
import { markRepliesSeen, myRepliesQuery, type ReplyItem } from "@/features/manifest/api";

const KIND: Record<ReplyItem["kind"], string> = {
  transfer: "طلب تحويل",
  rooms: "تسوية غرف",
  early_exit: "خروج مبكر",
  price: "سعر أقل",
  cancel: "إلغاء",
  receipt: "دفعة وصلت",
};
const TONE: Record<ReplyItem["status"], string> = {
  done: "bg-ok/15 text-ok",
  approved: "bg-ok/15 text-ok",
  rejected: "bg-bad/15 text-bad",
  cancelled: "bg-muted text-muted-foreground",
  pending: "bg-warn/15 text-warn",
};
const LABEL: Record<ReplyItem["status"], string> = {
  done: "تم",
  approved: "موافق",
  rejected: "مرفوض",
  cancelled: "ملغي",
  pending: "مستني",
};

export function RepliesPanel({ onOpen }: { onOpen: (id: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery(myRepliesQuery());
  const seenAt = q.data?.seen_at ? new Date(q.data.seen_at) : null;
  const items = q.data?.items ?? [];
  // opening the section marks everything as read (after the first paint so the «جديد» tags show once)
  useEffect(() => {
    if (!q.data) return;
    const t = setTimeout(
      () =>
        void markRepliesSeen().then(() => qc.invalidateQueries({ queryKey: ["hb", "my-replies"] })),
      4000,
    );
    return () => clearTimeout(t);
  }, [q.data, qc]);

  if (q.isPending) return <p className="p-6 text-sm text-muted-foreground">بيحمّل…</p>;
  if (q.isError) return <p className="p-6 text-sm text-bad">تعذر تحميل ردود الطلبات.</p>;
  if (items.length === 0)
    return (
      <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
        مفيش ردود على طلباتك لسه.
      </p>
    );
  return (
    <ul className="space-y-2">
      {items.map((i) => {
        const fresh = i.status !== "pending" && (!seenAt || new Date(i.at) > seenAt);
        return (
          <li
            key={`${i.kind}-${i.id}`}
            className={cn("rounded-xl border bg-card p-4", fresh && "border-primary/50")}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs">{KIND[i.kind]}</span>
              <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", TONE[i.status])}>
                {LABEL[i.status]}
              </span>
              {fresh && (
                <span className="rounded-md bg-primary px-2 py-0.5 text-xs text-primary-foreground">
                  جديد
                </span>
              )}
              <span className="ms-auto text-xs text-muted-foreground">
                {dateAr(i.at.slice(0, 10))}
              </span>
            </div>
            <p className="mt-2 font-medium">{i.title}</p>
            <p className="mt-1 text-sm">{i.detail}</p>
            {i.next && <p className="mt-1 text-sm text-primary">← {i.next}</p>}
            {i.reservation_id && (
              <div className="mt-3">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onOpen(i.reservation_id as string)}
                >
                  افتح الحجز{i.ref ? ` ${i.ref}` : ""}
                </Button>
                {i.kind === "rooms" && i.status === "done" && (
                  <Link to="/manifest" className="ms-2 text-xs text-primary underline">
                    كشف الوصول
                  </Link>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
