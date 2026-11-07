// The bell in the header: unread count and the latest items; the full list is on /inbox.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Bell, Star, Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dateTimeAr } from "@/features/operations/model";
import { chatKeys, inboxQuery, markRead, unreadCountQuery, type InboxItem } from "./api";
import { KIND_LABEL, KIND_TONE, parseLink } from "./inbox";

export const MUTE_KEY = "vx-notif-muted";
export const readMuted = () => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } };

/** A short two-note chime made in the browser (no audio file). Silent if the browser blocks audio. */
export function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const t = ctx.currentTime;
    [[880, 0], [1175, 0.16]].forEach(([f, d]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f!;
      g.gain.setValueAtTime(0.0001, t + d!);
      g.gain.exponentialRampToValueAtTime(0.25, t + d! + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d! + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(t + d!);
      o.stop(t + d! + 0.32);
    });
    window.setTimeout(() => void ctx.close(), 900);
  } catch { /* no sound */ }
}

export function NotificationBell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const count = useQuery(unreadCountQuery);
  const list = useQuery({ ...inboxQuery("all", 8), enabled: open });
  const unread = count.data ?? 0;
  const [muted, setMuted] = useState(readMuted);
  const seen = useRef<number | null>(null);

  // A new item arrived since the last check: chime and a small popup with its title.
  useEffect(() => {
    if (count.data === undefined) return;
    const prev = seen.current;
    seen.current = count.data;
    if (prev === null || count.data <= prev) return;
    if (!muted) chime();
    void qc.fetchQuery({ ...inboxQuery("unread", 1), staleTime: 0 }).then((r) => {
      const n = r[0];
      if (n) toast(n.title, { description: n.body || undefined, duration: 6000 });
    }).catch(() => undefined);
  }, [count.data, muted, qc]);
  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    try { localStorage.setItem(MUTE_KEY, next ? "1" : "0"); } catch { /* ignore */ }
    if (!next) chime();
  };
  const refresh = () => void qc.invalidateQueries({ queryKey: chatKeys.all });

  async function openItem(n: InboxItem) {
    setOpen(false);
    try {
      if (!n.is_read) await markRead([n.id]);
      refresh();
    } catch { /* the page still opens */ }
    if (n.link) {
      const { to, search } = parseLink(n.link);
      void navigate({ to: to as never, search: search as never });
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={unread ? `الإشعارات (${unread} جديد)` : "الإشعارات"} className="relative grid size-9 place-items-center rounded-full border hover:bg-muted">
          <Bell className="size-[18px]" />
          {unread > 0 && (
            <span className="absolute -end-1 -top-1 grid min-w-5 place-items-center rounded-full bg-bad px-1 text-[10px] font-bold leading-5 text-white">
              {unread > 99 ? "99+" : unread.toLocaleString("ar-EG")}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] max-w-[92vw] p-0" dir="rtl">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <b className="text-sm">الإشعارات</b>
          <button type="button" onClick={toggleMute} aria-label={muted ? "شغّل صوت الإشعارات" : "اكتم صوت الإشعارات"} title={muted ? "الصوت مكتوم" : "الصوت شغّال"} className="ms-auto me-1 grid size-7 place-items-center rounded-md hover:bg-muted">
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
          <Button
            type="button" size="sm" variant="ghost" className="h-7 text-xs" disabled={unread === 0}
            onClick={async () => { try { await markRead(null); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الحفظ"); } }}
          >تم قراءة الكل</Button>
        </div>
        <ul className="max-h-96 divide-y overflow-y-auto">
          {(list.data ?? []).map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => void openItem(n)} className={cn("flex w-full flex-col gap-0.5 px-3 py-2 text-start hover:bg-muted", !n.is_read && "bg-primary/5")}>
                <span className="flex items-center gap-1.5 text-[11px]">
                  <span className={cn("rounded px-1.5 py-px font-medium", KIND_TONE[n.kind])}>{KIND_LABEL[n.kind]}</span>
                  {n.starred && <Star className="size-3 fill-amber-400 text-amber-400" />}
                  <span className="ms-auto text-muted-foreground">{dateTimeAr(n.created_at)}</span>
                </span>
                <b className={cn("text-sm", n.is_read && "font-medium")}>{n.title}</b>
                {n.body && <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>}
              </button>
            </li>
          ))}
          {list.data?.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">مفيش إشعارات.</li>}
          {!list.data && <li className="px-3 py-6 text-center text-sm text-muted-foreground">جارٍ التحميل…</li>}
        </ul>
        <Link to={"/inbox" as never} onClick={() => setOpen(false)} className="block border-t px-3 py-2 text-center text-sm text-primary hover:bg-muted">كل الإشعارات</Link>
      </PopoverContent>
    </Popover>
  );
}
