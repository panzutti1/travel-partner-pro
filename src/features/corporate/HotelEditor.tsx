// «Hotel Corporate Editor»: معلومات الفندق · الصور والمعرض · أسعار الشركات (Sheet) · ملاحظات وسياسات · إعدادات النشر.
import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ChevronRight, Eye, Globe, History, LoaderCircle, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { SITE_URL, corpHotelQuery, corpKeys, saveCorpHotel, setPublished } from "./api";
import { HotelFacts } from "./HotelFacts";
import { ImagePicker, type Picks } from "./ImagePicker";
import { PreviewDialog } from "./PreviewDialog";
import { RateSheet } from "./RateSheet";
import { MEAL_PLANS, dmy, money, type HotelData, type LogRow } from "./model";

export const EDITOR_TABS = [
  ["info", "معلومات الفندق"],
  ["images", "الصور والمعرض"],
  ["rates", "أسعار الشركات (Rate Sheet)"],
  ["policies", "ملاحظات وسياسات"],
  ["publish", "إعدادات النشر"],
] as const;
export type EditorTab = (typeof EDITOR_TABS)[number][0];

export function HotelEditor({ id, tab }: { id: string; tab: EditorTab }) {
  const q = useQuery(corpHotelQuery(id));
  const nav = useNavigate();
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState(false);
  const d = q.data;
  const go = (t: EditorTab) => {
    if (dirty && !window.confirm("فيه تعديلات أسعار لسه ما اتحفظتش — تسيبها؟")) return;
    setDirty(false);
    void nav({ to: "/corporate-b2b-hotel", search: { id, tab: t }, replace: true });
  };
  const onDirty = useCallback((v: boolean) => setDirty(v), []);

  if (q.isLoading) return <p className="p-6 text-muted-foreground">بيحمّل…</p>;
  if (q.isError) return <p className="p-6 text-red-600">{(q.error as Error).message}</p>;
  if (!d) return null;
  if (!d.config)
    return (
      <div className="space-y-3 p-6">
        <p>الفندق ده مش مضاف لـ Corporate.</p>
        <Button asChild>
          <Link to="/corporate-b2b-add">إضافة فندق</Link>
        </Button>
      </div>
    );

  return (
    <div className="space-y-5">
      <nav className="flex items-center gap-1 text-sm text-muted-foreground">
        <Link to="/corporate-b2b" className="hover:text-foreground">
          Corporate (B2B)
        </Link>
        <ChevronRight className="size-4 rtl:rotate-180" />
        <span className="text-foreground">{d.hotel.name}</span>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{d.hotel.name}</h1>
          <p className="text-sm text-muted-foreground">
            {d.hotel.destination} · {d.periods.length} فترة ·{" "}
            <span className={d.live ? "text-emerald-600" : "text-amber-600"}>
              {d.live
                ? "ظاهر على موقع الشركات"
                : d.config.published
                  ? "منشور بس مخفي: " + d.missing.join("، ")
                  : "مسودة — مش منشور"}
            </span>
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setPreview(true)}>
            <Eye className="size-4" /> معاينة على موقع الشركات
          </Button>
          <PublishSwitch data={d} />
        </div>
      </div>

      <div role="tablist" className="flex gap-1 overflow-x-auto rounded-xl border bg-muted/40 p-1">
        {EDITOR_TABS.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => go(k)}
            className={cn(
              "whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition",
              tab === k
                ? "bg-primary-solid text-white shadow"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="vx-card p-4 sm:p-5">
        {tab === "info" && <HotelFacts hotel={d.hotel} full />}
        {tab === "images" && <ImagesTab data={d} />}
        {tab === "rates" && (
          <RateSheet
            hotelId={id}
            hotelName={d.hotel.name}
            defaultMeal={d.config.meal_plan}
            saved={d.periods}
            today={d.today}
            onDirty={onDirty}
            onPreview={() => setPreview(true)}
          />
        )}
        {tab === "policies" && <PoliciesTab data={d} />}
        {tab === "publish" && <PublishTab data={d} />}
      </section>
      {preview && <PreviewDialog hotelId={id} onClose={() => setPreview(false)} />}
    </div>
  );
}

function useSave(id: string) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (p: Parameters<typeof saveCorpHotel>[1], ok = "اتحفظ") => {
    setBusy(true);
    try {
      await saveCorpHotel(id, p);
      await qc.invalidateQueries({ queryKey: corpKeys.all });
      toast.success(ok);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function ImagesTab({ data: d }: { data: HotelData }) {
  const c = d.config!;
  const [v, setV] = useState<Picks>({
    hero: c.hero,
    beach: c.beach,
    card: c.card,
    gallery: c.gallery,
  });
  useEffect(() => setV({ hero: c.hero, beach: c.beach, card: c.card, gallery: c.gallery }), [c]);
  const { busy, run } = useSave(d.hotel.id);
  const same =
    JSON.stringify(v) ===
    JSON.stringify({ hero: c.hero, beach: c.beach, card: c.card, gallery: c.gallery });
  return (
    <div className="space-y-4">
      <ImagePicker hotelId={d.hotel.id} photos={d.hotel.photos} value={v} onChange={setV} />
      <div className="flex justify-end">
        <Button disabled={same || busy} onClick={() => void run(v, "الصور اتحفظت")}>
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}{" "}
          حفظ الصور
        </Button>
      </div>
    </div>
  );
}

function PoliciesTab({ data: d }: { data: HotelData }) {
  const c = d.config!;
  const init = {
    meal_plan: c.meal_plan,
    child_policy: c.child_policy,
    extra_charges: c.extra_charges,
    notes: c.notes,
  };
  const [v, setV] = useState(init);
  useEffect(
    () =>
      setV({
        meal_plan: c.meal_plan,
        child_policy: c.child_policy,
        extra_charges: c.extra_charges,
        notes: c.notes,
      }),
    [c],
  );
  const { busy, run } = useSave(d.hotel.id);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <label className="space-y-1 text-sm">
        <span className="font-medium">نظام الإقامة الأساسي (بيظهر على الكارت)</span>
        <Input
          list="corp-meals-pol"
          value={v.meal_plan}
          onChange={(e) => setV({ ...v, meal_plan: e.target.value })}
        />
        <datalist id="corp-meals-pol">
          {MEAL_PLANS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </label>
      <div />
      <label className="space-y-1 text-sm">
        <span className="font-medium">سياسة الأطفال</span>
        <Textarea
          rows={5}
          value={v.child_policy}
          onChange={(e) => setV({ ...v, child_policy: e.target.value })}
          placeholder="الطفل الأول أقل من 6 سنوات مجانًا، من 6 لـ 12 سنة 50%…"
        />
      </label>
      <label className="space-y-1 text-sm">
        <span className="font-medium">رسوم إضافية</span>
        <Textarea
          rows={5}
          value={v.extra_charges}
          onChange={(e) => setV({ ...v, extra_charges: e.target.value })}
          placeholder="عشاء جالا رأس السنة إجباري…"
        />
      </label>
      <label className="space-y-1 text-sm lg:col-span-2">
        <span className="font-medium">ملاحظات مهمة</span>
        <Textarea
          rows={4}
          value={v.notes}
          onChange={(e) => setV({ ...v, notes: e.target.value })}
          placeholder="الأسعار للغرفة في الليلة، شاملة الضرائب…"
        />
      </label>
      <p className="text-xs text-muted-foreground lg:col-span-2">
        السياسات دي بتظهر في صفحة الفندق على موقع الشركات. لكل فترة ممكن تكتب سياسة أطفال ورسوم خاصة
        بيها من زرار ⚙ في الشيت.
      </p>
      <div className="flex justify-end lg:col-span-2">
        <Button
          disabled={busy || JSON.stringify(v) === JSON.stringify(init)}
          onClick={() => void run(v)}
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}{" "}
          حفظ
        </Button>
      </div>
    </div>
  );
}

function PublishSwitch({ data: d }: { data: HotelData }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const on = !!d.config?.published;
  const toggle = async (v: boolean) => {
    setBusy(true);
    try {
      const r = await setPublished(d.hotel.id, v);
      await qc.invalidateQueries({ queryKey: corpKeys.all });
      toast.success(
        v ? (r.live ? "اتنشر — ظاهر دلوقتي على موقع الشركات" : "اتنشر") : "اتشال من موقع الشركات",
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <label className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm">
      <Globe className="size-4 text-primary" />
      {on ? "منشور" : "غير منشور"}
      <Switch
        checked={on}
        disabled={busy}
        onCheckedChange={(v) => void toggle(v)}
        aria-label="إظهار الفندق في موقع B2B"
      />
    </label>
  );
}

const ACTION: Record<LogRow["action"], string> = {
  create: "إضافة فترة",
  update: "تعديل فترة",
  archive: "حذف فترة",
  publish: "نشر",
  unpublish: "إيقاف النشر",
  hotel: "تعديل إعدادات الفندق",
};
const span = (p: LogRow["before"]) =>
  p && p.from ? `${dmy(p.from)} → ${dmy(p.to ?? "")}${p.room ? ` ${p.room}` : ""}` : "";
const prices = (p: LogRow["before"]) =>
  p
    ? (["sgl", "dbl", "tpl", "quad"] as const)
        .filter((k) => p[k] != null)
        .map((k) => `${k.toUpperCase()} ${money(p[k])}`)
        .join(" · ")
    : "";

function PublishTab({ data: d }: { data: HotelData }) {
  const url = `${SITE_URL.replace(/\/$/, "")}/hotel/${d.config!.slug}`;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border p-4">
          <div className="text-xs text-muted-foreground">الحالة على الموقع</div>
          <div className={cn("mt-1 font-semibold", d.live ? "text-emerald-600" : "text-amber-600")}>
            {d.live ? "ظاهر" : "مش ظاهر"}
          </div>
        </div>
        <div className="rounded-xl border p-4">
          <div className="text-xs text-muted-foreground">رابط الصفحة</div>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            dir="ltr"
            className="mt-1 block truncate text-sm text-primary underline"
          >
            {url}
          </a>
        </div>
        <div className="rounded-xl border p-4">
          <div className="text-xs text-muted-foreground">آخر نشر</div>
          <div className="mt-1 text-sm">
            {d.config!.published_at
              ? new Date(d.config!.published_at).toLocaleString("ar-EG", {
                  timeZone: "Africa/Cairo",
                })
              : "—"}
          </div>
        </div>
      </div>
      {!!d.missing.length && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <b>عشان يظهر على الموقع:</b>
          <ul className="mt-1 list-disc ps-5">
            {d.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        الموقع بيعرض آخر بيانات محفوظة بس — أي تعديل في الشيت مش بيظهر إلا بعد «حفظ التعديلات».
        الفترات المنتهية عمرها ما بتظهر كأسعار متاحة، ولو كل الفترات خلصت الفندق بيختفي من الموقع
        لوحده.
      </p>
      <div>
        <h3 className="mb-2 flex items-center gap-2 font-semibold">
          <History className="size-4" /> سجل تغييرات الأسعار
        </h3>
        {!d.log.length && <p className="text-sm text-muted-foreground">مفيش تغييرات لسه.</p>}
        <ul className="divide-y rounded-xl border text-sm">
          {d.log.map((l, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3">
              <span className="font-medium">{ACTION[l.action]}</span>
              <span className="text-muted-foreground">{span(l.after ?? l.before)}</span>
              {l.action === "update" && prices(l.before) !== prices(l.after) && (
                <span dir="ltr" className="text-xs">
                  {prices(l.before)} → <b>{prices(l.after)}</b>
                </span>
              )}
              {l.action === "create" && (
                <span dir="ltr" className="text-xs">
                  {prices(l.after)}
                </span>
              )}
              <span className="ms-auto text-xs text-muted-foreground">
                {l.by || "—"} ·{" "}
                {new Date(l.at).toLocaleString("ar-EG", { timeZone: "Africa/Cairo" })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
