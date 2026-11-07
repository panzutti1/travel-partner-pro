// The speech bubble in the header: unread chat messages, a chime for a new one, and the heartbeat that
// tells everyone I am online.
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";
import { chatUnreadQuery, pingPresence } from "./api";
import { chime, readMuted } from "./NotificationBell";

export function ChatBadge() {
  const count = useQuery(chatUnreadQuery);
  const path = useLocation({ select: (l) => l.pathname });
  const seen = useRef<number | null>(null);
  const unread = count.data ?? 0;

  useEffect(() => {
    const ping = () => { if (document.visibilityState === "visible") void pingPresence(); };
    ping();
    const t = window.setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", ping);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", ping); };
  }, []);

  useEffect(() => {
    if (count.data === undefined) return;
    const prev = seen.current;
    seen.current = count.data;
    if (prev !== null && count.data > prev && !path.startsWith("/chat") && !readMuted()) chime();
  }, [count.data, path]);

  return (
    <Link to={"/chat" as never} aria-label={unread ? `الشات (${unread} رسالة جديدة)` : "الشات"} className="relative grid size-9 place-items-center rounded-full border hover:bg-muted">
      <MessageCircle className="size-[18px]" />
      {unread > 0 && (
        <span className="absolute -end-1 -top-1 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold leading-5 text-primary-foreground">
          {unread > 99 ? "99+" : unread.toLocaleString("ar-EG")}
        </span>
      )}
    </Link>
  );
}
