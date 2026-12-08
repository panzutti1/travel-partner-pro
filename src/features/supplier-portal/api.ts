// Supplier portal — thin wrappers over public.supplier_portal_* (migration 20261207225950_supplier_portal).
// Attachments live in the private «supplier-portal» bucket at p/{token}/….
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { CommentScope, CommentStatus, PortalSide, PortalSnapshot } from "./model";
import { ALLOWED_FILES, attachmentPath, MAX_FILE } from "./model";

const rpc = (name: string, args?: Record<string, unknown>) =>
  supabase.rpc(name as never, args as never) as unknown as Promise<{
    data: unknown;
    error: { message: string; code?: string } | null;
  }>;
function fail(e: { message: string }, fallback: string): never {
  const msg = e?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(e as never, fallback));
}

export type PortalLink = {
  id: string;
  currency: string;
  from: string | null;
  to: string | null;
  note: string;
  created_at: string;
  created_by: string;
  expires_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
  replaced_by: string | null;
  views: number;
  last_viewed_at: string | null;
  state: "active" | "expired" | "revoked";
  closing: number | null;
  open_comments: number;
};
export type PortalFile = { path?: string; name: string; size?: number; mime?: string };
export type PortalReply = {
  id: string;
  author: "supplier" | "staff";
  author_name: string;
  body: string;
  files: PortalFile[];
  created_at: string;
};
export type PortalComment = {
  id: string;
  link_id?: string;
  scope: CommentScope;
  ref: string;
  author_name: string;
  body: string;
  files: PortalFile[];
  status: CommentStatus;
  status_at?: string | null;
  created_at: string;
  replies: PortalReply[];
};
export type PortalPublic =
  | { ok: false }
  | {
      ok: true;
      snapshot: PortalSnapshot;
      expires_at: string;
      created_at: string;
      comments: PortalComment[];
    };

// ------------------------------------------------------------ staff

export async function createPortalLink(a: {
  side: PortalSide;
  party: string;
  currency: string;
  from: string | null;
  to: string | null;
  expiresAt: Date;
  snapshot: PortalSnapshot;
  note?: string;
}): Promise<{ id: string; token: string; expires_at: string }> {
  const r = await rpc(`${a.side}_portal_create`, {
    _party: a.party,
    _currency: a.currency,
    _from: a.from,
    _to: a.to,
    _expires_at: a.expiresAt.toISOString(),
    _snapshot: a.snapshot,
    _note: a.note ?? "",
  });
  if (r.error) fail(r.error, "تعذر إنشاء اللينك.");
  return r.data as { id: string; token: string; expires_at: string };
}

export async function replacePortalLink(a: {
  side: PortalSide;
  id: string;
  expiresAt: Date;
  snapshot: PortalSnapshot;
  from: string | null;
  to: string | null;
}): Promise<{ id: string; token: string; expires_at: string }> {
  const r = await rpc(`${a.side}_portal_replace`, {
    _id: a.id,
    _expires_at: a.expiresAt.toISOString(),
    _snapshot: a.snapshot,
    _from: a.from,
    _to: a.to,
  });
  if (r.error) fail(r.error, "تعذر تجديد اللينك.");
  return r.data as { id: string; token: string; expires_at: string };
}

export async function revokePortalLink(id: string, reason: string, side: PortalSide = "supplier") {
  const r = await rpc(`${side}_portal_revoke`, { _id: id, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء اللينك.");
}

export const portalLinksQuery = (party: string, side: PortalSide = "supplier") =>
  queryOptions({
    queryKey: ["supplier-portal", "links", side, party] as const,
    queryFn: async (): Promise<PortalLink[]> => {
      const r = await rpc(`${side}_portal_links`, { _party: party });
      if (r.error) fail(r.error, "تعذر تحميل اللينكات.");
      return ((r.data ?? []) as PortalLink[]).map((l) => ({
        ...l,
        views: Number(l.views ?? 0),
        open_comments: Number(l.open_comments ?? 0),
        closing: l.closing == null ? null : Number(l.closing),
      }));
    },
  });

export const portalCommentsQuery = (party: string, side: PortalSide = "supplier") =>
  queryOptions({
    queryKey: ["supplier-portal", "comments", side, party] as const,
    queryFn: async (): Promise<PortalComment[]> => {
      const r = await rpc(`${side}_portal_comments`, { _party: party });
      if (r.error) fail(r.error, "تعذر تحميل الملاحظات.");
      return (r.data ?? []) as PortalComment[];
    },
  });

export async function replyPortalComment(
  comment: string,
  body: string,
  side: PortalSide = "supplier",
) {
  const r = await rpc(`${side}_portal_reply`, { _comment: comment, _body: body });
  if (r.error) fail(r.error, "تعذر إرسال الرد.");
}
export async function setPortalStatus(
  comment: string,
  status: CommentStatus,
  side: PortalSide = "supplier",
) {
  const r = await rpc(`${side}_portal_set_status`, { _comment: comment, _status: status });
  if (r.error) fail(r.error, "تعذر تغيير الحالة.");
}
/** a short-lived link to open a supplier's attachment (staff only, by the bucket policy) */
export async function portalFileUrl(path: string) {
  const r = await supabase.storage.from("supplier-portal").createSignedUrl(path, 300);
  if (r.error || !r.data) throw new Error("تعذر فتح الملف");
  return r.data.signedUrl;
}

// ------------------------------------------------------------ the supplier (no login)

export const portalViewQuery = (token: string) =>
  queryOptions({
    queryKey: ["supplier-portal", "view", token] as const,
    queryFn: async (): Promise<PortalPublic> => {
      const r = await rpc("supplier_portal_view", { _token: token });
      if (r.error) fail(r.error, "تعذر فتح الكشف.");
      return r.data as PortalPublic;
    },
    retry: false,
    refetchOnWindowFocus: false,
  });

export async function uploadPortalFile(token: string, file: File): Promise<PortalFile> {
  if (!ALLOWED_FILES.includes(file.type)) throw new Error("صور أو PDF بس");
  if (file.size > MAX_FILE) throw new Error("الملف أكبر من 10 ميجا");
  const path = attachmentPath(token, file.name);
  const r = await supabase.storage
    .from("supplier-portal")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (r.error) throw new Error("تعذر رفع الملف");
  return { path, name: file.name, size: file.size, mime: file.type };
}

export async function sendPortalComment(a: {
  token: string;
  scope: CommentScope;
  ref: string;
  body: string;
  name: string;
  parent?: string | null;
  files: PortalFile[];
}) {
  const r = await rpc("supplier_portal_comment", {
    _token: a.token,
    _scope: a.scope,
    _ref: a.ref,
    _body: a.body,
    _name: a.name,
    _parent: a.parent ?? null,
    _files: a.files,
  });
  if (r.error) fail(r.error, "تعذر إرسال الملاحظة.");
}
