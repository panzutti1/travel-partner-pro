import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bus,
  Check,
  Landmark,
  MoreHorizontal,
  PhoneCall,
  Plane,
  Sailboat,
  Stamp,
  Tags,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader, TextField } from "@/components/app/ui";
import { FormError, NoAccess, TextAreaField } from "@/features/master-data/components";
import { dbErrorMessage } from "@/features/master-data/model";
import {
  OFFER_KINDS,
  OFFER_KIND_ORDER,
  offerCanEditQuery,
  type OfferKind,
} from "@/features/new-booking/api";
import { StopsEditor } from "@/features/hotel-bookings/StopsEditor";
import { SchedulesEditor } from "@/features/hotel-bookings/SchedulesEditor";
import { OfferForm, SupplierPick } from "@/features/services/OfferForm";
import {
  EXTERNAL_TITLE,
  MODE_INFO,
  emptyExternal,
  externalItem,
  externalPreset,
  externalProblem,
  type ExternalDraft,
  type Mode,
} from "@/features/services/model";

// «إضافة خدمة» (owner 2026-11-16): the one place to add a service — the kind, «داخلي» (fixed prices
// with us → an offer) or «خارجي» (no prices → registered on one supplier), its data and the supplier.
type Search = { kind?: OfferKind; mode?: Mode };
export const Route = createFileRoute("/_authenticated/add-service")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s["kind"] === "string" && s["kind"] in OFFER_KINDS
      ? { kind: s["kind"] as OfferKind }
      : {}),
    ...(s["mode"] === "internal" || s["mode"] === "external" ? { mode: s["mode"] as Mode } : {}),
  }),
  head: () => ({
    meta: [
      { title: "إضافة خدمة — Valley X" },
      { name: "description", content: "خدمة داخلي بأسعارها أو خارجي على مورد." },
    ],
  }),
  component: AddServicePage,
});

const ICON: Record<OfferKind, LucideIcon> = {
  transport: Bus,
  flight: Plane,
  visa: Stamp,
  umrah: Landmark,
  hajj: Landmark,
  daytrip: Sailboat,
  other: MoreHorizontal,
};
const HINT: Record<OfferKind, string> = {
  transport: "أتوبيس، ليموزين، مطار — بخط سير",
  flight: "تذاكر على خط",
  visa: "لدول معينة",
  umrah: "برامج عمرة",
  hajj: "برامج حج",
  daytrip: "يخت، سفاري، غطس، جولات",
  other: "مرشد، تذاكر، أي خدمة",
};
const ORDER: OfferKind[] = [
  "transport",
  "flight",
  "visa",
  "umrah",
  "hajj",
  "daytrip",
  "other",
].filter((k) => OFFER_KIND_ORDER.includes(k as OfferKind)) as OfferKind[];
const STEPS = ["الخدمة", "داخلي ولا خارجي", "البيانات والمورد"] as const;

