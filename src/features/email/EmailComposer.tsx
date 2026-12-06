// The email window: to whom (the addresses on file as chips, or typed and saved on the party), the text written
// for the case (greeting by company / authority / individual; follows the ticked attachments until edited),
// the PDFs (made when «افتح الإيميل» is pressed), then it opens in the EMPLOYEE'S OWN mailbox (Outlook / Gmail /
// the mail program, `eml.ts`) and he presses Send there (owner 2026-11-25: no company mailbox, no password).
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BellOff, Copy, LoaderCircle, Mail, Paperclip, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { logoUrl, useCompany } from "@/features/company/api";
import { cn } from "@/lib/utils";
import {
  addPartyEmail,
  composeQuery,
  emailKeys,
  logOpened,
  MAX_ATTACHMENTS,
  setPartyOff,
} from "./api";
import {
  brandedHtml,
  buildEml,
  emlFileName,
  gmailLink,
  MAILTO_MAX,
  mailtoLink,
  readWay,
  saveWay,
  WAY_LABEL,
  type MailWay,
} from "./eml";
import {
  attachmentName,
  emailText,
  KIND_LABEL,
  KIND_SIDE,
  readEmails,
  type DocName,
  type EmailContext,
  type EmailKind,
} from "./model";

export type EmailAttachment = {
  name: string;
  /** which paper it is (names it in the text) */
  doc?: DocName | undefined;
  /** ticked when the window opens (default yes) */
  checked?: boolean | undefined;
  make: () => Promise<Blob>;
};

export type EmailExtra = Partial<
  Omit<EmailContext, "kind" | "lang" | "company" | "signature" | "to">
>;

/** Everything a caller knows about the email; names and addresses come from the server. */
export type EmailRequest = {
  kind: EmailKind;
  reservationId?: string | null | undefined;
  partyId?: string | null | undefined;
  /** an email to a hotel (manifest, booking request): its own address goes first */
  hotelId?: string | null | undefined;
  docRef?: string | undefined;
  /** per language: dates and names read differently in the English email */
  context?: EmailExtra | ((lang: "ar" | "en") => EmailExtra) | undefined;
  attachments?: EmailAttachment[] | undefined;
};

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function copyText(t: string) {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    return false;
  }
}

