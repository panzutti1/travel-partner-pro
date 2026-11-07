// The staff chat: channels (العمليات، الحسابات، المبيعات، الإدارة، عام + private ones by invitation) and
// direct messages, with files, @mentions and who is online / at work / on leave.
import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ArrowRight, FileText, Hash, Lock, LoaderCircle, Paperclip, Plus, Search, Send, Trash2, UserPlus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox, Loading } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { dateTimeAr } from "@/features/operations/model";
import {
  addToChannel, allDmsQuery, chatKeys, createChannel, deleteRoomMessage, leaveChannel, markRoomRead, openDm, peopleQuery, roomFileUrl,
  roomMessagesQuery, roomsQuery, sendRoomMessage, uploadRoomFile, type Channel, type ChatFile, type Person, type RoomMessage,
} from "./api";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const STATUS: Record<Person["status"], string> = { working: "في الشغل", leave: "في إجازة", off: "مش في الشغل" };
const timeOnly = (v: string | null) => (v ? dateTimeAr(v) : "");

function Dot({ p }: { p: Pick<Person, "online" | "status"> }) {
  const tone = p.status === "leave" ? "bg-amber-500" : p.online ? "bg-emerald-500" : "bg-muted-foreground/40";
  return <span className={cn("absolute -bottom-0.5 -end-0.5 size-3 rounded-full ring-2 ring-background", tone)} aria-hidden />;
}
const Count = ({ n }: { n: number }) => n > 0 ? (
  <span className="grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold leading-5 text-primary-foreground">{n > 99 ? "99+" : n.toLocaleString("ar-EG")}</span>
) : null;

type Active = { room: string; title: string; person?: Person; channel?: Channel; readOnly?: boolean };

