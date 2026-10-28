import { useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  Menu,
  LogOut,
  ChevronLeft,
  ChevronDown,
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
  BadgePercent,
  BedDouble,
  BadgeCheck,
  Undo2,
  Briefcase,
  WalletCards,
  Plane,
  ArrowLeftRight,
  Siren,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ACCESS_ROLES } from "@/features/access/model";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Logo } from "@/components/brand/Logo";

// Menu grouped by department. An item is shown when the user holds any of its permissions, and a
// group only when it has a visible item; the database enforces the same rules.
type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  permissions: readonly string[];
  /** detail pages that belong to this item (highlight + breadcrumb) */
  also?: readonly string[];
};
type NavGroup = { key: string; label: string; items: readonly NavItem[] };

const home: NavItem = {
  to: "/workspace",
  label: "الرئيسية",
  icon: LayoutDashboard,
  permissions: ["workspace.view"],
};

const groups: readonly NavGroup[] = [
  {
    key: "sales",
    label: "المبيعات والحجوزات",
    items: [
      {
        to: "/hotel-bookings",
        label: "حجز فنادق",
        icon: BedDouble,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/service-bookings",
        label: "حجوزات أخرى",
        icon: Briefcase,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/customer-accounts",
        label: "أرصدة العملاء",
        icon: WalletCards,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/reservations",
        label: "الحجوزات",
        icon: CalendarCheck,
        permissions: ["reservations.view"],
        also: ["/reservation"],
      },
      {
        to: "/hotel-search",
        label: "البحث عن فندق",
        icon: SearchCheck,
        permissions: ["rates.view", "reservations.create"],
      },
      {
        to: "/pricing-requests",
        label: "طلبات التسعير",
        icon: MessageSquareQuote,
        permissions: ["pricing_requests.view"],
      },
      {
        to: "/parties",
        label: "العملاء والموردون",
        icon: Building2,
        permissions: ["customers.view", "suppliers.view"],
      },
    ],
  },
  {
    key: "requests",
    label: "الطلبات",
    items: [
      {
        to: "/transfer-requests",
        label: "طلبات التحويل",
        icon: ArrowLeftRight,
        permissions: ["workspace.view"],
      },
    ],
  },
  {
    key: "contracting",
    label: "التعاقدات",
    items: [
      {
        to: "/accommodations",
        label: "الفنادق",
        icon: Hotel,
        permissions: ["workspace.view"],
        also: ["/hotel"],
      },
      {
        to: "/rates",
        label: "أسعار النقل",
        icon: Tags,
        permissions: ["rates.view", "supplier_costs.view"],
      },
      {
        to: "/service-suppliers",
        label: "موردو الخدمات",
        icon: Plane,
        permissions: ["suppliers.view"],
      },
    ],
  },
  {
    key: "finance",
    label: "الحسابات والمالية",
    items: [
      {
        to: "/sell-pricing",
        label: "تسعير البيع",
        icon: BadgePercent,
        permissions: ["sell_prices.manage"],
      },
      {
        to: "/transfer-requests",
        label: "طلب تحويل عاجل",
        icon: Siren,
        permissions: ["transfer_requests.execute", "transfer_requests.approve"],
      },
      {
        to: "/transfer-checks",
        label: "تأكيد التحويلات",
        icon: BadgeCheck,
        permissions: ["transfers.verify"],
      },
      {
        to: "/hotel-bookings",
        label: "تحصيل ومردودات الفنادق",
        icon: Undo2,
        permissions: ["receipts.create"],
      },
      {
        to: "/service-bookings",
        label: "تحصيل الحجوزات الأخرى",
        icon: Briefcase,
        permissions: ["receipts.create"],
      },
      {
        to: "/customer-accounts",
        label: "أرصدة العملاء والائتمان",
        icon: WalletCards,
        permissions: ["receipts.create", "finance.view"],
      },
      {
        to: "/vouchers",
        label: "سندات القبض والصرف",
        icon: ReceiptText,
        permissions: ["finance.view", "payment_requests.create"],
      },
      {
        to: "/balances",
        label: "أرصدة العملاء والموردين",
        icon: Scale,
        permissions: ["statements.view", "finance.view"],
      },
      { to: "/cash-balances", label: "أرصدة الخزائن", icon: Wallet, permissions: ["finance.view"] },
      {
        to: "/cash-accounts",
        label: "الخزن والحسابات البنكية",
        icon: Landmark,
        permissions: ["cash_accounts.view"],
      },
    ],
  },
  {
    key: "admin",
    label: "الإعدادات والإدارة",
    items: [
      {
        to: "/reference-data",
        label: "البيانات المرجعية",
        icon: ListChecks,
        permissions: ["workspace.view"],
      },
      { to: "/accounts", label: "المستخدمون والأدوار", icon: Users, permissions: ["users.view"] },
      { to: "/audit", label: "سجل التدقيق", icon: ShieldCheck, permissions: ["audit.view"] },
    ],
  },
];