const fmtDay = (v: string) =>
  new Date(v).toLocaleString("ar-EG", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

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
  const q = useQuery(
    composeQuery(
      req.kind,
      side,
      req.reservationId ?? null,
      req.partyId ?? null,
      req.hotelId ?? null,
    ),
  );
  const d = q.data;
  const files = req.attachments ?? [];
  const [lang, setLang] = useState<"ar" | "en">("ar");
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [edited, setEdited] = useState(false);
  const [picked, setPicked] = useState<boolean[]>(() => files.map((f) => f.checked !== false));
  const [save, setSave] = useState(true);
  const [busy, setBusy] = useState<"" | "send" | "off">("");
  const [way, setWay] = useState<MailWay>(readWay);
  const filled = useRef(false);

  // a paper that appeared after the window opened takes its own default
  const isOn = (i: number) => picked[i] ?? files[i]?.checked !== false;
  const chosen = files.filter((_, i) => isOn(i));
  const docsKey = chosen.map((f) => f.doc ?? "").join(",");

  const ctx: EmailContext = useMemo(() => {
    const extra = (typeof req.context === "function" ? req.context(lang) : req.context) ?? {};
    const docs = chosen.map((f) => f.doc).filter((x): x is DocName => !!x);
    return {
      ...extra,
      kind: req.kind,
      lang,
      company: (lang === "en" ? company.name_en || company.name : company.name) || "",
      to: {
        name: d?.party?.name ?? d?.hotel?.name ?? "",
        individual: d?.party?.individual ?? false,
        orgKind: d?.party?.org_kind ?? null,
        supplier: side === "supplier",
        hotel: side === "supplier" ? (d?.hotel?.name ?? null) : null,
      },
      ref: extra.ref ?? d?.ref ?? undefined,
      receiver: extra.receiver ?? d?.receiver ?? undefined,
      docs: docs.length ? docs : extra.docs,
      signature:
        (lang === "en" ? d?.settings?.signature_en : d?.settings?.signature_ar) || undefined,
    };
    // `chosen` is derived from `picked`; docsKey keeps the memo stable between renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req, lang, company, d, side, docsKey]);

  // the language last used for this hotel / party (owner 2026-12-06: the hotel may want English)
  const langKey = d ? `vx.email.lang.${d.hotel?.id ?? d.party?.id ?? "-"}` : null;
  const pickLang = (l: "ar" | "en") => {
    setLang(l);
    try {
      if (langKey) localStorage.setItem(langKey, l);
    } catch {
      /* storage may be unavailable */
    }
  };
  useEffect(() => {
    if (!langKey) return;
    try {
      const v = localStorage.getItem(langKey);
      if (v === "en" || v === "ar") setLang(v);
    } catch {
      /* storage may be unavailable */
    }
  }, [langKey]);

  // the first time the server answers: addresses + the text for this case
  useEffect(() => {
    if (!d || filled.current) return;
    filled.current = true;
    setTo(d.recipients.map((r) => r.email).join(", "));
    const t = emailText(ctx);
    setSubject(t.subject);
    setBody(t.body);
  }, [d, ctx]);

  // language / attachments change the text while the employee hasn't touched it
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
  const who = party?.name ?? d?.hotel?.name ?? "";
  const problem =
    toList.ok.length === 0
      ? d && d.recipients.length === 0
        ? `مفيش إيميل متسجل لـ${who || "الطرف ده"} — اكتبه في «إلى»`
        : "اكتب إيميل واحد على الأقل في «إلى»"
      : toList.bad.length || ccList.bad.length
        ? `الإيميل ده مكتوب غلط: ${[...toList.bad, ...ccList.bad][0]}`
        : files.length > 0 && chosen.length === 0
          ? "اختار مستند واحد على الأقل"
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
    saveWay(way);
    // Gmail opens in a new tab: the tab is opened now (a click), the address is set once the PDFs are ready
    const tab = way === "gmail" ? window.open("about:blank", "_blank") : null;
    setBusy("send");
    try {
      const files: { name: string; blob: Blob }[] = [];
      for (const f of chosen) files.push({ name: attachmentName(f.name), blob: await f.make() });
      const bytes = files.reduce((n, f) => n + f.blob.size, 0);
      if (bytes > MAX_ATTACHMENTS)
        throw new Error("المرفقات أكبر من 15 ميجا — ابعت مستندات أقل في الإيميل الواحد.");
      if (save && party && fresh.length) {
        for (const e of fresh) await addPartyEmail(party.id, e);
      }
      const bcc = readEmails(d?.settings?.bcc ?? "").ok;
      // checks (rights, addresses, «no emails») + the record, before anything opens
      await logOpened({
        kind: req.kind,
        side,
        reservation_id: req.reservationId ?? null,
        party_id: req.partyId ?? party?.id ?? null,
        hotel_id: req.hotelId ?? d?.hotel?.id ?? null,
        doc_ref: req.docRef ?? "",
        to: toList.ok,
        cc: ccList.ok,
        subject: subject.trim(),
        body,
        lang,
        attachments: files.map((f) => f.name),
        bytes,
        way,
      });

      if (way === "outlook") {
        const html = brandedHtml(
          {
            name: company.name ?? "",
            name_en: company.name_en ?? "",
            legal_name: company.legal_name ?? "",
            brand_color: company.brand_color ?? "",
            phone: company.phone ?? "",
            email: company.email ?? "",
            website: company.website ?? "",
            address: company.address ?? "",
            logo: logoUrl(company.logo_path),
          },
          body,
          lang,
        );
        const eml = buildEml({
          to: toList.ok,
          cc: ccList.ok,
          bcc,
          subject: subject.trim(),
          text: body,
          html,
          attachments: await Promise.all(
            files.map(async (f) => ({
              name: f.name,
              bytes: new Uint8Array(await f.blob.arrayBuffer()),
            })),
          ),
        });
        download(new Blob([eml], { type: "message/rfc822" }), emlFileName(subject.trim()));
        toast.success(
          "الإيميل نزل جاهز — افتح الملف اللي نزل، هيفتح في Outlook بالمرفقات، ودوس Send",
          {
            duration: 12_000,
          },
        );
      } else {
        // the PDFs download to drag into the email
        for (const f of files) {
          download(f.blob, f.name);
          await pause(400);
        }
        if (way === "gmail") {
          const url = gmailLink(toList.ok, ccList.ok, bcc, subject.trim(), body);
          if (tab) tab.location.href = url;
          else window.open(url, "_blank");
        } else {
          const full = mailtoLink(toList.ok, ccList.ok, bcc, subject.trim(), body);
          const short = full.length > MAILTO_MAX;
          if (short) await copyText(body);
          window.location.href = short
            ? mailtoLink(toList.ok, ccList.ok, bcc, subject.trim(), null)
            : full;
          if (short)
            toast.info("النص طويل — اتنسخ، الصقه في الإيميل (Ctrl + V)", { duration: 12_000 });
        }
        toast.success(
          files.length
            ? `الإيميل اتفتح — اسحب ${files.length === 1 ? "الملف اللي نزل" : `الـ ${files.length} ملفات اللي نزلوا`} للإيميل ودوس إرسال`
            : "الإيميل اتفتح — دوس إرسال",
          { duration: 12_000 },
        );
      }
      void qc.invalidateQueries({ queryKey: emailKeys.all });
      onSent?.();
      onClose();
    } catch (e) {
      tab?.close();
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الإيميل");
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
            {who ? (
              <>
                {side === "supplier" ? "للمورد" : "للعميل"}: <b>{who}</b>
                {ctx.ref ? (
                  <>
                    {" "}
                    · الحجز <span dir="ltr">{ctx.ref}</span>
                  </>
                ) : null}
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
                <span className="flex-1">{who} طالب ميوصلهوش إيميلات — الإرسال مقفول له.</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!busy}
                  onClick={() => void unblock()}
                >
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
                    .map((s) => `${fmtDay(s.sent_at)} — ${s.subject}`)
                    .join(" · ")}
                </span>
              </div>
            )}

            {files.length > 0 && (
              <fieldset className="rounded-lg border bg-muted/30 p-3">
                <legend className="px-1 text-xs text-muted-foreground">المرفقات</legend>
                <div className="space-y-1.5">
                  {files.map((f, i) => (
                    <label key={f.name + i} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--primary)]"
                        checked={isOn(i)}
                        onChange={(e) =>
                          setPicked(files.map((_, j) => (j === i ? e.target.checked : isOn(j))))
                        }
                      />
                      <Paperclip className="size-4 text-muted-foreground" />
                      <span dir="auto" className="truncate">
                        {attachmentName(f.name)}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  الملفات بتتعمل PDF من نفس المستندات اللي في السيستم.
                </p>
              </fieldset>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">لغة الإيميل</span>
              <div className="inline-flex rounded-lg border p-0.5 text-sm">
                {(["ar", "en"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    className={cn(
                      "rounded-md px-3 py-1",
                      lang === l
                        ? "bg-primary-solid text-primary-foreground"
                        : "text-muted-foreground",
                    )}
                    onClick={() => pickLang(l)}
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
            </label>
            {party && fresh.length > 0 && (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={save}
                  onChange={(e) => setSave(e.target.checked)}
                />
                احفظ <span dir="ltr">{fresh.join("، ")}</span> عند {party.name} للمرات الجاية
              </label>
            )}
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
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">يتفتح في:</span>
                <div className="inline-flex rounded-lg border bg-background p-0.5 text-sm">
                  {(["outlook", "gmail", "mailto"] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      className={cn(
                        "rounded-md px-3 py-1",
                        way === w
                          ? "bg-primary-solid text-primary-foreground"
                          : "text-muted-foreground",
                      )}
                      onClick={() => setWay(w)}
                    >
                      {WAY_LABEL[w]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="ms-auto inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  onClick={() =>
                    void copyText(`${subject.trim()}\n\n${body}`).then((ok) =>
                      ok ? toast.success("الموضوع والنص اتنسخوا") : toast.error("تعذر النسخ"),
                    )
                  }
                >
                  <Copy className="size-3" /> انسخ النص
                </button>
              </div>
              <p className="text-[11px] leading-5 text-muted-foreground">
                {way === "outlook"
                  ? "بينزل ملف إيميل جاهز: افتحه يفتح في Outlook من إيميلك إنت، والعنوان والنص والمرفقات متركبين — تراجعه وتدوس Send."
                  : way === "gmail"
                    ? "بيفتح Gmail من حسابك في تاب جديدة بالعنوان والنص، والـ PDF بينزل تسحبه للإيميل وتدوس إرسال."
                    : "بيفتح برنامج الإيميل اللي على جهازك (أو الويب ميل لو المتصفح مربوط بيه) بالعنوان والنص، والـ PDF بينزل تسحبه للإيميل."}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
          <span className={cn("text-xs", problem ? "text-amber-700" : "text-muted-foreground")}>
            {problem ||
              `لـ ${toList.ok.length} عنوان${ccList.ok.length ? ` + ${ccList.ok.length} نسخة` : ""}${chosen.length ? ` ومعاه ${chosen.length} مرفق` : ""} — من إيميلك إنت`}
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
              افتح الإيميل في {WAY_LABEL[way]}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «إيميل» beside «واتساب» / «تنزيل PDF» in a document window. */
export function EmailButton({
  req,
  disabled,
  onSent,
  className,
  label = "إيميل",
  size,
  variant = "outline",
}: {
  req: EmailRequest;
  disabled?: boolean | undefined;
  onSent?: (() => void) | undefined;
  className?: string | undefined;
  label?: string | undefined;
  size?: "sm" | "default" | undefined;
  variant?: "outline" | "default" | "ghost" | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        disabled={disabled}
        onClick={() => setOpen(true)}
        title="يجهّز الإيميل للعميل / المورد ويفتحه في إيميلك إنت"
      >
        <Mail className="size-4" /> {label}
      </Button>
      {open && <EmailComposer req={req} onClose={() => setOpen(false)} onSent={onSent} />}
    </>
  );
}
