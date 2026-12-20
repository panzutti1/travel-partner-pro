// «إضافة فندق لـ Corporate»: pick an EXISTING hotel (never a new one), see what the system already knows about it,
// choose its pictures, save → the rate sheet. The hotel's data stays on the hotel record (linked by hotel_id).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Check, CheckCircle2, LoaderCircle, MapPin, Search, UtensilsCrossed } from "lucide-react";
import { PageHeader } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDebounced } from "@/features/master-data/components";
import { cn } from "@/lib/utils";
import { corpHotelQuery, corpKeys, corpSearchQuery, saveCorpHotel } from "./api";
import { ImagePicker, type Picks } from "./ImagePicker";
import { HotelFacts } from "./HotelFacts";
import { Thumb } from "./CorporateDashboard";
import { MEAL_PLANS, STARS } from "./model";

const STEPS = ["اختيار الفندق", "الصور", "إعداد الأسعار"];

export function AddHotelPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 250);
  const list = useQuery(corpSearchQuery(q));
  const [picked, setPicked] = useState<string | null>(null);
  const hotel = useQuery({ ...corpHotelQuery(picked ?? ""), enabled: !!picked });
  const [picks, setPicks] = useState<Picks | null>(null);
  const [meal, setMeal] = useState("");
  const [busy, setBusy] = useState(false);
  const step = picked ? 1 : 0;

  const choose = (id: string, added: boolean) => {
    if (added) {
      void nav({ to: "/corporate-b2b-hotel", search: { id, tab: "rates" } });
      return;
    }
    setPicked(id);
    setPicks(null);
  };

  const h = hotel.data?.hotel;
  const current: Picks =
    picks ??
    (h
      ? {
          hero: h.photos[0] ?? "",
          card: h.photos[0] ?? "",
          beach: "",
          gallery: h.photos.slice(0, 12),
        }
      : { hero: "", card: "", beach: "", gallery: [] });

  const save = async () => {
    if (!h) return;
    setBusy(true);
    try {
      await saveCorpHotel(h.id, { ...current, meal_plan: meal });
      await qc.invalidateQueries({ queryKey: corpKeys.all });
      toast.success(`«${h.name}» اتضاف — كمّل بالأسعار`);
      void nav({ to: "/corporate-b2b-hotel", search: { id: h.id, tab: "rates" } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="إضافة فندق إلى Corporate (B2B)"
        description="اختار فندق موجود في السيستم — بياناته وصوره بتيجي منه تلقائي، ومفيش فندق بيتكرر."
        actions={
          <Button variant="outline" asChild>
            <Link to="/corporate-b2b">رجوع</Link>
          </Button>
        }
      />
      <ol className="flex flex-wrap gap-2">
        {STEPS.map((s, i) => (
          <li
            key={s}
            className={cn(
              "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
              i === step
                ? "border-primary bg-primary-solid text-white"
                : i < step
                  ? "border-primary/40 text-primary"
                  : "text-muted-foreground",
            )}
          >
            <span className="grid size-5 place-items-center rounded-full bg-white/20 text-xs font-bold">
              {i < step ? <Check className="size-3" /> : i + 1}
            </span>
            {s}
          </li>
        ))}
      </ol>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <section className="vx-card space-y-3 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="ابحث عن فندق في النظام…"
              className="ps-8"
            />
          </div>
          {list.isLoading && <p className="text-sm text-muted-foreground">بيحمّل…</p>}
          {list.isError && <p className="text-sm text-red-600">{(list.error as Error).message}</p>}
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
            {(list.data ?? []).map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => choose(x.id, x.added)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border p-2 text-start transition hover:border-primary/50",
                    picked === x.id && "border-primary bg-primary/5 ring-1 ring-primary/30",
                  )}
                >
                  <Thumb path={x.photo} className="h-14 w-20" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{x.name}</span>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="size-3" /> {x.destination || "—"}{" "}
                      <span className="text-amber-500">{STARS(x.stars)}</span>
                    </span>
                  </span>
                  {x.added ? (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">مضاف — افتح</span>
                  ) : (
                    picked === x.id && <CheckCircle2 className="size-5 text-primary" />
                  )}
                </button>
              </li>
            ))}
            {list.data && !list.data.length && (
              <li className="p-4 text-sm text-muted-foreground">مفيش فندق بالاسم ده.</li>
            )}
          </ul>
        </section>

        <section className="vx-card space-y-5 p-4">
          {!picked && (
            <p className="py-16 text-center text-muted-foreground">اختار فندق من القائمة.</p>
          )}
          {picked && hotel.isLoading && (
            <p className="py-16 text-center text-muted-foreground">بيجيب بيانات الفندق…</p>
          )}
          {picked && hotel.isError && (
            <p className="text-sm text-red-600">{(hotel.error as Error).message}</p>
          )}
          {h && (
            <>
              <HotelFacts hotel={h} />
              <div className="space-y-1">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <UtensilsCrossed className="size-4" /> نظام الإقامة الأساسي
                </label>
                <Input
                  list="corp-meals-add"
                  value={meal}
                  onChange={(e) => setMeal(e.target.value)}
                  placeholder="Soft All Inclusive"
                  className="max-w-xs"
                />
                <datalist id="corp-meals-add">
                  {MEAL_PLANS.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <ImagePicker hotelId={h.id} photos={h.photos} value={current} onChange={setPicks} />
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <p className="text-xs text-muted-foreground">
                  بيتضاف كـ «مسودة». بيظهر على موقع الشركات لما تضيف فترة أسعار وتضغط «نشر».
                </p>
                <Button onClick={() => void save()} disabled={busy}>
                  {busy && <LoaderCircle className="size-4 animate-spin" />} اختيار هذا الفندق
                  والانتقال للأسعار
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
