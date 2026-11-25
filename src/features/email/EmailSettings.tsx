// «إعدادات الإيميل»: where replies go, a copy for the company, the signature, and which events prepare a draft.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox } from "@/components/app/ui";
import { emailKeys, emailSettingsQuery, saveEmailSettings } from "./api";
import { AUTO_KINDS, AUTO_WHEN, KIND_LABEL, type EmailKind } from "./model";

export function EmailSettingsDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery(emailSettingsQuery);
  const s = q.data;
  const [replyTo, setReplyTo] = useState("");
  const [bcc, setBcc] = useState("");
  const [sigAr, setSigAr] = useState("");
  const [sigEn, setSigEn] = useState("");
  const [kinds, setKinds] = useState<EmailKind[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!s) return;
    setReplyTo(s.reply_to);
    setBcc(s.bcc);
    setSigAr(s.signature_ar);
    setSigEn(s.signature_en);
    setKinds(s.auto_kinds);
  }, [s]);
  const can = !!s?.can_edit;

  async function save() {
    setBusy(true);
    try {
      await saveEmailSettings({
        reply_to: replyTo.trim(),
        bcc: bcc.trim(),
        signature_ar: sigAr,
        signature_en: sigEn,
        auto_kinds: kinds,
      });
      toast.success("الإعدادات اتحفظت");
      void qc.invalidateQueries({ queryKey: emailKeys.all });
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] w-[min(96vw,640px)] max-w-none overflow-auto sm:max-w-none">
        <DialogTitle>إعدادات الإيميل</DialogTitle>
        <DialogDescription>
          الإيميلات بتطلع من إيميل الشركة اللي على السيرفر بلوجو وبيانات الشركة (من «إعدادات الشركة»).
          {!can && " — بتقراها بس، التعديل للي معاه صلاحية إعدادات النظام."}
        </DialogDescription>
        {q.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> بيحمّل…
          </p>
        ) : q.isError ? (
          <ErrorBox error={q.error} />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs text-muted-foreground">الرد يرجع على</span>
                <Input dir="ltr" value={replyTo} disabled={!can} onChange={(e) => setReplyTo(e.target.value)} placeholder="reservation@…" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-muted-foreground">نسخة مخفية من كل إيميل لـ (BCC)</span>
                <Input dir="ltr" value={bcc} disabled={!can} onChange={(e) => setBcc(e.target.value)} placeholder="archive@…" />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">
                التوقيع بالعربي (فاضي = «مع خالص التحية والتقدير» + اسم الشركة)
              </span>
              <Textarea value={sigAr} disabled={!can} onChange={(e) => setSigAr(e.target.value)} rows={3} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Signature (English)</span>
              <Textarea dir="ltr" value={sigEn} disabled={!can} onChange={(e) => setSigEn(e.target.value)} rows={3} />
            </label>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">السيستم يجهّز إيميل لوحده لما…</legend>
              <div className="space-y-1.5">
                {AUTO_KINDS.map((k) => (
                  <label key={k} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-[var(--primary)]"
                      disabled={!can}
                      checked={kinds.includes(k)}
                      onChange={(e) =>
                        setKinds((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))
                      }
                    />
                    <span>
                      <b>{KIND_LABEL[k]}</b>
                      {AUTO_WHEN[k] ? <span className="text-muted-foreground"> — {AUTO_WHEN[k]}</span> : null}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {can ? "إلغاء" : "قفل"}
          </Button>
          {can && (
            <Button onClick={() => void save()} disabled={busy}>
              {busy && <LoaderCircle className="size-4 animate-spin" />}
              احفظ
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
