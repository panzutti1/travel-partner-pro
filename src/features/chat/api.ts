// Booking discussion (a thread on every booking) and the inbox: thin wrappers over public.chat_* /
// public.notif_*; files live in the private «booking-chat» bucket at {reservation_id}/….
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export type ChatFile = { path: string; name: string; size: number; type: string };
export type ThreadComment = {
  t: "comment";
  id: string;
  at: string;
  author_id: string;
  author: string;
  mine: boolean;
  deleted: boolean;
  body: string;
  files: ChatFile[];
  mentions: string[];
};
export type ThreadEvent = {
  t: "event";
  id: string;
  at: string;
  event: string;
  label: string;
  actor: string | null;
  reason: string;
};
export type ThreadItem = ThreadComment | ThreadEvent;
export type Mentionable = { id: string; name: string; job_title: string | null };

export type InboxKind =
  "mention" | "comment" | "booking_update" | "assigned" | "leave_request" | "leave_decision" | "attendance";
export type InboxItem = {
  id: string;
  kind: InboxKind;
  title: string;
  body: string;
  link: string | null;
  reservation_id: string | null;
  is_read: boolean;
  starred: boolean;
  created_at: string;
  from_name: string | null;
};
export type InboxFilter = "all" | "unread" | "starred" | "mentions";

export const chatKeys = {
  thread: (r: string) => ["chat", "thread", r] as const,
  /** who can be @mentioned on one booking (not the staff list: that is `people`) */
  mentionables: (r: string) => ["chat", "mentionables", r] as const,
  following: (r: string) => ["chat", "following", r] as const,
  inbox: (f: string, n: number) => ["chat", "inbox", f, n] as const,
  count: ["chat", "count"] as const,
  all: ["chat"] as const,
  rooms: ["chat", "rooms"] as const,
  people: ["chat", "people-all"] as const,
  msgs: (r: string) => ["chat", "msgs", r] as const,
  unread: ["chat", "unread-total"] as const,
};

