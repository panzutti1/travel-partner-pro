import { useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  BedDouble,
  CalendarDays,
  CheckCircle2,
  FileText,
  ImageIcon,
  LoaderCircle,
  Paperclip,
  Send,
  ShieldCheck,
  Upload,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { linkSubmit, linkViewQuery, type LinkView } from "@/features/booking-docs/api";
import { logoUrl } from "@/features/company/api";
import { SERVICE_FIELDS, SERVICE_KINDS } from "@/features/hotel-bookings/model";
import { mealText } from "@/features/documents/model";

// The supplier's page (no login): the request without prices, and an upload for the answer.
export const Route = createFileRoute("/s/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "طلب حجز" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SupplierPage,
});

const day = (d: string) =>
  d
    ? new Date(`${d}T00:00:00`).toLocaleDateString("ar-EG", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "—";

function SupplierPage() {
  const { token } = Route.useParams();
  const q = useQuery(linkViewQuery(token));
  if (q.isLoading)
    return (
      <Shell>
        <p className="flex items-center justify-center gap-2 py-24 text-muted-foreground">
          <LoaderCircle className="size-5 animate-spin" /> جارٍ التحميل…
        </p>
      </Shell>
    );
  if (q.error || !q.data)
    return (
      <Shell>
        <div className="mx-auto max-w-md py-24 text-center">
          <X className="mx-auto size-10 text-bad" />
          <h1 className="mt-3 text-xl font-bold">اللينك ده مش شغال</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            ممكن يكون انتهى أو الحجز اتلغى. كلّم الشركة اللي بعتتلك اللينك.
          </p>
        </div>
      </Shell>
    );
  return (
    <Shell brand={q.data.company.brand_color}>
      <Request v={q.data} token={token} onDone={() => void q.refetch()} />
    </Shell>
  );
}

function Shell({ children, brand }: { children: React.ReactNode; brand?: string | null }) {
  return (
    <div
      dir="rtl"
      lang="ar"
      className="min-h-screen bg-muted/40"
      style={{ ["--brand" as string]: brand || "#1F4A33" }}
    >
      {children}
    </div>
  );
}

function Request({ v, token, onDone }: { v: LinkView; token: string; onDone: () => void }) {
  const logo = logoUrl(v.company.logo_path);
  const confirmed = v.stage === "confirmed" || v.stage === "checked_in";
  const kindLabel =
    v.kind === "service" && v.service
      ? (SERVICE_KINDS[v.service.kind as keyof typeof SERVICE_KINDS] ?? "خدمة")
      : "فندق";
  const fields =
    v.service && v.service.kind in SERVICE_FIELDS
      ? SERVICE_FIELDS[v.service.kind as keyof typeof SERVICE_FIELDS]
          .map(
            (f) =>
              [
                f.label.replace(/ \(.*\)$/, ""),
                String(v.service!.details?.[f.key] ?? "").trim(),
              ] as const,
          )
          .filter(([, x]) => x)
      : [];
  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-6 sm:py-10">
      <header
        className="flex items-center gap-3 rounded-2xl p-4 text-white shadow-sm"
        style={{ background: "var(--brand)" }}
      >
        {logo && (
          <img src={logo} alt="" className="size-12 rounded-xl bg-white object-contain p-1" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold">{v.company.name}</p>
          <p className="text-sm opacity-85">
            طلب حجز {kindLabel} <span dir="ltr">{v.ref}</span>
          </p>
        </div>
        <ShieldCheck className="size-6 opacity-80" />
      </header>

      <section className="rounded-2xl border bg-card p-4 shadow-sm">
        <p className="text-sm text-muted-foreground">إلى</p>
        <p className="text-lg font-bold">{v.supplier || v.hotel}</p>
        <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
          {v.hotel && <Item icon={<BedDouble className="size-4" />} k="الفندق" v={v.hotel} />}
          {v.service && (
            <Item icon={<FileText className="size-4" />} k="الخدمة" v={v.service.title} />
          )}
          <Item
            icon={<CalendarDays className="size-4" />}
            k={v.hotel ? "الدخول" : "التاريخ"}
            v={day(v.check_in)}
          />
          {v.hotel && (
            <Item icon={<CalendarDays className="size-4" />} k="الخروج" v={day(v.check_out)} />
          )}
          {v.hotel && v.meal_plan && <Item k="الوجبات" v={mealText(v.meal_plan)} />}
          {fields.map(([k, x]) => (
            <Item key={k} k={k} v={x} />
          ))}
        </dl>
        {v.rooms.length > 0 && (
          <div className="mt-4 space-y-2">
            {v.rooms.map((r, i) => (
              <div key={i} className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
                <p className="font-semibold">
                  {r.qty} × {r.name}
                </p>
                {(r.guest_names ?? []).filter(Boolean).length > 0 && (
                  <p className="text-muted-foreground">
                    {(r.guest_names ?? []).filter(Boolean).map((n, j) => (
                      <bdi key={j} className="me-2 inline-block">
                        {n}
                      </bdi>
                    ))}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
        {v.people.length > 0 && v.rooms.length === 0 && (
          <div className="mt-4">
            <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
              <Users className="size-4" /> الأسماء ({v.people.length})
            </p>
            <ol className="grid gap-1 text-sm sm:grid-cols-2">
              {v.people.map((n, i) => (
                <li key={i} className="flex gap-2 rounded-md bg-muted/60 px-2 py-1">
                  <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
                  <bdi className="font-medium">{n}</bdi>
                </li>
              ))}
            </ol>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          المستندات (الباسبور والصور…) وصلتلكم في ملف الطلب على واتساب.
        </p>
      </section>

      {confirmed && (
        <section className="flex items-start gap-3 rounded-2xl border border-good/40 bg-good/5 p-4">
          <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-good" />
          <div>
            <p className="font-bold">الحجز اتأكد — شكرًا</p>
            {v.confirmation_no && (
              <p className="text-sm">
                رقم التأكيد <b dir="ltr">{v.confirmation_no}</b>
              </p>
            )}
            {v.answers.length > 0 && (
              <p className="text-sm text-muted-foreground">
                وصلنا: {v.answers.map((a) => a.file_name || a.label).join("، ")}
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">لو عندكم ملف زيادة ارفعوه تحت.</p>
          </div>
        </section>
      )}

      <Answer v={v} token={token} onDone={onDone} />
    </div>
  );
}

function Item({ k, v, icon }: { k: string; v: string; icon?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      {icon && <span className="mt-0.5 text-muted-foreground">{icon}</span>}
      <div>
        <dt className="text-xs text-muted-foreground">{k}</dt>
        <dd className="font-semibold" dir="auto">
          {v}
        </dd>
      </div>
    </div>
  );
}

function Answer({ v, token, onDone }: { v: LinkView; token: string; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [conf, setConf] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState<null | { files: number; confirmed: boolean }>(null);
  const word =
    v.service?.kind === "visa"
      ? "التأشيرة"
      : v.service?.kind === "flight"
        ? "التذاكر"
        : "التأكيد / الفاوتشر";
  const send = useMutation({
    mutationFn: () => {
      if (files.length === 0 && !conf.trim()) throw new Error(`ارفع ${word} أو اكتب رقم التأكيد`);
      return linkSubmit(token, files, conf.trim(), note.trim());
    },
    onSuccess: (r) => {
      setSent(r);
      setFiles([]);
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإرسال"),
  });
  if (sent)
    return (
      <section className="rounded-2xl border bg-card p-6 text-center shadow-sm">
        <CheckCircle2 className="mx-auto size-12 text-good" />
        <p className="mt-2 text-lg font-bold">وصلنا — شكرًا ليكم</p>
        <p className="text-sm text-muted-foreground">
          {sent.files > 0 ? `اترفع ${sent.files} ملف. ` : ""}
          {sent.confirmed ? "الحجز اتأكد عندنا." : ""}
        </p>
        <Button className="mt-4" variant="outline" onClick={() => setSent(null)}>
          ارفع ملف تاني
        </Button>
      </section>
    );
  return (
    <form
      className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        send.mutate();
      }}
    >
      <p className="flex items-center gap-2 font-bold">
        <Upload className="size-5" style={{ color: "var(--brand)" }} /> ارفع {word}
      </p>
      <input
        ref={ref}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
        className="hidden"
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = "";
          setFiles((x) => [...x, ...list].slice(0, 20));
        }}
      />
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className="flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-sm text-muted-foreground hover:bg-muted/50"
      >
        <Paperclip className="size-6" />
        اضغط واختار الملفات (PDF أو صور)
      </button>
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((f, i) => (
            <li
              key={i}
              className="flex items-center gap-2 rounded-md bg-muted/60 px-2 py-1.5 text-sm"
            >
              {f.type === "application/pdf" ? (
                <FileText className="size-4 text-bad" />
              ) : (
                <ImageIcon className="size-4 text-sky-600" />
              )}
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <button
                type="button"
                aria-label="شيل"
                onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}
                className="text-muted-foreground hover:text-bad"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="block">
        <span className="mb-1 block text-sm">رقم التأكيد / الحجز عندكم</span>
        <Input
          dir="ltr"
          maxLength={80}
          value={conf}
          onChange={(e) => setConf(e.target.value)}
          placeholder="HC-12345"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm">ملاحظة (اختياري)</span>
        <Input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
      <Button
        type="submit"
        className="h-11 w-full text-base"
        disabled={send.isPending}
        style={{ background: "var(--brand)" }}
      >
        {send.isPending ? (
          <LoaderCircle className="size-5 animate-spin" />
        ) : (
          <Send className="size-5" />
        )}
        ابعت
      </Button>
      <p className="text-center text-[11px] text-muted-foreground">اللينك ده خاص بالحجز ده بس.</p>
    </form>
  );
}
