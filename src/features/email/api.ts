// Emails to customers and suppliers (owner 2026-11-25): a «إيميل» button beside every document. The PDFs are
// made here in the browser from the same papers and go with the text to the Edge Function `send-email`,
// which sends them from the company's own mailbox and records the email (`email_outbox`).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { EmailKind, EmailSide } from "./model";

type DbErr = { code?: string; message?: string } | null;
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbErr }>;
// the generated types catch up after the migration runs; until then call by name
const rpc: Rpc = (fn, args) => (supabase.rpc as unknown as Rpc).call(supabase, fn, args);

function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export type Recipient = { email: string; name: string | null; source: string };

export type Compose = {
  party: {
    id: string;
    name: string;
    individual: boolean;
    org_kind: "company" | "authority" | null;
    is_supplier: boolean;
  } | null;
  hotel: { id: string; name: string } | null;
  recipients: Recipient[];
  off: boolean;
  ref: string | null;
  receiver: string | null;
  settings: { reply_to: string; bcc: string; signature_ar: string; signature_en: string } | null;
  sent: { kind: EmailKind; sent_at: string; to: string[]; subject: string }[];
};

export type LogRow = {
  id: string;
  kind: EmailKind;
  side: EmailSide;
  party_id: string | null;
  party_name: string | null;
  hotel_name: string | null;
  reservation_id: string | null;
  ref: string | null;
  doc_ref: string;
  status: "sending" | "sent" | "failed";
  to_emails: string[];
  cc_emails: string[];
  subject: string;
  lang: "ar" | "en";
  attachment_names: string[];
  error: string;
  created_at: string;
  sent_at: string | null;
  sent_by_name: string | null;
};

export type SupplierState = {
  sent_at: string | null;
  kind: EmailKind | null;
  to: string[] | null;
  changes: { event: string; reason: string | null; at: string }[];
} | null;

export type EmailSettings = {
  reply_to: string;
  bcc: string;
  signature_ar: string;
  signature_en: string;
  can_edit: boolean;
};

export const emailKeys = {
  all: ["email"] as const,
  log: (status: string, q: string) => ["email", "log", status, q] as const,
  compose: (kind: string, side: string, res: string | null, party: string | null, hotel: string | null) =>
    ["email", "compose", kind, side, res, party, hotel] as const,
  supplier: (res: string) => ["email", "supplier", res] as const,
  settings: ["email", "settings"] as const,
};

export function composeQuery(
  kind: EmailKind,
  side: EmailSide,
  reservation: string | null,
  party: string | null,
  hotel: string | null,
) {
  return queryOptions({
    queryKey: emailKeys.compose(kind, side, reservation, party, hotel),
    queryFn: async () => {
      const r = await rpc("email_compose", {
        _kind: kind,
        _side: side,
        _reservation: reservation,
        _party: party,
        _hotel: hotel,
      });
      if (r.error) fail(r.error, "تعذر تجهيز الإيميل.");
      return r.data as Compose;
    },
  });
}

/** The last email to the supplier about this booking and what changed after it. */
export function supplierStateQuery(reservation: string) {
  return queryOptions({
    queryKey: emailKeys.supplier(reservation),
    queryFn: async () => {
      const r = await rpc("email_supplier_state", { _reservation: reservation });
      // older databases (migration not run yet): no warning rather than a broken card
      if (r.error) return null;
      return r.data as SupplierState;
    },
    staleTime: 30_000,
  });
}

export function logQuery(status: string, q: string) {
  return queryOptions({
    queryKey: emailKeys.log(status, q),
    queryFn: async () => {
      const r = await rpc("email_log", { _status: status, _q: q });
      if (r.error) fail(r.error, "تعذر تحميل الإيميلات.");
      return (r.data ?? []) as LogRow[];
    },
  });
}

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

export async function setPartyOff(party: string, off: boolean, note = "") {
  const r = await rpc("email_party_pref_set", { _party: party, _off: off, _note: note });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

export async function addPartyEmail(party: string, email: string, name = "") {
  const r = await rpc("email_party_add", { _party: party, _email: email, _name: name });
  if (r.error) fail(r.error, "تعذر حفظ الإيميل.");
}

export type SendArgs = {
  kind: EmailKind;
  side: EmailSide;
  reservation_id: string | null;
  party_id: string | null;
  hotel_id: string | null;
  doc_ref: string;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  lang: "ar" | "en";
  attachments: { name: string; blob: Blob }[];
};

async function toBase64(blob: Blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  const step = 0x8000;
  for (let i = 0; i < buf.length; i += step) s += String.fromCharCode(...buf.subarray(i, i + step));
  return btoa(s);
}

/** All the attachments of one email together. */
export const MAX_ATTACHMENTS = 15 * 1024 * 1024;

export async function sendEmail(a: SendArgs) {
  const total = a.attachments.reduce((n, f) => n + f.blob.size, 0);
  if (total > MAX_ATTACHMENTS)
    throw new Error("المرفقات أكبر من 15 ميجا — ابعت مستندات أقل في الإيميل الواحد.");
  const body = {
    kind: a.kind,
    side: a.side,
    reservation_id: a.reservation_id,
    party_id: a.party_id,
    hotel_id: a.hotel_id,
    doc_ref: a.doc_ref,
    to: a.to,
    cc: a.cc,
    subject: a.subject,
    body: a.body,
    lang: a.lang,
    attachments: await Promise.all(
      a.attachments.map(async (f) => ({ name: f.name, base64: await toBase64(f.blob) })),
    ),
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
