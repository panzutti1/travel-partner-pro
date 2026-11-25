// صفحة الدخول (owner 2026-11-25، تصميم مرجعي «Valley X login»): صورة سياحة مصرية سينمائية على الشمال بخط مايل،
// وفورم الدخول على خلفية تيل غامقة على اليمين. الدخول بالبريد وكلمة المرور بس (من غير Google — قرار المالك).
// «تذكرني» بيحفظ البريد بس على الجهاز؛ كلمة المرور يحفظها المتصفح / مدير كلمات المرور (autocomplete)، والجلسة
// زي ما هي في Supabase (persistSession).
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  BarChart3,
  Building2,
  CalendarDays,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  Headset,
  LoaderCircle,
  LockKeyhole,
  LogIn,
  Mail,
  UsersRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { auth } from "@/lib/sb";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { readRemembered, saveRemembered, validateLogin, type LoginErrors } from "./login-form";

const HERO = "/brand/login-hero.jpg";
const TEAL = "#3ccaa9";

/** the Valley X «X» of the login page: two blades, the front one with a leaf cut */
export function ValleyXMark({ className }: { className?: string }) {
  // own gradient ids: the mark is drawn twice (phones / desktop) and a hidden copy's defs would blank the other
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 64 52" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6ff0d0" />
          <stop offset="1" stopColor="#1fa98c" />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8af5dc" />
          <stop offset="1" stopColor="#25b796" />
        </linearGradient>
      </defs>
      <path d="M2 2h15l29 48H31Z" fill={`url(#${id}a)`} />
      <path d="M46 2h17c-5 4-9 9-13 15L33 50H18Z" fill={`url(#${id}b)`} />
    </svg>
  );
}

function Brand({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <div dir="ltr" className="flex items-center gap-3 text-white">
      <span
        className={cn(
          "font-semibold tracking-[-0.02em]",
          size === "lg" ? "text-[2.6rem] leading-none" : "text-[2rem] leading-none",
        )}
        style={{ fontFamily: "Inter, 'Readex Pro Variable', sans-serif" }}
      >
        Valley X
      </span>
      <ValleyXMark className={size === "lg" ? "h-14 w-[4.4rem]" : "h-11 w-14"} />
    </div>
  );
}

