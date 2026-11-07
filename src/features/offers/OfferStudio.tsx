// «إنشاء عروض»: pick a hotel or an Umrah / Hajj program, set the offer dates and the selling prices,
// choose whether the sheet carries prices and the company brand, and export it as a PDF.
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Hotel as HotelIcon, MoonStar } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, Loading } from "@/components/app/ui";
import { catalogQuery, coverUrl } from "@/features/hotel-bookings/api";
import { profileQuery } from "@/features/hotels/profile-api";
import { offersQuery } from "@/features/new-booking/api";
import { MEAL_PLANS, type MealPlan } from "@/features/operations/model";
import { useCompany } from "@/features/company/api";
import { downloadBlob, nodeToPdf } from "@/features/documents/pdf";
import { todayCairo } from "@/features/finance/model";
import { ROOM_KINDS, type RoomKind } from "@/features/new-booking/program";
import {
  HotelOfferSheet,
  ProgramOfferSheet,
  type HotelOffer,
  type OfferOptions,
  type ProgramOffer,
} from "./OfferSheet";

type Kind = "hotel" | "program";
const SCALE = 0.62;

const num = (v: string): number | null => {
  const n = Number(v.replace(/,/g, "").trim());
  return v.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
};

function Switch({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
      {label}
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 accent-[var(--primary)]"
      />
    </label>
  );
}

