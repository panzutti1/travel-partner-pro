import { fold } from "@/features/new-booking/hotel-search";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AVATAR_ACCEPT, kpiKeys, removeAvatar, uploadAvatar } from "@/features/kpis/api";
import { boardQuery } from "@/features/hotel-bookings/api";
import { myRepliesQuery, unseenReplies } from "@/features/manifest/api";
import { crmDueQuery } from "@/features/crm/api";
import { CrmReminder } from "@/features/crm/CrmReminder";
import { tabOf, type SectionKey } from "@/features/hotel-bookings/model";
import { groupBoard } from "@/features/hotel-bookings/sheet";
import {
  Banknote,
  ShieldAlert,
  MessageSquareReply,
  LayoutDashboard,
  Ticket,
  Users,
  ShieldCheck,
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
  BadgePercent,
  BedDouble,
  CheckCircle2,
  BadgeCheck,
  Ban,
  TableProperties,
  Briefcase,
  WalletCards,
  UserPlus,
  ArrowLeftRight,
  Siren,
  Gauge,
  CirclePlus,
  PackagePlus,
  Globe,
  MonitorSmartphone,
  Search,
  PanelsTopLeft,
  HandCoins,
  CalendarClock,
  Settings,
  PanelLeftClose,
  FileText,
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
  Handshake,
  Camera,
  Loader2,
  Trash2,
  Contact,
  Crown,
  Sun,
  Bus,
  Plane,
  Inbox,
  type LucideIcon,
  UserSearch,
} from "lucide-react";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { useAuth } from "@/lib/auth";
import { LangSwitch, useI18n } from "@/lib/i18n";
import { ThemeSwitch } from "@/lib/theme";
import { PunchBar } from "@/features/hr/PunchButton";
import { NotificationBell } from "@/features/chat/NotificationBell";
import { ChatBadge } from "@/features/chat/ChatBadge";
import { ACCESS_ROLES } from "@/features/access/model";
import { WEB_SECTIONS, type WebSection } from "@/features/website/model";
import {
  GM_DESK_PERMISSIONS,
  gmInboxQuery,
  inboxCount,
  tabCount,
  type DeskTab,
} from "@/features/gm/api";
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
  /** a department of «مكتب المدير العام»: /gm-desk?tab=… with its waiting count */
  gmTab?: DeskTab;
  /** a page of the «الموقع» department: /website?tab=… */
  webTab?: WebSection;
  /** shows how many CRM follow-ups are due today (late + today) */
  crmDue?: boolean;
  /** shows how many answers to the employee's requests were not read yet */
  replies?: boolean;
};
type NavGroup = {
  key: string;
  label: string;
  /** one short word under the rail icon */
  short: string;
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

const WEB_ICON: Record<WebSection, LucideIcon> = {
  hotels: Hotel,
  pilgrimage: Landmark,
  daytrip: Sun,
  transport: Bus,
  other: Plane,
};

const groups: readonly NavGroup[] = [
  {
    key: "home",
    label: "الرئيسية",
    short: "الرئيسية",
    icon: LayoutDashboard,
    tone: ["bg-primary/12 text-primary", "bg-primary text-primary-foreground"],
    items: [home, kpis],
  },
  {
    key: "gm",
    label: "مكتب المدير العام",
    short: "المدير",
    icon: Crown,
    tone: ["bg-gold/15 text-gold", "bg-gold text-[oklch(0.25_0.05_60)]"],
    items: [
      {
        to: "/gm-desk",
        label: "كل اللي مستنيك",
        icon: Crown,
        permissions: GM_DESK_PERMISSIONS,
        gmTab: "",
      },
      {
        to: "/gm-desk",
        label: "طلبات التحويل",
        icon: ArrowLeftRight,
        permissions: GM_DESK_PERMISSIONS,
        gmTab: "requests",
      },
      {
        to: "/gm-desk",
        label: "الحسابات",
        icon: Landmark,
        permissions: GM_DESK_PERMISSIONS,
        gmTab: "finance",
      },
      {
        to: "/gm-desk",
        label: "الحجوزات",
        icon: BedDouble,
        permissions: GM_DESK_PERMISSIONS,
        gmTab: "bookings",
      },
      {
        to: "/gm-desk",
        label: "الإلغاء",
        icon: Ban,
        permissions: GM_DESK_PERMISSIONS,
        gmTab: "cancels",
      },
      {
        to: "/gm-desk",
        label: "الموظفين",
        icon: Users,
        permissions: GM_DESK_PERMISSIONS,
        gmTab: "hr",
      },
      {
        to: "/staff-report",
        label: "تقرير الموظفين",
        icon: UserSearch,
        permissions: ["kpis.view_all", "crm.manage"],
      },
      {
        to: "/sell-pricing",
        label: "تسعير البيع",
        icon: BadgePercent,
        permissions: GM_DESK_PERMISSIONS,
        section: "التسعير",
      },
      {
        to: "/margins",
        label: "الحد الأدنى للمكسب",
        icon: HandCoins,
        permissions: GM_DESK_PERMISSIONS,
        section: "التسعير",
      },
    ],
  },
  {
    key: "sales",
    label: "المبيعات",
    short: "المبيعات",
    icon: Handshake,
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
        to: "/crm",
        label: "العملاء المحتملين",
        icon: Target,
        permissions: ["crm.use", "crm.manage"],
        crmDue: true,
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
    key: "bookings",
    label: "الحجوزات",
    short: "الحجوزات",
    icon: BedDouble,
    tone: ["bg-teal-500/12 text-teal-700 dark:text-teal-300", "bg-teal-600 text-white"],
    items: [
      {
        to: "/booking-stages",
        label: "كل الحجوزات",
        icon: TableProperties,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/request-replies",
        label: "ردود الطلبات",
        icon: MessageSquareReply,
        permissions: ["hotel_bookings.manage"],
        replies: true,
      },
      {
        to: "/booking-stages",
        stage: "price",
        label: "مستني موافقة المدير",
        icon: ShieldAlert,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/travel-vouchers",
        label: "الفاوتشرات",
        icon: Ticket,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/manifest",
        section: "الوصول والإقامة",
        label: "كشف الوصول",
        icon: ClipboardList,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/in-progress",
        label: "قيد التنفيذ",
        icon: BedDouble,
        permissions: ["hotel_bookings.manage"],
      },
      {
        to: "/completed",
        label: "المكتملة",
        icon: CheckCircle2,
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
    ],
  },
  {
    key: "requests",
    label: "الطلبات",
    short: "الطلبات",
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
    short: "الموظفين",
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
    key: "web",
    label: "الموقع",
    short: "الموقع",
    icon: Globe,
    tone: ["bg-sky-500/12 text-sky-700 dark:text-sky-300", "bg-sky-600 text-white"],
    items: [
      ...WEB_SECTIONS.map((w): NavItem => ({
        to: "/website",
        label: w.label,
        icon: WEB_ICON[w.key],
        permissions: ["website.manage", "sell_prices.manage"],
        webTab: w.key,
      })),
      {
        to: "/web-requests",
        label: "طلبات الموقع",
        icon: Inbox,
        permissions: ["web_requests.manage"],
      },
    ],
  },
  {
    key: "partners",
    label: "موردين وعملاء",
    short: "موردين وعملاء",
    icon: Contact,
    tone: ["bg-indigo-500/12 text-indigo-700 dark:text-indigo-300", "bg-indigo-600 text-white"],
    items: [
      {
        section: "الموردين",
        to: "/suppliers",
        label: "كل الموردين",
        icon: Contact,
        permissions: ["suppliers.view", "hotel_bookings.manage", "finance.view", "hotels.manage"],
      },
      {
        to: "/add-supplier",
        label: "إضافة مورد",
        icon: UserPlus,
        permissions: ["hotels.manage", "suppliers.create"],
      },
      {
        section: "العملاء",
        to: "/customers",
        label: "كل العملاء",
        icon: Users,
        permissions: ["customers.view", "hotel_bookings.manage", "receipts.create", "finance.view"],
        also: ["/customer"],
      },
      {
        to: "/parties",
        label: "سجل العملاء والجهات",
        icon: Building2,
        permissions: ["customers.view", "suppliers.view"],
      },
      {
        to: "/customer-accounts",
        label: "أرصدة العملاء والائتمان",
        icon: WalletCards,
        permissions: ["hotel_bookings.manage", "receipts.create", "finance.view"],
      },
      {
        to: "/balances",
        label: "كشوف الحساب",
        icon: Scale,
        permissions: ["statements.view", "finance.view"],
      },
    ],
  },
  {
    key: "contracting",
    label: "التعاقدات",
    short: "التعاقدات",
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
        to: "/service-suppliers",
        label: "خدمات الموردين",
        icon: Briefcase,
        permissions: ["suppliers.view", "hotel_bookings.manage"],
      },
      {
        to: "/service-offers",
        label: "العروض والباقات",
        icon: Ticket,
        permissions: ["hotel_bookings.manage", "rates.manage", "sell_prices.manage"],
      },
      {
        to: "/add-service",
        label: "إضافة خدمة",
        icon: PackagePlus,
        permissions: [
          "rates.manage",
          "sell_prices.manage",
          "suppliers.create",
          "suppliers.edit",
          "hotels.manage",
        ],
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
    ],
  },
  {
    key: "finance",
    label: "الحسابات والمالية",
    short: "الحسابات",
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
        to: "/cash-receipts",
        label: "إيصالات استلام نقدية",
        icon: Receipt,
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
        to: "/cash-payments",
        label: "إيصالات صرف نقدية",
        icon: Banknote,
        permissions: ["receipts.create", "finance.view"],
      },
      {
        to: "/cancellations",
        label: "الإلغاء",
        icon: Ban,
        permissions: ["receipts.create", "transfer_requests.approve", "finance.view"],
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
      {
        to: "/margins",
        label: "الحد الأدنى للمكسب",
        icon: HandCoins,
        permissions: ["sell_prices.manage"],
        section: "الأسعار",
      },
    ],
  },
  {
    key: "admin",
    label: "الإعدادات والإدارة",
    short: "الإعدادات",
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
      {
        to: "/voucher-settings",
        label: "إعدادات الفاوتشر",
        icon: Ticket,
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
    : item.gmTab !== undefined
      ? path === "/gm-desk" && (tab ?? "") === item.gmTab
      : item.webTab !== undefined
        ? path === "/website" && (tab ?? "hotels") === item.webTab
        : item.stage
          ? path === "/booking-stages" && (tab ?? "awaiting") === item.stage
          : item.to === path || (item.also ?? []).includes(path);

/** Page title for the breadcrumb: group › item (› detail). */
function locate(path: string, tab?: string) {
  for (const g of groups)
    for (const item of g.items) if (matches(item, path, tab)) return { group: g, item };
  return null;
}

export function FoundationShell({ children }: { children: ReactNode }) {
  const { ready, profile, accessRoles, allows, error, reload, signOut } = useAuth();
  const gmInbox = useQuery({
    ...gmInboxQuery,
    enabled: ready && GM_DESK_PERMISSIONS.some((p) => allows(p)),
  });
  const { t, tr, lang } = useI18n();
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const tab = useRouterState({
    select: (s) => (s.location.search as { tab?: string } | undefined)?.tab,
  });
  const found = locate(path, tab);
  // Keep the icon rail visible. Flyout opens only when a department is selected.
  const [dept, setDept] = useState<string | null>(null);
  const [flyoutOpen, setFlyoutOpen] = useState(false);
  const desktopNavRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!flyoutOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !desktopNavRef.current?.contains(event.target)) {
        setFlyoutOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFlyoutOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [flyoutOpen]);
  // phones: the department whose pages slide up from the bottom bar
  const [sheet, setSheet] = useState<string | null>(null);
  useEffect(() => {
    setDept(null);
    setSheet(null);
    setFlyoutOpen(false);
  }, [path]);
  const popSide = lang === "ar" ? "left" : "right";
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
  // Two layers: a fixed icon rail and an on-demand content-sized flyout.
  // Departments with one visible page continue to navigate directly.
  const shownKey =
    visibleGroups.find((g) => g.key === dept)?.key ??
    found?.group.key ??
    visibleGroups[0]?.key ??
    "home";
  const shown = visibleGroups.find((g) => g.key === shownKey);
  const pick = (g: (typeof visibleGroups)[number], onPhone = false) => {
    const only = g.items.length === 1 ? g.items[0] : undefined;
    if (only) {
      setDept(null);
      setFlyoutOpen(false);
      setSheet(null);
      void navigate({ to: only.to });
      return;
    }
    if (onPhone) {
      setSheet(g.key);
      return;
    }
    if (flyoutOpen && g.key === shownKey) {
      setFlyoutOpen(false);
      return;
    }
    setDept(g.key);
    setFlyoutOpen(true);
  };
  const groupActive = (g: NavGroup) => g.items.some((x) => matches(x, path, tab));
  const gmCount = inboxCount(gmInbox.data);
  const railButton = (g: (typeof visibleGroups)[number], onPhone = false) => {
    const active = groupActive(g);
    const chosen = !onPhone && flyoutOpen && g.key === shownKey;
    return (
      <button
        key={g.key}
        type="button"
        onClick={() => pick(g, onPhone)}
        aria-label={t(g.label)}
        aria-current={active ? "page" : undefined}
        aria-expanded={g.items.length > 1 ? (onPhone ? sheet === g.key : chosen) : undefined}
        className={`group/rail flex shrink-0 flex-col items-center gap-1 rounded-2xl px-1 py-1 transition-colors ${onPhone ? "w-[4.1rem]" : "w-full"} ${chosen ? "bg-foreground/[0.06]" : "hover:bg-foreground/[0.04]"}`}
      >
        <span
          className={`relative grid size-9 place-items-center rounded-xl transition-colors ${active ? g.tone[1] : g.tone[0]}`}
        >
          <g.icon className="size-[1.1rem]" />
          {g.key === "gm" && gmCount > 0 && (
            <span
              className="absolute -end-1.5 -top-1.5 min-w-[1.1rem] rounded-full bg-bad px-1 text-center text-[0.65rem] font-semibold leading-[1.1rem] text-white tabular-nums"
              aria-label={`${gmCount} ${t("مستني موافقتك")}`}
            >
              {gmCount > 99 ? "99+" : gmCount}
            </span>
          )}
        </span>
        <span
          className={`line-clamp-2 max-w-full text-center text-[0.68rem] leading-tight ${active || chosen ? "font-semibold text-foreground" : "text-muted-foreground group-hover/rail:text-foreground"}`}
        >
          {t(g.short)}
        </span>
      </button>
    );
  };
  const account = <AccountMenu roleNames={roleNames} onLogout={logout} side={popSide} />;
  const rail = (
    <div className="flex h-full w-[5.25rem] shrink-0 flex-col items-center gap-2 py-3">
      <Link to="/workspace" aria-label={t("الرئيسية")} className="mb-1">
        <CompanyBrand compact />
      </Link>
      {allows("hotel_bookings.manage") && (
        <Link
          to="/new-booking"
          title={t("حجز جديد")}
          aria-label={t("حجز جديد")}
          className="grid size-10 place-items-center rounded-full bg-gradient-to-l from-[oklch(0.85_0.12_78)] to-[oklch(0.74_0.14_62)] text-[oklch(0.25_0.05_60)] shadow-[0_8px_24px_-10px_oklch(0.75_0.14_70)] transition-transform hover:-translate-y-px"
        >
          <Plus className="size-5" />
        </Link>
      )}
      <div className="my-0.5 w-8 border-t" />
      <nav
        aria-label={t("أقسام الشركة")}
        className="vx-scroll flex w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1.5"
      >
        {visibleGroups.map((g) => railButton(g))}
      </nav>
      {account}
    </div>
  );
  const panel = shown && flyoutOpen && (
    <div
      id="vx-desktop-navigation-flyout"
      className="vx-glass absolute start-full top-3 z-50 ms-2 flex w-[17.5rem] max-w-[calc(100vw-7rem)] flex-col overflow-hidden rounded-2xl border border-border/80 shadow-2xl"
      aria-label={t(shown.label)}
    >
      <div className="flex shrink-0 items-center gap-2.5 border-b border-border/60 px-3 py-3">
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${shown.tone[0]}`}>
          <shown.icon className="size-4" />
        </span>
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-bold leading-tight">
          {t(shown.label)}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 text-muted-foreground"
          aria-label={t("إغلاق القائمة")}
          title={t("إغلاق القائمة")}
          onClick={() => setFlyoutOpen(false)}
        >
          <PanelLeftClose className="size-4 rtl:-scale-x-100" />
        </Button>
      </div>
      <nav
        aria-label={t(shown.label)}
        className="vx-scroll max-h-[calc(100vh-7rem)] min-h-0 space-y-0.5 overflow-y-auto px-2.5 py-2.5"
      >
        {shown.items.map((x) => (
          <SectionedLink key={x.to + x.label} item={x}>
            <NavLink
              item={x}
              path={path}
              onNavigate={() => {
                setFlyoutOpen(false);
                setDept(null);
              }}
            />
          </SectionedLink>
        ))}
      </nav>
    </div>
  );
  const sheetGroup = visibleGroups.find((g) => g.key === sheet);
  const crumb = "size-4 shrink-0 ltr:rotate-180";
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[6rem_minmax(0,1fr)]">
      <aside ref={desktopNavRef} className="sticky top-0 z-40 hidden h-screen py-3 ps-3 lg:block print:hidden">
        <div className="vx-glass flex h-full overflow-hidden rounded-[1.6rem] shadow-[var(--shadow)]">
          {rail}
        </div>
        {panel}
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 print:hidden flex min-h-16 flex-wrap items-center gap-3 bg-background/55 px-4 py-2.5 backdrop-blur-xl lg:px-6">
          <span className="lg:hidden">
            <CompanyBrand compact />
          </span>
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
            {path !== "/workspace" && found && found.group.key !== "home" && (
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
            <NavSearch groups={visibleGroups} extra={[]} />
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
            <CrmReminder />
            <ThemeSwitch />
            <LangSwitch />
            <span className="lg:hidden">
              <AccountMenu roleNames={roleNames} onLogout={logout} side="bottom" />
            </span>
          </div>
        </header>
        <main className="mx-auto max-w-[1440px] px-4 pb-28 pt-6 lg:px-6 lg:pb-6">
          {logoutError && (
            <p role="alert" className="mb-4 text-bad">
              {logoutError}
            </p>
          )}
          {children}
        </main>
      </div>
      {/* phones and tablets: the departments as a bar at the bottom, pages slide up */}
      <nav
        aria-label={t("أقسام الشركة")}
        className="vx-glass vx-scroll fixed inset-x-0 bottom-0 z-40 flex gap-0.5 overflow-x-auto border-t px-2 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] lg:hidden print:hidden"
      >
        {visibleGroups.map((g) => railButton(g, true))}
      </nav>
      <Sheet open={Boolean(sheetGroup)} onOpenChange={(o) => !o && setSheet(null)}>
        <SheetContent side="bottom" className="max-h-[78vh] overflow-y-auto rounded-t-3xl p-0">
          {sheetGroup && (
            <>
              <div className="flex items-center gap-2.5 pb-2 pl-5 pr-14 pt-5">
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-lg ${sheetGroup.tone[0]}`}
                >
                  <sheetGroup.icon className="size-4" />
                </span>
                <SheetTitle className="font-display text-lg">{t(sheetGroup.label)}</SheetTitle>
              </div>
              <div className="space-y-0.5 px-3 pb-6">
                {sheetGroup.items.map((x) => (
                  <SectionedLink key={x.to + x.label} item={x}>
                    <NavLink item={x} path={path} onNavigate={() => setSheet(null)} />
                  </SectionedLink>
                ))}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** The person: photo (change / remove), name, roles, «مؤشراتي» and sign-out
 *  (bottom of the rail; top bar on phones). */
function AccountMenu({
  roleNames,
  onLogout,
  side,
}: {
  roleNames: string;
  onLogout: () => void;
  side: "left" | "right" | "bottom";
}) {
  const { profile, refresh } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const done = async (msg: string) => {
    await refresh();
    void qc.invalidateQueries({ queryKey: kpiKeys.all });
    toast.success(msg);
  };
  const upload = useMutation({
    mutationFn: (file: File) => uploadAvatar(profile?.id ?? "", file, true),
    onSuccess: () => done(t("الصورة اتغيرت")),
    onError: (e) => toast.error(e instanceof Error ? e.message : t("تعذر رفع الصورة")),
  });
  const remove = useMutation({
    mutationFn: () => removeAvatar(profile?.id ?? "", true),
    onSuccess: () => done(t("الصورة اتشالت")),
    onError: (e) => toast.error(e instanceof Error ? e.message : t("تعذر شيل الصورة")),
  });
  if (!profile) return null;
  const busy = upload.isPending || remove.isPending;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={t("حسابي")}
        title={profile.full_name}
        className="rounded-full ring-offset-2 ring-offset-background transition hover:ring-2 hover:ring-primary/40"
      >
        <PersonAvatar name={profile.full_name} path={profile.avatar_path} size={38} />
      </PopoverTrigger>
      <PopoverContent side={side} align="end" sideOffset={10} className="w-72 p-2">
        <div className="flex flex-col items-center gap-2 px-2 pb-3 pt-3 text-center">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            aria-label={t("غيّر صورتي")}
            className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <PersonAvatar
              name={profile.full_name}
              path={profile.avatar_path}
              size={84}
              className={busy ? "opacity-60" : ""}
            />
            <span className="absolute -bottom-0.5 -end-0.5 grid size-8 place-items-center rounded-full border-2 border-popover bg-primary text-primary-foreground shadow transition-transform group-hover:scale-105">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
            </span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={AVATAR_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) upload.mutate(f);
            }}
          />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{profile.full_name}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {profile.job_title ? t(profile.job_title) : roleNames}
            </span>
          </span>
          <span className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <Camera className="size-3.5" />
              {profile.avatar_path ? t("غيّر صورتي") : t("حط صورتك")}
            </Button>
            {profile.avatar_path && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                className="text-muted-foreground"
                onClick={() => remove.mutate()}
              >
                <Trash2 className="size-3.5" />
                {t("شيلها")}
              </Button>
            )}
          </span>
        </div>
        <div className="space-y-0.5 border-t pt-2">
          <Link
            to="/kpis"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-muted"
          >
            <Gauge className="size-4 text-primary" />
            {t("مؤشراتي")}
          </Link>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <LogOut className="size-4 rtl:rotate-180" />
            {t("تسجيل الخروج")}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** «حجز» must find «الحجوزات»: letters are folded (أ/ا، ة/ه، ي/ى) and a word of 3+ letters also matches when its
 *  letters appear in order at the start of a screen word (the Arabic plural inserts letters inside the root). */
export function searchScreens(
  items: NavItem[],
  q: string,
  label: (l: string) => string,
): NavItem[] {
  const words = fold(q).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const strip = (w: string) => (w.length > 3 && w.startsWith("ال") ? w.slice(2) : w);
  const inOrder = (needle: string, w: string) => {
    if (needle[0] !== w[0]) return false;
    let i = 0;
    for (const c of w) if (c === needle[i]) i += 1;
    return i === needle.length;
  };
  const scored: { x: NavItem; score: number }[] = [];
  for (const x of items) {
    const text = fold(`${x.label} ${label(x.label)}`);
    const parts = text.split(" ").map(strip);
    let score = 0;
    let ok = true;
    for (const w of words) {
      if (text.includes(w)) score += 2;
      else if (w.length >= 3 && parts.some((p) => inOrder(w, p))) score += 1;
      else {
        ok = false;
        break;
      }
    }
    if (ok) scored.push({ x, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .map((r) => r.x)
    .slice(0, 8);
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
  const hits = searchScreens(all, q, (l) => t(l));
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
  const stageCount = useStageCount(item.stage);
  const gmCount = useGmCount(item.gmTab);
  const crmCount = useCrmDue(item.crmDue);
  const repliesCount = useRepliesUnseen(item.replies);
  const count =
    item.gmTab !== undefined
      ? gmCount
      : item.crmDue
        ? crmCount
        : item.replies
          ? repliesCount
          : stageCount;
  const active = matches(item, path, tab);
  return (
    <Link
      to={item.to}
      {...(item.stage ? { search: { tab: item.stage } } : {})}
      {...(item.offers ? { search: { offers: "1" as const } } : {})}
      {...(item.gmTab !== undefined ? { search: item.gmTab ? { tab: item.gmTab } : {} } : {})}
      {...(item.webTab !== undefined ? { search: { tab: item.webTab } } : {})}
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
            item.stage === "checkin" ||
            item.stage === "refund" ||
            item.stage === "price" ||
            item.gmTab !== undefined ||
            item.replies ||
            item.crmDue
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

/** Answers to my requests I did not open yet (shared, cached). */
function useRepliesUnseen(on: boolean | undefined): number {
  const { allows } = useAuth();
  const q = useQuery({
    ...myRepliesQuery(),
    enabled: Boolean(on) && allows("hotel_bookings.manage"),
  });
  return on ? unseenReplies(q.data) : 0;
}

/** CRM follow-ups due today for the signed-in employee (shared, cached). */
function useCrmDue(on: boolean | undefined): number {
  const { allows } = useAuth();
  const ok = Boolean(on) && (allows("crm.use") || allows("crm.manage"));
  const q = useQuery({ ...crmDueQuery, enabled: ok });
  return ok ? (q.data?.count ?? 0) : 0;
}

/** How many things wait in a department of the GM's desk (shared, cached inbox query). */
function useGmCount(tab: DeskTab | undefined): number {
  const { allows } = useAuth();
  const on = tab !== undefined && GM_DESK_PERMISSIONS.some((p) => allows(p));
  const q = useQuery({ ...gmInboxQuery, enabled: on });
  return on ? tabCount(q.data, tab) : 0;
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