const matches = (item: NavItem, path: string) =>
  item.to === path || (item.also ?? []).includes(path);

/** Page title for the breadcrumb: group › item (› detail). */
function locate(path: string) {
  for (const g of groups)
    for (const item of g.items) if (matches(item, path)) return { group: g, item };
  return null;
}

const COLLAPSED_KEY = "vx.nav.collapsed";
function readCollapsed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function FoundationShell({ children }: { children: ReactNode }) {
  const { ready, profile, accessRoles, allows, error, reload, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const found = locate(path);
  const [collapsed, setCollapsed] = useState<string[]>(readCollapsed);
  const toggle = (key: string) =>
    setCollapsed((c) => {
      const next = c.includes(key) ? c.filter((k) => k !== key) : [...c, key];
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable: keep in memory only */
      }
      return next;
    });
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
      <nav aria-label="القائمة الرئيسية" className="flex-1 space-y-3 overflow-y-auto p-3">
        <NavLink item={home} path={path} onNavigate={() => setOpen(false)} />
        {groups.map((g) => {
          const items = g.items.filter((x) => x.permissions.some((p) => allows(p)));
          if (items.length === 0) return null;
          const active = items.some((x) => matches(x, path));
          const isOpen = active || !collapsed.includes(g.key);
          return (
            <div key={g.key} className="space-y-1">
              <button
                type="button"
                onClick={() => toggle(g.key)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between rounded-md px-3 py-1 text-xs font-semibold tracking-wide text-muted-foreground hover:text-foreground"
              >
                {g.label}
                <ChevronDown
                  className={`size-3.5 transition-transform ${isOpen ? "" : "rotate-90"}`}
                />
              </button>
              {isOpen &&
                items.map((x) => (
                  <NavLink key={x.to} item={x} path={path} onNavigate={() => setOpen(false)} />
                ))}
            </div>
          );
        })}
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
            {path !== "/workspace" && found && (
              <>
                <ChevronLeft className="size-4" />
                <span>{found.group.label}</span>
                <ChevronLeft className="size-4" />
                {found.item.to === path ? (
                  <span className="text-foreground">{found.item.label}</span>
                ) : (
                  <>
                    <Link to={found.item.to}>{found.item.label}</Link>
                    <ChevronLeft className="size-4" />
                    <span className="text-foreground">
                      {path === "/reservation" ? "ملف الحجز" : path === "/hotel" ? "الفندق" : ""}
                    </span>
                  </>
                )}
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

function NavLink({
  item,
  path,
  onNavigate,
}: {
  item: NavItem;
  path: string;
  onNavigate: () => void;
}) {
  const active = matches(item, path);
  return (
    <Button variant={active ? "secondary" : "ghost"} className="w-full justify-start" asChild>
      <Link to={item.to} onClick={onNavigate} aria-current={active ? "page" : undefined}>
        <item.icon className="size-4" />
        {item.label}
      </Link>
    </Button>
  );
}
