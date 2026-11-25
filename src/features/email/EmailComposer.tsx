// «ابعت إيميل»: who it goes to (the party's addresses on file, or typed and saved), the professional text
// for this case (editable), the PDF made from the document on screen, then «ابعت».
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BellOff, LoaderCircle, Mail, Paperclip, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCompany } from "@/features/company/api";
import { cn } from "@/lib/utils";
import {
  addPartyEmail,
  composeQuery,
  emailKeys,
  MAX_ATTACHMENT,
  sendEmail,
  setPartyOff,
} from "./api";
import {
  attachmentName,
  emailText,
  KIND_LABEL,
  KIND_SIDE,
  readEmails,
  type EmailContext,
  type EmailKind,
} from "./model";

export type EmailExtra = Partial<Omit<EmailContext, "kind" | "lang" | "company" | "signature">>;
export type EmailAttachment = { name: string; make: () => Promise<Blob> };

/** Everything a caller knows about the email; the rest (names, addresses) comes from the server. */
export type EmailRequest = {
  kind: EmailKind;
  reservationId?: string | null | undefined;
  partyId?: string | null | undefined;
  /** an automatic draft from «الإيميلات» */
  draftId?: string | null | undefined;
  docRef?: string | undefined;
  /** per language: dates and names read differently in the English email */
  context?: EmailExtra | ((lang: "ar" | "en") => EmailExtra) | undefined;
  attachment?: EmailAttachment | null | undefined;
};