export function ChatPage({ initialRoom }: { initialRoom?: string | undefined }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const rooms = useQuery(roomsQuery);
  const people = useQuery(peopleQuery);
  const allDms = useQuery(allDmsQuery);
  const [roomId, setRoomId] = useState<string | undefined>(initialRoom);
  const [q, setQ] = useState("");
  const [newCh, setNewCh] = useState(false);
  const channels = rooms.data ?? [];
  const staff = people.data ?? [];

  const active: Active | null = useMemo(() => {
    if (!roomId) return null;
    const c = channels.find((x) => x.id === roomId);
    if (c) return { room: c.id, title: c.name, channel: c };
    const p = staff.find((x) => x.room_id === roomId);
    if (p) return { room: roomId, title: p.name, person: p };
    const d = allDms.data?.find((x) => x.room_id === roomId);
    return d ? { room: roomId, title: `${d.a ?? "؟"} ↔ ${d.b ?? "؟"}`, readOnly: true } : null;
  }, [roomId, channels, staff, allDms.data]);

  const filtered = staff.filter((p) => !q.trim() || p.name.includes(q.trim()) || (p.job_title ?? "").includes(q.trim()));
  const sorted = [...filtered].sort((a, b) => (b.last_at ?? "").localeCompare(a.last_at ?? "") || a.name.localeCompare(b.name, "ar"));

  async function pickPerson(p: Person) {
    try {
      const id = p.room_id ?? (await openDm(p.id));
      setRoomId(id);
      void qc.invalidateQueries({ queryKey: chatKeys.people });
    } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر فتح المحادثة"); }
  }
  const select = (id: string) => { setRoomId(id); void navigate({ to: "/chat" as never, search: { room: id } as never, replace: true }); };

  return (
    <div className="grid h-[calc(100dvh-11rem)] min-h-96 overflow-hidden rounded-2xl border bg-card md:grid-cols-[19rem_1fr]">
      {/* sidebar */}
      <aside className={cn("flex min-h-0 flex-col border-e", active && "hidden md:flex")}>
        <div className="border-b p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر على زميل…" className="ps-8" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex items-center justify-between px-3 pb-1 pt-3 text-xs font-semibold text-muted-foreground">
            القنوات
            <button type="button" className="grid size-6 place-items-center rounded hover:bg-muted" aria-label="قناة جديدة" onClick={() => setNewCh(true)}><Plus className="size-4" /></button>
          </div>
          {rooms.error ? <div className="p-2"><ErrorBox error={rooms.error} /></div> : !rooms.data ? <p className="px-3 py-2 text-sm text-muted-foreground">جارٍ التحميل…</p> : (
            <ul>
              {channels.filter((c) => !q.trim() || c.name.includes(q.trim())).map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => select(c.id)} className={cn("flex w-full items-center gap-2 px-3 py-2 text-start hover:bg-muted", roomId === c.id && "bg-primary/10")}>
                    {c.access === "invite" ? <Lock className="size-4 shrink-0 text-muted-foreground" /> : <Hash className="size-4 shrink-0 text-muted-foreground" />}
                    <span className="min-w-0 flex-1">
                      <b className={cn("block truncate text-sm", c.unread > 0 && "text-primary")}>{c.name}</b>
                      {c.preview && <span className="block truncate text-xs text-muted-foreground">{c.preview}</span>}
                    </span>
                    <Count n={c.unread} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="px-3 pb-1 pt-4 text-xs font-semibold text-muted-foreground">الزمايل</p>
          {people.error ? <div className="p-2"><ErrorBox error={people.error} /></div> : !people.data ? <p className="px-3 py-2 text-sm text-muted-foreground">جارٍ التحميل…</p> : (
            <ul className="pb-2">
              {sorted.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => void pickPerson(p)} className={cn("flex w-full items-center gap-2.5 px-3 py-2 text-start hover:bg-muted", roomId && roomId === p.room_id && "bg-primary/10")}>
                    <span className="relative shrink-0"><PersonAvatar name={p.name} size={34} /><Dot p={p} /></span>
                    <span className="min-w-0 flex-1">
                      <b className={cn("block truncate text-sm", p.unread > 0 && "text-primary")}>{p.name}</b>
                      <span className="block truncate text-xs text-muted-foreground">{p.preview ?? p.job_title ?? STATUS[p.status]}</span>
                    </span>
                    <Count n={p.unread} />
                  </button>
                </li>
              ))}
              {sorted.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">مفيش نتايج.</li>}
            </ul>
          )}
          {allDms.data && (
            <>
              <p className="px-3 pb-1 pt-4 text-xs font-semibold text-muted-foreground">كل المحادثات (إشراف · قراءة فقط)</p>
              <ul className="pb-2">
                {allDms.data.filter((d) => !q.trim() || `${d.a} ${d.b}`.includes(q.trim())).map((d) => (
                  <li key={d.room_id}>
                    <button type="button" onClick={() => select(d.room_id)} className={cn("block w-full px-3 py-2 text-start hover:bg-muted", roomId === d.room_id && "bg-primary/10")}>
                      <b className="block truncate text-sm">{d.a ?? "؟"} ↔ {d.b ?? "؟"}</b>
                      {d.preview && <span className="block truncate text-xs text-muted-foreground">{d.preview}</span>}
                    </button>
                  </li>
                ))}
                {allDms.data.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">مفيش محادثات لسه.</li>}
              </ul>
            </>
          )}
        </div>
      </aside>

      {/* conversation */}
      <section className={cn("flex min-h-0 flex-col", !active && "hidden md:flex")}>
        {active ? <Conversation key={active.room} a={active} people={staff} onBack={() => setRoomId(undefined)} onLeft={() => { setRoomId(undefined); void qc.invalidateQueries({ queryKey: chatKeys.all }); }} />
          : <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">اختار قناة أو زميل عشان تبدأ المحادثة.</div>}
      </section>
      {newCh && <ChannelDialog people={staff} onClose={() => setNewCh(false)} onDone={(id) => { select(id); void qc.invalidateQueries({ queryKey: chatKeys.all }); }} />}
    </div>
  );
}

function Conversation({ a, people, onBack, onLeft }: { a: Active; people: Person[]; onBack: () => void; onLeft: () => void }) {
  const qc = useQueryClient();
  const msgs = useQuery(roomMessagesQuery(a.room));
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [up, setUp] = useState(false);
  const [caret, setCaret] = useState(0);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const list = msgs.data ?? [];
  const names = useMemo(() => people.map((p) => p.name), [people]);
  const lastId = list.at(-1)?.id;

  // new messages: keep the bottom in view and mark the room read
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
    if (!a.readOnly && document.visibilityState === "visible") void markRoomRead(a.room).then(() => qc.invalidateQueries({ queryKey: [...chatKeys.all], predicate: (q) => q.queryKey[1] !== "msgs" }));
  }, [lastId, a.room, qc]);

  const token = a.channel ? /@([^\s@]*)$/.exec(text.slice(0, caret)) : null;
  const suggestions = token ? people.filter((p) => p.name.includes(token[1] ?? "")).slice(0, 6) : [];
  const pick = (p: Person) => {
    if (!token) return;
    const before = text.slice(0, caret - token[0].length);
    const next = `${before}@${p.name} ${text.slice(caret)}`;
    setText(next);
    setPicked((m) => ({ ...m, [p.id]: p.name }));
    const pos = before.length + p.name.length + 2;
    setCaret(pos);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(pos, pos); });
  };

  async function send() {
    setBusy(true);
    try {
      const ids = Object.entries(picked).filter(([, n]) => text.includes(`@${n}`)).map(([id]) => id);
      await sendRoomMessage(a.room, text, ids, files);
      setText(""); setPicked({}); setFiles([]);
      await qc.invalidateQueries({ queryKey: chatKeys.all });
    } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الإرسال"); } finally { setBusy(false); }
  }
  async function onFiles(e: ChangeEvent<HTMLInputElement>) {
    const sel = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!sel.length) return;
    setUp(true);
    try {
      const done: ChatFile[] = [];
      for (const f of sel) done.push(await uploadRoomFile(a.room, f));
      setFiles((x) => [...x, ...done].slice(0, 10));
    } catch (er) { toast.error(er instanceof Error ? er.message : "تعذر رفع الملف"); } finally { setUp(false); }
  }
  const canSend = (text.trim() !== "" || files.length > 0) && !busy && !up;

  return (
    <>
      <header className="flex items-center gap-3 border-b px-3 py-2.5">
        <button type="button" onClick={onBack} className="grid size-8 place-items-center rounded-md hover:bg-muted md:hidden" aria-label="رجوع"><ArrowRight className="size-5" /></button>
        {a.person ? (
          <>
            <span className="relative"><PersonAvatar name={a.person.name} size={36} /><Dot p={a.person} /></span>
            <div className="min-w-0 leading-tight">
              <b className="block truncate">{a.person.name}</b>
              <span className="block truncate text-xs text-muted-foreground">{a.person.job_title ? `${a.person.job_title} · ` : ""}{a.person.online ? "متصل دلوقتي" : "مش متصل"} · {STATUS[a.person.status]}</span>
            </div>
          </>
        ) : (
          <>
            {a.channel?.access === "invite" ? <Lock className="size-5 text-muted-foreground" /> : <Hash className="size-5 text-muted-foreground" />}
            <div className="min-w-0 leading-tight">
              <b className="block truncate">{a.title}</b>
              <span className="block text-xs text-muted-foreground">{a.channel?.access === "all" ? "لكل الموظفين" : a.channel?.access === "roles" ? "قناة القسم" : `قناة خاصة · ${(a.channel?.members ?? 0).toLocaleString("ar-EG")} عضو`}</span>
            </div>
            {a.channel?.access === "invite" && (
              <span className="ms-auto flex gap-1">
                {a.channel.is_admin && <Button type="button" size="sm" variant="outline" className="h-8 gap-1" onClick={() => setAdding(true)}><UserPlus className="size-4" />إضافة</Button>}
                <Button type="button" size="sm" variant="ghost" className="h-8" onClick={async () => { try { await leaveChannel(a.room); onLeft(); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الخروج"); } }}>خروج</Button>
              </span>
            )}
          </>
        )}
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {msgs.error ? <ErrorBox error={msgs.error} /> : !msgs.data ? <Loading label="جارٍ التحميل" /> : list.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">لسه مفيش رسايل. ابدأ المحادثة.</p>
        ) : list.map((m, i) => <Bubble key={m.id} m={m} names={names} showName={!!a.channel && !m.mine && list[i - 1]?.author_id !== m.author_id} onDeleted={() => void qc.invalidateQueries({ queryKey: chatKeys.msgs(a.room) })} />)}
        <div ref={end} />
      </div>

      {a.readOnly ? <p className="border-t p-3 text-center text-xs text-muted-foreground">محادثة بين زميلين — للإشراف، قراءة فقط.</p> : <div className="relative space-y-2 border-t p-3">
        {suggestions.length > 0 && (
          <ul className="absolute inset-x-3 bottom-full z-10 mb-1 overflow-hidden rounded-lg border bg-popover shadow-md">
            {suggestions.map((p) => (
              <li key={p.id}><button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-start text-sm hover:bg-muted" onMouseDown={(e) => { e.preventDefault(); pick(p); }}><b>{p.name}</b><span className="text-xs text-muted-foreground">{p.job_title ?? ""}</span></button></li>
            ))}
          </ul>
        )}
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {files.map((f) => (
              <span key={f.path} className="inline-flex items-center gap-1 rounded-lg border bg-muted/50 px-2 py-0.5 text-xs">{f.name}
                <button type="button" aria-label="شيل المرفق" onClick={() => setFiles((x) => x.filter((y) => y.path !== f.path))}><X className="size-3" /></button></span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <Textarea ref={box} rows={2} value={text} maxLength={3000} placeholder={a.channel ? "اكتب رسالة… (@ لذكر زميل)" : "اكتب رسالة…"}
            onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); }}
            onKeyUp={(e) => setCaret(e.currentTarget.selectionStart ?? 0)} onClick={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && suggestions.length === 0 && canSend) { e.preventDefault(); void send(); } }}
            className="min-h-0 flex-1 resize-none" />
          <label className={cn("grid size-9 shrink-0 cursor-pointer place-items-center rounded-md border hover:bg-muted", up && "pointer-events-none opacity-60")} title="إرفاق ملف">
            {up ? <LoaderCircle className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
            <input type="file" multiple className="sr-only" onChange={onFiles} />
          </label>
          <Button type="button" size="icon" disabled={!canSend} onClick={() => void send()} aria-label="إرسال">{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}</Button>
        </div>
        <p className="text-[11px] text-muted-foreground">Enter للإرسال، Shift+Enter لسطر جديد. تقدر تمسح رسالتك خلال 15 دقيقة من إرسالها.</p>
      </div>}
      {adding && a.channel && <AddDialog room={a.room} people={people} onClose={() => setAdding(false)} />}
    </>
  );
}

