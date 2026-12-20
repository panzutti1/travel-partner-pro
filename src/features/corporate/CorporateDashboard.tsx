// «Corporate (B2B)» dashboard: counts, recently updated hotels and the searchable table of hotels on the corporate sheet.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CalendarX2,
  Clock,
  Eye,
  Globe,
  Hotel,
  ListOrdered,
  Pencil,
  Plus,
  Search,
  Settings2,
} from "lucide-react";
import { PageHeader } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SITE_URL, corpDashboardQuery, photoUrl } from "./api";
import { STARS, type DashRow } from "./model";
import { PreviewDialog } from "./PreviewDialog";

const fold = (s: string) =>
  s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();

function statusOf(h: DashRow): [string, string] {
  if (h.live) return ["على الموقع", "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"];
  if (h.published) return ["منشور — مخفي", "bg-amber-500/15 text-amber-700 dark:text-amber-300"];
  if (h.expired) return ["أسعار منتهية", "bg-red-500/12 text-red-700 dark:text-red-300"];
  return ["مسودة", "bg-muted text-muted-foreground"];
}

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("ar-EG", {
        timeZone: "Africa/Cairo",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

export function CorporateDashboard() {
  const q = useQuery(corpDashboardQuery);
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<"" | "live" | "expired" | "pending">("");
  const [preview, setPreview] = useState<DashRow | null>(null);
  const d = q.data;

  const rows = useMemo(() => {
    const t = fold(text);
    return (d?.hotels ?? []).filter(
      (h) =>
        (!t || fold(`${h.name} ${h.code} ${h.destination}`).includes(t)) &&
        (filter === "" ||
          (filter === "live" && h.live) ||
          (filter === "expired" && h.expired) ||
          (filter === "pending" && !h.published)),
    );
  }, [d, text, filter]);

  const cards = [
    { k: "live" as const, label: "فندق منشور", value: d?.stats.published, icon: Globe },
    { k: "" as const, label: "فترة سعر سارية", value: d?.stats.active_periods, icon: ListOrdered },
    { k: "expired" as const, label: "أسعار منتهية", value: d?.stats.expired, icon: CalendarX2 },
    { k: "pending" as const, label: "مستني النشر", value: d?.stats.pending, icon: Clock },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Corporate (B2B)"
        description="إدارة أسعار الشركات (أسعار تعاقدية) — بتظهر على موقع الشركات أول ما تتحفظ وتتنشر."
        actions={
          <>
            <Button variant="outline" asChild>
              <a href={SITE_URL} target="_blank" rel="noreferrer">
                <Globe className="size-4" /> موقع الشركات
              </a>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/corporate-b2b-settings">
                <Settings2 className="size-4" /> الإعدادات
              </Link>
            </Button>
            <Button asChild>
              <Link to="/corporate-b2b-add">
                <Plus className="size-4" /> إضافة فندق
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => setFilter((f) => (f === c.k ? "" : c.k))}
            className={cn(
              "vx-card flex items-center gap-3 p-4 text-start transition hover:border-primary/50",
              filter === c.k && c.k !== "" && "border-primary ring-1 ring-primary/30",
            )}
          >
            <span className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
              <c.icon className="size-5" />
            </span>
            <span>
              <span className="block text-2xl font-bold tabular-nums">{c.value ?? "…"}</span>
              <span className="text-sm text-muted-foreground">{c.label}</span>
            </span>
          </button>
        ))}
      </div>

      {!!d?.hotels.length && (
        <section className="vx-card p-4">
          <h2 className="mb-3 text-sm font-semibold">آخر الفنادق اللي اتعدلت</h2>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {[...d.hotels].slice(0, 6).map((h) => (
              <Link
                key={h.id}
                to="/corporate-b2b-hotel"
                search={{ id: h.id }}
                className="flex min-w-[220px] items-center gap-3 rounded-xl border p-2 hover:border-primary/50"
              >
                <Thumb path={h.photo} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{h.name}</span>
                  <span className="text-xs text-muted-foreground">{when(h.updated_at)}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="vx-card overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <h2 className="font-semibold">الفنادق في الأسعار التعاقدية</h2>
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="ابحث عن فندق أو وجهة…"
              className="ps-8"
            />
          </div>
        </header>
        {q.isError && <p className="p-6 text-sm text-red-600">{(q.error as Error).message}</p>}
        {q.isLoading && <p className="p-6 text-sm text-muted-foreground">بيحمّل…</p>}
        {d && !d.hotels.length && (
          <div className="flex flex-col items-center gap-3 p-10 text-center text-muted-foreground">
            <Hotel className="size-8" />
            لسه مفيش فنادق — ابدأ بـ «إضافة فندق» واختار من فنادق السيستم.
          </div>
        )}
        {!!rows.length && (
          <div className="overflow-x-auto">
            <table className="vx-stack w-full text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th className="p-3 text-start">الفندق</th>
                  <th className="p-3 text-start">الوجهة</th>
                  <th className="p-3 text-center">عدد الفترات</th>
                  <th className="p-3 text-center">الحالة</th>
                  <th className="p-3 text-start">آخر تحديث</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map((h) => {
                  const [st, tone] = statusOf(h);
                  return (
                    <tr key={h.id} className="border-t hover:bg-muted/30">
                      <td className="p-3" data-label="الفندق">
                        <div className="flex items-center gap-3">
                          <Thumb path={h.photo} />
                          <div>
                            <div className="font-medium">{h.name}</div>
                            <div className="text-xs text-amber-500">{STARS(h.stars)}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3" data-label="الوجهة">
                        {h.destination || "—"}
                      </td>
                      <td className="p-3 text-center tabular-nums" data-label="عدد الفترات">
                        {h.valid_periods}
                        {h.periods > h.valid_periods && (
                          <span className="text-xs text-muted-foreground">
                            {" "}
                            (+{h.periods - h.valid_periods} منتهية)
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-center" data-label="الحالة">
                        <span
                          className={cn("rounded-full px-2.5 py-1 text-xs font-medium", tone)}
                          title={h.missing.join("، ")}
                        >
                          {st}
                        </span>
                      </td>
                      <td className="p-3 text-muted-foreground" data-label="آخر تحديث">
                        {when(h.updated_at)}
                      </td>
                      <td className="p-3">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setPreview(h)}>
                            <Eye className="size-4" /> معاينة
                          </Button>
                          <Button variant="outline" size="sm" asChild>
                            <Link to="/corporate-b2b-hotel" search={{ id: h.id, tab: "rates" }}>
                              <Pencil className="size-4" /> تعديل
                            </Link>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {d && !!d.hotels.length && !rows.length && (
          <p className="p-6 text-sm text-muted-foreground">مفيش نتايج.</p>
        )}
      </section>
      {preview && <PreviewDialog hotelId={preview.id} onClose={() => setPreview(null)} />}
    </div>
  );
}

export function Thumb({ path, className }: { path: string; className?: string }) {
  return path ? (
    <img
      src={photoUrl(path)}
      alt=""
      loading="lazy"
      className={cn("h-11 w-16 shrink-0 rounded-md object-cover", className)}
    />
  ) : (
    <span
      className={cn("grid h-11 w-16 shrink-0 place-items-center rounded-md bg-muted", className)}
    >
      <Hotel className="size-4 text-muted-foreground" />
    </span>
  );
}
