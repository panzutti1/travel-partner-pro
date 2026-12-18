// «إعدادات الشركة»: name, logo, colour, contacts, legal numbers, bank accounts and document notes.
// Everything here shows on the sidebar and on every voucher, quote, invoice and receipt.
import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageUp, Landmark, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Field, Loading, PageHeader, Panel, TextField } from "@/components/app/ui";
import { FormError, NoAccess, TextAreaField } from "@/features/master-data/components";
import {
  companyKeys,
  companyQuery,
  LOGO_ACCEPT,
  logoUrl,
  saveCompany,
  uploadLogo,
  type BankLine,
  type Company,
  type CompanyInput,
} from "@/features/company/api";
import { InvoiceSheet, VoucherSheet } from "@/features/documents/Sheets";
import { SAMPLE_BOOKING } from "@/features/documents/sample";
import { WhtLetterheadPanel } from "@/features/wht/LetterheadPanel";

export const Route = createFileRoute("/_authenticated/company")({
  head: () => ({
    meta: [
      { title: "إعدادات الشركة — Valley X" },
      {
        name: "description",
        content:
          "اسم الشركة واللوجو والألوان والتليفونات والحسابات البنكية اللي بتطلع على المستندات.",
      },
    ],
  }),
  component: CompanyPage,
});

const SWATCHES = ["#1F4A33", "#0E6B73", "#1D4ED8", "#7C3AED", "#B45309", "#B91C1C", "#0F172A"];
const EMPTY_BANK: BankLine = { bank: "", holder: "", number: "", iban: "", currency: "EGP" };

function toInput(c: Company): CompanyInput {
  const {
    id: _i,
    created_at: _a,
    created_by: _b,
    updated_at: _c,
    updated_by: _d,
    wht_notice: _w,
    ...rest
  } = c;
  return rest;
}

function CompanyPage() {
  const { allows } = useAuth();
  const canEdit = allows("settings.edit");
  const canSee = canEdit || allows("settings.view");
  const q = useQuery({ ...companyQuery, enabled: canSee });
  if (!canSee) return <NoAccess what="إعدادات الشركة" />;
  if (q.isLoading) return <Loading label="جارٍ التحميل" />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  return <CompanyForm initial={q.data} canEdit={canEdit} />;
}

