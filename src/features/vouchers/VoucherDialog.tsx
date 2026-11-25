// «الفاوتشر» of a booking line or of the whole trip: the issued voucher (current version) with its
// history, delivery (PDF / print / WhatsApp / e-mail / verification link), reissue after changes and
// cancel; or the issue form with a live preview when there is none yet (owner, 2026-11-15).
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  Copy,
  Download,
  FilePlus2,
  History,
  LoaderCircle,
  Mail,
  MessageCircle,
  Printer,
  RefreshCw,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox } from "@/components/app/ui";
import { EmailButton } from "@/features/email/EmailComposer";
import { bookingContext } from "@/features/email/context";
import { useCompany } from "@/features/company/api";
import { detailQuery, type BookingDetail } from "@/features/hotel-bookings/api";
import { readDocs, type DocFile } from "@/features/booking-docs/api";
import { buildPack } from "@/features/booking-docs/pack";
import { downloadBlob, openBlob, shareOnWhatsApp } from "@/features/documents/pdf";
import {
  cancelVoucher,
  getVoucher,
  issueVoucher,
  logVoucher,
  voucherKeys,
  voucherListQuery,
  voucherPreviewQuery,
  voucherSettingsQuery,
} from "./api";
import {
  EVENT_TEXT,
  EXTRA_FIELDS,
  EXTRA_LABEL,
  KIND_SHORT,
  STATUS,
  TERM_KEYS,
  TERM_TITLE,
  dateTimeText,
  kindChoices,
  linesOf,
  verifyUrl,
  voucherFileName,
  voucherMessage,
  voucherNumber,
  type Lang,
  type Terms,
  type VExtras,
  type Voucher,
  type VoucherKind,
} from "./model";
import { PAGE_W, VoucherSheet } from "./VoucherSheet";
import { pagesToPdf } from "./pdf";

type Scope = "service" | "trip";

