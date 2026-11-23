// Preview harness (validation only): the real ManifestPage inside a simplified copy of the shell
// frame (dark h-14 bar, 15.5rem side column, page padding), fed by test fixtures.
//   ?theme=light|dark   ?phase=arrivals|running|done   ?empty=1   ?error=1
import "@/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { Toaster } from "sonner";
import { I18nProvider } from "@/lib/i18n";
import { ManifestPage } from "@/features/manifest/ManifestPage";
import { todayCairo } from "@/features/finance/model";
import type { Phase } from "@/features/manifest/model";
import { fixtureRows } from "./fixtures";

const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
const phase = (params.get("phase") ?? "arrivals") as Phase;
document.documentElement.classList.toggle("dark", theme === "dark");
document.documentElement.dir = "rtl";
document.documentElement.lang = "ar";

// every API call answers locally: the manifest gets the fixtures, everything else an empty list
const realFetch = window.fetch.bind(window);
const marks = new Map<string, string | null>();
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("/rest/v1/") && !url.includes("/auth/v1/")) return realFetch(input, init);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  // room by room: units built from the fixtures, marks kept in memory
  if (url.includes("/rpc/hotel_room_arrivals") || url.includes("/rpc/hotel_room_mark")) {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      _reservation?: string;
      _marks?: { room_type_id: string; unit_idx: number; status: string }[];
    };
    const id = body._reservation ?? "";
    for (const m of body._marks ?? [])
      marks.set(`${id}|${m.room_type_id}|${m.unit_idx}`, m.status === "clear" ? null : m.status);
    const row = fixtureRows(todayCairo()).find((x) => x.reservation_id === id);
    const rooms = Array.isArray(row?.rooms) ? row.rooms : null;
    const units = rooms
      ? rooms.flatMap((rm) =>
          Array.from({ length: rm.qty }, (_, i) => ({
            room_type_id: `rt-${rm.code ?? rm.name}`,
            code: rm.code ?? "",
            name: rm.name,
            unit_idx: i,
            guest: rm.guest_names?.[i] ?? "",
          })),
        )
      : Array.from({ length: row?.persons ?? 1 }, (_, i) => ({
          room_type_id: "person",
          code: "",
          name: "فرد",
          unit_idx: i,
          guest: row?.names?.[i] ?? "",
        }));
    return json(
      units.map((u) => ({
        ...u,
        status: marks.get(`${id}|${u.room_type_id}|${u.unit_idx}`) ?? null,
        note: "",
        postpone_to: null,
        sell: 0,
        nights: 0,
      })),
    );
  }
  if (url.includes("/rpc/booking_manifest")) {
    if (params.get("error")) return json({ message: "preview error", code: "XX000" }, 400);
    await new Promise((r) => setTimeout(r, 150));
    const counted = fixtureRows(todayCairo()).map((r) => {
      const mine = [...marks].filter(([k, v]) => k.startsWith(`${r.reservation_id}|`) && v);
      return {
        ...r,
        rooms_total: Array.isArray(r.rooms)
          ? r.rooms.reduce((n, rm) => n + rm.qty, 0)
          : (r.persons ?? 1),
        rooms_marked: mine.length,
        rooms_in: mine.filter(([, v]) => v === "in").length || r.rooms_in,
      };
    });
    return json(params.get("empty") ? [] : counted);
  }
  return json([]);
};

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function Frame() {
  return (
    <div className="min-h-dvh">
      <header className="dark sticky top-0 z-40 flex h-14 items-center gap-3 bg-[oklch(0.17_0_0)] px-4 text-sm text-white/80">
        <b className="text-white">Valley X</b>
        <span className="text-white/50">preview harness — shell simplified, test data</span>
      </header>
      <div className="lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] bg-muted lg:block" />
        <main className="min-h-[calc(100dvh-3.5rem)] min-w-0 bg-background lg:rounded-ss-2xl">
          <div className="mx-auto max-w-[1440px] px-4 pb-28 pt-5 lg:px-6 lg:pb-6">
            <nav className="mb-3 text-xs text-muted-foreground">
              الرئيسية ‹ الحجوزات ‹ كشف الوصول
            </nav>
            <ManifestPage phase={phase} />
            <Toaster richColors position="top-center" />
          </div>
        </main>
      </div>
    </div>
  );
}

const router = createRouter({
  routeTree: createRootRoute({ component: Frame }),
  history: createMemoryHistory({ initialEntries: ["/manifest"] }),
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
);