export function threadQuery(reservation: string) {
  return queryOptions({
    queryKey: chatKeys.thread(reservation),
    queryFn: async (): Promise<ThreadItem[]> => {
      const r = await supabase.rpc("chat_thread", { _reservation: reservation });
      if (r.error) fail(r.error, "تعذر تحميل النقاش.");
      return (r.data ?? []) as unknown as ThreadItem[];
    },
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}
export function mentionablesQuery(reservation: string) {
  return queryOptions({
    queryKey: chatKeys.mentionables(reservation),
    queryFn: async (): Promise<Mentionable[]> => {
      const r = await supabase.rpc("chat_mentionables", { _reservation: reservation });
      if (r.error) fail(r.error, "تعذر تحميل الأسماء.");
      return (r.data ?? []) as unknown as Mentionable[];
    },
    staleTime: 5 * 60_000,
  });
}
export function followingQuery(reservation: string) {
  return queryOptions({
    queryKey: chatKeys.following(reservation),
    queryFn: async (): Promise<boolean> => {
      const r = await supabase.rpc("chat_following", { _reservation: reservation });
      if (r.error) fail(r.error, "تعذر التحميل.");
      return Boolean(r.data);
    },
  });
}
export async function postComment(
  reservation: string,
  body: string,
  mentions: string[],
  files: ChatFile[],
) {
  const r = await supabase.rpc("chat_post", {
    _reservation: reservation,
    _body: body,
    _mentions: mentions,
    _files: files as never,
  });
  if (r.error) fail(r.error, "تعذر إرسال الرسالة.");
}
export async function deleteComment(id: string) {
  const r = await supabase.rpc("chat_delete", { _id: id });
  if (r.error) fail(r.error, "تعذر المسح.");
}
export async function setFollow(reservation: string, on: boolean) {
  const r = await supabase.rpc("chat_follow", { _reservation: reservation, _on: on });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

const MAX = 10 * 1024 * 1024;
export async function uploadChatFile(reservation: string, file: File): Promise<ChatFile> {
  if (file.size > MAX) throw new Error(`${file.name}: أكبر من 10 ميجا`);
  const dot = file.name.lastIndexOf(".");
  const ext =
    dot > 0
      ? file.name
          .slice(dot + 1)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 8)
      : "";
  const path = `${reservation}/${crypto.randomUUID()}${ext ? `.${ext}` : ""}`;
  const up = await supabase.storage
    .from("booking-chat")
    .upload(path, file, file.type ? { contentType: file.type, upsert: false } : { upsert: false });
  if (up.error) throw new Error(`تعذر رفع ${file.name} — جرّب تاني`);
  return { path, name: file.name, size: file.size, type: file.type };
}
export async function chatFileUrl(path: string): Promise<string> {
  const r = await supabase.storage.from("booking-chat").createSignedUrl(path, 600);
  if (r.error || !r.data) throw new Error("تعذر فتح الملف");
  return r.data.signedUrl;
}

export function inboxQuery(filter: InboxFilter, limit = 50) {
  return queryOptions({
    queryKey: chatKeys.inbox(filter, limit),
    queryFn: async (): Promise<InboxItem[]> => {
      const r = await supabase.rpc("notif_list", { _filter: filter, _limit: limit });
      if (r.error) fail(r.error, "تعذر تحميل الإشعارات.");
      return (r.data ?? []) as unknown as InboxItem[];
    },
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
}
export const unreadCountQuery = queryOptions({
  queryKey: chatKeys.count,
  queryFn: async (): Promise<number> => {
    const r = await supabase.rpc("notif_count");
    if (r.error) return 0;
    return Number(r.data ?? 0);
  },
  refetchInterval: 15_000,
  refetchOnWindowFocus: true,
});
export async function markRead(ids: string[] | null, read = true) {
  const r = await supabase.rpc("notif_mark", { ...(ids ? { _ids: ids } : {}), _read: read });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}
export async function starItem(id: string, on: boolean) {
  const r = await supabase.rpc("notif_star", { _id: id, _on: on });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

/* ── general chat: channels + direct messages ── */
export type Channel = {
  id: string;
  name: string;
  access: "all" | "roles" | "invite";
  last_at: string | null;
  preview: string | null;
  unread: number;
  members: number | null;
  is_admin: boolean;
};
export type Person = {
  id: string;
  name: string;
  job_title: string | null;
  online: boolean;
  status: "leave" | "working" | "off";
  room_id: string | null;
  last_at: string | null;
  preview: string | null;
  unread: number;
};
export type RoomMessage = {
  id: string;
  at: string;
  author_id: string;
  author: string;
  mine: boolean;
  deleted: boolean;
  body: string;
  files: ChatFile[];
  can_delete: boolean;
};

export const roomsQuery = queryOptions({
  queryKey: chatKeys.rooms,
  queryFn: async (): Promise<Channel[]> => {
    const r = await supabase.rpc("chat_rooms_list");
    if (r.error) fail(r.error, "تعذر تحميل القنوات.");
    return (r.data ?? []) as unknown as Channel[];
  },
  refetchInterval: 8_000,
  refetchOnWindowFocus: true,
  placeholderData: keepPreviousData,
});
export const peopleQuery = queryOptions({
  queryKey: chatKeys.people,
  queryFn: async (): Promise<Person[]> => {
    const r = await supabase.rpc("chat_people");
    if (r.error) fail(r.error, "تعذر تحميل الزمايل.");
    return (r.data ?? []) as unknown as Person[];
  },
  refetchInterval: 8_000,
  refetchOnWindowFocus: true,
  placeholderData: keepPreviousData,
});
export function roomMessagesQuery(room: string) {
  return queryOptions({
    queryKey: chatKeys.msgs(room),
    queryFn: async (): Promise<RoomMessage[]> => {
      const r = await supabase.rpc("chat_messages", { _room: room, _limit: 100 });
      if (r.error) fail(r.error, "تعذر تحميل الرسايل.");
      return (r.data ?? []) as unknown as RoomMessage[];
    },
    refetchInterval: 4_000,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}
export const chatUnreadQuery = queryOptions({
  queryKey: chatKeys.unread,
  queryFn: async (): Promise<number> => {
    const r = await supabase.rpc("chat_unread_total");
    if (r.error) return 0;
    return Number(r.data ?? 0);
  },
  refetchInterval: 10_000,
  refetchOnWindowFocus: true,
});
export async function openDm(user: string): Promise<string> {
  const r = await supabase.rpc("chat_dm_open", { _user: user });
  if (r.error) fail(r.error, "تعذر فتح المحادثة.");
  return r.data as string;
}
export async function sendRoomMessage(
  room: string,
  body: string,
  mentions: string[],
  files: ChatFile[],
) {
  const r = await supabase.rpc("chat_send", {
    _room: room,
    _body: body,
    _mentions: mentions,
    _files: files as never,
  });
  if (r.error) fail(r.error, "تعذر الإرسال.");
}
export async function markRoomRead(room: string) {
  await supabase.rpc("chat_mark_read", { _room: room });
}
export async function deleteRoomMessage(id: string) {
  const r = await supabase.rpc("chat_msg_delete", { _id: id });
  if (r.error) fail(r.error, "تعذر المسح.");
}
export async function createChannel(name: string, members: string[]): Promise<string> {
  const r = await supabase.rpc("chat_channel_create", { _name: name, _members: members });
  if (r.error) fail(r.error, "تعذر إنشاء القناة.");
  return r.data as string;
}
export async function addToChannel(room: string, users: string[]) {
  const r = await supabase.rpc("chat_channel_add", { _room: room, _users: users });
  if (r.error) fail(r.error, "تعذر الإضافة.");
}
export async function leaveChannel(room: string) {
  const r = await supabase.rpc("chat_channel_leave", { _room: room });
  if (r.error) fail(r.error, "تعذر الخروج.");
}
export async function pingPresence() {
  await supabase.rpc("chat_ping");
}
export async function uploadRoomFile(room: string, file: File): Promise<ChatFile> {
  if (file.size > MAX) throw new Error(`${file.name}: أكبر من 10 ميجا`);
  const dot = file.name.lastIndexOf(".");
  const ext =
    dot > 0
      ? file.name
          .slice(dot + 1)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 8)
      : "";
  const path = `${room}/${crypto.randomUUID()}${ext ? `.${ext}` : ""}`;
  const up = await supabase.storage
    .from("chat-files")
    .upload(path, file, file.type ? { contentType: file.type, upsert: false } : { upsert: false });
  if (up.error) throw new Error(`تعذر رفع ${file.name} — جرّب تاني`);
  return { path, name: file.name, size: file.size, type: file.type };
}
export async function roomFileUrl(path: string): Promise<string> {
  const r = await supabase.storage.from("chat-files").createSignedUrl(path, 600);
  if (r.error || !r.data) throw new Error("تعذر فتح الملف");
  return r.data.signedUrl;
}

// General manager only: everyone else's direct conversations (read-only). Others get null.
export type SupervisedDm = {
  room_id: string;
  last_at: string | null;
  a: string | null;
  b: string | null;
  preview: string | null;
};
export const allDmsQuery = queryOptions({
  queryKey: [...chatKeys.all, "all-dms"] as const,
  queryFn: async (): Promise<SupervisedDm[] | null> => {
    const r = await supabase.rpc("chat_all_dms");
    if (r.error) {
      if (r.error.code === "42501") return null;
      fail(r.error, "تعذر تحميل المحادثات.");
    }
    return (r.data ?? []) as unknown as SupervisedDm[];
  },
  refetchInterval: 15_000,
  retry: false,
});
