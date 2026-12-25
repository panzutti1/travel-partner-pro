// «Corporate (B2B)» dashboard: counts, recently updated hotels and the searchable table of hotels on the corporate sheet.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CalendarX2,
  Clock,
  Globe,
  Hotel,
  ListOrdered,
  Plus,
  Search,
  Settings2,
} from "lucide-react";
import { PageHeader } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SITE_URL, corpDashboardQuery, photoUrl } from "./api";
import { CorporateRateCard } from "./CorporateRateCard";
import { ContractPreviewButton } from "./ContractPreview";
import { HotelOrderButton } from "./HotelOrder";

const fold = (s: string) =>
  s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();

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
  const [editing, setEditing] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const toggleEditor = (id: string) => {
    if (dirty && !window.confirm("فيه تعديلات لسه ما اتحفظتش. تخرج من التعديل؟")) return;
    setDirty(false);
    setEditing((current) => (current === id ? null : id));
  };
  const d = q.data;

  const rows = useMemo(() => {
    const t = fold(text);
    return (d?.hotels ?? []).filter(
      (h) =>
        h.id === editing || ((!t || fold(`${h.name} ${h.code} ${h.destination}`).includes(t)) &&
        (filter === "" ||
          (filter === "live" && h.live) ||
          (filter === "expired" && h.expired) ||
          (filter === "pending" && !h.published))),
    );
  }, [d, text, filter, editing]);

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
            <ContractPreviewButton />
            <HotelOrderButton />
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
          <div className="grid gap-3 bg-muted/30 p-3 sm:p-4">
            {rows.map((h) => (
              <CorporateRateCard
                key={h.id}
                hotel={h}
                editing={editing === h.id}
                onToggle={() => toggleEditor(h.id)}
                onDirty={setDirty}
              />
            ))}
          </div>
        )}
        {d && !!d.hotels.length && !rows.length && (
          <p className="p-6 text-sm text-muted-foreground">مفيش نتايج.</p>
        )}
      </section>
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
