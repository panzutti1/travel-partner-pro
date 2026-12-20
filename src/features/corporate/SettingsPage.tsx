// «إعدادات Corporate»: the WhatsApp number booking requests open (click-to-chat), the phone and e-mail on the site.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { LoaderCircle, MessageCircle, Save } from "lucide-react";
import { PageHeader } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { corpKeys, corpSettingsQuery, saveCorpSettings, type CorpSettings } from "./api";
import { ContactsEditor } from "./ContactsEditor";

export function CorporateSettingsPage() {
  const q = useQuery(corpSettingsQuery);
  const qc = useQueryClient();
  const [v, setV] = useState<CorpSettings>({ whatsapp: "", phone: "", email: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setV({ whatsapp: q.data.whatsapp, phone: q.data.phone, email: q.data.email });
  }, [q.data]);
  const save = async () => {
    setBusy(true);
    try {
      await saveCorpSettings(v);
      await qc.invalidateQueries({ queryKey: corpKeys.settings });
      toast.success("الإعدادات اتحفظت");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        title="إعدادات Corporate (B2B)"
        description="رقم الواتساب اللي طلبات الحجز بتتبعت عليه، وبيانات التواصل اللي بتظهر على موقع الشركات."
        actions={
          <Button variant="outline" asChild>
            <Link to="/corporate-b2b">رجوع</Link>
          </Button>
        }
      />
      <section className="vx-card space-y-4 p-5">
        <label className="block space-y-1 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <MessageCircle className="size-4 text-emerald-600" /> رقم واتساب الحجوزات العام (بكود
            الدولة)
          </span>
          <Input
            dir="ltr"
            inputMode="tel"
            placeholder="201001234567"
            value={v.whatsapp}
            onChange={(e) => setV({ ...v, whatsapp: e.target.value })}
          />
          <span className="text-xs text-muted-foreground">
            الشركة بتملا فورم الحجز، والموقع بيفتح واتساب على الرقم ده برسالة جاهزة — هي اللي بتدوس
            «إرسال». مفيش حاجة بتتبعت لوحدها.
          </span>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">تليفون دعم الشركات (بيظهر على الموقع)</span>
          <Input
            dir="ltr"
            value={v.phone}
            onChange={(e) => setV({ ...v, phone: e.target.value })}
            placeholder="+20 100 123 4567"
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">إيميل الشركات</span>
          <Input
            dir="ltr"
            type="email"
            value={v.email}
            onChange={(e) => setV({ ...v, email: e.target.value })}
            placeholder="b2b@locationtravel.com"
          />
        </label>
        {q.isError && <p className="text-sm text-red-600">{(q.error as Error).message}</p>}
        <div className="flex justify-end">
          <Button onClick={() => void save()} disabled={busy || q.isLoading}>
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}{" "}
            حفظ
          </Button>
        </div>
      </section>
      <section className="vx-card space-y-3 p-5">
        <h2 className="text-lg font-semibold">أرقام التواصل</h2>
        <ContactsEditor />
      </section>
    </div>
  );
}
