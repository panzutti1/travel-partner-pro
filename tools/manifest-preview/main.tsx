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
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("/rest/v1/") && !url.includes("/auth/v1/")) return realFetch(input, init);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  if (url.includes("/rpc/booking_manifest")) {
    if (params.get("error")) return json({ message: "preview error", code: "XX000" }, 400);
    await new Promise((r) => setTimeout(r, 150));
    return json(params.get("empty") ? [] : fixtureRows(todayCairo()));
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
