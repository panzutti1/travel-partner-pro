import { chequesGmQuery } from "@/features/cheques/api";
import { supplierChequesGmQuery } from "@/features/cheques/supplier-api";
import { overpaidQuery } from "@/features/cancellations/api";
import { fold } from "@/features/new-booking/hotel-search";
import { looksLikeRef, useGlobalSearch } from "@/features/search/global-search";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { myAccountsQuery } from "@/features/my-cash/api";
import { myCustodiesQuery } from "@/features/custody/api";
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
  Mail,
  Users,
  Activity,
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
  SearchCheck,
  BadgePercent,
  BedDouble,
  CheckCircle2,
  BadgeCheck,
  Ban,
  TableProperties,
  Briefcase,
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
  FileText,
  ClipboardList,
  UserX,
  NotebookPen,
  BookOpenText,
  ListTree,
  TrendingUp,
  Scale,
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
  UsersRound,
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
  ScrollText,
  KeyRound,
  Vault,
} from "lucide-react";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { useAuth } from "@/lib/auth";
import { LangSwitch, useI18n } from "@/lib/i18n";
import { ThemeSwitch } from "@/lib/theme";
import { PunchBar } from "@/features/hr/PunchButton";
import { NotificationBell } from "@/features/chat/NotificationBell";
import { ChatBadge } from "@/features/chat/ChatBadge";
import { ACCESS_ROLES } from "@/features/access/model";
import { pageBlocked, pageKey, pageVisible } from "@/features/access/pages";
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
  /** where it sits in the side menu: opened every day, every few days, rarely, or pinned at the bottom */
  tier: "daily" | "regular" | "rare" | "bottom";
  items: readonly NavItem[];
};

const home: NavItem = {
  to: "/workspace",
  label: "الرئيسية",
  icon: LayoutDashboard,
  permissions: ["workspace.view"],
};
// every department and every employee: the general manager only (owner 2026-11-30: «هو ما يشوفش شغل موظفين تانيين،
// هو بس وشغله بس») — an employee's own performance is his «الرئيسية».
const kpis: NavItem = {
  to: "/kpis",
  label: "مؤشرات الأداء",
  icon: Gauge,
  permissions: ["kpis.view_all"],
};

const WEB_ICON: Record<WebSection, LucideIcon> = {
  hotels: Hotel,
  pilgrimage: Landmark,
  daytrip: Sun,
  transport: Bus,
  other: Plane,
};

