import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { Loading } from "@/components/app/ui";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "Valley X — Workspace" },
    { name: "description", content: "Valley X travel operations workspace." },
    { property: "og:title", content: "Valley X — Workspace" },
    { property: "og:description", content: "Valley X travel operations workspace." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  ssr: false,
  component: Index,
});

function Index() {
  const { ready, session } = useAuth();
  if (!ready) return <Loading />;
  return <Navigate to={session ? "/dashboard" : "/login"} replace />;
}
