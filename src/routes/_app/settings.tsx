import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useAction } from "@/lib/data";
import { useSettings, type CompanySettings } from "@/lib/settings";
import { storage } from "@/lib/sb";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBox, Field, Loading, PageHeader, Panel, SelectField, TextField } from "@/components/app/ui";
import { LogoMark } from "@/components/brand/Logo";

export const Route = createFileRoute("/_app/settings")({
  head: () => ({ meta: [
    { title: "Company settings — Valley X" },
    { name: "description", content: "Valley X company settings workspace for travel operations." },
    { property: "og:title", content: "Company settings — Valley X" },
    { property: "og:description", content: "Valley X company settings workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: SettingsPage,
});

function SettingsPage() {
  const { can } = useAuth();
  const q = useSettings();
  const qc = useQueryClient();
  const [f, setF] = useState<CompanySettings | null>(null);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (q.data && !f) setF(q.data);
  }, [q.data, f]);
  const save = useAction<{ p: CompanySettings }>("save_settings", {
    success: "Settings saved",
    refresh: ["settings"],
  });
  if (!can("owner")) return <ErrorBox error={new Error("Only the Owner can change company settings.")} />;
  if (q.isLoading || !f) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const set = (k: keyof CompanySettings, v: unknown) => setF((x) => (x ? { ...x, [k]: v } : x));

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    if (file.size > 2_000_000) {
      toast.error("Use an image under 2 MB.");
      return;
    }
    setUploading(true);
    try {
      const url = await storage.uploadPublic(file);
      set("logo_url", url);
      toast.success("Logo uploaded. Save to apply it.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <PageHeader title="Company settings" description="Your company's details appear across the system and on documents. The accounting policy decides when booking revenue reaches the P&L." />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ p: f }, { onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }) });
        }}
        className="grid gap-6 xl:grid-cols-[1fr_22rem]"
      >
        <div className="space-y-6">
          <Panel title="Company">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Company name (shown in the app)" value={f.company_name} onChange={(e) => set("company_name", e.target.value)} required />
              <TextField label="Legal name" value={f.legal_name} onChange={(e) => set("legal_name", e.target.value)} />
              <TextField label="Tax registration no." value={f.tax_id} onChange={(e) => set("tax_id", e.target.value)} />
              <TextField label="Commercial registration" value={f.commercial_registration} onChange={(e) => set("commercial_registration", e.target.value)} />
              <TextField label="Phone" value={f.phone} onChange={(e) => set("phone", e.target.value)} />
              <TextField label="Email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
              <TextField label="Website" value={f.website} onChange={(e) => set("website", e.target.value)} />
              <TextField label="Address" value={f.address} onChange={(e) => set("address", e.target.value)} />
            </div>
          </Panel>
          <Panel title="Accounting policy">
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Base currency" value={f.base_currency} onChange={(e) => set("base_currency", e.target.value)}>
                <option value="EGP">EGP — Egyptian pound</option>
                <option value="SAR">SAR — Saudi riyal</option>
                <option value="AED">AED — UAE dirham</option>
                <option value="KWD">KWD — Kuwaiti dinar</option>
                <option value="QAR">QAR — Qatari riyal</option>
                <option value="USD">USD — US dollar</option>
                <option value="EUR">EUR — Euro</option>
              </SelectField>
              <SelectField
                label="Recognise booking revenue"
                value={f.revenue_recognition}
                onChange={(e) => set("revenue_recognition", e.target.value)}
                hint="Until then it sits in unearned revenue. Agree this with your accountant."
              >
                <option value="on_confirmation">When the hotel confirms</option>
                <option value="on_checkout">After the guest checks out</option>
              </SelectField>
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.immediate_followup} onChange={(e) => set("immediate_followup", e.target.checked)} className="size-4 accent-[var(--color-primary)]" />
              Remind sales immediately when a booking is approved less than 2 days before check-in
            </label>
          </Panel>
          <Panel title="Documents">
            <Field label="Footer on receipts and statements">
              <Textarea rows={3} value={f.invoice_footer} onChange={(e) => set("invoice_footer", e.target.value)} placeholder="Bank details, terms, thank-you note…" />
            </Field>
          </Panel>
        </div>
        <div className="space-y-6">
          <Panel title="Logo">
            <div className="flex items-center gap-4">
              {f.logo_url ? (
                <img src={f.logo_url} alt="Company logo" className="size-16 rounded-lg border bg-white object-contain p-1" />
              ) : (
                <LogoMark size={64} />
              )}
              <div className="space-y-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:border-primary/50">
                  {uploading ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  Upload logo
                  <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="sr-only" onChange={(e) => uploadLogo(e.target.files?.[0])} />
                </label>
                {f.logo_url && (
                  <button type="button" className="block text-xs text-muted-foreground hover:text-foreground" onClick={() => set("logo_url", null)}>
                    Use the Valley X mark instead
                  </button>
                )}
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Square PNG or SVG works best. Shown in the sidebar and on documents.</p>
          </Panel>
          <Button type="submit" className="w-full" disabled={save.isPending}>
            {save.isPending && <LoaderCircle className="size-4 animate-spin" />}
            Save settings
          </Button>
        </div>
      </form>
    </>
  );
}