// Ordered by how often they are opened (owner 2026-11-23): daily groups first, then the ones opened every few days,
// the books and reports, and the settings at the bottom. «مكتب المدير العام» right under الرئيسية (owner 2026-11-30).
const groups: readonly NavGroup[] = [
  {
    key: "home",
    label: "الرئيسية",
    short: "الرئيسية",
    icon: LayoutDashboard,
    tone: ["bg-primary/12 text-primary", "bg-primary-solid text-primary-foreground"],
    tier: "daily",
    items: [home, kpis],
  },
  {
    key: "gm",
    label: "مكتب المدير العام",
    short: "المدير",
    icon: Crown,
    tone: ["bg-gold/15 text-gold", "bg-gold text-[oklch(0.25_0.05_60)]"],
    tier: "daily",
    items: [
      {
        to: "/gm-desk",
        label: "كل اللي مستنيك",
        icon: Crown,
        permissions: GM_DESK_PERMISSIONS,
        gmTab: "",
        section: "مستني قرارك",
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
        to: "/executive",
        label: "القيادة التنفيذية",
        icon: Gauge,
        permissions: ["strategy.view"],
        section: "مركز القيادة الاستراتيجية",
      },
      {
        to: "/company-position",
        label: "المركز المالي",
        icon: Scale,
        permissions: ["company_position.view"],
      },
      {
        to: "/strategy-plan",
        label: "الأهداف والتوزيع",
        icon: Target,
        permissions: ["strategy.view"],
      },
      {
        to: "/customers-analysis",
        label: "تحليل العملاء",
        icon: UsersRound,
        permissions: ["strategy.customers"],
      },
      {
        to: "/staff-performance",
        label: "أداء الموظفين",
        icon: BadgeCheck,
        permissions: ["strategy.staff"],
        also: ["/staff-report"],
      },
      {
        to: "/booking-completion",
        label: "كشف الحجوزات",
        icon: ListChecks,
        permissions: ["strategy.completion"],
      },
      {
        to: "/alerts-decisions",
        label: "التنبيهات والقرارات",
        icon: BellRing,
        permissions: ["strategy.alerts"],
      },
      {
        to: "/sell-pricing",
        label: "تسعير البيع",
        icon: BadgePercent,
        permissions: GM_DESK_PERMISSIONS,
        section: "التسعير والسياسات",
      },
      {
        to: "/margins",
        label: "الحد الأدنى للمكسب",
        icon: HandCoins,
        permissions: GM_DESK_PERMISSIONS,
      },
    ],
  },
  {
    key: "sales",
    label: "المبيعات",
    short: "المبيعات",
    icon: Handshake,
    tone: ["bg-emerald-500/12 text-emerald-700 dark:text-emerald-300", "bg-emerald-600 text-white"],
    tier: "daily",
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
    tier: "daily",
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
        to: "/email-outbox",
        label: "سجل الإيميلات",
        icon: Mail,
        permissions: ["hotel_bookings.manage"],
      },
    ],
  },
  // «الوصول والإقامة» its own group under «الحجوزات» (owner 2026-11-25)
  {
    key: "arrivals",
    label: "الوصول والإقامة",
    short: "الوصول",
    icon: ClipboardList,
    tone: ["bg-sky-500/12 text-sky-700 dark:text-sky-300", "bg-sky-600 text-white"],
    tier: "daily",
    items: [
      {
        to: "/manifest",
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
    key: "finance",
    label: "الحسابات",
    short: "الحسابات",
    icon: Landmark,
    tone: ["bg-violet-500/12 text-violet-700 dark:text-violet-300", "bg-violet-600 text-white"],
    tier: "daily",
    items: [
      {
        to: "/finance-desk",
        label: "لوحة الحسابات",
        icon: PanelsTopLeft,
        permissions: ["finance.view"],
      },
      {
        to: "/email-outbox",
        label: "سجل الإيميلات",
        icon: Mail,
        permissions: ["finance.view", "receipts.create"],
      },
      {
        section: "فلوس داخلة",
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
        to: "/cheques",
        label: "الشيكات",
        icon: ScrollText,
        permissions: [
          "transfers.verify",
          "receipts.create",
          "finance.view",
          "hotel_bookings.manage",
        ],
      },
      {
        to: "/receivables",
        label: "متابعة التحصيل",
        icon: BellRing,
        permissions: ["receipts.create", "finance.view"],
      },
      // «أرصدة العملاء والائتمان» left the menu (owner 2026-12-03: «مالهاش لازمة»): deposits, cash / credit and netting
      // are on the customer page, the totals on «كل العملاء والموردين»; the address stays for the over-limit links.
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
        section: "فلوس خارجة",
        to: "/payables",
        label: "مستحقات الدفع",
        icon: CalendarClock,
        permissions: ["finance.view", "transfer_requests.execute", "transfer_requests.approve"],
      },
      {
        to: "/cash-payments",
        label: "إيصالات صرف نقدية",
        icon: Banknote,
        permissions: ["receipts.create", "finance.view"],
      },
      {
        to: "/wht-form41",
        label: "نموذج 41 — الخصم 3%",
        icon: Landmark,
        permissions: ["supplier_payments.create"],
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
        // owner 2026-12-02: money given to employees, settled with what they spent
        to: "/custodies",
        label: "العهد",
        icon: Wallet,
        permissions: ["transfer_requests.execute", "transfer_requests.approve", "finance.view"],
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
        section: "الأسعار",
        to: "/sell-pricing",
        label: "تسعير البيع",
        icon: BadgePercent,
        permissions: ["sell_prices.manage"],
      },
      {
        to: "/margins",
        label: "الحد الأدنى للمكسب",
        icon: HandCoins,
        permissions: ["sell_prices.manage"],
      },
    ],
  },
  {
    key: "partners",
    label: "موردين وعملاء",
    short: "موردين وعملاء",
    icon: Contact,
    tone: ["bg-indigo-500/12 text-indigo-700 dark:text-indigo-300", "bg-indigo-600 text-white"],
    tier: "regular",
    items: [
      {
        // owner 2026-12-02: one sheet for both, cards on top
        to: "/partners",
        label: "كل العملاء والموردين",
        icon: Contact,
        permissions: [
          "customers.view",
          "suppliers.view",
          "hotel_bookings.manage",
          "receipts.create",
          "finance.view",
          "hotels.manage",
        ],
      },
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
        // owner 2026-11-24: the register, balances / credit and statements are inside each
        // customer's page; the registry page still opens from a supplier's «تعديل» link
        also: ["/customer", "/parties"],
      },
      {
        // owner 2026-12-01: «تحت كل العملاء نضيف إضافة عميل بردو زي إضافة مورد»
        to: "/add-customer",
        label: "إضافة عميل",
        icon: UserPlus,
        permissions: ["customers.create", "hotel_bookings.manage"],
      },
    ],
  },
  {
    key: "contracting",
    label: "التعاقدات",
    short: "التعاقدات",
    icon: Hotel,
    tone: ["bg-sky-500/12 text-sky-700 dark:text-sky-300", "bg-sky-600 text-white"],
    tier: "regular",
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
    key: "treasury",
    label: "الخزن والبنوك",
    short: "الخزن",
    icon: Wallet,
    tone: ["bg-cyan-500/12 text-cyan-700 dark:text-cyan-300", "bg-cyan-600 text-white"],
    tier: "regular",
    items: [
      {
        to: "/cash-balances",
        label: "أرصدة الخزائن",
        icon: Wallet,
        permissions: ["finance.view"],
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
    ],
  },
  {
    key: "requests",
    label: "طلبات التحويل",
    short: "التحويلات",
    icon: ArrowLeftRight,
    tone: ["bg-amber-500/14 text-amber-700 dark:text-amber-300", "bg-amber-500 text-white"],
    tier: "regular",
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
    tier: "regular",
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
    tier: "regular",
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
      {
        to: "/web-listings",
        label: "طلبات النشر",
        icon: Inbox,
        permissions: ["website.manage", "sell_prices.manage"],
      },
    ],
  },
  // «Corporate (B2B)» (owner 2026-12-20): contract rate sheets for travel companies → the public site /corporate.
  {
    key: "corp",
    label: "Corporate (B2B)",
    short: "Corporate",
    icon: Handshake,
    tone: ["bg-teal-500/12 text-teal-700 dark:text-teal-300", "bg-teal-700 text-white"],
    tier: "regular",
    items: [
      {
        to: "/corporate-b2b",
        label: "أسعار الشركات",
        icon: Building2,
        permissions: ["corporate.manage"],
      },
      {
        to: "/corporate-b2b-add",
        label: "إضافة فندق",
        icon: Hotel,
        permissions: ["corporate.manage"],
      },
      {
        to: "/corporate-b2b-settings",
        label: "إعدادات العرض",
        icon: Globe,
        permissions: ["corporate.manage"],
      },
    ],
  },
  {
    key: "books",
    label: "المحاسبة والتقارير",
    short: "التقارير",
    icon: BookOpenText,
    tone: ["bg-slate-500/12 text-slate-700 dark:text-slate-300", "bg-slate-600 text-white"],
    tier: "rare",
    items: [
      {
        section: "الدفاتر",
        to: "/journal",
        label: "القيود اليومية",
        icon: NotebookPen,
        permissions: ["finance.view"],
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
        section: "التقارير",
        to: "/income-statement",
        label: "قائمة الدخل",
        icon: TrendingUp,
        permissions: ["finance.view"],
      },
      { to: "/balance-sheet", label: "الميزانية", icon: Scale3d, permissions: ["finance.view"] },
      { to: "/trial-balance", label: "ميزان المراجعة", icon: Sigma, permissions: ["finance.view"] },
      {
        to: "/booking-profit",
        label: "ربحية الحجوزات",
        icon: ChartNoAxesColumn,
        permissions: ["finance.view"],
      },
      { to: "/budgets", label: "الموازنات", icon: Target, permissions: ["finance.view"] },
      {
        section: "آخر السنة",
        to: "/fixed-assets",
        label: "الأصول الثابتة",
        icon: Archive,
        permissions: ["finance.view"],
      },
      { to: "/year-close", label: "قفل السنة المالية", icon: Lock, permissions: ["finance.view"] },
    ],
  },
  {
    key: "admin",
    label: "الإعدادات والإدارة",
    short: "الإعدادات",
    icon: Settings,
    tone: ["bg-slate-500/12 text-slate-700 dark:text-slate-300", "bg-slate-600 text-white"],
    tier: "bottom",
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
      {
        to: "/audit",
        label: "مركز المتابعة والنشاط",
        icon: Activity,
        permissions: ["audit.view"],
      },
      // the general manager's own screen: never in public.access_pages, so nobody can be given it
      { to: "/permissions", label: "الصلاحيات", icon: KeyRound, permissions: ["access.manage"] },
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

/** The menu entries of an address: the offers studio and a booking stage count only for their own entry. */
function here(path: string, tab: string | undefined, offers: unknown) {
  const all = groups.flatMap((g) => g.items.map((x) => ({ g, x })));
  if (path === "/booking-stages" && (offers === "1" || offers === 1))
    return all
      .filter(({ x }) => x.to === path && x.offers)
      .map(({ g, x }) => ({ key: pageKey(g.key, x), perms: x.permissions }));
  const hit = all.filter(({ x }) => matches(x, path, tab));
  const staged = hit.filter(({ x }) => x.stage);
  return (staged.length ? staged : hit).map(({ g, x }) => ({
    key: pageKey(g.key, x),
    perms: x.permissions,
  }));
}

/** Every side-menu page with its key, for the general manager's «الصلاحيات» screen (its own page left out). */
export function menuPages() {
  return groups.map((g) => ({
    key: g.key,
    label: g.label,
    pages: g.items
      .filter((x) => x.to !== "/permissions")
      .map((x) => ({ key: pageKey(g.key, x), label: x.label })),
  }));
}

/** Page title for the breadcrumb: group › item (› detail). */
function locate(path: string, tab?: string) {
  for (const g of groups)
    for (const item of g.items) if (matches(item, path, tab)) return { group: g, item };
  return null;
}

export function FoundationShell({ children }: { children: ReactNode }) {
  const { ready, profile, accessRoles, allows, pages: myPages, error, reload, signOut } = useAuth();
  const gmInbox = useQuery({
    ...gmInboxQuery,
    enabled: ready && GM_DESK_PERMISSIONS.some((p) => allows(p)),
  });
  // «فلوس زيادة للعميل» is a category of «مركز الموافقات» too (owner 2026-11-30)
  const gmOverpaid = useQuery({
    ...overpaidQuery("pending"),
    enabled: ready && GM_DESK_PERMISSIONS.some((p) => allows(p)),
    retry: false,
  });
  // the GM's cheque decisions (early deposit, bounced) count on the desk too
  const gmCheques = useQuery({
    ...chequesGmQuery,
    enabled: ready && GM_DESK_PERMISSIONS.some((p) => allows(p)),
    retry: false,
  });
  const gmSupplierCheques = useQuery({
    ...supplierChequesGmQuery,
    enabled: ready && GM_DESK_PERMISSIONS.some((p) => allows(p)),
    retry: false,
  });
  const { t, tr, lang } = useI18n();
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const tab = useRouterState({
    select: (s) => (s.location.search as { tab?: string } | undefined)?.tab,
  });
  const offersOpen = useRouterState({
    select: (s) => (s.location.search as { offers?: unknown } | undefined)?.offers,
  });
  const found = locate(path, tab);
  // Only one desktop accordion group is expanded at a time; mobile retains the bottom Sheet.
  const [openGroup, setOpenGroup] = useState<string | null>(found?.group.key ?? "home");
  const [sheet, setSheet] = useState<string | null>(null);
  useEffect(() => {
    setOpenGroup(found?.group.key ?? null);
    setSheet(null);
  }, [path, tab]);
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
    .map((g) => ({
      ...g,
      items: g.items.filter((x) =>
        pageVisible(
          myPages ?? null,
          pageKey(g.key, x),
          x.permissions.some((p) => allows(p)),
        ),
      ),
    }))
    .filter((g) => g.items.length > 0);
  const groupActive = (g: NavGroup) => g.items.some((x) => matches(x, path, tab));
  // a page the general manager took away from this employee: blocked only when it was his by the old rule (or denied
  // to him) and no menu entry of this address is visible now — pages reached by a link keep their own check
  const blocked =
    Boolean(myPages) && !myPages!.all && pageBlocked(here(path, tab, offersOpen), myPages!, allows);
  const gmCount =
    inboxCount(gmInbox.data) +
    (gmOverpaid.data?.length ?? 0) +
    (gmCheques.data?.length ?? 0) +
    (gmSupplierCheques.data?.length ?? 0);
  // Mobile-only bottom nav retains the existing group actions, permissions and badges.
  const pickMobile = (g: (typeof visibleGroups)[number]) => {
    const only = g.items.length === 1 ? g.items[0] : undefined;
    if (only) {
      setSheet(null);
      void navigate({ to: only.to });
    } else {
      setSheet(g.key);
    }
  };
  const railButton = (g: (typeof visibleGroups)[number], onPhone = false) => {
    const active = groupActive(g);
    return (
      <button
        key={g.key}
        type="button"
        onClick={() => pickMobile(g)}
        aria-label={t(g.label)}
        aria-current={active ? "page" : undefined}
        aria-expanded={g.items.length > 1 ? sheet === g.key : undefined}
        className={`group/rail flex shrink-0 flex-col items-center gap-1 rounded-2xl px-1 py-1 transition-colors ${onPhone ? "w-[4.1rem]" : "w-full"} hover:bg-foreground/[0.04]`}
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
          className={`line-clamp-2 max-w-full text-center text-[0.68rem] leading-tight ${active ? "font-semibold text-foreground" : "text-muted-foreground group-hover/rail:text-foreground"}`}
        >
          {t(g.short)}
        </span>
      </button>
    );
  };
  // Side menu (owner 2026-11-23, after Shopify's admin): a light column under the dark top bar, every group a row
  // with its icon; the group of the current page opens under it. Daily groups first, then «المتابعة والإعداد»,
  // «الدفاتر والتقارير», and the settings pinned at the bottom.
  const sideGroup = (g: (typeof visibleGroups)[number]) => {
    const active = groupActive(g);
    const only = g.items.length === 1 ? g.items[0] : undefined;
    const row = cn(
      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-[0.9rem] font-semibold transition-colors",
      active
        ? "bg-[var(--nav-active)] text-foreground shadow-sm"
        : "text-foreground/80 hover:bg-[var(--nav-hover)] hover:text-foreground",
    );
    const badge = g.key === "gm" && gmCount > 0 && (
      <span className="rounded-full bg-bad px-1.5 text-[0.7rem] font-semibold leading-5 text-white tabular-nums">
        {gmCount > 99 ? "99+" : gmCount}
      </span>
    );
    if (only)
      return (
        <Link key={g.key} to={only.to} aria-current={active ? "page" : undefined} className={row}>
          <g.icon
            className={cn("size-[1.1rem] shrink-0", active ? "text-primary" : "opacity-80")}
          />
          <span className="min-w-0 flex-1 truncate">{t(g.label)}</span>
          {badge}
        </Link>
      );
    const expanded = openGroup === g.key;
    return (
      <div key={g.key} className="min-w-0">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={`vx-nav-group-${g.key}`}
          onClick={() => setOpenGroup((prev) => (prev === g.key ? null : g.key))}
          className={row}
        >
          <g.icon
            className={cn("size-[1.1rem] shrink-0", active ? "text-primary" : "opacity-80")}
          />
          <span className="min-w-0 flex-1 truncate">{t(g.label)}</span>
          {badge}
          <ChevronLeft
            aria-hidden="true"
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform ltr:rotate-180",
              expanded && "-rotate-90 ltr:rotate-90",
            )}
          />
        </button>
        {expanded && (
          <div id={`vx-nav-group-${g.key}`} className="mb-1 mt-0.5 space-y-px">
            {g.items.map((item) => (
              <SectionedLink key={item.to + item.label} item={item} side>
                <NavLink item={item} path={path} onNavigate={() => {}} side />
              </SectionedLink>
            ))}
          </div>
        )}
      </div>
    );
  };
  const tierHead = (label: string) => (
    <p className="vx-side-tier px-2.5 pb-1 pt-4 text-[0.75rem] font-semibold text-muted-foreground">
      {t(label)}
    </p>
  );
  const ofTier = (tier: NavGroup["tier"]) => visibleGroups.filter((g) => g.tier === tier);
  const sidebar = (
    <nav
      aria-label={t("أقسام الشركة")}
      className="vx-side vx-scroll flex h-full min-h-0 flex-col overflow-y-auto px-2.5 pb-3 pt-3"
    >
      <div className="space-y-px">{ofTier("daily").map(sideGroup)}</div>
      {ofTier("regular").length > 0 && (
        <>
          {tierHead("المتابعة والإعداد")}
          <div className="space-y-px">{ofTier("regular").map(sideGroup)}</div>
        </>
      )}
      {ofTier("rare").length > 0 && (
        <>
          {tierHead("الدفاتر والتقارير")}
          <div className="space-y-px">{ofTier("rare").map(sideGroup)}</div>
        </>
      )}
      {ofTier("bottom").length > 0 && (
        <div className="mt-auto space-y-px pt-4">{ofTier("bottom").map(sideGroup)}</div>
      )}
    </nav>
  );
  const sheetGroup = visibleGroups.find((g) => g.key === sheet);
  const crumb = "size-4 shrink-0 ltr:rotate-180";
  const breadcrumb = path !== "/workspace" &&
    (path === "/kpis" || (found && found.group.key !== "home")) && (
      <nav
        aria-label={t("مسار الصفحة")}
        className="mb-4 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground print:hidden"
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
        {found && found.group.key !== "home" && (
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
    );
  return (
    <div className="min-h-screen overflow-x-clip bg-muted">
      {/* the dark top bar: brand, one big search in the middle, the employee's tools and account at the end */}
      <header className="dark vx-topbar sticky top-0 z-40 flex h-14 items-center gap-3 bg-[var(--topbar)] px-3 text-foreground print:hidden lg:px-4">
        <Link
          to="/workspace"
          aria-label={t("الرئيسية")}
          className="flex shrink-0 items-center gap-2.5 lg:w-[14.5rem]"
        >
          <CompanyBrand compact />
          <span className="hidden min-w-0 leading-tight sm:block">
            <span className="block truncate text-[0.95rem] font-bold text-white">Valley X</span>
            <span className="block truncate text-[10px] text-white/55">
              Travel Management System
            </span>
          </span>
        </Link>
        <div className="flex min-w-0 flex-1 justify-center">
          <NavSearch groups={visibleGroups} extra={[]} />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {allows("hotel_bookings.manage") && path !== "/new-booking" && (
            <Link
              to="/new-booking"
              className="vx-new-booking hidden h-9 items-center gap-1.5 rounded-full bg-gradient-to-l from-[oklch(0.85_0.12_78)] to-[oklch(0.74_0.14_62)] px-4 text-sm font-semibold text-[oklch(0.25_0.05_60)] transition-transform hover:-translate-y-px sm:inline-flex"
            >
              <Plus className="size-4" />
              {t("حجز جديد")}
            </Link>
          )}
          <PunchBar />
          <MyCashChip />
          <MyCustodyChip />
          <ChatBadge />
          <NotificationBell />
          {/* phones: the bar is too narrow for everything (owner's screenshots 2026-11-28 — the page slid
              sideways); the reminder, theme and language move into the account menu there */}
          <span className="hidden sm:contents">
            <CrmReminder />
            <ThemeSwitch />
            <LangSwitch />
          </span>
          <AccountMenu roleNames={roleNames} onLogout={logout} side="bottom" showName />
        </div>
      </header>
      <div className="lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] lg:block print:hidden">
          {sidebar}
        </aside>
        <main className="min-h-[calc(100dvh-3.5rem)] min-w-0 overflow-x-clip bg-background lg:rounded-ss-2xl">
          <div className="mx-auto max-w-[1440px] px-4 pb-28 pt-5 lg:px-6 lg:pb-6">
            {logoutError && (
              <p role="alert" className="mb-4 text-bad">
                {logoutError}
              </p>
            )}
            {breadcrumb}
            {blocked ? (
              <div
                role="alert"
                className="mx-auto mt-10 max-w-md rounded-xl border bg-card p-6 text-center"
              >
                <p className="font-semibold">{t("الصفحة دي مش ضمن صلاحياتك")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("لو محتاجها كلّم المدير العام يفتحهالك.")}
                </p>
              </div>
            ) : (
              children
            )}
          </div>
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
  showName,
}: {
  roleNames: string;
  onLogout: () => void;
  side: "left" | "right" | "bottom";
  /** the name beside the photo (top bar on wide screens) */
  showName?: boolean;
}) {
  const { profile, refresh, allows } = useAuth();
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
        className="flex items-center gap-2 rounded-full ring-offset-2 ring-offset-background transition hover:ring-2 hover:ring-primary/40"
      >
        <PersonAvatar
          name={profile.full_name}
          path={profile.avatar_path}
          size={showName ? 32 : 38}
        />
        {showName && (
          <span className="hidden max-w-36 truncate pe-2 text-sm font-medium text-white xl:block">
            {profile.full_name}
          </span>
        )}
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
            <span className="absolute -bottom-0.5 -end-0.5 grid size-8 place-items-center rounded-full border-2 border-popover bg-primary-solid text-primary-foreground shadow transition-transform group-hover:scale-105">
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
        <div className="flex items-center justify-center gap-2 border-t py-2 sm:hidden">
          <ThemeSwitch />
          <LangSwitch />
        </div>
        <div className="space-y-0.5 border-t pt-2">
          <Link
            to={allows("kpis.view_all") ? "/kpis" : "/workspace"}
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-muted"
          >
            <Gauge className="size-4 text-primary" />
            {t("مؤشراتي")}
          </Link>
          <Link
            to="/my-custody"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-muted"
          >
            <HandCoins className="size-4 text-primary" />
            {t("عهدتي")}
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

/** The search params a nav item opens with (stage, offers, GM desk tab, website tab). */
function itemSearch(item: NavItem): Record<string, string> | undefined {
  if (item.stage) return { tab: item.stage };
  if (item.offers) return { offers: "1" };
  if (item.gmTab !== undefined) return item.gmTab ? { tab: item.gmTab } : {};
  if (item.webTab !== undefined) return { tab: item.webTab };
  return undefined;
}

/** Same screen = same page AND same tab: «كل الحجوزات» and «إنشاء عروض» share /booking-stages. */
const screenKey = (x: NavItem) =>
  [x.to, x.label, x.stage ?? "", x.offers ? "o" : "", x.gmTab ?? "", x.webTab ?? ""].join("|");

/** Quick jump to any screen the user can open (the big search of the top bar). */
function NavSearch({ groups: gs, extra }: { groups: readonly NavGroup[]; extra: NavItem[] }) {
  const { t, tr } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const [at, setAt] = useState(0);
  // every screen once (owner 2026-11-23: «كل الحجوزات» didn't show — the old list kept one item per page path),
  // with the group it lives in so «الإلغاء» of the GM desk and of the accounts can be told apart
  const where = new Map<string, string>();
  const all: NavItem[] = [];
  for (const [g, x] of [
    ...extra.map((x) => ["", x] as const),
    ...gs.flatMap((g) => g.items.map((x) => [g.label, x] as const)),
  ]) {
    const k = screenKey(x);
    if (where.has(k)) continue;
    where.set(k, g);
    all.push(x);
  }
  const screens = searchScreens(all, q, (l) => t(l));
  // records too (owner 2026-11-25: «رقم حجز يفتح صفحة الحجز، اسم مورد أو عميل يفتح صفحته»)
  const found = useGlobalSearch(q);
  type Hit = {
    key: string;
    group: string;
    icon: NavItem["icon"];
    title: string;
    sub: string;
    open: () => void;
  };
  const bookingHits: Hit[] = found.bookings.map((b) => ({
    key: `b:${b.id}`,
    group: tr("الحجوزات", "Bookings"),
    icon: CalendarCheck,
    title: b.ref,
    sub: [b.customer, b.guest && b.guest !== b.customer ? b.guest : "", b.hotels, b.from ?? ""]
      .filter(Boolean)
      .join(" · "),
    open: () => void navigate({ to: "/booking-stages", search: { open: b.id } } as never),
  }));
  const partyHits: Hit[] = found.parties.map((p) => ({
    key: `p:${p.id}`,
    group: tr("العملاء والموردين", "Customers & suppliers"),
    icon: p.customer ? Users : Building2,
    title: p.name,
    sub: [
      p.customer && p.supplier
        ? tr("عميل ومورد", "Customer & supplier")
        : p.customer
          ? tr("عميل", "Customer")
          : tr("مورد", "Supplier"),
      p.code,
      p.phone,
    ]
      .filter(Boolean)
      .join(" · "),
    open: () =>
      void navigate(
        (p.customer
          ? { to: "/customer", search: { id: p.id } }
          : { to: "/suppliers", search: { id: p.id } }) as never,
      ),
  }));
  const screenHits: Hit[] = screens.map((x) => ({
    key: `s:${screenKey(x)}`,
    group: tr("الشاشات", "Screens"),
    icon: x.icon,
    title: t(x.label),
    sub: t(where.get(screenKey(x)) ?? ""),
    open: () => {
      const search = itemSearch(x);
      void navigate({ to: x.to, ...(search ? { search } : {}) } as never);
    },
  }));
  // a booking number puts bookings first; a word puts screens first
  const hits: Hit[] = looksLikeRef(q)
    ? [...bookingHits, ...partyHits, ...screenHits]
    : [...screenHits, ...partyHits, ...bookingHits];
  const box = useRef<HTMLInputElement>(null);
  // Ctrl / ⌘ + K jumps to the search from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        box.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => setAt(0), [q]);
  const go = (x: Hit) => {
    setQ("");
    box.current?.blur();
    x.open();
  };
  return (
    <div className="relative hidden w-full max-w-2xl md:block">
      {/* a flex row (no absolute positions), so the icon, the text and the shortcut never overlap in RTL */}
      <label className="flex h-10 w-full items-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-3 transition-colors hover:bg-white/[0.12] focus-within:border-white/35 focus-within:bg-white/[0.14]">
        <Search aria-hidden="true" className="size-4 shrink-0 text-white/60" />
        <input
          ref={box}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && hits.length) {
              e.preventDefault();
              setAt((i) => (i + 1) % hits.length);
            }
            if (e.key === "ArrowUp" && hits.length) {
              e.preventDefault();
              setAt((i) => (i - 1 + hits.length) % hits.length);
            }
            if (e.key === "Enter" && hits[at]) go(hits[at]);
            if (e.key === "Escape") {
              setQ("");
              box.current?.blur();
            }
          }}
          aria-label={tr("ابحث عن أي حاجة", "Search anything")}
          placeholder={tr(
            "ابحث: رقم حجز، عميل، مورد، تليفون، شاشة…",
            "Search: booking, customer, supplier, screen…",
          )}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/55"
        />
        <kbd
          aria-hidden="true"
          className="shrink-0 rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-sans text-[0.7rem] text-white/60"
        >
          <bdi>Ctrl K</bdi>
        </kbd>
      </label>
      {focus && q.trim() !== "" && (
        <ul className="absolute inset-x-0 top-12 z-50 max-h-[70vh] overflow-y-auto rounded-2xl border bg-popover p-1 text-popover-foreground shadow-2xl">
          {hits.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              {found.loading
                ? tr("بندوّر…", "Searching…")
                : tr("مفيش نتيجة — جرّب رقم الحجز أو اسم العميل أو التليفون", "Nothing found")}
            </li>
          )}
          {hits.map((x, i) => (
            <li key={x.key}>
              {(i === 0 || hits[i - 1]!.group !== x.group) && (
                <p className="px-3 pb-1 pt-2 text-[0.7rem] font-semibold text-muted-foreground">
                  {x.group}
                </p>
              )}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setAt(i)}
                onClick={() => go(x)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-start text-sm",
                  i === at ? "bg-muted" : "hover:bg-muted",
                )}
              >
                <x.icon className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">
                  <bdi className="font-medium">{x.title}</bdi>
                  {x.sub && <span className="ms-2 text-xs text-muted-foreground">{x.sub}</span>}
                </span>
              </button>
            </li>
          ))}
          {hits.length > 0 && found.loading && (
            <li className="px-3 py-1.5 text-xs text-muted-foreground">
              {tr("بندوّر في الحجوزات والعملاء…", "Searching records…")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** A nav item, with its section heading above it when it opens a section. */
function SectionedLink({
  item,
  children,
  side,
}: {
  item: NavItem;
  children: ReactNode;
  /** the desktop side menu: headings line up with the items' text */
  side?: boolean;
}) {
  const { t } = useI18n();
  if (!item.section) return <>{children}</>;
  return (
    <>
      <p
        className={cn(
          "pb-0.5 pt-2.5 text-[0.7rem] font-semibold text-muted-foreground/80",
          side ? "ps-[2.35rem] pe-2.5" : "px-2.5",
        )}
      >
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
  side,
}: {
  item: NavItem;
  path: string;
  onNavigate: () => void;
  /** the desktop side menu: text only, indented under its group's icon (Shopify's sub-items) */
  side?: boolean;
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
        side
          ? cn(
              "flex items-center gap-2 rounded-lg py-1 pe-2.5 text-[0.85rem] transition-colors",
              item.stage ? "ps-[3.1rem]" : "ps-[2.35rem]",
              active
                ? "bg-[color-mix(in_oklab,var(--nav-active)_80%,transparent)] font-semibold text-foreground"
                : "text-foreground/70 hover:bg-[color-mix(in_oklab,var(--nav-active)_50%,transparent)] hover:text-foreground",
            )
          : active
            ? "relative flex items-center gap-2.5 rounded-lg bg-primary/15 px-2.5 py-1.5 text-[0.86rem] font-semibold text-foreground before:absolute before:-start-[0.72rem] before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-primary before:shadow-[0_0_10px_var(--primary)]"
            : "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.86rem] text-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
      }
    >
      {!side && (
        <item.icon
          className={`${item.stage ? "ms-3 size-3.5" : "size-4"} shrink-0 ${active ? "text-primary" : "opacity-70"}`}
        />
      )}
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

/** «خزنتي» in the top bar — only for an employee the general manager made responsible for an account
 *  (owner 2026-12-02); the amber count = money waiting for his confirmation. */
function MyCashChip() {
  const { t } = useI18n();
  const q = useQuery({ ...myAccountsQuery, refetchInterval: 120_000 });
  const list = q.data ?? [];
  if (list.length === 0) return null;
  const waiting = list.reduce((n, a) => n + a.pending_count, 0);
  return (
    <Link
      to="/my-cash"
      aria-label={t("خزنتي")}
      className="relative inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-sm text-white/85 hover:bg-white/10 hover:text-white"
    >
      <Vault className="size-4" />
      <span className="hidden md:inline">{t("خزنتي")}</span>
      {waiting > 0 && (
        <span className="absolute -top-0.5 -end-0.5 min-w-4 rounded-full bg-amber-500 px-1 text-center text-[10px] font-bold leading-4 text-white">
          {waiting}
        </span>
      )}
    </Link>
  );
}

/** «عهدتي» in the top bar while the employee holds an open custody (owner 2026-12-02); red = one is past its date. */
function MyCustodyChip() {
  const { t } = useI18n();
  const q = useQuery({ ...myCustodiesQuery, refetchInterval: 300_000 });
  const open = (q.data ?? []).filter((c) => c.status === "open");
  if (open.length === 0) return null;
  const late = open.some((c) => c.overdue);
  return (
    <Link
      to="/my-custody"
      aria-label={t("عهدتي")}
      className="relative inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-sm text-white/85 hover:bg-white/10 hover:text-white"
    >
      <HandCoins className="size-4" />
      <span className="hidden md:inline">{t("عهدتي")}</span>
      <span
        className={cn(
          "absolute -top-0.5 -end-0.5 min-w-4 rounded-full px-1 text-center text-[10px] font-bold leading-4 text-white",
          late ? "bg-red-600" : "bg-amber-500",
        )}
      >
        {open.length}
      </span>
    </Link>
  );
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
  const over = useQuery({ ...overpaidQuery("pending"), enabled: on && tab === "", retry: false });
  return on ? tabCount(q.data, tab) + (tab === "" ? (over.data?.length ?? 0) : 0) : 0;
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
