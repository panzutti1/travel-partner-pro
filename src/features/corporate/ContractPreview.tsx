import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { FileUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { stayRatesQuery, type SeasonRow } from "@/features/operations/api";
import { MEAL_PLANS } from "@/features/operations/model";
import { corpHotelQuery, corpSearchQuery } from "./api";
import { AttachContractRoom } from "./AttachContractRoom";
import { simulateRate, type Pricing } from "./contractPricing";
import { money, type Period } from "./model";
import type { Contract, Rate } from "../../../supabase/functions/_shared/pickalbatros";

type Batch = { id: string; template: string; digest: string; source: string; created_at: string; snapshot: Contract };
type Mapping = {
  source_hotel: string; source_room: string; accommodation_id: string;
  room_type_id: string | null; corporate_room: string; corporate_meal: string; internal_meal: string;
};
type InternalRoom = { room_type_id: string; room_types: { code: string; name_ar: string; base_occupancy: number } | null };
const intake = supabase as unknown as SupabaseClient;
const pendingRule = "قاعدة التسعير مطلوبة";
const selectClass = "h-9 min-w-0 rounded-md border bg-background px-2 text-sm";

export function ContractPreviewButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <FileUp className="size-4" /> استيراد عقد PDF
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] w-[96vw] max-w-6xl overflow-y-auto" dir="rtl">
          <DialogHeader><DialogTitle>معاينة عقود أسعار الفنادق</DialogTitle></DialogHeader>
          {open && <ContractPreview />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ContractPreview() {
  const [pricing, setPricing] = useState<Pricing>({ cost: "", internal: "", corporate: "" });
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [hotel, setHotel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recent = useQuery({
    queryKey: ["contract-preview", "history"],
    queryFn: async () => {
      const r = await intake.from("hotel_contract_previews").select("id,source,created_at")
        .order("created_at", { ascending: false }).limit(12);
      if (r.error) throw r.error;
      return r.data as Pick<Batch, "id" | "source" | "created_at">[];
    },
  });
  const mapping = useQuery({
    queryKey: ["contract-preview", "mappings", batch?.template],
    enabled: !!batch,
    queryFn: async () => {
      const r = await intake.from("hotel_contract_mappings").select("*").eq("template", batch!.template);
      if (r.error) throw r.error;
      return r.data as Mapping[];
    },
  });
  const view = (result: Batch) => {
    setBatch(result);
    setPricing({ cost: "", internal: "", corporate: "" });
    setHotel(result.snapshot.hotels[0] ?? "");
  };
  const run = async (kind: "file" | "drive" | "history", historyId?: string) => {
    setBusy(true);
    setError("");
    try {
      if (kind === "history") {
        const r = await intake.from("hotel_contract_previews").select("*").eq("id", historyId).single();
        if (r.error) throw r.error;
        view(r.data as Batch);
        return;
      }
      const body = new FormData();
      if (kind === "file" && file) body.set("file", file);
      else body.set("url", url.trim());
      const { data, error: issue } = await supabase.functions.invoke<{ batch: Batch; duplicate: boolean }>(
        "hotel-contract-preview", { body },
      );
      if (issue instanceof FunctionsHttpError) {
        const response = await issue.context.json().catch(() => null);
        throw new Error(response?.error ?? issue.message);
      }
      if (issue || !data) throw new Error(issue?.message ?? "تعذّر فتح المعاينة.");
      view(data.batch);
      if (data.duplicate) toast.info("النسخة موجودة بالفعل. فتحنا نفس المعاينة.");
      await recent.refetch();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذّر فتح المعاينة.");
    } finally {
      setBusy(false);
    }
  };

  const rates = batch?.snapshot.rates ?? [];
  const mappings = mapping.data ?? [];
  const matched = rates.filter((rate) => {
    const hotelMapping = mappings.find((m) => m.source_hotel === rate.hotel && !m.source_room);
    return hotelMapping && mappings.some((m) => m.source_hotel === rate.hotel &&
      m.source_room === rate.room && m.accommodation_id === hotelMapping.accommodation_id);
  }).length;

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid gap-3 rounded-lg border p-3 md:grid-cols-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-36 flex-1 text-sm">
            رابط Drive عام
            <Input dir="ltr" type="url" maxLength={500} disabled={busy} value={url}
              onChange={(e) => setUrl(e.target.value)} />
          </label>
          <Button disabled={busy || !url.trim()} onClick={() => void run("drive")}>معاينة من Drive</Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-36 flex-1 text-sm">
            ملف العقد
            <Input type="file" accept="application/pdf,.pdf" disabled={busy}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <Button variant="outline" disabled={busy || !file} onClick={() => void run("file")}>معاينة الملف</Button>
        </div>
        {!!recent.data?.length && (
          <label className="text-sm md:col-span-2">
            آخر المعاينات
            <select className={selectClass + " ms-2 max-w-full"} value={batch?.id ?? ""} disabled={busy}
              onChange={(e) => e.target.value && void run("history", e.target.value)}>
              <option value="">اختار معاينة</option>
              {recent.data.map((r) => <option key={r.id} value={r.id}>{r.source} · {new Date(r.created_at).toLocaleString("ar-EG")}</option>)}
            </select>
          </label>
        )}
      </div>
      {busy && <p role="status" className="text-sm">جاري تجهيز المعاينة…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {recent.isError && <p className="text-sm text-muted-foreground">سجل المعاينات غير متاح.</p>}
      {batch && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <strong>{batch.snapshot.hotels.length} فندق</strong>
            <span>{batch.snapshot.hotels.filter((name) => mappings.some((m) => m.source_hotel === name && !m.source_room)).length} فندق مربوط</span>
            <span>{rates.length} سطر سعر</span>
            <span>{matched} سطر مطابق بالفندق والغرفة</span>
            <span>{rates.length - matched} محتاج مطابقة</span>
            <span>{batch.snapshot.issues.length + batch.snapshot.rules.filter((r) => r.status === "review").length} بند للمراجعة</span>
          </div>
          <fieldset className="grid gap-2 rounded-lg border p-3 text-sm md:grid-cols-3">
            <legend className="px-1 font-semibold">تجربة التسعير للمعاينة فقط</legend>
            <label>حساب تكلفة الإقامة
              <select className={selectClass + " mt-1 block w-full"} value={pricing.cost}
                onChange={(e) => setPricing({ ...pricing, cost: e.target.value as Pricing["cost"] })}>
                <option value="">اختار طريقة الحساب</option>
                <option value="gross">سعر العقد بالكامل</option>
                <option value="net">سعر العقد بعد خصم عمولة الفندق</option>
              </select>
            </label>
            <label>نسبة الإضافة على التكلفة للبيع الداخلي %
              <Input type="number" min={0} step="0.01" dir="ltr" value={pricing.internal}
                onChange={(e) => setPricing({ ...pricing, internal: e.target.value })} />
            </label>
            <label>نسبة الإضافة على التكلفة لـ B2B %
              <Input type="number" min={0} step="0.01" dir="ltr" value={pricing.corporate}
                onChange={(e) => setPricing({ ...pricing, corporate: e.target.value })} />
            </label>
            <p className="text-xs text-muted-foreground md:col-span-3">
              الحساب على سعر الدبل أو الوحدة في العقد فقط. اكتب صفر لو مفيش إضافة. القيم مؤقتة ومش بتتحفظ.
            </p>
          </fieldset>
          {mapping.isError ? <Button variant="outline" onClick={() => void mapping.refetch()}>أعد تحميل المطابقات</Button>
            : <label className="block text-sm">
              الفندق في العقد
              <select className={selectClass + " ms-2 max-w-full"} value={hotel} onChange={(e) => setHotel(e.target.value)}>
                {batch.snapshot.hotels.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>}
          {!mapping.isError && hotel && (
            <HotelPreview key={batch.id + hotel} batch={batch} hotel={hotel} mappings={mappings} pricing={pricing} />
          )}
          {!!batch.snapshot.issues.length && (
            <details className="rounded-lg border p-3 text-sm">
              <summary>مشاكل القراءة</summary>
              <ul className="list-inside list-disc">{batch.snapshot.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>
            </details>
          )}
          <details className="rounded-lg border p-3 text-sm">
            <summary>الشروط العامة والبنود اللي نطاقها غير محدد</summary>
            <Rules rules={batch.snapshot.rules.filter((r) => !r.hotel)} />
          </details>
        </>
      )}
    </div>
  );
}

function Rules({ rules }: { rules: Contract["rules"] }) {
  return (
    <ul className="space-y-2 pt-2">
      {rules.map((rule, i) => (
        <li key={i} className="border-b pb-1">
          <span className="text-xs text-muted-foreground">
            صفحة {rule.page} · {rule.status === "review" ? "محتاج مراجعة" : "مذكور صراحة"}
            {rule.room && <> · <bdi>{rule.room}</bdi></>}
            {rule.basis && <> · <bdi>{rule.basis}</bdi></>}
          </span>
          <p dir="auto">{rule.text}</p>
          {rule.reason && <p className="text-xs text-muted-foreground">{rule.reason}</p>}
        </li>
      ))}
    </ul>
  );
}

function HotelPreview({ batch, hotel, mappings, pricing }: { batch: Batch; hotel: string; mappings: Mapping[]; pricing: Pricing }) {
  const qc = useQueryClient();
  const [term, setTerm] = useState("");
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const rates = batch.snapshot.rates.filter((r) => r.hotel === hotel);
  const id = mappings.find((m) => m.source_hotel === hotel && !m.source_room)?.accommodation_id ?? "";
  const choices = useQuery({ ...corpSearchQuery(search), enabled: search.length >= 2 });
  const detail = useQuery({ ...corpHotelQuery(id), enabled: !!id });
  const internal = useQuery({ ...stayRatesQuery(id), enabled: !!id });
  const rooms = useQuery({
    queryKey: ["contract-preview", "rooms", id], enabled: !!id,
    queryFn: async () => {
      const result = await supabase.from("accommodation_room_types")
        .select("room_type_id,room_types(code,name_ar,base_occupancy)")
        .eq("accommodation_id", id).eq("is_active", true);
      if (result.error) throw result.error;
      return result.data as unknown as InternalRoom[];
    },
  });

  const save = async (patch: Omit<Mapping, "source_hotel">) => {
    setBusy(true);
    try {
      const result = await intake.from("hotel_contract_mappings").upsert(
        { ...patch, template: batch.template, source_hotel: hotel },
        { onConflict: "template,source_hotel,source_room" },
      );
      if (result.error) throw result.error;
      await qc.invalidateQueries({ queryKey: ["contract-preview", "mappings", batch.template] });
      toast.success("اتحفظت المطابقة.");
    } catch (issue) {
      toast.error(issue instanceof Error ? issue.message : "تعذّر حفظ المطابقة.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="min-w-0 space-y-3 rounded-lg border p-3">
      <h3 className="font-semibold" dir="auto">{hotel}</h3>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(term.trim()); setChosen(""); }}>
        <label className="text-sm">اسم أو كود الفندق في السيستم
          <Input value={term} onChange={(e) => setTerm(e.target.value)} />
        </label>
        <Button type="submit" variant="outline" disabled={term.trim().length < 2 || busy}>بحث</Button>
        {!!choices.data?.length && (
          <>
            <select aria-label="الفندق المطابق" className={selectClass} value={chosen} onChange={(e) => setChosen(e.target.value)}>
              <option value="">اختار الفندق</option>
              {choices.data.map((h) => <option key={h.id} value={h.id}>{h.code} · {h.name} · {h.destination}</option>)}
            </select>
            <Button type="button" disabled={!chosen || busy} onClick={() => void save({
              source_room: "", accommodation_id: chosen, room_type_id: null,
              corporate_room: "", corporate_meal: "", internal_meal: "",
            })}>حفظ مطابقة الفندق</Button>
          </>
        )}
      </form>
      {choices.isError && <p className="text-sm text-destructive">تعذّر البحث عن الفنادق.</p>}
      {choices.isSuccess && !choices.data.length && <p className="text-sm">مفيش فندق مطابق للبحث.</p>}
      {detail.data && <p className="text-sm">مطابق مع {detail.data.hotel.code} · {detail.data.hotel.name}</p>}
      {id && (detail.isError || internal.isError || rooms.isError) && <p className="text-sm text-destructive">بعض بيانات المقارنة تعذّر تحميلها.</p>}
      {[...new Set(rates.map((r) => r.room))].map((room) => (
        <RoomPreview key={id + room} room={room} id={id} busy={busy}
          mapping={mappings.find((m) => m.source_hotel === hotel && m.source_room === room && m.accommodation_id === id)}
          rates={rates.filter((r) => r.room === room)} pricing={pricing} rules={batch.snapshot.rules}
          rooms={rooms.data ?? []} periods={detail.data?.periods ?? []} internal={internal.data ?? []}
          loading={!!id && (detail.isPending || internal.isPending || rooms.isPending)}
          onSave={(patch) => void save({ ...patch, source_room: room, accommodation_id: id })} />
      ))}
      <details className="text-sm"><summary>الشروط والرسوم الخاصة بالفندق</summary>
        <Rules rules={batch.snapshot.rules.filter((r) => r.hotel === hotel)} />
      </details>
    </section>
  );
}

function currentInternal(rate: Rate, mapping: Mapping, seasons: SeasonRow[], kind: "cost" | "sell") {
  const matches = seasons.filter((s) => s.kind === kind && s.status === "active" && s.currency === rate.currency
    && s.meal_plan === mapping.internal_meal && s.valid_from <= rate.to && s.valid_to >= rate.from
    && s.rooms.some((room) => room.room_type_id === mapping.room_type_id));
  return matches.map((s) => {
    const room = s.rooms.find((item) => item.room_type_id === mapping.room_type_id)!;
    const scope = s.supplier?.name ?? s.customer?.name ?? s.category?.name ?? "عام";
    const weekday = money(room.weekday_price);
    const weekend = room.weekend_price !== room.weekday_price && room.weekend_price != null ? " / " + money(room.weekend_price) + " ويك إند" : "";
    const overrides = s.dates?.some((d) => d.count > 0) ? " · فيه أسعار يومية خاصة" : "";
    return scope + " · " + weekday + weekend + " · " + s.valid_from + " → " + s.valid_to + overrides;
  });
}

function RoomPreview({ id, room, mapping, rates, rooms, periods, internal, onSave, busy, loading, pricing, rules }: {
  pricing: Pricing; rules: Contract["rules"];
  id: string; room: string; mapping: Mapping | undefined; rates: Rate[]; rooms: InternalRoom[];
  periods: Period[]; internal: SeasonRow[]; busy: boolean; loading: boolean;
  onSave: (patch: Omit<Mapping, "source_hotel" | "source_room" | "accommodation_id">) => void;
}) {
  const [internalId, setInternalId] = useState(mapping?.room_type_id ?? "");
  const [internalMeal, setInternalMeal] = useState(mapping?.internal_meal ?? "");
  const unique = [...new Map(periods.map((p) => [JSON.stringify([p.room, p.meal]), p])).keys()];
  const [corporate, setCorporate] = useState(mapping?.corporate_meal ? JSON.stringify([mapping.corporate_room, mapping.corporate_meal]) : "");
  const save = () => {
    const [corporate_room, corporate_meal] = corporate ? JSON.parse(corporate) as [string, string] : ["", ""];
    onSave({ room_type_id: internalId || null, internal_meal: internalId ? internalMeal : "", corporate_room, corporate_meal });
  };
  const current = (r: Rate, kind: "cost" | "sell" | "corporate") => {
    if (!mapping) return "محتاج مطابقة";
    if (loading) return "جاري التحميل…";
    const values = kind === "corporate"
      ? mapping.corporate_meal ? periods.filter((p) => p.room === mapping.corporate_room && p.meal === mapping.corporate_meal
        && p.currency === r.currency && p.from <= r.to && p.to >= r.from && p.dbl != null)
        .map((p) => money(p.dbl) + " · " + p.from + " → " + p.to) : []
      : mapping.room_type_id && mapping.internal_meal ? currentInternal(r, mapping, internal, kind) : [];
    return values.length ? values.join(" | ") : "مفيش سعر مطابق ظاهر";
  };

  return (
    <details className="rounded-lg border p-2 text-sm" open>
      <summary className="cursor-pointer font-semibold"><bdi>{room}</bdi> · {rates.length} فترة · {mapping ? "مطابق" : "محتاج مطابقة"}</summary>
      {id && (
        <div className="my-2 flex flex-wrap items-end gap-2">
          <label>الغرفة الداخلية
            <select className={selectClass + " ms-1"} value={internalId} onChange={(e) => setInternalId(e.target.value)}>
              <option value="">اختار غرفة</option>
              {rooms.map((r) => <option key={r.room_type_id} value={r.room_type_id}>{r.room_types?.code} · {r.room_types?.name_ar} ({r.room_types?.base_occupancy})</option>)}
            </select>
          </label>
          <AttachContractRoom
            hotelId={id}
            sourceRoom={room}
            linkedIds={rooms.map((r) => r.room_type_id)}
            disabled={busy || loading}
            onSelect={setInternalId}
          />
          <label>نظام الإقامة الداخلي
            <select className={selectClass + " ms-1"} value={internalMeal} onChange={(e) => setInternalMeal(e.target.value)}>
              {Object.entries(MEAL_PLANS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>غرفة وإقامة B2B
            <select className={selectClass + " ms-1"} value={corporate} onChange={(e) => setCorporate(e.target.value)}>
              <option value="">اختار</option>
              {unique.map((value) => {
                const [label, meal] = JSON.parse(value) as [string, string];
                return <option key={value} value={value}>{label || "الغرفة الافتراضية"} · {meal}</option>;
              })}
            </select>
          </label>
          <Button size="sm" variant="outline" disabled={busy || (!corporate && !internalId) || (!!internalId && !internalMeal)}
            onClick={save}>حفظ مطابقة الغرفة</Button>
        </div>
      )}
      <div className="mt-2 overflow-x-auto">
        <table className="min-w-[900px] border-collapse text-start text-xs">
          <thead className="bg-muted">
            <tr>{["الفترة والمصدر", "سعر العقد", "العمولة", "التكلفة الحالية", "البيع الحالي", "B2B الحالي", "تكلفة تجريبية", "بيع داخلي تجريبي", "B2B تجريبي"].map((h) =>
              <th scope="col" className="p-2 text-start" key={h}>{h}</th>)}</tr>
          </thead>
          <tbody>{rates.map((r, i) => {
            const quote = simulateRate(r, pricing, rules);
            return (
            <tr key={i} className="border-b align-top">
              <td className="p-2"><bdi>{r.from} → {r.to}</bdi>
                <details><summary>صفحة {r.page} · {r.status === "explicit" ? "مذكور صراحة" : "محتاج مراجعة"}</summary>
                  <div dir="auto">{r.source}</div><div dir="auto">{r.meal ?? "نظام الإقامة يحتاج مراجعة"} · {r.unit}</div>
                </details>
              </td>
              <td className="p-2"><bdi>{money(r.amount)} {r.currency}</bdi></td>
              <td className="p-2">{r.commission == null ? "مراجعة" : r.commission + "%"}</td>
              <td className="p-2">{current(r, "cost")}</td>
              <td className="p-2">{current(r, "sell")}</td>
              <td className="p-2">{current(r, "corporate")}</td>
              {[quote.cost, quote.internal, quote.corporate].map((value, index) => (
                <td key={index} className="p-2 tabular-nums">
                  {value != null ? value.toLocaleString("en-US", { maximumFractionDigits: 2 })
                    : quote.review ? "محتاج مراجعة" : pendingRule}
                </td>
              ))}
            </tr>
            );
          })}</tbody>
        </table>
      </div>
    </details>
  );
}