export function LoginPage() {
  const { ready, session, reload } = useAuth();
  const { lang, setLang, tr } = useI18n();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<LoginErrors>({});
  const [tried, setTried] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const supportRef = useRef<HTMLParagraphElement>(null);

  // «تذكرني»: the email saved on this device comes back by itself
  useEffect(() => {
    const saved = readRemembered();
    if (saved) {
      setEmail(saved);
      setRemember(true);
      setTimeout(() => passRef.current?.focus(), 0);
    } else {
      setTimeout(() => emailRef.current?.focus(), 0);
    }
  }, []);

  if (ready && session) return <Navigate to="/workspace" replace />;

  const recheck = (e: string, p: string) => {
    if (tried) setErrors(validateLogin(e, p, tr));
  };

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setTried(true);
    setError("");
    const found = validateLogin(email, password, tr);
    setErrors(found);
    if (found.email) return emailRef.current?.focus();
    if (found.password) return passRef.current?.focus();
    setBusy(true);
    try {
      await auth.signIn(email.trim(), password);
      saveRemembered(remember, email);
      await reload();
      toast.success(tr("أهلاً بيك! جاري فتح النظام…", "Welcome back! Opening the system…"));
      navigate({ to: "/workspace", replace: true });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tr("تعذر تسجيل الدخول. حاول مرة أخرى.", "Sign-in failed. Please try again.");
      setError(msg);
      toast.error(msg);
      passRef.current?.select();
    } finally {
      setBusy(false);
    }
  }

  function forgot() {
    toast.info(
      tr(
        "تواصل مع مسؤول النظام لإعادة تعيين كلمة المرور.",
        "Please contact your system administrator to reset your password.",
      ),
    );
    supportRef.current?.focus();
  }

  const features: { icon: typeof Building2; ar: string; en: string }[] = [
    { icon: Building2, ar: "محتوى سياحي متكامل", en: "Complete travel content" },
    { icon: UsersRound, ar: "إدارة العملاء والموردين", en: "Customers & suppliers" },
    { icon: CalendarDays, ar: "إدارة الحجوزات بسهولة", en: "Easy booking management" },
    { icon: BarChart3, ar: "تقارير شاملة وفورية", en: "Instant, complete reports" },
  ];

  return (
    <main className="relative min-h-dvh overflow-hidden bg-[#061a20] text-white">
      {/* ── the photo: full height on the physical left (desktop), a short band on top (phones / tablets) ── */}
      <section
        aria-label={tr("منصة إدارة السياحة", "Travel management platform")}
        className="relative h-[34dvh] min-h-60 w-full lg:absolute lg:inset-y-0 lg:left-0 lg:h-auto lg:w-[60%]"
      >
        <img
          src={HERO}
          alt={tr(
            "الأهرامات والنيل وقت الغروب مع مركب شراعي وطيارة في السما",
            "The pyramids and the Nile at sunset with a felucca and a plane in the sky",
          )}
          className="absolute inset-0 size-full object-cover object-[60%_center]"
          fetchPriority="high"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0a2633]/75 via-[#0a2633]/10 to-[#04131a]/85" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#082430]/70 via-[#082430]/15 to-transparent" />

        {/* phones / tablets: the brand only, the form comes right after */}
        <div className="relative flex h-full flex-col justify-end gap-3 px-6 pb-12 sm:px-10 lg:hidden">
          <Brand />
          <p className="max-w-sm text-sm font-medium text-white/85 sm:text-base">
            {tr("منصة إدارة السياحة بذكاء واحترافية", "Smart, professional travel management")}
          </p>
        </div>

        {/* desktop: headline, features and tagline, like the reference */}
        <div className="relative hidden h-full flex-col px-[6.5%] pb-[4.5vh] pt-[7vh] lg:flex">
          <div dir="ltr" className="flex">
            <Brand />
          </div>
          <div className="mt-[11vh] self-end text-left">
            <h2 className="whitespace-nowrap text-[clamp(2.2rem,3.3vw,3.3rem)] font-extrabold leading-[1.4] drop-shadow-[0_2px_18px_rgba(0,0,0,.35)]">
              {lang === "ar" ? (
                <>
                  منصة إدارة السياحة
                  <br />
                  بذكاء واحترافية
                </>
              ) : (
                <>
                  Smart, professional
                  <br />
                  travel management
                </>
              )}
            </h2>
            <p className="mt-6 text-[clamp(1rem,1.35vw,1.35rem)] leading-relaxed text-white/85">
              {lang === "ar" ? (
                <>
                  كل ما تحتاجه لإدارة شركتك السياحية
                  <br />
                  في مكان واحد
                </>
              ) : (
                "Everything you need to run your travel company, in one place."
              )}
            </p>
          </div>

          {/* stops before the slanted form edge (≈ 53% of the screen at the bottom) */}
          <div className="mt-auto w-full max-w-[min(44rem,calc(53vw-8.5rem))] self-end">
            <ul className="grid grid-cols-4 overflow-hidden rounded-2xl border border-white/15 bg-white/[0.07] shadow-[0_20px_60px_-20px_rgba(0,0,0,.6)] backdrop-blur-md">
              {features.map((f, i) => (
                <li
                  key={f.ar}
                  className={cn(
                    "flex flex-col items-center gap-3 px-3 py-6 text-center",
                    i > 0 && "border-s border-white/15",
                  )}
                >
                  <f.icon className="size-9 text-[#3ccaa9]" strokeWidth={1.6} aria-hidden="true" />
                  <span className="text-[0.95rem] font-medium leading-snug text-white/95">
                    {tr(f.ar, f.en)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-6 flex items-center justify-center gap-4 text-[0.95rem] tracking-wide text-white/80">
              <span className="h-px w-24 bg-white/40" />
              {tr("سياحة أذكى .. تجربة أفضل", "Smarter travel .. better experience")}
              <span className="h-px w-24 bg-white/40" />
            </p>
          </div>
        </div>
      </section>

      {/* ── the form panel: physical right, slanted edge over the photo ── */}
      <section
        className="relative z-10 -mt-8 rounded-t-[2rem] bg-[#071d24] lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:w-[47%] lg:rounded-none lg:[clip-path:polygon(13%_0,100%_0,100%_100%,0_100%)]"
      >
        <Decor />
        <div className="relative flex min-h-[66dvh] flex-col px-6 pb-8 pt-6 sm:px-10 lg:min-h-dvh lg:pl-[17%] lg:pr-[7%] lg:pt-[3.5vh]">
          <div dir="ltr" className="flex justify-end">
            <LangMenu lang={lang} setLang={setLang} label={tr("لغة الواجهة", "Interface language")} />
          </div>

          <div className="mx-auto flex w-full max-w-[31rem] flex-1 flex-col justify-center py-6">
            <div className="hidden justify-center lg:flex">
              <Brand size="lg" />
            </div>
            <h1 className="mt-2 text-center font-sans text-[clamp(1.9rem,2.6vw,2.5rem)] font-extrabold lg:mt-10">
              {lang === "ar" ? (
                <>
                  مرحباً <span className="text-[#3ccaa9]">بعودتك!</span>
                </>
              ) : (
                <>
                  Welcome <span className="text-[#3ccaa9]">back!</span>
                </>
              )}
            </h1>
            <p className="mt-3 text-center text-[0.95rem] text-white/75">
              {tr(
                "سجل الدخول للمتابعة في نظام إدارة الشركات السياحية",
                "Sign in to continue to the travel company management system",
              )}
            </p>

            <form
              onSubmit={submit}
              noValidate
              method="post"
              action="/login"
              aria-busy={busy}
              className="mt-9 space-y-6"
            >
              <Field
                id="login-email"
                label={tr("البريد الإلكتروني", "Email")}
                error={errors.email}
                icon={<Mail className="size-5" aria-hidden="true" />}
              >
                <input
                  ref={emailRef}
                  id="login-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  dir={email ? "ltr" : undefined}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    recheck(e.target.value, password);
                  }}
                  placeholder={tr("أدخل بريدك الإلكتروني", "Enter your email")}
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? "login-email-error" : undefined}
                  className={inputCls(!!errors.email, lang, false)}
                />
              </Field>

              <Field
                id="login-password"
                label={tr("كلمة المرور", "Password")}
                error={errors.password}
                icon={<LockKeyhole className="size-5" aria-hidden="true" />}
                end={
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    className="grid size-10 place-items-center rounded-lg text-white/60 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3ccaa9]"
                    aria-label={
                      show
                        ? tr("إخفاء كلمة المرور", "Hide password")
                        : tr("إظهار كلمة المرور", "Show password")
                    }
                    aria-pressed={show}
                    aria-controls="login-password"
                  >
                    {show ? <Eye className="size-5" /> : <EyeOff className="size-5" />}
                  </button>
                }
              >
                <input
                  ref={passRef}
                  id="login-password"
                  name="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  dir={password ? "ltr" : undefined}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    recheck(email, e.target.value);
                  }}
                  placeholder={tr("أدخل كلمة المرور", "Enter your password")}
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? "login-password-error" : undefined}
                  className={inputCls(!!errors.password, lang, true)}
                />
              </Field>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy || !ready}
                className="flex h-14 w-full items-center justify-center gap-3 rounded-xl text-lg font-bold text-[#06232a] shadow-[0_12px_30px_-12px_rgba(60,202,169,.8)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#071d24] disabled:cursor-not-allowed disabled:opacity-80"
                style={{ backgroundColor: TEAL }}
              >
                {busy || !ready ? (
                  <>
                    <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
                    {busy ? tr("جاري تسجيل الدخول...", "Signing in...") : tr("لحظة…", "One moment…")}
                  </>
                ) : (
                  <>
                    {tr("تسجيل الدخول", "Sign in")}
                    <LogIn className="size-5 rtl:-scale-x-100" aria-hidden="true" />
                  </>
                )}
              </button>

              <div className="flex items-center justify-between gap-3 text-[0.95rem]">
                <label className="flex cursor-pointer select-none items-center gap-3 text-white/90">
                  <input
                    type="checkbox"
                    name="remember"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="size-5 cursor-pointer rounded-md border-white/40 bg-transparent accent-[#3ccaa9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3ccaa9]"
                  />
                  {tr("تذكرني", "Remember me")}
                </label>
                <button
                  type="button"
                  onClick={forgot}
                  className="rounded text-[#3ccaa9] underline-offset-4 transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3ccaa9]"
                >
                  {tr("نسيت كلمة المرور؟", "Forgot password?")}
                </button>
              </div>
            </form>

            <p
              ref={supportRef}
              tabIndex={-1}
              className="mt-12 flex items-center justify-center gap-2 text-center text-sm text-white/65 focus:outline-none"
            >
              <Headset className="size-5 shrink-0 text-[#3ccaa9]" aria-hidden="true" />
              {tr(
                "نسيت كلمة المرور؟ تواصل مع مسؤول النظام لإعادة تعيينها.",
                "Forgot your password? Contact your system administrator to reset it.",
              )}
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}

