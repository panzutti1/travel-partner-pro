// «صفحة الفندق على موقع الشركات» — what the B2B website shows like a booking site and the hotel page had
// no place for: property type, location lines, highlights, room details, house rules, fine print, the area
// around the hotel and questions. Saved with hotel_profile_save (key web_extra). Everything is optional.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, Circle, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { profileKeys, profileQuery, saveProfile } from "./profile-api";
import { AMENITY_LABEL, type HotelProfile } from "./profile";
import { AMENITY_ICON } from "./HotelDetails";
import {
  CARDS,
  NEARBY_KINDS,
  PETS,
  PROPERTY_TYPES,
  emptyRoom,
  toWebExtraForm,
  webExtraDone,
  webExtraPayload,
  type WebExtraForm,
} from "./web-extra";

const area =
  "w-full rounded-md border bg-background px-3 py-2 text-sm leading-6 focus-visible:outline-2 focus-visible:outline-primary";

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5 rounded-lg border p-3 sm:p-4">
      <div>
        <h3 className="font-semibold">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}
function L({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block text-sm", className)}>
      <span className="mb-1 block text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function HotelWebExtraEditor({ hotelId }: { hotelId: string }) {
  const q = useQuery(profileQuery(hotelId));
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  return <Editor p={q.data} />;
}

function Editor({ p }: { p: HotelProfile }) {
  const qc = useQueryClient();
  const [f, setF] = useState<WebExtraForm>(() => toWebExtraForm(p.web_extra));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setF(toWebExtraForm(p.web_extra)), [p]);
  const set = (x: Partial<WebExtraForm>) => setF((s) => ({ ...s, ...x }));
  const setRule = (k: keyof WebExtraForm["rules"], v: string | string[]) =>
    setF((s) => ({ ...s, rules: { ...s.rules, [k]: v } }));
  const setRoom = (id: string, k: string, v: string | boolean) =>
    setF((s) => ({ ...s, rooms: { ...s.rooms, [id]: { ...(s.rooms[id] ?? emptyRoom()), [k]: v } } }));
  const dirty =
    JSON.stringify(webExtraPayload(toWebExtraForm(p.web_extra))) !== JSON.stringify(webExtraPayload(f));
  const c = webExtraDone(f);
  const editable = p.can_edit;

  const save = async () => {
    setError("");
    setBusy(true);
    try {
      await saveProfile(p.id, { web_extra: webExtraPayload(f) });
      toast.success("اتحفظت صفحة الفندق على الموقع");
      void qc.invalidateQueries({ queryKey: profileKeys.one(p.id) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset disabled={!editable || busy} className="space-y-4">
      <div className="rounded-lg bg-muted/50 p-3">
        <p className="text-sm font-medium">
          صفحة الفندق على موقع الشركات {c.done} من {c.total}
        </p>
        <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {c.items.map((i) => (
            <li key={i.label} className={cn("flex items-center gap-1", i.done ? "text-good" : "text-muted-foreground")}>
              {i.done ? <CheckCircle2 className="size-3.5" /> : <Circle className="size-3.5" />}
              {i.label}
            </li>
          ))}
        </ul>
        <p className="mt-1.5 text-xs text-muted-foreground">
          كل الخانات اختيارية — اللي يتساب فاضي ما يظهرش على الموقع.
        </p>
      </div>

      <Block title="المكان" hint="بيظهر تحت اسم الفندق وفي كارت البحث.">
        <div className="grid gap-3 sm:grid-cols-2">
          <L label="نوع المكان">
            <NativeSelect value={f.property_type} onChange={(e) => set({ property_type: e.target.value })}>
              <option value="">مش محدد (فندق)</option>
              {PROPERTY_TYPES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </L>
          <L label="سطر الموقع">
            <Input maxLength={160} value={f.location_note} onChange={(e) => set({ location_note: e.target.value })} placeholder="على البحر مباشرة · 15 دقيقة من المطار" />
          </L>
          <L label="الشاطئ">
            <Input maxLength={80} value={f.beach_note} onChange={(e) => set({ beach_note: e.target.value })} placeholder="شاطئ رملي خاص" />
          </L>
          <L label="المسافة من وسط البلد">
            <Input maxLength={60} value={f.center_distance} onChange={(e) => set({ center_distance: e.target.value })} placeholder="5 كم من وسط البلد" />
          </L>
          <L label="لغات الموظفين (افصل بفاصلة)" className="sm:col-span-2">
            <Input value={f.languages} onChange={(e) => set({ languages: e.target.value })} placeholder="العربي، الإنجليزي، الروسي" />
          </L>
        </div>
      </Block>

      <Block title="أشهر المرافق" hint="اختار لحد 8 من مميزات الفندق تظهر فوق في الصفحة (لو مختارتش، بيظهر أول المتعلّم عليه).">
        {p.amenities.length === 0 ? (
          <p className="text-sm text-muted-foreground">علّم مميزات الفندق الأول في «المميزات والخدمات» فوق.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {p.amenities
              .filter((a) => AMENITY_LABEL[a])
              .map((a) => {
                const on = f.popular.includes(a);
                const Icon = AMENITY_ICON[a] ?? Check;
                return (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && f.popular.length >= 8}
                    onClick={() => set({ popular: on ? f.popular.filter((x) => x !== a) : [...f.popular, a] })}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors disabled:opacity-40",
                      on ? "border-primary bg-primary-solid text-primary-foreground" : "hover:bg-muted",
                    )}
                  >
                    <Icon className="size-3.5" />
                    {AMENITY_LABEL[a]}
                  </button>
                );
              })}
          </div>
        )}
      </Block>

      <Block title="مميزات المكان" hint="كروت صغيرة تحت الصور (لحد 6): عنوان قصير وسطر تحته.">
        {f.stay_highlights.map((h, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <Input maxLength={60} placeholder="فطار ممتاز" value={h.title} onChange={(e) => set({ stay_highlights: f.stay_highlights.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
            <Input maxLength={200} placeholder="بوفيه مفتوح مصري وعالمي" value={h.text} onChange={(e) => set({ stay_highlights: f.stay_highlights.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
            <Button type="button" size="icon" variant="ghost" aria-label="شيلها" onClick={() => set({ stay_highlights: f.stay_highlights.filter((_, j) => j !== i) })}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        {f.stay_highlights.length < 6 && (
          <Button type="button" size="sm" variant="outline" onClick={() => set({ stay_highlights: [...f.stay_highlights, { title: "", text: "" }] })}>
            <Plus className="size-3.5" /> ميزة
          </Button>
        )}
      </Block>

      <Block title="تفاصيل الغرف" hint="بتظهر في جدول الغرف المتاحة وفي صفحة كل غرفة.">
        {p.rooms.length === 0 ? (
          <p className="text-sm text-muted-foreground">مفيش أنواع غرف للفندق لسه.</p>
        ) : (
          <div className="space-y-3">
            {p.rooms.map((rm) => {
              const r = f.rooms[rm.room_type_id] ?? emptyRoom();
              return (
                <div key={rm.room_type_id} className="space-y-2 rounded-md bg-muted/40 p-3">
                  <p className="text-sm font-medium">غرفة {rm.name}</p>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <L label="المساحة (م²)">
                      <Input inputMode="numeric" value={r.size_m2} onChange={(e) => setRoom(rm.room_type_id, "size_m2", e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="32" />
                    </L>
                    <L label="السراير" className="sm:col-span-2">
                      <Input maxLength={120} value={r.beds} onChange={(e) => setRoom(rm.room_type_id, "beds", e.target.value)} placeholder="سرير كبير أو سريرين" />
                    </L>
                    <L label="الإطلالة">
                      <Input maxLength={60} value={r.view} onChange={(e) => setRoom(rm.room_type_id, "view", e.target.value)} placeholder="إطلالة على البحر" />
                    </L>
                  </div>
                  <L label="وصف الغرفة">
                    <textarea rows={2} maxLength={800} className={area} value={r.description} onChange={(e) => setRoom(rm.room_type_id, "description", e.target.value)} placeholder="غرفة واسعة فيها تكييف وميني بار وبلكونة…" />
                  </L>
                  <L label="في الغرفة (افصل بفاصلة)">
                    <Input value={r.facilities} onChange={(e) => setRoom(rm.room_type_id, "facilities", e.target.value)} placeholder="تكييف، ميني بار، شاشة، خزنة، بلكونة" />
                  </L>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={r.nonsmoking} onChange={(e) => setRoom(rm.room_type_id, "nonsmoking", e.target.checked)} />
                    لغير المدخنين
                  </label>
                </div>
              );
            })}
          </div>
        )}
      </Block>

      <Block title="قواعد الفندق" hint="الدخول والخروج بيتاخدوا من «ميعاد الدخول والخروج» فوق، وسياسة الأطفال من «سياسة الأطفال».">
        <div className="grid gap-3 sm:grid-cols-2">
          <L label="الإلغاء">
            <textarea rows={2} maxLength={600} className={area} value={f.rules.cancellation} onChange={(e) => setRule("cancellation", e.target.value)} placeholder="الإلغاء مجاني لحد 7 أيام قبل الوصول…" />
          </L>
          <L label="الدفع المسبق">
            <textarea rows={2} maxLength={400} className={area} value={f.rules.prepayment} onChange={(e) => setRule("prepayment", e.target.value)} placeholder="مفيش دفع أونلاين — فريق الحجوزات بيبعت طريقة الدفع بعد التأكيد" />
          </L>
          <L label="الأطفال والسراير">
            <textarea rows={2} maxLength={600} className={area} value={f.rules.children} onChange={(e) => setRule("children", e.target.value)} placeholder="الأطفال من كل الأعمار مرحب بيهم. مفيش سراير زيادة." />
          </L>
          <L label="السن">
            <Input maxLength={200} value={f.rules.age_restriction} onChange={(e) => setRule("age_restriction", e.target.value)} placeholder="أقل سن للدخول 18 سنة" />
          </L>
          <L label="الحيوانات الأليفة">
            <NativeSelect value={f.rules.pets} onChange={(e) => setRule("pets", e.target.value)}>
              {PETS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </L>
          <L label="ملاحظة عن الحيوانات">
            <Input maxLength={200} value={f.rules.pets_note} onChange={(e) => setRule("pets_note", e.target.value)} />
          </L>
          <L label="المجموعات">
            <Input maxLength={400} value={f.rules.groups} onChange={(e) => setRule("groups", e.target.value)} placeholder="أكتر من 10 غرف بتطبق سياسة المجموعات" />
          </L>
          <L label="التدخين">
            <Input maxLength={200} value={f.rules.smoking} onChange={(e) => setRule("smoking", e.target.value)} placeholder="التدخين ممنوع في الغرف" />
          </L>
          <L label="الحفلات">
            <Input maxLength={200} value={f.rules.parties} onChange={(e) => setRule("parties", e.target.value)} />
          </L>
          <L label="ساعات الهدوء">
            <Input maxLength={60} value={f.rules.quiet_hours} onChange={(e) => setRule("quiet_hours", e.target.value)} placeholder="من 23:00 لـ 07:00" />
          </L>
        </div>
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">طرق الدفع المقبولة في الفندق</p>
          <div className="flex flex-wrap gap-1.5">
            {CARDS.map(([k, l]) => {
              const on = f.rules.cards.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setRule("cards", on ? f.rules.cards.filter((x) => x !== k) : [...f.rules.cards, k])}
                  className={cn("rounded-full border px-3 py-1 text-sm", on ? "border-primary bg-primary-solid text-primary-foreground" : "hover:bg-muted")}
                >
                  {l}
                </button>
              );
            })}
          </div>
        </div>
      </Block>

      <Block title="معلومات مهمة" hint="أي حاجة لازم النزيل يعرفها قبل الحجز (الأوراق المطلوبة، مواعيد الحمامات، رسوم…).">
        <textarea rows={4} maxLength={3000} className={area} value={f.fine_print} onChange={(e) => set({ fine_print: e.target.value })} placeholder="لازم بطاقة أو باسبور لكل النزلاء وقت الدخول…" />
      </Block>

      <Block title="المنطقة حوالين الفندق" hint="أماكن قريبة والمسافة ليها (مطار، شواطئ، مطاعم، مزارات).">
        {f.nearby.map((n, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[10rem_1fr_7rem_auto]">
            <NativeSelect value={n.kind} onChange={(e) => set({ nearby: f.nearby.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)) })}>
              {NEARBY_KINDS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </NativeSelect>
            <Input maxLength={80} placeholder="مطار الغردقة الدولي" value={n.name} onChange={(e) => set({ nearby: f.nearby.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <Input maxLength={20} placeholder="12 كم" value={n.distance} onChange={(e) => set({ nearby: f.nearby.map((x, j) => (j === i ? { ...x, distance: e.target.value } : x)) })} />
            <Button type="button" size="icon" variant="ghost" aria-label="شيله" onClick={() => set({ nearby: f.nearby.filter((_, j) => j !== i) })}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        {f.nearby.length < 40 && (
          <Button type="button" size="sm" variant="outline" onClick={() => set({ nearby: [...f.nearby, { kind: "nearby", name: "", distance: "" }] })}>
            <Plus className="size-3.5" /> مكان
          </Button>
        )}
      </Block>

      <Block title="أسئلة متكررة" hint="لحد 15 سؤال بإجابتهم.">
        {f.faq.map((x, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <Input maxLength={200} placeholder="السؤال" value={x.q} onChange={(e) => set({ faq: f.faq.map((y, j) => (j === i ? { ...y, q: e.target.value } : y)) })} />
            <Input maxLength={1200} placeholder="الإجابة" value={x.a} onChange={(e) => set({ faq: f.faq.map((y, j) => (j === i ? { ...y, a: e.target.value } : y)) })} />
            <Button type="button" size="icon" variant="ghost" aria-label="شيل السؤال" onClick={() => set({ faq: f.faq.filter((_, j) => j !== i) })}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        {f.faq.length < 15 && (
          <Button type="button" size="sm" variant="outline" onClick={() => set({ faq: [...f.faq, { q: "", a: "" }] })}>
            <Plus className="size-3.5" /> سؤال
          </Button>
        )}
      </Block>

      <FormError message={error} />
      {editable && (
        <div className="sticky bottom-2 z-10 flex justify-end">
          <Button type="button" onClick={() => void save()} disabled={busy || !dirty} className="shadow-md">
            <Check className="size-4" /> {busy ? "جارٍ الحفظ…" : dirty ? "حفظ صفحة الموقع" : "محفوظ"}
          </Button>
        </div>
      )}
    </fieldset>
  );
}
