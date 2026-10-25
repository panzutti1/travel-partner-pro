import { useState, type FormEvent } from "react";
import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { auth } from "@/lib/sb";
import { useAuth } from "@/lib/auth";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/app/ui";

export const Route = createFileRoute("/login")({
  ssr: false,
  head: () => ({ meta: [
    { title: "Sign in — Valley X" },
    { name: "description", content: "Valley X sign in workspace for travel operations." },
    { property: "og:title", content: "Sign in — Valley X" },
    { property: "og:description", content: "Valley X sign in workspace for travel operations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: LoginPage,
});

function LoginPage() {
  const { ready, session, reload } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (ready && session) return <Navigate to="/dashboard" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await auth.signIn(email.trim(), password);
      await reload();
      navigate({ to: "/dashboard", replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 py-12" dir="rtl">
      <div className="w-full max-w-sm">
        <Logo size={40} subtitle={false} />
        <h1 className="mt-8 text-2xl font-semibold">تسجيل الدخول</h1>
        <p className="mt-2 text-sm text-muted-foreground">نظام إدارة الشركة السياحية</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <TextField label="البريد الإلكتروني" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          <TextField label="كلمة المرور" type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          {error && <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy || !ready}>
            {(busy || !ready) && <LoaderCircle className="size-4 animate-spin" />}
            تسجيل الدخول
          </Button>
        </form>
        <p className="mt-6 text-sm text-muted-foreground">نسيت كلمة المرور؟ تواصل مع مسؤول النظام لإعادة تعيينها.</p>
      </div>
    </main>
  );
}
