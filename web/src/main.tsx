import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LangProvider, Layout, NotFound, usePath } from "./app";
import { HomePage, OffersPage } from "./pages/catalog";
import { BkHotelPage, BkHotelsPage } from "./pages/bk";
import { OfferPage } from "./pages/offer";
import { TripsPage } from "./pages/trips";
import { GROUPS, type Group } from "./lib";
import "./styles.css";

function Router() {
  const [path, params] = usePath();
  let page;
  let m: RegExpMatchArray | null;
  if (path === "/") page = <HomePage />;
  else if (path === "/hotels") page = <BkHotelsPage params={params} />;
  else if ((m = path.match(/^\/hotels\/([a-z0-9-]+)$/)))
    page = <BkHotelPage key={m[1]} slug={m[1]!} params={params} />;
  else if (path === "/offers/trips") page = <TripsPage />;
  else if ((m = path.match(/^\/offers\/(\w+)$/)) && m[1]! in GROUPS)
    page = <OffersPage key={m[1]} group={m[1] as Group} />;
  else if ((m = path.match(/^\/offer\/([a-z0-9-]+)$/)))
    page = <OfferPage key={m[1]} slug={m[1]!} />;
  else page = <NotFound />;
  return <Layout path={path}>{page}</Layout>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LangProvider>
      <Router />
    </LangProvider>
  </StrictMode>,
);