export function OfferStudio() {
  const company = useCompany();
  const sheet = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<Kind>("hotel");
  const [opts, setOpts] = useState<OfferOptions>({ prices: true, brand: true });
  const [from, setFrom] = useState(todayCairo());
  const [to, setTo] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  // hotel
  const catalog = useQuery(catalogQuery);
  const [hotelId, setHotelId] = useState("");
  const profile = useQuery({ ...profileQuery(hotelId), enabled: hotelId !== "" });
  const [meal, setMeal] = useState<MealPlan>("");
  const [rowPrice, setRowPrice] = useState<Record<string, string>>({});

  // program
  const offers = useQuery(offersQuery({ kind: "", on: "", all: false }));
  const programs = useMemo(
    () => (offers.data ?? []).filter((o) => o.program && (o.kind === "umrah" || o.kind === "hajj")),
    [offers.data],
  );
  const [programId, setProgramId] = useState("");
  const [progPrice, setProgPrice] = useState<Record<string, string>>({});
  const program = programs.find((p) => p.id === programId) ?? null;

  const hotelOffer: HotelOffer | null = useMemo(() => {
    const p = profile.data;
    if (!p) return null;
    const pics = [p.cover_path, ...p.photos.map((x) => x.path)]
      .map((x) => coverUrl(x))
      .filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i);
    return {
      name: p.name,
      stars: p.stars,
      place: [p.destination, p.governorate].filter(Boolean).join("، "),
      highlights: p.highlights,
      description: p.description,
      amenities: p.amenities,
      photos: pics,
      from,
      to,
      currency: "EGP",
      mealPlan: MEAL_PLANS[meal] && meal ? MEAL_PLANS[meal] : "",
      rows: p.rooms.map((r) => ({
        label: r.name,
        price: num(rowPrice[r.room_type_id] ?? ""),
      })),
      notes,
    };
  }, [profile.data, from, to, meal, rowPrice, notes]);

  const programOffer: ProgramOffer | null = useMemo(() => {
    const pr = program?.program;
    if (!program || !pr) return null;
    return {
      title: program.title,
      route: pr.route,
      airline: pr.airline,
      days: pr.days,
      nights: pr.nights,
      from,
      to,
      currency: program.currency,
      includes: pr.includes,
      notes: notes || pr.notes,
      childPrice: pr.child_price,
      photo: null,
      options: pr.options.map((o, i) => ({
        name: o.name,
        stays: o.stays.map((s) => ({ city: s.city, nights: s.nights, hotel: s.hotel })),
        prices: Object.fromEntries(
          ROOM_KINDS.map((k) => [
            k,
            num(progPrice[`${i}:${k}`] ?? "") ?? o.prices[k as RoomKind],
          ]).filter(([, v]) => v !== undefined),
        ) as Partial<Record<RoomKind, number>>,
      })),
    };
  }, [program, from, to, notes, progPrice]);

  const ready = kind === "hotel" ? hotelOffer !== null : programOffer !== null;
  const fileName = `عرض - ${kind === "hotel" ? (hotelOffer?.name ?? "") : (programOffer?.title ?? "")}.pdf`;
  const exportPdf = async () => {
    if (!sheet.current) return;
    setBusy(true);
    try {
      downloadBlob(await nodeToPdf(sheet.current), fileName);
      toast.success("اتحمّل ملف العرض");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm" role="group">
          {(
            [
              ["hotel", "فندق", HotelIcon],
              ["program", "عمرة / حج", MoonStar],
            ] as const
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 font-medium transition-colors",
                kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </div>

        {kind === "hotel" ? (
          <>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">الفندق</span>
              <NativeSelect value={hotelId} onChange={(e) => setHotelId(e.target.value)}>
                <option value="">اختار فندق…</option>
                {(catalog.data ?? []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">نظام الوجبات</span>
              <NativeSelect value={meal} onChange={(e) => setMeal(e.target.value as MealPlan)}>
                {Object.entries(MEAL_PLANS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </>
        ) : (
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">البرنامج</span>
            <NativeSelect value={programId} onChange={(e) => setProgramId(e.target.value)}>
              <option value="">اختار برنامج…</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} — {p.supplier_name}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">العرض من</span>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">إلى</span>
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>

        {opts.prices && kind === "hotel" && profile.data && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold">سعر البيع لليلة (جنيه)</legend>
            {profile.data.rooms.length === 0 && (
              <p className="text-xs text-muted-foreground">الفندق ملوش أنواع غرف متسجلة.</p>
            )}
            {profile.data.rooms.map((r) => (
              <label key={r.room_type_id} className="flex items-center gap-2 text-sm">
                <span className="w-24 shrink-0">{r.name}</span>
                <Input
                  inputMode="decimal"
                  dir="ltr"
                  placeholder="0"
                  value={rowPrice[r.room_type_id] ?? ""}
                  onChange={(e) => setRowPrice((m) => ({ ...m, [r.room_type_id]: e.target.value }))}
                />
              </label>
            ))}
          </fieldset>
        )}

        {opts.prices && kind === "program" && program?.program && (
          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-semibold">سعر البيع للفرد ({program.currency})</legend>
            {program.program.options.map((o, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border p-2">
                <p className="text-sm font-medium">{o.name || `الاختيار ${i + 1}`}</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {ROOM_KINDS.map((k) => (
                    <Input
                      key={k}
                      inputMode="decimal"
                      dir="ltr"
                      aria-label={`${o.name} ${k}`}
                      placeholder={o.prices[k] ? String(o.prices[k]) : "—"}
                      value={progPrice[`${i}:${k}`] ?? ""}
                      onChange={(e) => setProgPrice((m) => ({ ...m, [`${i}:${k}`]: e.target.value }))}
                    />
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">ثنائي · ثلاثي · رباعي (سيبه فاضي لسعر البرنامج)</p>
              </div>
            ))}
          </fieldset>
        )}

        <label className="block space-y-1 text-sm">
          <span className="text-muted-foreground">ملاحظة تظهر في العرض (اختياري)</span>
          <Input value={notes} maxLength={160} onChange={(e) => setNotes(e.target.value)} />
        </label>

        <div className="space-y-2">
          <Switch on={opts.prices} onChange={(v) => setOpts((o) => ({ ...o, prices: v }))} label="إظهار الأسعار" />
          <Switch
            on={opts.brand}
            onChange={(v) => setOpts((o) => ({ ...o, brand: v }))}
            label="إظهار لوجو الشركة وبياناتها"
          />
        </div>

        <Button type="button" className="h-11 w-full" disabled={!ready || busy} onClick={() => void exportPdf()}>
          <Download className="size-4" />
          {busy ? "جارٍ تجهيز الملف…" : "تصدير PDF"}
        </Button>
      </div>

      <div className="min-w-0 overflow-auto rounded-2xl border bg-muted/30 p-4">
        {kind === "hotel" && hotelId && profile.isLoading ? (
          <Loading label="جارٍ تحميل الفندق" />
        ) : ready ? (
          <div style={{ width: 794 * SCALE, height: 1123 * SCALE, direction: "ltr" }} className="mx-auto">
            <div style={{ transform: `scale(${SCALE})`, transformOrigin: "top left", width: 794 }}>
              {kind === "hotel" && hotelOffer ? (
                <HotelOfferSheet ref={sheet} offer={hotelOffer} company={company} opts={opts} />
              ) : programOffer ? (
                <ProgramOfferSheet ref={sheet} offer={programOffer} company={company} opts={opts} />
              ) : null}
            </div>
          </div>
        ) : (
          <p className="flex min-h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
            <FileText className="size-4" />
            {kind === "hotel" ? "اختار فندق عشان يظهر العرض" : "اختار برنامج عشان يظهر العرض"}
          </p>
        )}
      </div>
    </div>
  );
}
