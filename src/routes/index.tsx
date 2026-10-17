import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { Loading } from "@/components/app/ui";

export const Route = createFileRoute("/")({
  ssr: false,
  component: Index,
});

function Index() {
  const { ready, session } = useAuth();
  if (!ready) return <Loading />;
  return <Navigate to={session ? "/dashboard" : "/login"} replace />;
}
