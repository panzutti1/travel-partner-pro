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
  Briefcase,
  WalletCards,
  Plane,
  ArrowLeftRight,
  Siren,
  Gauge,
  Search,
  PanelsTopLeft,
  HandCoins,
  CalendarClock,
} from "lucide-react";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { useAuth } from "@/lib/auth";
import { LangSwitch, useI18n } from "@/lib/i18n";
import { ACCESS_ROLES } from "@/features/access/model";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Logo } from "@/components/brand/Logo";
import { CompanyBrand } from "@/features/company/CompanyBrand";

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
const kpis: NavItem = {
  to: "/kpis",
  label: "مؤشرات الأداء",
  icon: Gauge,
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
        to: "/finance-desk",
        label: "لوحة الحسابات",
        icon: PanelsTopLeft,
        permissions: ["finance.view"],
      },
      {
        to: "/collections",
        label: "تحصيل الحجوزات",
        icon: HandCoins,
        permissions: ["receipts.create", "finance.view"],
      },
      {
        to: "/transfer-checks",
        label: "تأكيد التحويلات",
        icon: BadgeCheck,
        permissions: ["transfers.verify"],
      },
      {
        to: "/payables",
        label: "مستحقات الدفع",
        icon: CalendarClock,
        permissions: ["finance.view", "transfer_requests.execute", "transfer_requests.approve"],
      },
      {
        to: "/transfer-requests",
        label: "طلب تحويل عاجل",
        icon: Siren,
        permissions: ["transfer_requests.execute", "transfer_requests.approve"],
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
      {
        to: "/sell-pricing",
        label: "تسعير البيع",
        icon: BadgePercent,
        permissions: ["sell_prices.manage"],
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
      {
        to: "/company",
        label: "إعدادات الشركة",
        icon: Building2,
        permissions: ["settings.edit", "settings.view"],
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
  const { t, tr, lang } = useI18n();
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
  const roleNames = accessRoles.map((r) => t(ACCESS_ROLES[r])).join(lang === "ar" ? "، " : ", ");
  const visibleGroups = groups
    .map((g) => ({ ...g, items: g.items.filter((x) => x.permissions.some((p) => allows(p))) }))
    .filter((g) => g.items.length > 0);
  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-5 pt-6">
        <CompanyBrand />
      </div>
      <Link
        to="/kpis"
        onClick={() => setOpen(false)}
        className="mx-3 mb-3 flex items-center gap-3 rounded-2xl border bg-background/60 p-2.5 transition-colors hover:border-primary/30"
      >
        <PersonAvatar name={profile.full_name} path={profile.avatar_path} size={40} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{profile.full_name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {profile.job_title ? t(profile.job_title) : roleNames}
          </span>
        </span>
        <ChevronDown className="size-4 text-muted-foreground" />
      </Link>
      <nav
        aria-label={t("القائمة الرئيسية")}
        className="flex-1 space-y-5 overflow-y-auto px-3 py-2"
      >
        <div className="space-y-0.5">
          <p className="px-3 pb-1.5 text-[0.7rem] font-semibold uppercase tracking-wider text-muted-foreground/80">
            {tr("القائمة الرئيسية", "Main menu")}
          </p>
          <NavLink item={home} path={path} onNavigate={() => setOpen(false)} />
          <NavLink item={kpis} path={path} onNavigate={() => setOpen(false)} />
        </div>
        {visibleGroups.map((g) => {
          const active = g.items.some((x) => matches(x, path));
          const isOpen = active || !collapsed.includes(g.key);
          return (
            <div key={g.key} className="space-y-0.5">
              <button
                type="button"
                onClick={() => toggle(g.key)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between rounded-md px-3 pb-1.5 text-[0.7rem] font-semibold uppercase tracking-wider text-muted-foreground/80 hover:text-foreground"
              >
                {t(g.label)}
                <ChevronDown
                  className={`size-3.5 transition-transform ${isOpen ? "" : "ltr:-rotate-90 rtl:rotate-90"}`}
                />
              </button>
              {isOpen &&
                g.items.map((x) => (
                  <NavLink
                    key={x.to + x.label}
                    item={x}
                    path={path}
                    onNavigate={() => setOpen(false)}
                  />
                ))}
            </div>
          );
        })}
      </nav>
      <div className="border-t p-3">
        <Button
          variant="ghost"
          className="w-full justify-start text-muted-foreground"
          onClick={logout}
        >
          <LogOut className="size-4 rtl:rotate-180" />
          {t("تسجيل الخروج")}
        </Button>
      </div>
    </div>
  );
  const crumb = "size-4 shrink-0 ltr:rotate-180";
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16.5rem_1fr]">
      <aside className="sticky top-0 hidden h-screen border-e bg-card lg:block">{sidebar}</aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 print:hidden flex min-h-16 flex-wrap items-center gap-3 border-b bg-background/85 px-4 py-2.5 backdrop-blur lg:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label={t("فتح القائمة")}
            onClick={() => setOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
          <nav
            aria-label={t("مسار الصفحة")}
            className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground"
          >
            <Link to="/workspace" className="font-medium text-foreground hover:text-primary">
              {t("الرئيسية")}
            </Link>
            {path === "/kpis" && (
              <>
                <ChevronLeft className={crumb} />
                <span className="text-foreground">{t("مؤشرات الأداء")}</span>
              </>
            )}
            {path !== "/workspace" && found && (
              <>
                <ChevronLeft className={crumb} />
                <span className="hidden sm:inline">{t(found.group.label)}</span>
                <ChevronLeft className={`${crumb} hidden sm:block`} />
                {found.item.to === path ? (
                  <span className="truncate text-foreground">{t(found.item.label)}</span>
                ) : (
                  <>
                    <Link to={found.item.to}>{t(found.item.label)}</Link>
                    <ChevronLeft className={crumb} />
                    <span className="text-foreground">
                      {path === "/reservation"
                        ? tr("ملف الحجز", "Reservation file")
                        : path === "/hotel"
                          ? tr("الفندق", "Hotel")
                          : ""}
                    </span>
                  </>
                )}
              </>
            )}
          </nav>
          <div className="ms-auto flex items-center gap-2">
            <NavSearch groups={visibleGroups} extra={[home, kpis]} />
            <LangSwitch />
            <span className="hidden text-end text-sm leading-tight md:block">
              <span className="block font-medium">{profile.full_name}</span>
              <span className="block text-xs text-muted-foreground">{roleNames}</span>
            </span>
            <PersonAvatar name={profile.full_name} path={profile.avatar_path} size={38} />
          </div>
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side={lang === "ar" ? "right" : "left"} className="w-72 p-0">
            <SheetTitle className="sr-only">{t("القائمة الرئيسية")}</SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>
        <main className="mx-auto max-w-[1440px] px-4 py-6 lg:px-6">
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

/** Quick jump to any screen the user can open. */
function NavSearch({ groups: gs, extra }: { groups: readonly NavGroup[]; extra: NavItem[] }) {
  const { t, tr } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const all = [...extra, ...gs.flatMap((g) => g.items)].filter(
    (x, i, arr) => arr.findIndex((y) => y.to === x.to) === i,
  );
  const needle = q.trim().toLowerCase();
  const hits = needle
    ? all.filter((x) => `${x.label} ${t(x.label)}`.toLowerCase().includes(needle)).slice(0, 7)
    : [];
  const go = (to: string) => {
    setQ("");
    void navigate({ to });
  };
  return (
    <div className="relative hidden md:block">
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setTimeout(() => setFocus(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) go(hits[0].to);
          if (e.key === "Escape") setQ("");
        }}
        aria-label={tr("ابحث عن شاشة", "Find a screen")}
        placeholder={tr("ابحث عن أي شاشة…", "Search anything…")}
        className="h-10 w-56 rounded-full border bg-card ps-9 pe-3 text-sm outline-none transition-[width] placeholder:text-muted-foreground focus:w-72 focus:border-primary/40"
      />
      {focus && hits.length > 0 && (
        <ul className="absolute end-0 top-12 z-40 w-72 overflow-hidden rounded-2xl border bg-card p-1 shadow-lg">
          {hits.map((x) => (
            <li key={x.to + x.label}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(x.to)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-start text-sm hover:bg-muted"
              >
                <x.icon className="size-4 text-primary" />
                {t(x.label)}
              </button>
            </li>
          ))}
        </ul>
      )}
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
  const { t } = useI18n();
  const active = matches(item, path);
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? "relative flex items-center gap-3 rounded-xl border border-lime/60 bg-lime/25 px-3 py-2 text-sm font-semibold text-foreground"
          : "flex items-center gap-3 rounded-xl border border-transparent px-3 py-2 text-sm text-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
      }
    >
      <item.icon className={`size-4 shrink-0 ${active ? "text-primary" : ""}`} />
      <span className="truncate">{t(item.label)}</span>
    </Link>
  );
}
