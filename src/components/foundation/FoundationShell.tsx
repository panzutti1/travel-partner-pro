import { useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { boardQuery } from "@/features/hotel-bookings/api";
import { PROCESS, tabOf, type SectionKey } from "@/features/hotel-bookings/model";
import { groupBoard } from "@/features/hotel-bookings/sheet";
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
  UserPlus,
  ArrowLeftRight,
  Siren,
  Gauge,
  CirclePlus,
  PackageOpen,
  Search,
  PanelsTopLeft,
  HandCoins,
  CalendarClock,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  FilePen,
  FileText,
  Hourglass,
  DoorOpen,
  Undo2,
  CircleCheckBig,
  ClipboardList,
  UserX,
  NotebookPen,
  BookOpenText,
  ListTree,
  TrendingUp,
  Scale3d,
  Sigma,
  ChartNoAxesColumn,
  FileCheck2,
  Receipt,
  GitCompareArrows,
  BellRing,
  ChartSpline,
  ArrowRightLeft,
  Archive,
  Lock,
  Target,
  Plus,
} from "lucide-react";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { useAuth } from "@/lib/auth";
import { LangSwitch, useI18n } from "@/lib/i18n";
import { ThemeSwitch } from "@/lib/theme";
import { PunchBar } from "@/features/hr/PunchButton";
import { NotificationBell } from "@/features/chat/NotificationBell";
import { ChatBadge } from "@/features/chat/ChatBadge";
import { todayCairo } from "@/features/finance/model";
import { ACCESS_ROLES } from "@/features/access/model";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Logo } from "@/components/brand/Logo";
import { CompanyBrand } from "@/features/company/CompanyBrand";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// Menu grouped by department. An item is shown when the user holds any of its permissions, and a
// group only when it has a visible item; the database enforces the same rules.
type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  permissions: readonly string[];
  /** detail pages that belong to this item (highlight + breadcrumb) */
  also?: readonly string[];
  /** a stage of the booking process: /bookings?tab=… shown indented under «إنشاء حجز» */
  stage?: SectionKey;
  /** opens «إنشاء عروض» (the offers studio on the bookings page) */
  offers?: boolean;
  /** small heading shown above this item inside its group (finance: فلوس داخلة / خارجة / …) */
  section?: string;
};
type NavGroup = {
  key: string;
  label: string;
  icon: typeof LayoutDashboard;
  /** chip colours: [soft background + text, solid when the group holds the current page] */
  tone: readonly [string, string];
  items: readonly NavItem[];
};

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
    icon: BedDouble,
    tone: ["bg-emerald-500/12 text-emerald-700 dark:text-emerald-300", "bg-emerald-600 text-white"],
    items: [
      {
        to: "/new-booking",
        label: "إنشاء حجز",
        icon: CirclePlus,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/booking-stages",
        offers: true,
        label: "إنشاء عروض",
        icon: FileText,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/booking-stages",
        stage: "awaiting",
        label: PROCESS.awaiting.label,
        icon: FilePen,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/booking-stages",
        stage: "hotel",
        label: PROCESS.hotel.label,
        icon: Hourglass,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/booking-stages",
        stage: "collect",
        label: PROCESS.collect.label,
        icon: HandCoins,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/booking-stages",
        stage: "confirmed",
        label: PROCESS.confirmed.label,
        icon: BadgeCheck,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/booking-stages",
        stage: "checkin",
        label: PROCESS.checkin.label,
        icon: DoorOpen,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/booking-stages",
        stage: "refund",
        label: PROCESS.refund.label,
        icon: Undo2,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/booking-stages",
        stage: "done",
        label: PROCESS.done.label,
        icon: CircleCheckBig,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/manifest",
        label: "كشف الوصول",
        icon: ClipboardList,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/in-house",
        label: "الإقامة الحالية",
        icon: BedDouble,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/no-show",
        label: "لم يسكن",
        icon: UserX,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/customer-accounts",
        label: "أرصدة العملاء",
        icon: WalletCards,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/parties",
        label: "العملاء والموردون",
        icon: Building2,
        permissions: ["customers.view", "suppliers.view"],
      },
      {
        to: "/my-commissions",
        label: "عمولاتي",
        icon: BadgePercent,
        permissions: ["workspace.view"],
      },
    ],
  },
  {
    key: "requests",
    label: "الطلبات",
    icon: ArrowLeftRight,
    tone: ["bg-amber-500/14 text-amber-700 dark:text-amber-300", "bg-amber-500 text-white"],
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
    key: "hr",
    label: "الموارد البشرية",
    icon: Users,
    tone: ["bg-rose-500/12 text-rose-700 dark:text-rose-300", "bg-rose-600 text-white"],
    items: [
      {
        to: "/hr",
        label: "الحضور والإجازات",
        icon: Users,
        permissions: ["workspace.view"],
      },
    ],
  },
  {
    key: "contracting",
    label: "التعاقدات",
    icon: Hotel,
    tone: ["bg-sky-500/12 text-sky-700 dark:text-sky-300", "bg-sky-600 text-white"],
    items: [
      {
        to: "/add-supplier",
        label: "إضافة مورد",
        icon: UserPlus,
        permissions: ["hotels.manage", "suppliers.create"],
      },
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
      {
        to: "/service-offers",
        label: "العروض والباقات",
        icon: PackageOpen,
        permissions: ["rates.manage", "sell_prices.manage", "hotel_bookings.manage"],
      },
    ],
  },
  {
    key: "finance",
    label: "الحسابات والمالية",
    icon: Landmark,
    tone: ["bg-violet-500/12 text-violet-700 dark:text-violet-300", "bg-violet-600 text-white"],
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
        section: "فلوس داخلة",
      },
      {
        to: "/transfer-checks",
        label: "تأكيد التحويلات",
        icon: BadgeCheck,
        permissions: ["transfers.verify"],
      },
      {
        to: "/receivables",
        label: "متابعة التحصيل",
        icon: BellRing,
        permissions: ["receipts.create", "finance.view"],
      },
      {
        to: "/customer-accounts",
        label: "أرصدة العملاء والائتمان",
        icon: WalletCards,
        permissions: ["receipts.create", "finance.view"],
      },
      {
        to: "/other-income",
        label: "إيرادات أخرى",
        icon: HandCoins,
        permissions: ["finance.view"],
      },
      {
        to: "/payables",
        label: "مستحقات الدفع",
        icon: CalendarClock,
        permissions: ["finance.view", "transfer_requests.execute", "transfer_requests.approve"],
        section: "فلوس خارجة",
      },
      {
        to: "/transfers",
        label: "التحويلات",
        icon: Siren,
        permissions: ["transfer_requests.execute", "transfer_requests.approve"],
      },
      {
        to: "/supplier-bills",
        label: "فواتير الموردين",
        icon: FileCheck2,
        permissions: ["finance.view"],
      },
      {
        to: "/company-expenses",
        label: "المصروفات",
        icon: Receipt,
        permissions: ["finance.view"],
      },
      {
        to: "/payroll",
        label: "المرتبات والعمولات",
        icon: HandCoins,
        permissions: ["payroll.manage"],
      },
      {
        to: "/cash-balances",
        label: "أرصدة الخزائن",
        icon: Wallet,
        permissions: ["finance.view"],
        section: "البنوك والخزن",
      },
      {
        to: "/vouchers",
        label: "سندات القبض والصرف",
        icon: ReceiptText,
        permissions: ["finance.view", "payment_requests.create"],
      },
      {
        to: "/cash-accounts",
        label: "الخزن والحسابات البنكية",
        icon: Landmark,
        permissions: ["cash_accounts.view"],
      },
      {
        to: "/bank-reconciliation",
        label: "تسوية البنك",
        icon: GitCompareArrows,
        permissions: ["bank.reconcile"],
      },
      {
        to: "/fixed-assets",
        label: "الأصول الثابتة",
        icon: Archive,
        permissions: ["finance.view"],
      },
      {
        to: "/exchange-rates",
        label: "أسعار الصرف والعملات",
        icon: ArrowRightLeft,
        permissions: ["finance.view", "fx.manage"],
      },
      {
        to: "/cash-forecast",
        label: "توقع الكاش",
        icon: ChartSpline,
        permissions: ["finance.view"],
      },
      {
        to: "/journal",
        label: "القيود اليومية",
        icon: NotebookPen,
        permissions: ["finance.view"],
        section: "الدفاتر",
      },
      {
        to: "/account-ledger",
        label: "دفتر الأستاذ",
        icon: BookOpenText,
        permissions: ["finance.view"],
      },
      {
        to: "/chart-of-accounts",
        label: "دليل الحسابات",
        icon: ListTree,
        permissions: ["finance.view"],
      },
      {
        to: "/income-statement",
        label: "قائمة الدخل",
        icon: TrendingUp,
        permissions: ["finance.view"],
        section: "التقارير",
      },
      { to: "/balance-sheet", label: "الميزانية", icon: Scale3d, permissions: ["finance.view"] },
      { to: "/trial-balance", label: "ميزان المراجعة", icon: Sigma, permissions: ["finance.view"] },
      { to: "/year-close", label: "قفل السنة المالية", icon: Lock, permissions: ["finance.view"] },
      { to: "/budgets", label: "الموازنات", icon: Target, permissions: ["finance.view"] },
      {
        to: "/booking-profit",
        label: "ربحية الحجوزات",
        icon: ChartNoAxesColumn,
        permissions: ["finance.view"],
      },
      {
        to: "/balances",
        label: "كشوف الحساب",
        icon: Scale,
        permissions: ["statements.view", "finance.view"],
      },
      {
        to: "/sell-pricing",
        label: "تسعير البيع",
        icon: BadgePercent,
        permissions: ["sell_prices.manage"],
        section: "الأسعار",
      },
    ],
  },
  {
    key: "admin",
    label: "الإعدادات والإدارة",
    icon: Settings,
    tone: ["bg-slate-500/12 text-slate-700 dark:text-slate-300", "bg-slate-600 text-white"],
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

const matches = (item: NavItem, path: string, tab?: string) =>
  item.offers
    ? false
    : item.stage
    ? path === "/booking-stages" && (tab ?? "awaiting") === item.stage
    : item.to === path || (item.also ?? []).includes(path);

/** Page title for the breadcrumb: group › item (› detail). */
function locate(path: string, tab?: string) {
  for (const g of groups)
    for (const item of g.items) if (matches(item, path, tab)) return { group: g, item };
  return null;
}

const MINI_KEY = "vx.nav.mini";
function readMini(): boolean {
  try {
    return localStorage.getItem(MINI_KEY) === "1";
  } catch {
    return false;
  }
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
  const tab = useRouterState({
    select: (s) => (s.location.search as { tab?: string } | undefined)?.tab,
  });
  const found = locate(path, tab);
  const [collapsed, setCollapsed] = useState<string[]>(readCollapsed);
  const [mini, setMini] = useState<boolean>(readMini);
  const [railOpen, setRailOpen] = useState<string | null>(null);
  const toggleMini = () =>
    setMini((m) => {
      try {
        localStorage.setItem(MINI_KEY, m ? "0" : "1");
      } catch {
        /* storage unavailable */
      }
      return !m;
    });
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
        className="vx-scroll flex-1 space-y-3 overflow-y-auto px-3 py-2"
      >
        <div className="space-y-0.5">
          <TopLink item={home} path={path} onNavigate={() => setOpen(false)} />
          <TopLink item={kpis} path={path} onNavigate={() => setOpen(false)} />
        </div>
        <div className="mx-2 border-t" />
        <div className="space-y-1">
          {visibleGroups.map((g) => {
            const active = g.items.some((x) => matches(x, path, tab));
            const isOpen = active || !collapsed.includes(g.key);
            return (
              <div key={g.key}>
                <button
                  type="button"
                  onClick={() => toggle(g.key)}
                  aria-expanded={isOpen}
                  className={`group/nav flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-start text-[0.9rem] font-semibold transition-colors hover:bg-muted ${active ? "text-foreground" : "text-foreground/80"}`}
                >
                  <span
                    className={`grid size-8 shrink-0 place-items-center rounded-lg transition-colors ${active ? g.tone[1] : g.tone[0]}`}
                  >
                    <g.icon className="size-[1.05rem]" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{t(g.label)}</span>
                  {!isOpen && (
                    <span className="rounded-full bg-muted px-1.5 text-[0.7rem] font-medium text-muted-foreground">
                      {g.items.length}
                    </span>
                  )}
                  <ChevronDown
                    className={`size-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "" : "ltr:-rotate-90 rtl:rotate-90"}`}
                  />
                </button>
                {isOpen && (
                  <div className="mb-1.5 ms-[1.5rem] mt-0.5 space-y-0.5 border-s ps-2.5">
                    {g.items.map((x) => (
                      <SectionedLink key={x.to + x.label} item={x}>
                        <NavLink item={x} path={path} onNavigate={() => setOpen(false)} />
                      </SectionedLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </nav>
      {allows("hotel_bookings.manage") && <ArrivalsCard onNavigate={() => setOpen(false)} />}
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
  // Narrow menu (icons only) for wide screens: each department opens its pages beside the bar.
  const popSide = lang === "ar" ? "left" : "right";
  const rail = (
    <div className="flex h-full flex-col items-center gap-1 py-4">
      <Link to="/workspace" className="mb-2" aria-label={t("الرئيسية")}>
        <CompanyBrand compact />
      </Link>
      <Link
        to="/kpis"
        title={profile.full_name}
        className="mb-2 rounded-full ring-offset-2 hover:ring-2 hover:ring-primary/30"
      >
        <PersonAvatar name={profile.full_name} path={profile.avatar_path} size={36} />
      </Link>
      <nav
        aria-label={t("القائمة الرئيسية")}
        className="vx-scroll flex w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-2"
      >
        {[home, kpis].map((item) => {
          const active = matches(item, path);
          return (
            <Link
              key={item.to}
              to={item.to}
              title={t(item.label)}
              aria-label={t(item.label)}
              aria-current={active ? "page" : undefined}
              className={`grid size-10 place-items-center rounded-xl transition-colors ${active ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary hover:bg-primary/15"}`}
            >
              <item.icon className="size-[1.15rem]" />
            </Link>
          );
        })}
        <div className="my-1.5 w-8 border-t" />
        {visibleGroups.map((g) => {
          const active = g.items.some((x) => matches(x, path, tab));
          return (
            <Popover
              key={g.key}
              open={railOpen === g.key}
              onOpenChange={(o) => setRailOpen(o ? g.key : null)}
            >
              <PopoverTrigger
                title={t(g.label)}
                aria-label={t(g.label)}
                className={`grid size-10 place-items-center rounded-xl transition-colors ${active ? g.tone[1] : g.tone[0]} hover:brightness-95`}
              >
                <g.icon className="size-[1.15rem]" />
              </PopoverTrigger>
              <PopoverContent side={popSide} align="start" sideOffset={10} className="w-60 p-2">
                <p className="px-2 pb-1.5 pt-1 text-sm font-semibold">{t(g.label)}</p>
                <div className="space-y-0.5">
                  {g.items.map((x) => (
                    <SectionedLink key={x.to + x.label} item={x}>
                      <NavLink item={x} path={path} onNavigate={() => setRailOpen(null)} />
                    </SectionedLink>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          );
        })}
      </nav>
      <Button
        variant="ghost"
        size="icon"
        title={t("تسجيل الخروج")}
        aria-label={t("تسجيل الخروج")}
        onClick={logout}
        className="text-muted-foreground"
      >
        <LogOut className="size-4 rtl:rotate-180" />
      </Button>
    </div>
  );
  const crumb = "size-4 shrink-0 ltr:rotate-180";
  return (
    <div
      className={`min-h-screen lg:grid ${mini ? "lg:grid-cols-[5.25rem_1fr]" : "lg:grid-cols-[17.75rem_1fr]"}`}
    >
      <aside className="sticky top-0 hidden h-screen py-3 ps-3 lg:block print:hidden">
        <div className="vx-glass h-full overflow-hidden rounded-[1.6rem] shadow-[var(--shadow)]">
          {mini ? rail : sidebar}
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 print:hidden flex min-h-16 flex-wrap items-center gap-3 bg-background/55 px-4 py-2.5 backdrop-blur-xl lg:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label={t("فتح القائمة")}
            onClick={() => setOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="hidden lg:inline-flex"
            aria-label={mini ? t("فتح القائمة") : t("تصغير القائمة")}
            title={mini ? t("فتح القائمة") : t("تصغير القائمة")}
            aria-pressed={mini}
            onClick={toggleMini}
          >
            {mini ? (
              <PanelLeftOpen className="size-5 rtl:-scale-x-100" />
            ) : (
              <PanelLeftClose className="size-5 rtl:-scale-x-100" />
            )}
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
            {allows("hotel_bookings.manage") && path !== "/new-booking" && (
              <Link
                to="/new-booking"
                className="hidden h-9 items-center gap-1.5 rounded-full bg-gradient-to-l from-[oklch(0.85_0.12_78)] to-[oklch(0.74_0.14_62)] px-4 text-sm font-semibold text-[oklch(0.25_0.05_60)] shadow-[0_8px_24px_-10px_oklch(0.75_0.14_70)] transition-transform hover:-translate-y-px sm:inline-flex"
              >
                <Plus className="size-4" />
                {t("حجز جديد")}
              </Link>
            )}
            <PunchBar />
            <ChatBadge />
            <NotificationBell />
            <ThemeSwitch />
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

/** A nav item, with its section heading above it when it opens a section. */
function SectionedLink({ item, children }: { item: NavItem; children: ReactNode }) {
  const { t } = useI18n();
  if (!item.section) return <>{children}</>;
  return (
    <>
      <p className="px-2.5 pb-0.5 pt-2.5 text-[0.7rem] font-semibold text-muted-foreground/80">
        {t(item.section)}
      </p>
      {children}
    </>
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
  const tab = useRouterState({
    select: (s) => (s.location.search as { tab?: string } | undefined)?.tab,
  });
  const count = useStageCount(item.stage);
  const active = matches(item, path, tab);
  return (
    <Link
      to={item.to}
      {...(item.stage ? { search: { tab: item.stage } } : {})}
      {...(item.offers ? { search: { offers: "1" as const } } : {})}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? "relative flex items-center gap-2.5 rounded-lg bg-primary/15 px-2.5 py-1.5 text-[0.86rem] font-semibold text-foreground before:absolute before:-start-[0.72rem] before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-primary before:shadow-[0_0_10px_var(--primary)]"
          : "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.86rem] text-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
      }
    >
      <item.icon
        className={`${item.stage ? "ms-3 size-3.5" : "size-4"} shrink-0 ${active ? "text-primary" : "opacity-70"}`}
      />
      <span className={`min-w-0 flex-1 truncate ${item.stage ? "text-[0.82rem]" : ""}`}>
        {t(item.label)}
      </span>
      {count > 0 && (
        <span
          className={`rounded-full px-1.5 text-[0.7rem] font-medium tabular-nums ${
            item.stage === "checkin" || item.stage === "refund"
              ? "bg-bad/15 text-bad"
              : item.stage === "awaiting"
                ? "bg-gold/20 text-gold"
                : "bg-muted text-muted-foreground"
          }`}
        >
          {count}
        </span>
      )}
    </Link>
  );
}

/** «واصلين النهارده»: a picture card at the foot of the menu, opening the arrivals sheet. */
function ArrivalsCard({ onNavigate }: { onNavigate: () => void }) {
  const board = useQuery({ ...boardQuery("all", ""), staleTime: 60_000 });
  const today = todayCairo();
  const n = groupBoard(board.data ?? []).filter(
    (g) => g.start === today && tabOf(g.section) !== "cancelled",
  ).length;
  return (
    <Link
      to="/manifest"
      onClick={onNavigate}
      className="group relative mx-3 mb-3 block h-28 overflow-hidden rounded-2xl border bg-cover bg-center"
      style={{ backgroundImage: "url(/brand/sinai.jpg)" }}
    >
      <span className="absolute inset-0 bg-gradient-to-t from-[oklch(0.14_0.03_210/0.92)] via-[oklch(0.14_0.03_210/0.35)] to-transparent transition-opacity group-hover:opacity-90" />
      <span className="absolute inset-x-3 bottom-2.5 text-white">
        <span className="block font-display text-lg leading-tight text-[oklch(0.86_0.12_78)]">
          {n > 0 ? `${n} واصلين النهارده` : "مفيش وصول النهارده"}
        </span>
        <span className="text-xs text-white/80">افتح كشف الوصول</span>
      </span>
    </Link>
  );
}

/** How many bookings wait in a stage (shared, cached board query). */
function useStageCount(stage: SectionKey | undefined): number {
  const { allows } = useAuth();
  const on =
    Boolean(stage) &&
    (allows("hotel_bookings.manage") || allows("receipts.create") || allows("finance.view"));
  const board = useQuery({ ...boardQuery("all", ""), enabled: on, staleTime: 60_000 });
  if (!stage || !board.data || stage === "done") return 0;
  return groupBoard(board.data).filter((g) => tabOf(g.section) === stage).length;
}

/** Home / KPIs: same row shape as the group headers, without children. */
function TopLink({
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
      className={`flex items-center gap-3 rounded-xl px-2 py-1.5 text-[0.9rem] font-semibold transition-colors ${active ? "bg-primary/15 text-foreground" : "text-foreground/80 hover:bg-muted"}`}
    >
      <span
        className={`grid size-8 shrink-0 place-items-center rounded-lg ${active ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary"}`}
      >
        <item.icon className="size-[1.05rem]" />
      </span>
      <span className="truncate">{t(item.label)}</span>
    </Link>
  );
}