/** Scales the A4 pages down to the frame without changing their layout. */
function Scaled({ children }: { children: React.ReactNode }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [inner, setInner] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.7);
  const [h, setH] = useState(1123);
  useLayoutEffect(() => {
    if (!frame) return;
    const fit = () => setScale(Math.min(1, (frame.clientWidth - 16) / PAGE_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [frame]);
  useEffect(() => {
    if (!inner) return;
    const m = () => setH(inner.offsetHeight);
    m();
    const ro = new ResizeObserver(m);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [inner]);
  return (
    <div ref={setFrame} className="w-full">
      <div
        className="mx-auto overflow-hidden"
        style={{ width: PAGE_W * scale, height: h * scale }}
        dir="ltr"
      >
        <div
          ref={setInner}
          style={{ width: PAGE_W, transform: `scale(${scale})`, transformOrigin: "top left" }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function StatusChip({ v }: { v: Pick<Voucher, "status"> }) {
  const s = STATUS[v.status];
  return (
    <span
      className="rounded-md border px-2 py-0.5 text-xs font-bold"
      style={{ borderColor: s.tone, color: s.tone }}
    >
      {s.ar}
    </span>
  );
}

export function VoucherDialog({
  reservationId,
  whole = false,
  email,
  onClose,
}: {
  reservationId: string;
  /** open on the whole-trip voucher */
  whole?: boolean;
  /** opened from «الإيميلات» */
  email?:
    | { draftId?: string | null | undefined; docRef?: string | undefined; auto?: boolean | undefined }
    | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const company = useCompany();
  const settings = useQuery(voucherSettingsQuery).data;
  const list = useQuery(voucherListQuery(reservationId));
  const [scope, setScope] = useState<Scope>(whole ? "trip" : "service");
  const [mode, setMode] = useState<"view" | "issue">("view");
  const [shownId, setShownId] = useState<string | null>(null);
  const [pages, setPages] = useState<HTMLDivElement[]>([]);
  const [busy, setBusy] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");

  const L = list.data;
  const effScope: Scope = scope === "trip" && L && !L.has_trip ? "service" : scope;
  const history = L ? (effScope === "trip" ? L.trip : L.service) : [];
  const current = history.find((v) => v.is_current) ?? null;
  const showId = shownId && history.some((v) => v.id === shownId) ? shownId : (current?.id ?? null);
  const full = useQuery({
    queryKey: ["vouchers", "get", showId],
    queryFn: () => getVoucher(showId!),
    enabled: !!showId && mode === "view",
  });
  // no voucher yet → straight to the issue form
  const issuing = mode === "issue" || (L != null && !current);

  // the booking lines behind it (for the customer's phone and the suppliers' papers)
  const ids = useMemo(() => {
    const d = full.data;
    return d ? [...new Set(linesOf(d).map((l) => l.reservation_id))] : [reservationId];
  }, [full.data, reservationId]);
  const details = useQueries({ queries: ids.map((id) => detailQuery(id)) });
  const papers: DocFile[] = details.flatMap(
    (q) => readDocs(q.data?.docs)?.files.filter((f) => f.doc_kind === "result") ?? [],
  );
  const phone =
    details[0]?.data?.customer.phone ?? linesOf(full.data ?? {}).at(0)?.customer.phone ?? "";
  const [withPapers, setWithPapers] = useState(true);

  const refresh = () => qc.invalidateQueries({ queryKey: voucherKeys.all });

  async function blob(v: Voucher) {
    const head = await pagesToPdf(pages);
    if (!withPapers || !papers.length || v.status === "cancelled") return head;
    const { blob: b, skipped } = await buildPack(head, papers);
    if (skipped.length) toast.warning(`ملفات متضافتش: ${skipped.join("، ")}`);
    return b;
  }
  async function deliver(kind: "pdf" | "print" | "whatsapp" | "email" | "copy_link") {
    const v = full.data;
    if (!v) return;
    setBusy(kind);
    try {
      const name = voucherFileName(v);
      const msg = voucherMessage(v, company.name);
      const link = verifyUrl(v.token);
      if (kind === "copy_link") {
        await navigator.clipboard.writeText(link);
        toast.success("رابط التحقق اتنسخ");
      } else {
        const b = await blob(v);
        if (kind === "pdf") downloadBlob(b, name);
        else if (kind === "print") openBlob(b);
        else if (kind === "whatsapp") {
          const r = await shareOnWhatsApp(b, name, `${msg}\n${link}`, phone);
          if (r === "downloaded")
            toast.success("الملف اتنزل — اسحبه في محادثة الواتساب اللي اتفتحت", { duration: 7000 });
        } else {
          // no mail account yet: the PDF downloads and the mail app opens with the message ready
          downloadBlob(b, name);
          const subject = `${v.lang === "en" ? "Voucher" : "فاوتشر"} ${voucherNumber(v, v.lang)}`;
          window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${msg}\n\n${link}`)}`;
          toast.success("الملف اتنزل — أرفقه في الإيميل اللي اتفتح", { duration: 7000 });
        }
      }
      await logVoucher(v.id, kind === "email" ? "pdf" : kind);
      void refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy("");
    }
  }

  async function doCancel() {
    if (!current?.id) return;
    setBusy("cancel");
    try {
      await cancelVoucher(current.id, reason);
      toast.success("الفاوتشر اتلغى");
      setCancelling(false);
      setReason("");
      await refresh();
      await qc.invalidateQueries({ queryKey: ["vouchers", "get"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الإلغاء");
    } finally {
      setBusy("");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[95vh] w-[min(97vw,1180px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div className="min-w-0">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Ticket className="size-5 text-primary" /> الفاوتشر
              {current && !issuing && (
                <span className="text-muted-foreground" dir="ltr">
                  {voucherNumber(current, "ar")}
                </span>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs">
              مستند رسمي للفندق ومقدّم الخدمة — مفيهوش أي أسعار أو حالة دفع.
            </DialogDescription>
          </div>
          {L?.has_trip && (
            <div className="inline-flex rounded-lg border p-0.5 text-sm">
              {(["service", "trip"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setScope(s);
                    setMode("view");
                    setShownId(null);
                  }}
                  className={`rounded-md px-3 py-1 ${effScope === s ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {s === "service" ? "الخدمة دي" : "الرحلة كلها"}
                </button>
              ))}
            </div>
          )}
        </div>

        {list.error ? (
          <div className="p-5">
            <ErrorBox error={list.error} />
          </div>
        ) : !L ? (
          <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> بنحمّل الفاوتشرات…
          </p>
        ) : issuing ? (
          <IssuePane
            key={`${effScope}-${current?.id ?? "new"}`}
            reservationId={reservationId}
            scope={effScope}
            canIssue={L.can_issue}
            defaultKind={effScope === "trip" ? "package" : L.default_kind}
            defaultLang={current?.lang ?? settings?.default_lang ?? L.default_lang}
            base={current}
            emergency={settings?.emergency_phone ?? ""}
            onCancel={current ? () => setMode("view") : onClose}
            onDone={async (v) => {
              await refresh();
              setShownId(v.id);
              setMode("view");
            }}
          />
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[320px_1fr]">
            <aside className="min-h-0 space-y-4 overflow-y-auto border-b p-4 md:border-b-0 md:border-e">
              {current && (
                <div className="space-y-2 rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold" dir="ltr">
                      {voucherNumber(current, "ar")}
                    </div>
                    <StatusChip v={current} />
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {KIND_SHORT[current.kind]} · {current.lang === "en" ? "إنجليزي" : "عربي"} ·{" "}
                    {current.auto ? "اتصدر لوحده" : `أصدره ${current.issued_by ?? "—"}`} ·{" "}
                    {dateTimeText(current.issued_at, "ar")}
                  </div>
                  {current.outdated && (
                    <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      الحجز اتعدّل بعد الفاوتشر ده — طلّع نسخة جديدة عشان الفندق يشوف آخر بيانات.
                    </div>
                  )}
                  {current.status === "cancelled" && current.cancel_reason && (
                    <div className="rounded-lg bg-destructive/10 p-2 text-xs text-destructive">
                      اتلغى: {current.cancel_reason}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <Button
                  onClick={() => deliver("whatsapp")}
                  disabled={!!busy || !full.data}
                  className="bg-[#1FA855] text-white hover:bg-[#178a45]"
                >
                  {busy === "whatsapp" ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <MessageCircle className="size-4" />
                  )}
                  واتساب
                </Button>
                <Button
                  variant="outline"
                  onClick={() => deliver("pdf")}
                  disabled={!!busy || !full.data}
                >
                  {busy === "pdf" ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Download className="size-4" />
                  )}
                  PDF
                </Button>
                <Button
                  variant="outline"
                  onClick={() => deliver("print")}
                  disabled={!!busy || !full.data}
                >
                  {busy === "print" ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Printer className="size-4" />
                  )}
                  طباعة
                </Button>
                {full.data ? (
                  <EmailButton
                    auto={!!email?.auto && full.data.status !== "cancelled"}
                    disabled={!!busy || pages.length === 0}
                    req={{
                      kind: "voucher",
                      reservationId,
                      partyId: details[0]?.data?.customer.id ?? null,
                      draftId: email?.draftId ?? null,
                      docRef: email?.docRef ?? full.data.number,
                      context: (lang) => {
                        const v = full.data!;
                        const mine = details.map((x) => x.data).filter((x): x is BookingDetail => !!x);
                        const base = mine[0] ? bookingContext(mine[0], mine.length > 1 ? mine : null)(lang) : {};
                        return { ...base, docNo: voucherNumber(v, lang), link: verifyUrl(v.token) };
                      },
                      attachment: { name: voucherFileName(full.data), make: () => blob(full.data!) },
                    }}
                  />
                ) : (
                  <Button variant="outline" disabled>
                    <Mail className="size-4" /> إيميل
                  </Button>
                )}
                <Button
                  variant="ghost"
                  className="col-span-2"
                  onClick={() => deliver("copy_link")}
                  disabled={!!busy || !full.data}
                >
                  <Copy className="size-4" /> انسخ رابط التحقق
                </Button>
              </div>
              {papers.length > 0 && (
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={withPapers}
                    onChange={(e) => setWithPapers(e.target.checked)}
                  />
                  أرفق ورق المورد بعد الفاوتشر ({papers.length})
                </label>
              )}

              {L.can_issue && current && current.status !== "cancelled" && (
                <div className="grid grid-cols-2 gap-2 border-t pt-3">
                  <Button
                    variant={current.outdated ? "default" : "outline"}
                    onClick={() => setMode("issue")}
                  >
                    <RefreshCw className="size-4" /> نسخة جديدة
                  </Button>
                  <Button
                    variant="outline"
                    className="text-destructive"
                    onClick={() => setCancelling((x) => !x)}
                  >
                    <Ban className="size-4" /> إلغاء
                  </Button>
                </div>
              )}
              {L.can_issue && current?.status === "cancelled" && (
                <Button className="w-full" onClick={() => setMode("issue")}>
                  <FilePlus2 className="size-4" /> طلّع فاوتشر جديد
                </Button>
              )}
              {cancelling && (
                <div className="space-y-2 rounded-xl border border-destructive/40 p-3">
                  <p className="text-xs">الفندق اللي يمسح الكود هيشوف إن الفاوتشر ملغي.</p>
                  <Input
                    placeholder="سبب الإلغاء"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <Button
                    variant="destructive"
                    className="w-full"
                    disabled={busy === "cancel" || reason.trim().length < 3}
                    onClick={doCancel}
                  >
                    {busy === "cancel" && <LoaderCircle className="size-4 animate-spin" />} الغي
                    الفاوتشر
                  </Button>
                </div>
              )}

              <div className="border-t pt-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <History className="size-4" /> النسخ والسجل
                </p>
                <ul className="space-y-2">
                  {history.map((v) => (
                    <li key={v.id}>
                      <button
                        type="button"
                        onClick={() => setShownId(v.id)}
                        className={`w-full rounded-lg border p-2 text-start text-xs ${v.id === showId ? "border-primary bg-primary/5" : ""}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <b>نسخة {v.version}</b>
                          <StatusChip v={v} />
                        </div>
                        <ul className="mt-1 space-y-0.5 text-muted-foreground">
                          {v.events.slice(0, 6).map((e, i) => (
                            <li key={i}>
                              {EVENT_TEXT[e.event] ?? e.event}
                              {e.note ? ` (${e.note})` : ""} · {e.by ?? "—"} ·{" "}
                              {dateTimeText(e.at, "ar")}
                            </li>
                          ))}
                        </ul>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
            <div className="min-h-0 overflow-auto bg-muted/60 p-3 sm:p-5">
              {full.error ? (
                <ErrorBox error={full.error} />
              ) : !full.data ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" /> بنجهّز الفاوتشر…
                </p>
              ) : (
                <Scaled>
                  <VoucherSheet
                    voucher={full.data}
                    company={company}
                    emergency={settings?.emergency_phone ?? ""}
                    pagesRef={setPages}
                  />
                </Scaled>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------

function IssuePane({
  reservationId,
  scope,
  canIssue,
  defaultKind,
  defaultLang,
  base,
  emergency,
  onCancel,
  onDone,
}: {
  reservationId: string;
  scope: Scope;
  canIssue: boolean;
  defaultKind: VoucherKind;
  defaultLang: Lang;
  /** the current version (a reissue starts from its choices) */
  base: Voucher | null;
  emergency: string;
  onCancel: () => void;
  onDone: (v: Voucher) => void;
}) {
  const company = useCompany();
  const whole = scope === "trip";
  const [kind, setKind] = useState<VoucherKind>(base?.kind ?? defaultKind);
  const [lang, setLang] = useState<Lang>(defaultLang);
  const [extras, setExtras] = useState<VExtras>(() => {
    const { terms_override: _t, ...rest } = base?.extras ?? {};
    return rest;
  });
  const [override, setOverride] = useState<Terms>(() => base?.extras?.terms_override ?? {});
  const [openTerms, setOpenTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const termsArg = Object.keys(override).length ? override : null;
  const preview = useQuery(
    voucherPreviewQuery(reservationId, whole, whole ? null : kind, lang, termsArg),
  );
  // the defaults for this kind and language (what an empty box falls back to)
  const defaults =
    useQuery(voucherPreviewQuery(reservationId, whole, whole ? null : kind, lang, null)).data
      ?.terms ?? {};
  const shown: Voucher | null = preview.data
    ? { ...preview.data, extras: { ...extras, terms_override: override }, events: [] }
    : null;
  const fields = EXTRA_FIELDS[whole ? "package" : kind];
  const choices = whole ? (["package"] as VoucherKind[]) : kindChoices(defaultKind);

  async function issue() {
    setBusy(true);
    try {
      const v = await issueVoucher({
        reservation: reservationId,
        whole,
        kind: whole ? null : kind,
        lang,
        extras,
        terms: termsArg,
      });
      toast.success(
        v.version > 1 ? `نسخة ${v.version} من ${v.number} اتصدرت` : `الفاوتشر ${v.number} اتصدر`,
      );
      onDone(v);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الإصدار");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[360px_1fr]">
      <aside className="min-h-0 space-y-4 overflow-y-auto border-b p-4 md:border-b-0 md:border-e">
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted-foreground">نوع الفاوتشر</p>
          <div className="flex flex-wrap gap-1.5">
            {choices.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded-full border px-3 py-1 text-sm ${(whole ? "package" : kind) === k ? "border-primary bg-primary text-primary-foreground" : ""}`}
              >
                {KIND_SHORT[k]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted-foreground">اللغة</p>
          <div className="inline-flex rounded-lg border p-0.5 text-sm">
            {(["ar", "en"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`rounded-md px-4 py-1 ${lang === l ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                {l === "ar" ? "عربي" : "English"}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-muted-foreground">
            بيانات على الفاوتشر (اختياري)
          </p>
          {fields.map((f) =>
            f === "special_requests" ||
            f === "instructions" ||
            f === "included" ||
            f === "excluded" ? (
              <label key={f} className="block text-sm">
                {EXTRA_LABEL[f as keyof typeof EXTRA_LABEL]}
                <Textarea
                  rows={2}
                  value={(extras[f] as string) ?? ""}
                  onChange={(e) => setExtras((x) => ({ ...x, [f]: e.target.value }))}
                />
              </label>
            ) : (
              <label key={f} className="block text-sm">
                {EXTRA_LABEL[f as keyof typeof EXTRA_LABEL]}
                <Input
                  value={(extras[f] as string) ?? ""}
                  onChange={(e) => setExtras((x) => ({ ...x, [f]: e.target.value }))}
                />
              </label>
            ),
          )}
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={!!extras.show_phone}
              onChange={(e) => setExtras((x) => ({ ...x, show_phone: e.target.checked }))}
            />
            اكتب رقم تليفون العميل على الفاوتشر
          </label>
        </div>
        <div className="rounded-xl border">
          <button
            type="button"
            className="flex w-full items-center justify-between p-3 text-sm font-semibold"
            onClick={() => setOpenTerms((x) => !x)}
          >
            الشروط والأحكام للحجز ده
            <span className="text-xs font-normal text-muted-foreground">
              {Object.keys(override).length
                ? `${Object.keys(override).length} متعدّلة`
                : "الافتراضي"}
            </span>
          </button>
          {openTerms && (
            <div className="space-y-2.5 border-t p-3">
              <p className="text-xs text-muted-foreground">
                الافتراضي بييجي من «إعدادات الفاوتشر». أي حاجة تكتبها هنا بتتغير للحجز ده بس.
              </p>
              {TERM_KEYS.map((k) => (
                <label key={k} className="block text-sm">
                  {TERM_TITLE[k].ar}
                  <Textarea
                    rows={2}
                    dir={lang === "en" ? "ltr" : "rtl"}
                    placeholder={defaults[k] ?? ""}
                    value={override[k] ?? ""}
                    onChange={(e) =>
                      setOverride((o) => {
                        const n = { ...o };
                        if (e.target.value.trim()) n[k] = e.target.value;
                        else delete n[k];
                        return n;
                      })
                    }
                  />
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="sticky bottom-0 -mx-4 flex gap-2 border-t bg-background px-4 pt-3">
          <Button className="flex-1" disabled={!canIssue || busy || !preview.data} onClick={issue}>
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            {base ? `اصدر نسخة ${base.version + 1}` : "اصدر الفاوتشر"}
          </Button>
          <Button variant="outline" onClick={onCancel}>
            رجوع
          </Button>
        </div>
        {!canIssue && <p className="text-xs text-destructive">إصدار الفاوتشر لفريق الحجوزات بس.</p>}
      </aside>
      <div className="min-h-0 overflow-auto bg-muted/60 p-3 sm:p-5">
        {preview.error ? (
          <ErrorBox error={preview.error} />
        ) : !shown ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> بنجهّز المعاينة…
          </p>
        ) : (
          <Scaled>
            <VoucherSheet voucher={shown} company={company} emergency={emergency} draft />
          </Scaled>
        )}
      </div>
    </div>
  );
}
