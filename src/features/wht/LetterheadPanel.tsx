// «ورقة إشعار الخصم 3%» on «إعدادات الشركة» (owner 2026-12-18): the notice's own name, س.ت, ب.ض, city, footer, QR and its
// logo / signature / stamp (private pictures). Saved apart from the company form (public.wht_letterhead_save).
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, ImageUp, Save, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel, TextField } from "@/components/app/ui";
import { FormError, TextAreaField } from "@/features/master-data/components";
import { companyKeys, type Company } from "@/features/company/api";
import {
  LETTERHEAD_ACCEPT,
  letterheadInput,
  saveLetterhead,
  uploadLetterheadImage,
  useLetterheadImages,
  type WhtLetterheadInput,
} from "./letterhead";
import { WhtNoticeDialog } from "./WhtNoticeDialog";
import type { NoticePaperData } from "./model";

const SAMPLE: NoticePaperData = {
  preliminary: false,
  no: "2026/0001",
  date: new Date().toISOString().slice(0, 10),
  supplier: "شركة المورد التجريبي",
  supplierTaxId: "000/000/000",
  amount: 2755.78,
  gross: 104720,
  rate: 3,
  about: "عن الحجز رقم R26-00000",
  entries: [],
  void: false,
};

type Kind = "logo" | "signature" | "stamp";
const KINDS: {
  kind: Kind;
  key: "logo_path" | "signature_path" | "stamp_path";
  label: string;
  hint: string;
}[] = [
  {
    kind: "logo",
    key: "logo_path",
    label: "لوجو الإشعار",
    hint: "فوق على الشمال وعلامة مايّة في النص",
  },
  { kind: "signature", key: "signature_path", label: "الإمضاء", hint: "PNG شفاف" },
  { kind: "stamp", key: "stamp_path", label: "الختم", hint: "PNG شفاف" },
];

export function WhtLetterheadPanel({ company, canEdit }: { company: Company; canEdit: boolean }) {
  const qc = useQueryClient();
  const saved = letterheadInput(company);
  const [f, setF] = useState<WhtLetterheadInput>(saved);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<Kind | "">("");
  const [preview, setPreview] = useState(false);
  const files = useRef<Record<Kind, HTMLInputElement | null>>({
    logo: null,
    signature: null,
    stamp: null,
  });
  const savedKey = JSON.stringify(saved);
  useEffect(() => setF(JSON.parse(savedKey) as WhtLetterheadInput), [savedKey]);
  const dirty = JSON.stringify(f) !== savedKey;
  const ro = !canEdit;
  const pics = useLetterheadImages({
    logoPath: f.logo_path,
    signaturePath: f.signature_path,
    stampPath: f.stamp_path,
  });
  const set = <K extends keyof WhtLetterheadInput>(k: K, v: WhtLetterheadInput[K]) =>
    setF((x) => ({ ...x, [k]: v }));

  const save = useMutation({
    mutationFn: () => saveLetterhead(f),
    onSuccess: (w) => {
      qc.setQueryData<Company>(companyKeys.profile, (c) => (c ? { ...c, wht_notice: w } : c));
      void qc.invalidateQueries({ queryKey: companyKeys.profile });
      setError("");
      toast.success("اتحفظت ورقة إشعار الخصم");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  async function onPick(kind: Kind, key: (typeof KINDS)[number]["key"], file: File | undefined) {
    if (!file) return;
    setBusy(kind);
    try {
      set(key, await uploadLetterheadImage(file, kind));
      toast.success("الصورة اترفعت — اضغط «حفظ الإشعار» عشان تتثبت");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر رفع الصورة");
    } finally {
      setBusy("");
      const el = files.current[kind];
      if (el) el.value = "";
    }
  }

  return (
    <Panel
      title="ورقة إشعار الخصم 3%"
      actions={
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" disabled={dirty} onClick={() => setPreview(true)}>
            <Eye className="size-4" /> معاينة
          </Button>
          {canEdit && (
            <Button
              size="sm"
              onClick={() => save.mutate()}
              disabled={!dirty || save.isPending || !!busy}
            >
              <Save className="size-4" /> {save.isPending ? "جارٍ الحفظ…" : "حفظ الإشعار"}
            </Button>
          )}
        </div>
      }
    >
      <p className="mb-3 text-xs text-muted-foreground">
        بيطلع على إشعار الخصم بس. اللي يتساب فاضي بياخد من بيانات الشركة اللي فوق. الإمضاء والختم
        محفوظين في مكان خاص، ومحدش بيشوفهم غير اللي يقدر يطلّع إشعار.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          className="sm:col-span-2"
          label="اسم الشركة على الإشعار"
          hint="مثلًا: شركة … للتسويق الفندقي"
          value={f.name}
          disabled={ro}
          maxLength={200}
          onChange={(e) => set("name", e.target.value)}
        />
        <TextField
          label="س.ت (السجل التجاري)"
          dir="ltr"
          value={f.commercial_registration}
          disabled={ro}
          maxLength={60}
          onChange={(e) => set("commercial_registration", e.target.value)}
        />
        <TextField
          label="ب.ض (البطاقة الضريبية)"
          dir="ltr"
          value={f.tax_id}
          disabled={ro}
          maxLength={60}
          onChange={(e) => set("tax_id", e.target.value)}
        />
        <TextField
          label="المدينة"
          hint="«القاهرة في …» — فاضي = القاهرة"
          value={f.city}
          disabled={ro}
          maxLength={60}
          onChange={(e) => set("city", e.target.value)}
        />
        <TextField
          label="لينك الـQR"
          hint="فاضي = من غير QR"
          dir="ltr"
          value={f.qr}
          disabled={ro}
          maxLength={200}
          placeholder="https://"
          onChange={(e) => set("qr", e.target.value)}
        />
        <TextAreaField
          className="sm:col-span-2"
          label="آخر الورقة (كل سطر لوحده)"
          hint="العنوان، الموقع والإيميل، التليفونات"
          dir="ltr"
          value={f.footer}
          disabled={ro}
          maxLength={600}
          onChange={(e) => set("footer", e.target.value)}
        />
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {KINDS.map(({ kind, key, label, hint }) => {
          const src = pics.data?.[kind];
          return (
            <div key={kind} className="space-y-1.5 rounded-lg border p-2.5">
              <div className="text-sm font-medium">{label}</div>
              <div className="flex h-24 items-center justify-center rounded-md bg-white">
                {f[key] && src ? (
                  <img src={src} alt={label} className="max-h-full max-w-full object-contain p-1" />
                ) : (
                  <span className="text-xs text-muted-foreground">{f[key] ? "…" : "مفيش"}</span>
                )}
              </div>
              {canEdit && (
                <div className="flex gap-1.5">
                  <input
                    ref={(el) => {
                      files.current[kind] = el;
                    }}
                    type="file"
                    accept={LETTERHEAD_ACCEPT}
                    className="hidden"
                    onChange={(e) => void onPick(kind, key, e.target.files?.[0])}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={!!busy}
                    onClick={() => files.current[kind]?.click()}
                  >
                    <ImageUp className="size-4" /> {busy === kind ? "بيترفع…" : "ارفع"}
                  </Button>
                  {f[key] && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`شيل ${label}`}
                      onClick={() => set(key, "")}
                    >
                      <X className="size-4" />
                    </Button>
                  )}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">{hint}</p>
            </div>
          );
        })}
      </div>
      {error && <FormError message={error} />}
      {preview && <WhtNoticeDialog d={SAMPLE} onClose={() => setPreview(false)} />}
    </Panel>
  );
}