function CompanyForm({ initial, canEdit }: { initial: Company; canEdit: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState<CompanyInput>(() => toInput(initial));
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<"invoice" | "voucher">("invoice");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setF(toInput(initial)), [initial]);
  const set = <K extends keyof CompanyInput>(k: K, v: CompanyInput[K]) =>
    setF((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify(toInput(initial));

  const save = useMutation({
    mutationFn: () => saveCompany(f),
    onSuccess: (c) => {
      qc.setQueryData(companyKeys.profile, c);
      setError("");
      toast.success("اتحفظت بيانات الشركة");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });

  async function onLogo(fileObj: File | undefined) {
    if (!fileObj) return;
    setUploading(true);
    try {
      set("logo_path", await uploadLogo(fileObj));
      toast.success("اللوجو اترفع — اضغط «حفظ» عشان يتثبت");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر رفع اللوجو");
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  }

  const banks = f.bank_details;
  const setBank = (i: number, patch: Partial<BankLine>) =>
    set(
      "bank_details",
      banks.map((b, j) => (j === i ? { ...b, ...patch } : b)),
    );
  const company: Company = { ...initial, ...f };
  const logo = logoUrl(f.logo_path);
  const ro = !canEdit;

  return (
    <>
      <PageHeader
        title="إعدادات الشركة"
        description="اسم الشركة واللوجو واللون والتليفونات والحسابات البنكية. كل ده بيظهر في القائمة الجانبية وعلى الفاوتشر وعرض السعر وبيان الحساب والإيصال."
        actions={
          canEdit ? (
            <Button onClick={() => save.mutate()} disabled={!dirty || save.isPending || uploading}>
              <Save className="size-4" /> {save.isPending ? "جارٍ الحفظ…" : "حفظ"}
            </Button>
          ) : undefined
        }
      />
      {ro && (
        <p className="mb-4 rounded-lg bg-muted px-4 py-2.5 text-sm text-muted-foreground">
          تقدر تشوف البيانات بس؛ التعديل لمدير النظام.
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="space-y-5">
          <Panel title="الهوية">
            <div className="grid gap-5 sm:grid-cols-[160px_1fr]">
              <div className="space-y-2">
                <div
                  className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border bg-white"
                  style={logo ? undefined : { background: f.brand_color }}
                >
                  {logo ? (
                    <img src={logo} alt="لوجو الشركة" className="size-full object-contain p-2" />
                  ) : (
                    <span className="text-5xl font-bold text-white">{f.name.trim().charAt(0)}</span>
                  )}
                </div>
                {canEdit && (
                  <div className="flex gap-1.5">
                    <input
                      ref={file}
                      type="file"
                      accept={LOGO_ACCEPT}
                      className="hidden"
                      onChange={(e) => void onLogo(e.target.files?.[0])}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      disabled={uploading}
                      onClick={() => file.current?.click()}
                    >
                      <ImageUp className="size-4" /> {uploading ? "بيترفع…" : "لوجو"}
                    </Button>
                    {f.logo_path && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label="شيل اللوجو"
                        onClick={() => set("logo_path", null)}
                      >
                        <X className="size-4" />
                      </Button>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">PNG شفاف أحسن، لحد 2 ميجا.</p>
              </div>
              <div className="grid content-start gap-4 sm:grid-cols-2">
                <TextField
                  label="اسم الشركة"
                  value={f.name}
                  disabled={ro}
                  onChange={(e) => set("name", e.target.value)}
                  maxLength={120}
                />
                <TextField
                  label="الاسم بالإنجليزي"
                  dir="ltr"
                  value={f.name_en}
                  disabled={ro}
                  onChange={(e) => set("name_en", e.target.value)}
                  maxLength={120}
                />
                <TextField
                  label="سطر تحت الاسم"
                  hint="مثلًا: للسياحة والسفر"
                  value={f.tagline}
                  disabled={ro}
                  onChange={(e) => set("tagline", e.target.value)}
                  maxLength={160}
                />
                <Field label="لون الشركة" hint="بيظهر في رأس المستندات">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        disabled={ro}
                        aria-label={c}
                        onClick={() => set("brand_color", c)}
                        className="size-7 rounded-full ring-offset-2 transition"
                        style={{
                          background: c,
                          boxShadow:
                            f.brand_color.toUpperCase() === c
                              ? `0 0 0 2px white, 0 0 0 4px ${c}`
                              : undefined,
                        }}
                      />
                    ))}
                    <input
                      type="color"
                      disabled={ro}
                      value={f.brand_color}
                      onChange={(e) => set("brand_color", e.target.value.toUpperCase())}
                      className="h-7 w-9 cursor-pointer rounded border bg-transparent p-0"
                      aria-label="لون مخصص"
                    />
                  </div>
                </Field>
              </div>
            </div>
          </Panel>

          <Panel title="التواصل">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="التليفون"
                dir="ltr"
                value={f.phone}
                disabled={ro}
                onChange={(e) => set("phone", e.target.value)}
                maxLength={60}
              />
              <TextField
                label="واتساب"
                dir="ltr"
                value={f.whatsapp}
                disabled={ro}
                onChange={(e) => set("whatsapp", e.target.value)}
                maxLength={30}
              />
              <TextField
                label="الإيميل"
                dir="ltr"
                type="email"
                value={f.email}
                disabled={ro}
                onChange={(e) => set("email", e.target.value)}
                maxLength={160}
              />
              <TextField
                label="الموقع"
                dir="ltr"
                value={f.website}
                disabled={ro}
                onChange={(e) => set("website", e.target.value)}
                maxLength={160}
              />
              <TextField
                className="sm:col-span-2"
                label="العنوان"
                value={f.address}
                disabled={ro}
                onChange={(e) => set("address", e.target.value)}
                maxLength={400}
              />
            </div>
          </Panel>

          <Panel title="البيانات القانونية">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="الاسم القانوني"
                value={f.legal_name}
                disabled={ro}
                onChange={(e) => set("legal_name", e.target.value)}
                maxLength={200}
              />
              <TextField
                label="رقم ترخيص وزارة السياحة / الفئة"
                value={f.tourism_license}
                disabled={ro}
                onChange={(e) => set("tourism_license", e.target.value)}
                maxLength={80}
              />
              <TextField
                label="السجل التجاري"
                dir="ltr"
                value={f.commercial_registration}
                disabled={ro}
                onChange={(e) => set("commercial_registration", e.target.value)}
                maxLength={40}
              />
              <TextField
                label="البطاقة الضريبية"
                dir="ltr"
                value={f.tax_id}
                disabled={ro}
                onChange={(e) => set("tax_id", e.target.value)}
                maxLength={40}
              />
            </div>
          </Panel>

          <WhtLetterheadPanel company={initial} canEdit={canEdit} />

          <Panel
            title="الحسابات البنكية (بتظهر على عرض السعر وبيان الحساب)"
            actions={
              canEdit && banks.length < 6 ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => set("bank_details", [...banks, { ...EMPTY_BANK }])}
                >
                  <Plus className="size-4" /> حساب
                </Button>
              ) : undefined
            }
          >
            {banks.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <Landmark className="me-1 inline size-4" />
                مفيش حسابات. ضيف الحساب اللي العملاء بيحولوا عليه.
              </p>
            ) : (
              <div className="space-y-3">
                {banks.map((b, i) => (
                  <div
                    key={i}
                    className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_90px_auto]"
                  >
                    <TextField
                      label="البنك / المحفظة"
                      value={b.bank}
                      disabled={ro}
                      onChange={(e) => setBank(i, { bank: e.target.value })}
                    />
                    <TextField
                      label="باسم"
                      value={b.holder}
                      disabled={ro}
                      onChange={(e) => setBank(i, { holder: e.target.value })}
                    />
                    <Field label="العملة">
                      <Input
                        dir="ltr"
                        value={b.currency}
                        disabled={ro}
                        maxLength={3}
                        onChange={(e) => setBank(i, { currency: e.target.value.toUpperCase() })}
                      />
                    </Field>
                    <div className="flex items-end">
                      {canEdit && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="شيل الحساب"
                          onClick={() =>
                            set(
                              "bank_details",
                              banks.filter((_, j) => j !== i),
                            )
                          }
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      )}
                    </div>
                    <TextField
                      label="رقم الحساب"
                      dir="ltr"
                      value={b.number}
                      disabled={ro}
                      onChange={(e) => setBank(i, { number: e.target.value })}
                    />
                    <TextField
                      className="sm:col-span-2"
                      label="IBAN"
                      dir="ltr"
                      value={b.iban}
                      disabled={ro}
                      onChange={(e) => setBank(i, { iban: e.target.value })}
                    />
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="ملاحظات المستندات">
            <div className="grid gap-4">
              <TextAreaField
                label="على الفاوتشر"
                hint="مثلًا: الدخول من 2 ظهرًا والخروج 12 ظهرًا. يرجى إحضار البطاقة."
                value={f.voucher_notes}
                disabled={ro}
                maxLength={1500}
                onChange={(e) => set("voucher_notes", e.target.value)}
              />
              <TextAreaField
                label="على عرض السعر وبيان الحساب"
                hint="مثلًا: الأسعار حسب التوفر، وسياسة الإلغاء."
                value={f.invoice_notes}
                disabled={ro}
                maxLength={1500}
                onChange={(e) => set("invoice_notes", e.target.value)}
              />
              <TextAreaField
                label="على الإيصال"
                value={f.receipt_notes}
                disabled={ro}
                maxLength={1500}
                onChange={(e) => set("receipt_notes", e.target.value)}
              />
            </div>
          </Panel>
          {error && <FormError message={error} />}
        </div>

        <aside className="space-y-3 xl:sticky xl:top-20 xl:self-start">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">معاينة</h2>
            <div className="flex rounded-lg border p-0.5 text-xs">
              {(["invoice", "voucher"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setPreview(k)}
                  className={`rounded-md px-3 py-1 ${preview === k ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {k === "invoice" ? "بيان حساب" : "فاوتشر"}
                </button>
              ))}
            </div>
          </div>
          <div
            className="overflow-hidden rounded-lg shadow-lg ring-1 ring-black/5"
            style={{ width: 440, height: 1123 * (440 / 794) }}
            dir="ltr"
          >
            <div
              className="vx-paper"
              style={{ width: 794, transform: `scale(${440 / 794})`, transformOrigin: "top left" }}
            >
              {preview === "invoice" ? (
                <InvoiceSheet b={SAMPLE_BOOKING} company={company} kind="invoice" />
              ) : (
                <VoucherSheet b={SAMPLE_BOOKING} company={company} />
              )}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">حجز تجريبي للمعاينة بس.</p>
        </aside>
      </div>
    </>
  );
}
