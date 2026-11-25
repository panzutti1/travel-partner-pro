// Emails to customers and suppliers (owner 2026-11-25). The database prepares drafts on every event
// (`email_outbox`), an employee reviews and sends: the PDF is made here in the browser and goes with the
// text to the Edge Function `send-email`, which sends it from the company's own mailbox.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { EmailKind, EmailSide } from "./model";

type DbErr = { code?: string; message?: string } | null;
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbErr }>;
// the generated types catch up after the migration runs; until then call by name
const rpc = ((fn: string, args?: Record<string, unknown>) =>
  (supabase.rpc as unknown as Rpc).call(supabase, fn, args)) as Rpc;

function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export type Recipient = { email: string; name: string | null; source: string };

export type Compose = {
  party: { id: string; name: string; individual: boolean } | null;
  recipients: Recipient[];
  off: boolean;
  ref: string | null;
  receiver: string | null;
  settings: { reply_to: string; bcc: string; signature_ar: string; signature_en: string } | null;
  sent: { id: string; kind: EmailKind; sent_at: string; to: string[]; subject: string }[];
};

export type OutboxRow = {
  id: string;
  kind: EmailKind;
  side: EmailSide;
  party_id: string | null;
  party_name: string | null;
  reservation_id: string | null;
  ref: string | null;
  receiver: string | null;
  group_id: string | null;
  doc_ref: string;
  amount: number | null;
  currency: string | null;
  reason: string;
  auto: boolean;
  status: "draft" | "sending" | "sent" | "failed" | "dismissed";
  to_emails: string[];
  cc_emails: string[];
  subject: string;
  lang: "ar" | "en";
  attachment_name: string;
  error: string;
  created_at: string;
  sent_at: string | null;
  sent_by_name: string | null;
  dismissed_at: string | null;
  dismiss_note: string;
  party_off: boolean | null;
  recipients: Recipient[];
};

export type EmailSettings = {
  reply_to: string;
  bcc: string;
  signature_ar: string;
  signature_en: string;
  auto_kinds: EmailKind[];
  can_edit: boolean;
};

export const emailKeys = {
  all: ["email"] as const,
  outbox: (status: string, q: string) => ["email", "outbox", status, q] as const,
  count: ["email", "count"] as const,
  compose: (kind: string, side: string, res: string | null, party: string | null) =>
    ["email", "compose", kind, side, res, party] as const,
  settings: ["email", "settings"] as const,
};

export function composeQuery(
  kind: EmailKind,
  side: EmailSide,
  reservation: string | null,
  party: string | null,
) {
  return queryOptions({
    queryKey: emailKeys.compose(kind, side, reservation, party),
    queryFn: async () => {
      const r = await rpc("email_compose", {
        _kind: kind,
        _side: side,
        _reservation: reservation,
        _party: party,
      });
      if (r.error) fail(r.error, "تعذر تجهيز الإيميل.");
      return r.data as Compose;
    },
  });
}

export function outboxQuery(status: string, q: string) {
  return queryOptions({
    queryKey: emailKeys.outbox(status, q),
    queryFn: async () => {
      const r = await rpc("email_outbox_list", { _status: status, _q: q });
      if (r.error) fail(r.error, "تعذر تحميل الإيميلات.");
      return (r.data ?? []) as OutboxRow[];
    },
  });
}

export const outboxCountQuery = queryOptions({
  queryKey: emailKeys.count,
  queryFn: async () => {
    const r = await rpc("email_outbox_count");
    // the page shouldn't break where the migration hasn't run yet
    if (r.error) return 0;
    return Number(r.data ?? 0);
  },
  staleTime: 60_000,
  refetchInterval: 120_000,
});

export const emailSettingsQuery = queryOptions({
  queryKey: emailKeys.settings,
  queryFn: async () => {
    const r = await rpc("email_settings_get");
    if (r.error) fail(r.error, "تعذر تحميل إعدادات الإيميل.");
    return r.data as EmailSettings | null;
  },
});

export async function saveEmailSettings(s: Partial<Omit<EmailSettings, "can_edit">>) {
  const r = await rpc("email_settings_save", { _s: s });
  if (r.error) fail(r.error, "تعذر حفظ الإعدادات.");
}

export async function dismissEmail(id: string, note: string) {
  const r = await rpc("email_dismiss", { _id: id, _note: note });
  if (r.error) fail(r.error, "تعذر إلغاء الإيميل.");
}

export async function setPartyOff(party: string, off: boolean, note = "") {
  const r = await rpc("email_party_pref_set", { _party: party, _off: off, _note: note });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

export async function addPartyEmail(party: string, email: string, name = "") {
  const r = await rpc("email_party_add", { _party: party, _email: email, _name: name });
  if (r.error) fail(r.error, "تعذر حفظ الإيميل.");
}

export type SendArgs = {
  /** an automatic draft being sent; null = sent by hand from a document */
  id: string | null;
  kind: EmailKind;
  side: EmailSide;
  reservation_id: string | null;
  party_id: string | null;
  doc_ref: string;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  lang: "ar" | "en";
  attachment: { name: string; blob: Blob } | null;
};

async function toBase64(blob: Blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  const step = 0x8000;
  for (let i = 0; i < buf.length; i += step) s += String.fromCharCode(...buf.subarray(i, i + step));
  return btoa(s);
}

export const MAX_ATTACHMENT = 12 * 1024 * 1024;

export async function sendEmail(a: SendArgs) {
  if (a.attachment && a.attachment.blob.size > MAX_ATTACHMENT)
    throw new Error("الملف المرفق أكبر من 12 ميجا — قلّل الفترة أو ابعته من غير مرفق.");
  const body = {
    id: a.id,
    kind: a.kind,
    side: a.side,
    reservation_id: a.reservation_id,
    party_id: a.party_id,
    doc_ref: a.doc_ref,
    to: a.to,
    cc: a.cc,
    subject: a.subject,
    body: a.body,
    lang: a.lang,
    attachment: a.attachment
      ? { name: a.attachment.name, base64: await toBase64(a.attachment.blob) }
      : null,
  };
  const r = await supabase.functions.invoke("send-email", { body });
  if (r.error) {
    const ctx = (r.error as { context?: Response }).context;
    let msg = "";
    try {
      msg = ctx ? (((await ctx.json()) as { error?: string }).error ?? "") : "";
    } catch {
      msg = "";
    }
    throw new Error(msg || "تعذر إرسال الإيميل. حاول تاني.");
  }
  return r.data as { ok: true; id: string };
}