const fmtDay = (v: string) =>
  new Date(v).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function EmailComposer({
  req,
  onClose,
  onSent,
}: {
  req: EmailRequest;
  onClose: () => void;
  onSent?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const company = useCompany();
  const side = KIND_SIDE[req.kind];
  const q = useQuery(composeQuery(req.kind, side, req.reservationId ?? null, req.partyId ?? null));
  const d = q.data;
  const [lang, setLang] = useState<"ar" | "en">("ar");
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [edited, setEdited] = useState(false);
  const [withFile, setWithFile] = useState(!!req.attachment);
  const [save, setSave] = useState(true);
  const [busy, setBusy] = useState<"" | "send" | "off">("");
  const filled = useRef(false);

  const ctx: EmailContext = useMemo(() => {
    const extra = (typeof req.context === "function" ? req.context(lang) : req.context) ?? {};
    return {
      ...extra,
      kind: req.kind,
      lang,
      company: (lang === "en" ? company.name_en || company.name : company.name) || "",
      party: extra.party ?? d?.party?.name ?? "",
      individual: d?.party?.individual ?? false,
      ref: extra.ref ?? d?.ref ?? undefined,
      receiver: extra.receiver ?? d?.receiver ?? undefined,
      signature: (lang === "en" ? d?.settings?.signature_en : d?.settings?.signature_ar) || undefined,
      attached: withFile && !!req.attachment,
    };
  }, [req, lang, company, d, withFile]);

  // the first time the server answers: addresses + the text for this case
  useEffect(() => {
    if (!d || filled.current) return;
    filled.current = true;
    setTo(d.recipients.map((r) => r.email).join(", "));
    const t = emailText(ctx);
    setSubject(t.subject);
    setBody(t.body);
  }, [d, ctx]);

  // language / attachment changes rewrite the text while the employee hasn't touched it
  useEffect(() => {
    if (!filled.current || edited) return;
    const t = emailText(ctx);
    setSubject(t.subject);
    setBody(t.body);
  }, [ctx, edited]);

  const toList = readEmails(to);
  const ccList = readEmails(cc);
  const known = new Set((d?.recipients ?? []).map((r) => r.email));
  const fresh = toList.ok.filter((e) => !known.has(e));
  const party = d?.party ?? null;
  const problem =
    toList.ok.length === 0
      ? d && d.recipients.length === 0
        ? `مفيش إيميل متسجل لـ${party?.name ?? "الطرف ده"} — اكتبه في «إلى»`
        : "اكتب إيميل واحد على الأقل في «إلى»"
      : toList.bad.length || ccList.bad.length
        ? `الإيميل ده مكتوب غلط: ${[...toList.bad, ...ccList.bad][0]}`
        : subject.trim().length < 3
          ? "اكتب موضوع الإيميل"
          : body.trim().length < 10
            ? "اكتب نص الإيميل"
            : "";

  async function send() {
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy("send");
    try {
      let attachment: { name: string; blob: Blob } | null = null;
      if (withFile && req.attachment) {
        const blob = await req.attachment.make();
        if (blob.size > MAX_ATTACHMENT)
          throw new Error("الملف أكبر من 12 ميجا — قلّل الفترة أو ابعته من غير مرفق.");
        attachment = { name: attachmentName(req.attachment.name), blob };
      }
      if (save && party && fresh.length) {
        // saved first: the address stays even if the mail server refuses this time
        for (const e of fresh) await addPartyEmail(party.id, e);
      }
      await sendEmail({
        id: req.draftId ?? null,
        kind: req.kind,
        side,
        reservation_id: req.reservationId ?? null,
        party_id: req.partyId ?? party?.id ?? null,
        doc_ref: req.docRef ?? "",
        to: toList.ok,
        cc: ccList.ok,
        subject: subject.trim(),
        body,
        lang,
        attachment,
      });
      toast.success(`الإيميل اتبعت لـ ${toList.ok.join("، ")}`);
      void qc.invalidateQueries({ queryKey: emailKeys.all });
      onSent?.();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر إرسال الإيميل");
      void qc.invalidateQueries({ queryKey: emailKeys.all });
    } finally {
      setBusy("");
    }
  }

  async function unblock() {
    if (!party) return;
    setBusy("off");
    try {
      await setPartyOff(party.id, false);
      await q.refetch();
      toast.success("اتشال الإيقاف — الإيميلات هتوصله تاني");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy("");
    }
  }

  const dir = lang === "en" ? "ltr" : "rtl";
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="flex max-h-[94vh] w-[min(96vw,720px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="border-b px-5 py-3">
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Mail className="size-5 text-primary" /> إيميل — {KIND_LABEL[req.kind]}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {party ? (
              <>
                {side === "supplier" ? "للمورد" : "للعميل"}: <b>{party.name}</b>
                {ctx.ref ? <> · الحجز <span dir="ltr">{ctx.ref}</span></> : null}
              </>
            ) : q.isLoading ? (
              "بيحمّل…"
            ) : (
              "مفيش طرف معروف للإيميل ده"
            )}
          </DialogDescription>
        </div>

        {q.isLoading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> بيجهّز الإيميل…
          </div>
        ) : q.isError ? (
          <div className="p-6 text-sm text-bad">
            {q.error instanceof Error ? q.error.message : "تعذر تجهيز الإيميل"}
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-3 overflow-auto px-5 py-4">
            {d?.off && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <BellOff className="size-4 text-amber-700" />
                <span className="flex-1">
                  {party?.name} طالب ميوصلهوش إيميلات — الإرسال مقفول له.
                </span>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void unblock()}>
                  شيل الإيقاف
                </Button>
              </div>
            )}
            {d && d.sent.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <span>
                  اتبعت قبل كده:{" "}
                  {d.sent
                    .slice(0, 3)
                    .map((s) => `${fmtDay(s.sent_at)} لـ ${s.to.join("، ")}`)
                    .join(" · ")}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">اللغة</span>
              <div className="inline-flex rounded-lg border p-0.5 text-sm">
                {(["ar", "en"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    className={cn(
                      "rounded-md px-3 py-1",
                      lang === l ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                    )}
                    onClick={() => setLang(l)}
                  >
                    {l === "ar" ? "عربي" : "English"}
                  </button>
                ))}
              </div>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">إلى</span>
              <Input
                dir="ltr"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="name@company.com"
                className="h-9"
              />
              {d && d.recipients.length > 0 && (
                <span className="mt-1 flex flex-wrap gap-1">
                  {d.recipients.map((r) => (
                    <button
                      key={r.email}
                      type="button"
                      onClick={() =>
                        setTo((t) =>
                          readEmails(t).ok.includes(r.email) ? t : t ? `${t}, ${r.email}` : r.email,
                        )
                      }
                      className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
                      title={r.source}
                    >
                      <span dir="ltr">{r.email}</span>
                      {r.name ? ` · ${r.name}` : ""}
                    </button>
                  ))}
                </span>
              )}
              {party && fresh.length > 0 && (
                <label className="mt-1 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    checked={save}
                    onChange={(e) => setSave(e.target.checked)}
                  />
                  احفظ <span dir="ltr">{fresh.join("، ")}</span> عند {party.name} للمرات الجاية
                </label>
              )}
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">نسخة (CC) — اختياري</span>
              <Input dir="ltr" value={cc} onChange={(e) => setCc(e.target.value)} className="h-9" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">الموضوع</span>
              <Input
                dir={dir}
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setEdited(true);
                }}
                className="h-9"
              />
            </label>
            <label className="block">
              <span className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                نص الرسالة
                {edited && (
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => {
                      const t = emailText(ctx);
                      setSubject(t.subject);
                      setBody(t.body);
                      setEdited(false);
                    }}
                  >
                    رجّع النص الأصلي
                  </button>
                )}
              </span>
              <Textarea
                dir={dir}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setEdited(true);
                }}
                rows={12}
                className="text-sm leading-7"
              />
            </label>
            {req.attachment && (
              <label className="flex items-center gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={withFile}
                  onChange={(e) => setWithFile(e.target.checked)}
                />
                <Paperclip className="size-4 text-muted-foreground" />
                <span dir="ltr" className="truncate">
                  {attachmentName(req.attachment.name)}
                </span>
                <span className="ms-auto text-xs text-muted-foreground">بيتعمل PDF وقت الإرسال</span>
              </label>
            )}
            <p className="text-[11px] text-muted-foreground">
              بيطلع من إيميل الشركة بلوجو وبيانات الشركة. الرد بيرجع على{" "}
              <span dir="ltr">{d?.settings?.reply_to || company.email || "إيميل الشركة"}</span>.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
          <span className={cn("text-xs", problem ? "text-amber-700" : "text-muted-foreground")}>
            {problem || `هيتبعت لـ ${toList.ok.length} عنوان${ccList.ok.length ? ` + ${ccList.ok.length} نسخة` : ""}`}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={!!busy}>
              إلغاء
            </Button>
            <Button onClick={() => void send()} disabled={!!busy || !d || d.off}>
              {busy === "send" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Send className="size-4 rtl:-scale-x-100" />
              )}
              ابعت
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «إيميل» beside «واتساب» / «تنزيل PDF» in every document window. `auto` opens it at once (from the outbox). */
export function EmailButton({
  req,
  auto = false,
  disabled,
  onSent,
  className,
}: {
  req: EmailRequest;
  auto?: boolean | undefined;
  disabled?: boolean | undefined;
  onSent?: (() => void) | undefined;
  className?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const opened = useRef(false);
  useEffect(() => {
    if (auto && !disabled && !opened.current) {
      opened.current = true;
      // let the document render first: the PDF is taken from it
      const t = setTimeout(() => setOpen(true), 400);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [auto, disabled]);
  return (
    <>
      <Button
        variant="outline"
        className={className}
        disabled={disabled}
        onClick={() => setOpen(true)}
        title="يبعت المستند على إيميل العميل / المورد من إيميل الشركة"
      >
        <Mail className="size-4" /> إيميل
      </Button>
      {open && <EmailComposer req={req} onClose={() => setOpen(false)} onSent={onSent} />}
    </>
  );
}