function Bubble({ m, names, showName, onDeleted }: { m: RoomMessage; names: string[]; showName: boolean; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const parts = useMemo(() => (names.length && m.body ? m.body.split(new RegExp(`(@(?:${names.map(esc).join("|")}))`, "g")) : [m.body]), [m.body, names]);
  return (
    <div className={cn("flex", m.mine ? "justify-start" : "justify-end")}>
      <div className={cn("max-w-[85%] space-y-1 rounded-xl px-3 py-2", m.mine ? "bg-primary/10" : "bg-muted")}>
        {showName && <b className="block text-xs text-primary">{m.author}</b>}
        {m.deleted ? <p className="text-sm italic text-muted-foreground">الرسالة دي اتمسحت</p> : (
          <>
            {m.body && <p className="whitespace-pre-wrap break-words text-sm">{parts.map((p, i) => p.startsWith("@") && i % 2 === 1 ? <b key={i} className="rounded bg-primary/10 px-0.5 text-primary">{p}</b> : <Fragment key={i}>{p}</Fragment>)}</p>}
            {m.files.length > 0 && <div className="flex flex-wrap gap-1.5">{m.files.map((f) => <FileLink key={f.path} f={f} />)}</div>}
          </>
        )}
        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
          <span>{timeOnly(m.at)}</span>
          {m.can_delete && !m.deleted && <button type="button" aria-label="مسح الرسالة" disabled={busy} className="hover:text-bad" onClick={async () => { setBusy(true); try { await deleteRoomMessage(m.id); onDeleted(); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر المسح"); } finally { setBusy(false); } }}><Trash2 className="size-3" /></button>}
        </div>
      </div>
    </div>
  );
}

function FileLink({ f }: { f: ChatFile }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border bg-background px-2 py-1 text-xs hover:bg-muted"
      onClick={async () => { setBusy(true); try { window.open(await roomFileUrl(f.path), "_blank", "noopener"); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر فتح الملف"); } finally { setBusy(false); } }}>
      {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}<span className="truncate">{f.name}</span><span className="text-muted-foreground">{kb(f.size)}</span>
    </button>
  );
}

function PickList({ people, sel, setSel }: { people: Person[]; sel: string[]; setSel: (v: string[]) => void }) {
  return (
    <ul className="max-h-60 divide-y overflow-y-auto rounded-xl border">
      {people.map((p) => (
        <li key={p.id}>
          <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted">
            <input type="checkbox" checked={sel.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))} />
            <b>{p.name}</b><span className="text-xs text-muted-foreground">{p.job_title ?? ""}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

function ChannelDialog({ people, onClose, onDone }: { people: Person[]; onClose: () => void; onDone: (id: string) => void }) {
  const [name, setName] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <FormDialog open onOpenChange={(o) => !o && !busy && onClose()} title="قناة خاصة جديدة" description="اللي تضيفهم بس هم اللي يشوفوها." submitLabel="إنشاء" busy={busy}
      onSubmit={async () => {
        setBusy(true);
        try { const id = await createChannel(name, sel); toast.success("اتعملت القناة"); onDone(id); onClose(); }
        catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الإنشاء"); } finally { setBusy(false); }
      }}>
      <div className="space-y-3">
        <Input autoFocus placeholder="اسم القناة" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <PickList people={people} sel={sel} setSel={setSel} />
      </div>
    </FormDialog>
  );
}

function AddDialog({ room, people, onClose }: { room: string; people: Person[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <FormDialog open onOpenChange={(o) => !o && !busy && onClose()} title="إضافة أعضاء للقناة" submitLabel="إضافة" busy={busy}
      onSubmit={async () => {
        if (!sel.length) { toast.error("اختار حد"); return; }
        setBusy(true);
        try { await addToChannel(room, sel); toast.success("اتضافوا"); void qc.invalidateQueries({ queryKey: chatKeys.all }); onClose(); }
        catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الإضافة"); } finally { setBusy(false); }
      }}>
      <PickList people={people} sel={sel} setSel={setSel} />
    </FormDialog>
  );
}
