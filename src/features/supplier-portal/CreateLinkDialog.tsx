// «إنشاء لينك» beside «تنزيل PDF» on the supplier's statement (owner 2026-12-08): the link shows exactly this
// statement (the same `SupplierView` the PDF draws), fixed at the moment it is made — and on the customer's, the
// same way (`CustomerView`, owner 2026-12-08).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Link2, LoaderCircle, MessageCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { waNumber } from "@/features/documents/model";
import { isCustomerView, type PartyView } from "@/features/statements/customer-paper";
import { createPortalLink, portalLinksQuery, replacePortalLink } from "./api";
import {
  EXPIRY,
  expiryAt,
  portalSnapshot,
  portalUrl,
  type ExpiryKey,
  type PortalCompany,
} from "./model";

const when = (s: string) =>
  new Date(s).toLocaleString("ar-EG", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export function CreateLinkButton(props: {
  view: PartyView;
  company: PortalCompany;
  party: { id: string; name: string; phone?: string | null };
  period: { from: string | null; to: string | null };
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
        title={`لينك آمن ${isCustomerView(props.view) ? "للعميل" : "للمورد"} يشوف فيه الكشف ده`}
      >
        <Link2 className="size-4" /> إنشاء لينك
      </Button>
      {open && <CreateLinkDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function CreateLinkDialog({
  view,
  company,
  party,
  period,
  onClose,
}: {
  view: PartyView;
  company: PortalCompany;
  party: { id: string; name: string; phone?: string | null };
  period: { from: string | null; to: string | null };
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const side = isCustomerView(view) ? "customer" : "supplier";
  const who = side === "customer" ? "العميل" : "المورد";
  const [key, setKey] = useState<ExpiryKey>("7d");
  const [custom, setCustom] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ url: string; expires_at: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const links = useQuery(portalLinksQuery(party.id, side));
  const live = (links.data ?? []).filter(
    (l) => l.state === "active" && l.currency === view.currency,
  );
  const at = expiryAt(key, custom);

  async function make(replace?: string) {
    if (!at) return;
    setBusy(true);
    try {
      const snapshot = portalSnapshot(view, company);
      const r = replace
        ? await replacePortalLink({ side, id: replace, expiresAt: at, snapshot, ...period })
        : await createPortalLink({
            side,
            party: party.id,
            currency: view.currency,
            ...period,
            expiresAt: at,
            snapshot,
            note,
          });
      setMade({ url: portalUrl(window.location.origin, r.token), expires_at: r.expires_at });
      void qc.invalidateQueries({ queryKey: ["supplier-portal"] });
      toast.success(replace ? "اتعمل لينك جديد — القديم وقف" : "اللينك جاهز");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر إنشاء اللينك");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("انسخ اللينك بإيدك");
    }
  }
  const waText = made
    ? `أهلاً ${party.name}، ده لينك كشف حسابكم${side === "supplier" ? " كمورد" : ""} من ${company.name} (رقم ${view.number}). اللينك شغال لحد ${when(made.expires_at)}:\n${made.url}`
    : "";
  const wa = `https://wa.me/${waNumber(party.phone ?? "")}?text=${encodeURIComponent(waText)}`;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="flex items-center gap-2">
          <Link2 className="size-5 text-primary" /> لينك كشف الحساب{" "}
          {side === "customer" ? "للعميل" : "للمورد"}
        </DialogTitle>
        <DialogDescription className="text-xs leading-6">
          {who} يفتح الكشف ده بالظبط ({view.number} · {view.currency}) من غير ما يدخل السيستم، يقدر
          ينزّله PDF ويكتب ملاحظاته. الأرقام بتتثبت لحظة ما تعمل اللينك — لو الحساب اتغير اعمل لينك
          جديد.
        </DialogDescription>

        {made ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-2">
              <code dir="ltr" className="min-w-0 flex-1 truncate text-xs">
                {made.url}
              </code>
              <Button size="sm" variant="outline" onClick={copy}>
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? "اتنسخ" : "نسخ"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              شغال لحد {when(made.expires_at)}. اللينك مش هيظهر تاني بعد ما تقفل — انسخه أو ابعته
              دلوقتي.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild className="bg-[#1FA855] text-white hover:bg-[#178a45]">
                <a href={wa} target="_blank" rel="noreferrer">
                  <MessageCircle className="size-4" /> ابعته واتساب
                </a>
              </Button>
              <Button variant="outline" onClick={onClose}>
                تمام
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="mb-2 text-sm font-medium">اللينك يفضل شغال قد إيه؟</div>
              <div className="flex flex-wrap gap-2">
                {EXPIRY.map((e) => (
                  <Button
                    key={e.key}
                    size="sm"
                    variant={key === e.key ? "default" : "outline"}
                    onClick={() => setKey(e.key)}
                  >
                    {e.label}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant={key === "custom" ? "default" : "outline"}
                  onClick={() => setKey("custom")}
                >
                  لحد يوم…
                </Button>
              </div>
              {key === "custom" && (
                <Input
                  type="date"
                  className="mt-2 w-48"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                />
              )}
              {!at && <p className="mt-1 text-xs text-destructive">اختار مدة من ساعة لحد 90 يوم</p>}
            </div>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">ملاحظة داخلية (اختياري)</span>
              <Input
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
                placeholder="مثلاً: مراجعة نوفمبر"
              />
            </label>
            {live.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <div className="mb-2 font-medium">
                  فيه {live.length} لينك شغال {side === "customer" ? "للعميل" : "للمورد"} ده بنفس
                  العملة
                </div>
                {live.slice(0, 3).map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-2 py-1">
                    <span>
                      اتعمل {when(l.created_at)} · {l.views} فتحة
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !at}
                      onClick={() => make(l.id)}
                    >
                      <RefreshCw className="size-3.5" /> بدّله بالكشف ده
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onClose}>
                إلغاء
              </Button>
              <Button disabled={busy || !at} onClick={() => make()}>
                {busy ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Link2 className="size-4" />
                )}
                اعمل اللينك
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