function AddServicePage() {
  const { allows } = useAuth();
  const s = Route.useSearch();
  const canInternal = useQuery(offerCanEditQuery).data === true;
  const canExternal = allows("suppliers.create") || allows("suppliers.edit");
  const [kind, setKind] = useState<OfferKind | null>(s.kind ?? null);
  const [mode, setMode] = useState<Mode | null>(s.mode ?? null);
  const [step, setStep] = useState(s.kind ? (s.mode ? 2 : 1) : 0);
  const [done, setDone] = useState<{ supplier: string; mode: Mode } | null>(null);
  const [round, setRound] = useState(0);

  if (!canInternal && !canExternal && !allows("rates.manage") && !allows("sell_prices.manage"))
    return <NoAccess what="إضافة الخدمات" />;

  const again = () => {
    setDone(null);
    setKind(null);
    setMode(null);
    setStep(0);
    setRound((r) => r + 1);
  };

  if (done)
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <PageHeader title="اتضافت الخدمة" />
        <div className="vx-card space-y-3 p-5 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <Check className="size-5 text-good" />
            {done.mode === "internal"
              ? "العرض اتسجل بأسعاره، وفريق الحجز هيلاقيه في «عروضنا» وقت الحجز."
              : "الخدمة اتسجلت على المورد، وفريق الحجز هيلاقيه في «خارجي» ويكلمه على السعر."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={again}>ضيف خدمة تانية</Button>
            {done.supplier && (
              <Button asChild variant="outline">
                <Link to="/suppliers" search={{ id: done.supplier }}>
                  افتح صفحة المورد
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    );

  return (
    <div className="mx-auto max-w-3xl" key={round}>
      <PageHeader
        title="إضافة خدمة"
        description="اختار الخدمة، وهل هي داخلي بأسعارها عندنا ولا خارجي بنسأل عليها المورد، وبعدين بياناتها والمورد اللي بيقدمها."
      />
      <ol className="mb-5 flex flex-wrap gap-2 text-sm" aria-label="الخطوات">
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? "step" : undefined}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1",
              i === step
                ? "border-primary bg-primary text-primary-foreground"
                : i < step
                  ? "border-primary/40 text-primary"
                  : "text-muted-foreground",
            )}
          >
            {i < step ? (
              <Check className="size-3.5" />
            ) : (
              <span className="tabular-nums">{i + 1}</span>
            )}
            {i === 0 && kind && i < step
              ? OFFER_KINDS[kind]
              : i === 1 && mode && i < step
                ? mode === "internal"
                  ? "داخلي"
                  : "خارجي"
                : label}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {ORDER.map((k) => {
            const Icon = ICON[k];
            return (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setKind(k);
                  setStep(1);
                }}
                className="vx-card flex items-start gap-3 p-4 text-start transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="rounded-lg bg-primary/10 p-2 text-primary">
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block font-semibold">{OFFER_KINDS[k]}</span>
                  <span className="block text-sm text-muted-foreground">{HINT[k]}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {step === 1 && kind && (
        <div className="grid gap-3 sm:grid-cols-2">
          {(["internal", "external"] as const).map((m) => {
            const allowed = m === "internal" ? canInternal : canExternal;
            const Icon = m === "internal" ? Tags : PhoneCall;
            return (
              <button
                key={m}
                type="button"
                disabled={!allowed}
                onClick={() => {
                  setMode(m);
                  setStep(2);
                }}
                className={cn(
                  "vx-card flex items-start gap-3 p-4 text-start transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                  allowed ? "hover:border-primary" : "cursor-not-allowed opacity-50",
                )}
              >
                <span className="rounded-lg bg-primary/10 p-2 text-primary">
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block font-semibold">{MODE_INFO[m].label}</span>
                  <span className="block text-sm text-muted-foreground">{MODE_INFO[m].hint}</span>
                  {!allowed && (
                    <span className="mt-1 block text-xs text-bad">
                      {m === "internal"
                        ? "الأسعار للتعاقدات والتسعير بس"
                        : "تسجيل الموردين للتعاقدات بس"}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {step === 2 && kind && mode === "internal" && (
        <div className="vx-card p-4">
          <OfferForm
            offer={null}
            kind={kind}
            lockKind
            onSaved={(supplier) => setDone({ supplier, mode: "internal" })}
            onCancel={() => setStep(1)}
          />
        </div>
      )}

      {step === 2 && kind && mode === "external" && (
        <ExternalForm
          kind={kind}
          onSaved={(supplier) => setDone({ supplier, mode: "external" })}
          onBack={() => setStep(1)}
        />
      )}

      {step > 0 && !(step === 2) && (
        <div className="mt-5">
          <Button type="button" variant="outline" onClick={() => setStep(step - 1)}>
            <ArrowRight className="size-4" /> رجوع
          </Button>
        </div>
      )}
    </div>
  );
}

function ExternalForm({
  kind,
  onSaved,
  onBack,
}: {
  kind: OfferKind;
  onSaved: (supplier: string) => void;
  onBack: () => void;
}) {
  const [d, setD] = useState<ExternalDraft>(emptyExternal);
  const [supplier, setSupplier] = useState("");
  const [error, setError] = useState("");
  const qc = useQueryClient();
  const set = (p: Partial<ExternalDraft>) => setD((x) => ({ ...x, ...p }));
  const title = EXTERNAL_TITLE[kind];
  const save = useMutation({
    mutationFn: async () => {
      const r = await supabase.rpc("supplier_service_add", {
        _party: supplier,
        _item: externalItem(kind, d) as never,
      });
      if (r.error) {
        const msg = r.error.message ?? "";
        throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(r.error, "تعذر حفظ الخدمة."));
      }
    },
    onSuccess: () => {
      toast.success("اتضافت الخدمة على المورد");
      void qc.invalidateQueries({ queryKey: ["hb", "service-suppliers"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      onSaved(supplier);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <form
      className="vx-card space-y-4 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const bad = externalProblem(kind, d, supplier);
        if (bad) return setError(bad);
        setError("");
        save.mutate();
      }}
    >
      <h2 className="font-semibold">{OFFER_KINDS[kind]} — خارجي</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {(kind === "transport" || kind === "flight") && (
          <>
            <TextField
              label={kind === "flight" ? "من (اختياري)" : "من"}
              value={d.from}
              onChange={(e) => set({ from: e.target.value })}
              placeholder="القاهرة"
              required={kind === "transport"}
            />
            <TextField
              label={kind === "flight" ? "إلى (اختياري)" : "إلى"}
              value={d.to}
              onChange={(e) => set({ to: e.target.value })}
              placeholder={kind === "flight" ? "جدة" : "الغردقة"}
              required={kind === "transport"}
            />
          </>
        )}
        {kind === "visa" && (
          <TextField
            label="الدول (افصل بفاصلة)"
            value={d.countries}
            onChange={(e) => set({ countries: e.target.value })}
            placeholder="السعودية، الإمارات، تركيا"
            required
            className="sm:col-span-2"
          />
        )}
        {title && (
          <TextField
            label={title.label}
            value={d.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder={title.ph}
            maxLength={200}
            required={title.required}
            className="sm:col-span-2"
          />
        )}
      </div>
      {kind === "transport" && (
        <StopsEditor stops={d.stops} from={d.from} to={d.to} onChange={(stops) => set({ stops })} />
      )}
      {kind === "flight" && (
        <SchedulesEditor
          rows={d.schedules}
          from={d.from}
          to={d.to}
          onChange={(schedules) => set({ schedules })}
        />
      )}
      <TextAreaField
        label="ملاحظات (اختياري)"
        rows={2}
        maxLength={1000}
        value={d.notes}
        onChange={(e) => set({ notes: e.target.value })}
      />
      <SupplierPick
        kind={kind}
        value={supplier}
        onChange={setSupplier}
        preset={externalPreset(kind, d)}
      />
      <FormError message={error} />
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="outline" disabled={save.isPending} onClick={onBack}>
          <ArrowRight className="size-4" /> رجوع
        </Button>
        <Button type="submit" disabled={save.isPending}>
          <Check className="size-4" /> {save.isPending ? "جارٍ الحفظ…" : "حفظ الخدمة"}
        </Button>
      </div>
    </form>
  );
}
