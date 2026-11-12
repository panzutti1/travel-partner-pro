// The discussion on a booking: comments with files, @mentions, follow, and the booking's own events
// (confirmed, checked in, handed over…) in the same thread. Whoever can see the booking can read and write.
import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, BellOff, FileText, LoaderCircle, MessageSquare, Paperclip, Send, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox, Loading } from "@/components/app/ui";
import { dateTimeAr } from "@/features/operations/model";
import {
  chatFileUrl,
  chatKeys,
  deleteComment,
  followingQuery,
  mentionablesQuery,
  postComment,
  setFollow,
  threadQuery,
  uploadChatFile,
  type ChatFile,
  type Mentionable,
  type ThreadComment,
} from "./api";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Highlights «@name» for the people who can be mentioned. */
function Body({ text, names }: { text: string; names: string[] }) {
  const parts = useMemo(() => {
    if (!names.length) return [text];
    const re = new RegExp(`(@(?:${names.map(esc).join("|")}))`, "g");
    return text.split(re);
  }, [text, names]);
  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {parts.map((p, i) =>
        p.startsWith("@") && i % 2 === 1 ? (
          <b key={i} className="rounded bg-primary/10 px-0.5 text-primary">{p}</b>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </p>
  );
}

function FileChip({ f }: { f: ChatFile }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try { window.open(await chatFileUrl(f.path), "_blank", "noopener"); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر فتح الملف"); } finally { setBusy(false); }
      }}
      className="inline-flex max-w-full items-center gap-1.5 rounded-lg border bg-background px-2 py-1 text-xs hover:bg-muted"
    >
      {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
      <span className="truncate">{f.name}</span>
      <span className="text-muted-foreground">{kb(f.size)}</span>
    </button>
  );
}

export function BookingThread({ reservationId }: { reservationId: string }) {
  const qc = useQueryClient();
  const thread = useQuery(threadQuery(reservationId));
  const people = useQuery(mentionablesQuery(reservationId));
  const following = useQuery(followingQuery(reservationId));
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [up, setUp] = useState(false);
  const [caret, setCaret] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const items = thread.data ?? [];
  const names = useMemo(() => (people.data ?? []).map((p) => p.name), [people.data]);

  // scroll the message list only, never the page (the booking file opens at its top)
  useEffect(() => { const list = end.current?.parentElement; if (list) list.scrollTop = list.scrollHeight; }, [items.length]);

  const token = /@([^\s@]*)$/.exec(text.slice(0, caret));
  const suggestions: Mentionable[] = token
    ? (people.data ?? []).filter((p) => p.name.includes(token[1] ?? "")).slice(0, 6)
    : [];
  const pick = (p: Mentionable) => {
    if (!token) return;
    const before = text.slice(0, caret - token[0].length);
    const after = text.slice(caret);
    const next = `${before}@${p.name} ${after}`;
    setText(next);
    setPicked((m) => ({ ...m, [p.id]: p.name }));
    const pos = before.length + p.name.length + 2;
    setCaret(pos);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(pos, pos); });
  };

  const refresh = () => void qc.invalidateQueries({ queryKey: chatKeys.all });
  async function send() {
    setBusy(true);
    try {
      const ids = Object.entries(picked).filter(([, n]) => text.includes(`@${n}`)).map(([id]) => id);
      await postComment(reservationId, text, ids, files);
      setText(""); setPicked({}); setFiles([]);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الإرسال");
    } finally {
      setBusy(false);
    }
  }
  async function onFiles(e: ChangeEvent<HTMLInputElement>) {
    const list = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!list.length) return;
    setUp(true);
    try {
      const done: ChatFile[] = [];
      for (const f of list) done.push(await uploadChatFile(reservationId, f));
      setFiles((x) => [...x, ...done].slice(0, 10));
    } catch (er) {
      toast.error(er instanceof Error ? er.message : "تعذر رفع الملف");
    } finally {
      setUp(false);
    }
  }
  const canSend = (text.trim() !== "" || files.length > 0) && !busy && !up;

  return (
    <section className="rounded-lg border" aria-label="نقاش الحجز">
      <div className="flex items-center gap-2 border-b px-4 py-2.5">
        <MessageSquare className="size-4" />
        <h3 className="font-semibold">النقاش</h3>
        <span className="text-xs text-muted-foreground">({items.filter((i) => i.t === "comment" && !i.deleted).length})</span>
        <Button
          type="button" size="sm" variant="ghost" className="ms-auto h-7 gap-1 text-xs"
          onClick={async () => {
            try { await setFollow(reservationId, !following.data); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الحفظ"); }
          }}
        >
          {following.data ? <><BellOff className="size-3.5" />إلغاء المتابعة</> : <><Bell className="size-3.5" />متابعة</>}
        </Button>
      </div>

      <div className="max-h-96 space-y-2 overflow-y-auto p-3">
        {thread.error ? <ErrorBox error={thread.error} /> : !thread.data ? <Loading label="جارٍ التحميل" /> : items.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">لسه مفيش نقاش. اكتب أول رسالة، ولو ذكرت زميلك بـ @ هيوصله إشعار.</p>
        ) : items.map((it) =>
          it.t === "event" ? (
            <p key={`e${it.id}`} className="text-center text-xs text-muted-foreground">
              {it.label}{it.actor ? ` — ${it.actor}` : ""} · {dateTimeAr(it.at)}{it.reason ? ` · ${it.reason}` : ""}
            </p>
          ) : (
            <Message key={it.id} c={it} names={names} onDeleted={refresh} />
          ),
        )}
        <div ref={end} />
      </div>

      <div className="relative space-y-2 border-t p-3">
        {suggestions.length > 0 && (
          <ul className="absolute inset-x-3 bottom-full z-10 mb-1 overflow-hidden rounded-lg border bg-popover shadow-md">
            {suggestions.map((p) => (
              <li key={p.id}>
                <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-start text-sm hover:bg-muted" onMouseDown={(e) => { e.preventDefault(); pick(p); }}>
                  <b>{p.name}</b><span className="text-xs text-muted-foreground">{p.job_title ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {files.map((f) => (
              <span key={f.path} className="inline-flex items-center gap-1 rounded-lg border bg-muted/50 px-2 py-0.5 text-xs">
                {f.name}
                <button type="button" aria-label="شيل المرفق" onClick={() => setFiles((x) => x.filter((y) => y.path !== f.path))}><X className="size-3" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            ref={box}
            rows={2}
            value={text}
            maxLength={3000}
            placeholder="اكتب تعليق… (@ لذكر زميل)"
            onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); }}
            onKeyUp={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onClick={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canSend) { e.preventDefault(); void send(); } }}
            className="min-h-0 flex-1 resize-none"
          />
          <label className={cn("grid size-9 shrink-0 cursor-pointer place-items-center rounded-md border hover:bg-muted", up && "pointer-events-none opacity-60")} title="إرفاق ملف">
            {up ? <LoaderCircle className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
            <input type="file" multiple className="sr-only" onChange={onFiles} />
          </label>
          <Button type="button" size="icon" disabled={!canSend} onClick={() => void send()} aria-label="إرسال">
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">اللي يقدر يشوف الحجز بس هو اللي يشوف النقاش. Ctrl+Enter للإرسال.</p>
      </div>
    </section>
  );
}

function Message({ c, names, onDeleted }: { c: ThreadComment; names: string[]; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className={cn("flex", c.mine ? "justify-start" : "justify-end")}>
      <div className={cn("max-w-[88%] space-y-1 rounded-xl px-3 py-2", c.mine ? "bg-primary/10" : "bg-muted")}>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <b className="text-foreground">{c.author}</b>
          <span>{dateTimeAr(c.at)}</span>
          {c.mine && !c.deleted && (
            <button
              type="button" aria-label="مسح الرسالة" disabled={busy} className="ms-auto hover:text-bad"
              onClick={async () => {
                setBusy(true);
                try { await deleteComment(c.id); onDeleted(); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر المسح"); } finally { setBusy(false); }
              }}
            ><Trash2 className="size-3.5" /></button>
          )}
        </div>
        {c.deleted ? (
          <p className="text-sm italic text-muted-foreground">الرسالة دي اتمسحت</p>
        ) : (
          <>
            {c.body && <Body text={c.body} names={names} />}
            {c.files.length > 0 && <div className="flex flex-wrap gap-1.5">{c.files.map((f) => <FileChip key={f.path} f={f} />)}</div>}
          </>
        )}
      </div>
    </div>
  );
}
