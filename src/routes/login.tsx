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
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  if (ready && session) return <Navigate to="/dashboard" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      if (mode === "in") {
        await auth.signIn(email.trim(), password);
        await reload();
        navigate({ to: "/dashboard" });
      } else {
        if (password.length < 8) throw new Error("Use at least 8 characters for the password.");
        const r = await auth.signUp(email.trim(), password, name.trim());
        if (r.needsConfirmation) {
          setNotice("Account created. Open the confirmation link we emailed you, then sign in.");
          setMode("in");
        } else {
          await reload();
          navigate({ to: "/dashboard" });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(26rem,32rem)]">
      <div className="relative hidden overflow-hidden bg-sidebar lg:block">
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 800 900" preserveAspectRatio="xMidYMax slice" aria-hidden>
          <path d="M0 520 L260 760 L400 640 L560 820 L800 560 L800 900 L0 900Z" fill="oklch(0.31 0.03 225)" />
          <path d="M0 660 L330 900 L0 900Z M800 700 L520 900 L800 900Z" fill="oklch(0.35 0.035 220)" />
          <path d="M120 300 L400 720 L680 300" fill="none" stroke="oklch(0.48 0.085 200)" strokeWidth="26" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />
          <path d="M370 410 L430 470 M430 410 L370 470" stroke="#C8A13A" strokeWidth="18" strokeLinecap="round" />
        </svg>
        <div className="relative flex h-full flex-col justify-between p-12">
          <Logo tone="light" size={44} />
          <div className="max-w-md text-white">
            <p className="text-3xl font-semibold leading-tight tracking-[-0.02em]">
              Every booking, from hotel rate to hotel confirmation, in one place.
            </p>
            <p className="mt-3 text-sm text-white/65">
              Pricing sets the floor, sales sells above it, finance checks the money, reservations confirms with the hotel.
            </p>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo size={40} />
          </div>
          <h1 className="text-2xl font-semibold tracking-[-0.015em]">{mode === "in" ? "Sign in" : "Create your account"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "in"
              ? "Use your Valley X work email."
              : "The first account becomes the Owner. Everyone else waits for the Owner to assign their role."}
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode === "up" && (
              <TextField label="Full name" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
            )}
            <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            <TextField
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete={mode === "in" ? "current-password" : "new-password"}
              hint={mode === "up" ? "At least 8 characters." : undefined}
            />
            {error && <p className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
            {notice && <p className="rounded-md bg-good/10 px-3 py-2 text-sm text-good">{notice}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <LoaderCircle className="size-4 animate-spin" />}
              {mode === "in" ? "Sign in" : "Create account"}
            </Button>
          </form>
          <p className="mt-6 text-sm text-muted-foreground">
            {mode === "in" ? "New to Valley X? " : "Already have an account? "}
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => {
                setMode(mode === "in" ? "up" : "in");
                setError("");
              }}
            >
              {mode === "in" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