// the icon sits at the field's start (right in Arabic) and the eye at its end; the typed email / password is LTR, so
// the padding is physical (pr / pl), not logical — logical padding would flip with the input's own dir and put the
// text under the icon.
const inputCls = (bad: boolean, lang: "ar" | "en", eye: boolean) =>
  cn(
    "h-14 w-full rounded-xl border bg-white/[0.03] text-base text-white placeholder:text-white/45 transition",
    lang === "ar" ? cn("pr-14 text-right", eye ? "pl-14" : "pl-4") : cn("pl-14 text-left", eye ? "pr-14" : "pr-4"),
    "focus:bg-white/[0.06] focus:outline-none focus:ring-2",
    bad
      ? "border-red-400/70 focus:border-red-400 focus:ring-red-400/30"
      : "border-white/20 hover:border-white/35 focus:border-[#3ccaa9] focus:ring-[#3ccaa9]/30",
  );

function Field({
  id,
  label,
  error,
  icon,
  end,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  icon: ReactNode;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-2.5 block text-[0.95rem] font-medium text-white/95">
        {label}
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 start-5 flex items-center text-white/70">
          {icon}
        </span>
        {children}
        {end && <span className="absolute inset-y-0 end-2 flex items-center">{end}</span>}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}

/** faint arcs and a teal glow behind the form, like the reference */
function Decor() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -right-40 -top-40 size-[34rem] rounded-full bg-[#3ccaa9]/[0.06] blur-3xl" />
      <div className="absolute -bottom-48 right-[-10rem] size-[36rem] rounded-full border border-white/[0.05]" />
      <div className="absolute -bottom-64 right-[-14rem] size-[44rem] rounded-full border border-white/[0.04]" />
      <div className="absolute left-[18%] top-[-14rem] hidden size-[30rem] rounded-full border border-white/[0.04] lg:block" />
    </div>
  );
}

function LangMenu({
  lang,
  setLang,
  label,
}: {
  lang: "ar" | "en";
  setLang: (l: "ar" | "en") => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const opts = [
    ["ar", "العربية"],
    ["en", "English"],
  ] as const;
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        className="inline-flex items-center gap-2 rounded-full border border-white/25 px-4 py-2 text-sm text-white/90 transition hover:border-white/50 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3ccaa9]"
      >
        <Globe className="size-4" aria-hidden="true" />
        <span lang={lang}>{lang === "ar" ? "العربية" : "English"}</span>
        <ChevronDown className={cn("size-3.5 opacity-70 transition", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={label}
          className="absolute right-0 top-full z-20 mt-2 min-w-36 overflow-hidden rounded-xl border border-white/15 bg-[#0b2a31] py-1 shadow-xl"
        >
          {opts.map(([l, name]) => (
            <li key={l}>
              <button
                type="button"
                role="option"
                aria-selected={lang === l}
                lang={l}
                onClick={() => {
                  setOpen(false);
                  if (l !== lang) setLang(l);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-3 px-4 py-2.5 text-sm transition hover:bg-white/10",
                  lang === l ? "text-[#3ccaa9]" : "text-white/90",
                )}
              >
                {name}
                {lang === l && <span aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
