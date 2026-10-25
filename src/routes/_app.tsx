import { createFileRoute, Navigate, Outlet } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { AppShell } from "@/components/app/AppShell";
import { Loading } from "@/components/app/ui";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";

// Signed-in area. Rendered in the browser only: the session lives in the browser.
export const Route = createFileRoute("/_app")({
  ssr: false,
  component: AppLayout,
});

function AppLayout() {
  return <Navigate to="/workspace" replace />;
  /* Legacy modules are retained, not exposed during Phase 1.
  const { ready, session, profile, roles, signOut } = useAuth();
  if (!ready) return <Loading label="Opening Valley X" />;
  if (!session) return <Navigate to="/login" replace />;
  if (profile && !profile.is_active) return <NoAccess title="This account is deactivated" onSignOut={signOut} />;
  if (roles.length === 0)
    return (
      <NoAccess
        title="Your account is waiting for a role"
        body="Ask the Owner to open Users & roles and assign you to your team. Refresh this page once they have."
        onSignOut={signOut}
      />
    );
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  ); */
}

function NoAccess({ title, body, onSignOut }: { title: string; body?: string; onSignOut: () => Promise<void> }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="max-w-md">
        <Logo />
        <h1 className="mt-8 text-xl font-semibold">{title}</h1>
        {body && <p className="mt-2 text-sm text-muted-foreground">{body}</p>}
        <Button variant="outline" className="mt-6" onClick={() => onSignOut()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}
