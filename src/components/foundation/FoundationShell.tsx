import { useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  Menu,
  LogOut,
  ChevronLeft,
  Building2,
  Hotel,
  Landmark,
  ListChecks,
  CalendarCheck,
  Tags,
  MessageSquareQuote,
  ReceiptText,
  Wallet,
  Scale,
  SearchCheck,
  CalendarRange,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ACCESS_ROLES } from "@/features/access/model";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Logo } from "@/components/brand/Logo";

// An item is shown when the user holds any of its permissions; the database enforces the same rules.
const navigation = [
  { to: "/workspace", label: "الرئيسية", icon: LayoutDashboard, permissions: ["workspace.view"] },
  {
    to: "/reservations",
    label: "الحجوزات",
    icon: CalendarCheck,
    permissions: ["reservations.view"],
  },
  {
    to: "/hotel-search",
    label: "البحث عن فندق",
    icon: SearchCheck,
    permissions: ["rates.view", "reservations.create"],
  },
  {
    to: "/hotel-calendar",
    label: "تقويم الفنادق",
    icon: CalendarRange,
    permissions: ["rates.view", "reservations.view"],
  },
  {
    to: "/pricing-requests",
    label: "طلبات التسعير",
    icon: MessageSquareQuote,
    permissions: ["pricing_requests.view"],
  },
  {
    to: "/rates",
    label: "الأسعار",
    icon: Tags,
    permissions: ["rates.view", "supplier_costs.view"],
  },
  {
    to: "/vouchers",
    label: "سندات القبض والصرف",
    icon: ReceiptText,
    permissions: ["finance.view", "payment_requests.create"],
  },
  { to: "/cash-balances", label: "أرصدة الخزائن", icon: Wallet, permissions: ["finance.view"] },
  {
    to: "/balances",
    label: "أرصدة العملاء والموردين",
    icon: Scale,
    permissions: ["statements.view", "finance.view"],
  },
  {
    to: "/parties",
    label: "العملاء والموردون",
    icon: Building2,
    permissions: ["customers.view", "suppliers.view"],
  },
  { to: "/accommodations", label: "الفنادق", icon: Hotel, permissions: ["workspace.view"] },
  {
    to: "/cash-accounts",
    label: "الخزن والحسابات",
    icon: Landmark,
    permissions: ["cash_accounts.view"],
  },
  {
    to: "/reference-data",
    label: "البيانات المرجعية",
    icon: ListChecks,
    permissions: ["workspace.view"],
  },
  { to: "/accounts", label: "المستخدمون والأدوار", icon: Users, permissions: ["users.view"] },
  { to: "/audit", label: "سجل التدقيق", icon: ShieldCheck, permissions: ["audit.view"] },
] as const;

export function FoundationShell({ children }: { children: ReactNode }) {
  const { ready, profile, accessRoles, allows, error, reload, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const current = navigation.find((x) => x.to === path);
  const logout = async () => {
    try {
      await signOut();
      await navigate({ to: "/auth", replace: true });
    } catch {
      setLogoutError("تعذر تسجيل الخروج. حاول مرة أخرى.");
    }
  };
  if (!ready)
    return (
      <div role="status" className="p-8 text-muted-foreground">
        جارٍ التحقق من الحساب…
      </div>
    );
  if (error || !profile?.is_active || !allows("workspace.view"))
    return (
      <main className="mx-auto max-w-lg space-y-5 px-6 py-20">
        <Logo subtitle={false} />
        <h1 className="text-xl font-semibold">
          {error ??
            (profile?.is_active === false ? "الحساب غير نشط" : "الحساب في انتظار تعيين الصلاحيات")}
        </h1>
        <div className="flex gap-3">
          <Button onClick={() => reload()}>إعادة المحاولة</Button>
          <Button variant="outline" onClick={logout}>
            <LogOut className="size-4" />
            تسجيل الخروج
          </Button>
        </div>
        {logoutError && (
          <p role="alert" className="text-bad">
            {logoutError}
          </p>
        )}
      </main>
    );
  const sidebar = (
    <div className="flex h-full flex-col bg-card">
      <div className="border-b px-5 py-6">
        <Logo subtitle={false} />
        <p className="mt-3 text-xs text-muted-foreground">إدارة الشركة السياحية</p>
      </div>
      <nav aria-label="القائمة الرئيسية" className="flex-1 space-y-1 p-3">
        {navigation
          .filter((x) => x.permissions.some((p) => allows(p)))
          .map((x) => (
            <Button
              key={x.to}
              variant={path === x.to ? "secondary" : "ghost"}
              className="w-full justify-start"
              asChild
            >
              <Link
                to={x.to}
                onClick={() => setOpen(false)}
                aria-current={path === x.to ? "page" : undefined}
              >
                <x.icon className="size-4" />
                {x.label}
              </Link>
            </Button>
          ))}
      </nav>
      <div className="border-t p-4">
        <p className="truncate text-sm font-medium">{profile.full_name}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {accessRoles.map((r) => ACCESS_ROLES[r]).join("، ")}
        </p>
      </div>
    </div>
  );
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 hidden h-screen border-e lg:block">{sidebar}</aside>
      <div className="min-w-0">
        <header className="flex min-h-16 flex-wrap items-center gap-3 border-b bg-card px-4 lg:px-8">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="فتح القائمة"
            onClick={() => setOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
          <nav
            aria-label="مسار الصفحة"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Link to="/workspace">الرئيسية</Link>
            {path !== "/workspace" && (
              <>
                <ChevronLeft className="size-4" />
                <span>{current?.label ?? (path === "/reservation" ? "ملف الحجز" : "")}</span>
              </>
            )}
          </nav>
          <Button variant="ghost" className="ms-auto" onClick={logout}>
            <LogOut className="size-4" />
            <span>تسجيل الخروج</span>
          </Button>
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="right" className="w-72 p-0">
            <SheetTitle className="sr-only">القائمة الرئيسية</SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>
        <main className="mx-auto max-w-6xl px-4 py-8 lg:px-8">
          {logoutError && (
            <p role="alert" className="mb-4 text-bad">
              {logoutError}
            </p>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
