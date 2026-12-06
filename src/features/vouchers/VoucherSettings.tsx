// «إعدادات الفاوتشر»: default language, the 24/7 emergency number and the default terms per voucher
// kind and language («كل الأنواع» is the base; a kind's own text replaces it for that kind).
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox } from "@/components/app/ui";
import {
  saveTerms,
  saveVoucherSettings,
  voucherKeys,
  voucherSettingsQuery,
  voucherTermsQuery,
} from "./api";
import { KIND_SHORT, TERM_KEYS, TERM_TITLE, type Lang, type TermKey, type Terms } from "./model";

const KINDS = [
  "all",
  "hotel",
  "transport",
  "transfer",
  "tour",
  "activity",
  "package",
  "service",
] as const;
const kindName = (k: (typeof KINDS)[number]) =>
  k === "all" ? "كل الأنواع (الأساسي)" : KIND_SHORT[k];

export function VoucherSettings({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const settings = useQuery(voucherSettingsQuery);
  const terms = useQuery(voucherTermsQuery);
  const [kind, setKind] = useState<(typeof KINDS)[number]>("all");
  const [lang, setLang] = useState<Lang>("ar");
  const [draft, setDraft] = useState<Terms>({});
  const [defLang, setDefLang] = useState<Lang>("ar");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState("");

  const row = terms.data?.find((t) => t.kind === kind && t.lang === lang);
  const base = terms.data?.find((t) => t.kind === "all" && t.lang === lang)?.terms ?? {};
  useEffect(() => setDraft(row?.terms ?? {}), [row]);
  useEffect(() => {
    if (settings.data) {
      setDefLang(settings.data.default_lang);
      setPhone(settings.data.emergency_phone);
    }
  }, [settings.data]);

  async function saveTop() {
    setBusy("top");
    try {
      await saveVoucherSettings(defLang, phone.trim());
      await qc.invalidateQueries({ queryKey: voucherKeys.settings });
      toast.success("اتحفظ");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy("");
    }
  }
  async function saveText() {
    setBusy("terms");
    try {
      const clean: Partial<Record<TermKey, string>> = {};
      for (const k of TERM_KEYS) if ((draft[k] ?? "").trim()) clean[k] = draft[k]!.trim();
      await saveTerms(kind, lang, clean);
      await qc.invalidateQueries({ queryKey: voucherKeys.terms });
      toast.success("الشروط اتحفظت — هتظهر في الفاوتشرات الجاية");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy("");
    }
  }

  if (settings.error || terms.error) return <ErrorBox error={settings.error ?? terms.error} />;
  if (!settings.data || !terms.data)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" /> بنحمّل…
      </p>
    );

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <h2 className="font-bold">عام</h2>
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">لغة الفاوتشر الافتراضية</p>
            <div className="inline-flex rounded-lg border p-0.5 text-sm">
              {(["ar", "en"] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => setDefLang(l)}
                  className={`rounded-md px-4 py-1 ${defLang === l ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {l === "ar" ? "عربي" : "English"}
                </button>
              ))}
            </div>
          </div>
          <label className="min-w-[220px] text-sm">
            رقم الطوارئ 24 ساعة (بيتكتب تحت كل صفحة)
            <Input
              dir="ltr"
              disabled={!canEdit}
              value={phone}
              placeholder="+20 100 000 0000"
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
          {canEdit && (
            <Button onClick={saveTop} disabled={busy === "top"}>
              {busy === "top" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}{" "}
              احفظ
            </Button>
          )}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <h2 className="font-bold">الشروط والأحكام الافتراضية</h2>
        <p className="text-sm text-muted-foreground">
          «كل الأنواع» هو الأساس. لما تكتب شرط في نوع معيّن، بيحل محل الأساس في فاوتشرات النوع ده
          بس. والموظف يقدر يغيّر أي شرط لحجز واحد وهو بيطلّع الفاوتشر.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`rounded-full border px-3 py-1 text-sm ${kind === k ? "border-primary bg-primary-solid text-primary-foreground" : ""}`}
            >
              {kindName(k)}
            </button>
          ))}
        </div>
        <div className="inline-flex rounded-lg border p-0.5 text-sm">
          {(["ar", "en"] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLang(l)}
              className={`rounded-md px-4 py-1 ${lang === l ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground"}`}
            >
              {l === "ar" ? "عربي" : "English"}
            </button>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {TERM_KEYS.map((k) => (
            <label key={k} className="block text-sm">
              {TERM_TITLE[k].ar}
              <Textarea
                rows={3}
                dir={lang === "en" ? "ltr" : "rtl"}
                disabled={!canEdit}
                placeholder={kind !== "all" ? (base[k] ?? "") : ""}
                value={draft[k] ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
              />
            </label>
          ))}
        </div>
        {canEdit && (
          <Button onClick={saveText} disabled={busy === "terms"}>
            {busy === "terms" ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Save className="size-4" />
            )}{" "}
            احفظ شروط «{kindName(kind)}» ({lang === "ar" ? "عربي" : "English"})
          </Button>
        )}
      </section>
    </div>
  );
}
