// The full inbox: everything addressed to me — mentions, comments on bookings I follow, bookings handed
// to me, leave requests waiting for me. Read / unread, star to keep.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading } from "@/components/app/ui";
import { dateTimeAr } from "@/features/operations/model";
import { chatKeys, inboxQuery, markRead, starItem, type InboxFilter, type InboxItem } from "./api";
import { KIND_LABEL, KIND_TONE, parseLink } from "./inbox";

const TABS: [InboxFilter, string][] = [["all", "الكل"], ["unread", "غير مقروء"], ["mentions", "ذكرك"], ["starred", "بنجمة"]];

export function InboxPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<InboxFilter>("all");
  const q = useQuery(inboxQuery(filter, 100));
  const refresh = () => void qc.invalidateQueries({ queryKey: chatKeys.all });
  const run = async (fn: () => Promise<void>) => {
    try { await fn(); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الحفظ"); }
  };
  const open = async (n: InboxItem) => {
    if (!n.is_read) await run(() => markRead([n.id]));
    if (n.link) {
      const { to, search } = parseLink(n.link);
      void navigate({ to: to as never, search: search as never });
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm" role="tablist">
          {TABS.map(([k, v]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              className={cn("rounded-md px-4 py-1.5 font-medium", filter === k ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{v}</button>
          ))}
        </div>
        <Button type="button" size="sm" variant="outline" className="ms-auto" onClick={() => void run(() => markRead(null))}>تم قراءة الكل</Button>
      </div>
      {q.error ? <ErrorBox error={q.error} /> : !q.data ? <Loading label="جارٍ التحميل" /> : q.data.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">مفيش إشعارات هنا.</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {q.data.map((n) => (
            <li key={n.id} className={cn("flex items-start gap-3 px-4 py-3", !n.is_read && "bg-primary/5")}>
              <button type="button" aria-label={n.starred ? "شيل النجمة" : "حط نجمة"} className="mt-0.5" onClick={() => void run(() => starItem(n.id, !n.starred))}>
                <Star className={cn("size-4", n.starred ? "fill-amber-400 text-amber-400" : "text-muted-foreground")} />
              </button>
              <button type="button" className="min-w-0 flex-1 space-y-0.5 text-start" onClick={() => void open(n)}>
                <span className="flex items-center gap-2 text-xs">
                  <span className={cn("rounded px-1.5 py-px font-medium", KIND_TONE[n.kind])}>{KIND_LABEL[n.kind]}</span>
                  <span className="text-muted-foreground">{dateTimeAr(n.created_at)}</span>
                  {!n.is_read && <span className="size-2 rounded-full bg-primary" aria-label="غير مقروء" />}
                </span>
                <b className="block text-sm">{n.title}</b>
                {n.body && <span className="block text-sm text-muted-foreground">{n.body}</span>}
              </button>
              <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => void run(() => markRead([n.id], !n.is_read))}>
                {n.is_read ? "غير مقروء" : "تم القراءة"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
