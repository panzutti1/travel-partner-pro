import { useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  Bell,
  BedDouble,
  Building2,
  ClipboardList,
  FileSpreadsheet,
  Hotel,
  Landmark,
  LayoutDashboard,
  LogOut,
  BookOpenCheck,
  ChartColumn,
  Menu,
  MessageSquareQuote,
  ReceiptText,
  Settings,
  Tags,
  Users,
  UserCog,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth, TEAM, ROLE_LABELS, type Role } from "@/lib/auth";
import { select, update } from "@/lib/sb";
import { dateTime } from "@/lib/format";
import { Logo, LogoMark } from "@/components/brand/Logo";
import { useSettings } from "@/lib/settings";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

type NavItem = { to: string; label: string; icon: typeof LayoutDashboard; roles?: Role[] };

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Work",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/bookings", label: "Bookings", icon: ClipboardList, roles: [...TEAM.sales, ...TEAM.seeAllBookings] },
      { to: "/price-requests", label: "Price requests", icon: MessageSquareQuote, roles: [...TEAM.sales, ...TEAM.pricing, "auditor"] },
      { to: "/finance", label: "Finance review", icon: BadgeCheck, roles: [...TEAM.finance, "auditor"] },
      { to: "/reservations", label: "Reservations", icon: BedDouble, roles: [...TEAM.reservations, "auditor"] },
    ],
  },
  {
    group: "Records",
    items: [
      { to: "/pricing", label: "Hotel pricing", icon: Tags, roles: [...TEAM.pricing, "sales_manager", "auditor"] },
      { to: "/hotels", label: "Hotels", icon: Building2 },
      { to: "/clients", label: "Clients", icon: Users, roles: [...TEAM.sales, ...TEAM.finance, "auditor"] },
      { to: "/treasury", label: "Bank & treasury", icon: Landmark, roles: TEAM.treasury },
    ],
  },
  {
    group: "Finance",
    items: [
      { to: "/invoices", label: "Invoices", icon: FileSpreadsheet, roles: [...TEAM.accounting, "sales_manager"] },
      { to: "/supplier-invoices", label: "Hotel invoices", icon: Hotel, roles: [...TEAM.accounting, "reservation_manager"] },
      { to: "/expenses", label: "Expenses", icon: ReceiptText },
      { to: "/accounting", label: "Accounting", icon: BookOpenCheck, roles: TEAM.accounting },
      { to: "/reports", label: "Reports", icon: ChartColumn, roles: TEAM.accounting },
    ],
  },
  {
    group: "Admin",
    items: [
      { to: "/users", label: "Users & roles", icon: UserCog, roles: ["owner"] },
      { to: "/settings", label: "Company settings", icon: Settings, roles: ["owner"] },
    ],
  },
];

function NavLinks({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const { can } = useAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="space-y-6 px-3" aria-label="Main">
      {NAV.map((g) => {
        const items = g.items.filter((i) => !i.roles || can(...i.roles));
        if (!items.length) return null;
        return (
          <div key={g.group}>
            <div className="px-2 pb-1.5 text-[0.72rem] text-sidebar-foreground/50">{g.group}</div>
            <ul className="space-y-0.5">
              {items.map((i) => {
                const active = path === i.to || path.startsWith(`${i.to}/`);
                return (
                  <li key={i.to}>
                    <Link
                      to={i.to}
                      onClick={onNavigate}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[0.9rem] text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-white",
                        active && "bg-sidebar-accent text-white",
                      )}
                      aria-current={active ? "page" : undefined}
                    >
                      <i.icon className={cn("size-4", active ? "text-sidebar-primary" : "opacity-70")} />
                      {i.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

type Notification = { id: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string };

function Notifications() {
  const { session } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data = [] } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => select<Notification>("notifications", "select=*&order=created_at.desc&limit=40"),
    refetchInterval: 30000,
    enabled: !!session,
  });
  const unread = data.filter((n) => !n.read_at);

  async function markAll() {
    if (!unread.length) return;
    await update("notifications", "read_at=is.null", { read_at: new Date().toISOString() });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  }
  async function openOne(n: Notification) {
    if (!n.read_at) {
      await update("notifications", `id=eq.${n.id}`, { read_at: new Date().toISOString() });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    }
    setOpen(false);
    if (n.link) navigate({ to: n.link });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${unread.length} unread`}>
          <Bell className="size-5" />
          {unread.length > 0 && (
            <span className="tabular absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-bad px-1 text-[0.65rem] font-semibold leading-4 text-white">
              {unread.length > 9 ? "9+" : unread.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-semibold">Notifications</span>
          <button type="button" onClick={markAll} className="text-xs text-primary hover:underline disabled:opacity-40" disabled={!unread.length}>
            Mark all read
          </button>
        </div>
        <ul className="max-h-[26rem] overflow-y-auto">
          {data.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">You're all caught up.</li>}
          {data.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => openOne(n)}
                className={cn("block w-full border-b px-3 py-2.5 text-left last:border-0 hover:bg-muted/60", !n.read_at && "bg-primary/[0.05]")}
              >
                <div className="flex items-start gap-2">
                  {!n.read_at && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />}
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{n.title}</div>
                    {n.body && <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</div>}
                    <div className="mt-1 text-[0.7rem] text-muted-foreground">{dateTime(n.created_at)}</div>
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function UserBlock() {
  const { profile, roles, signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="border-t border-sidebar-border px-4 py-3">
      <div className="truncate text-sm font-medium text-white">{profile?.full_name || profile?.email}</div>
      <div className="truncate text-xs text-sidebar-foreground/60">{roles.map((r) => ROLE_LABELS[r]).join(", ") || "No role yet"}</div>
      <button
        type="button"
        onClick={async () => {
          await signOut();
          navigate({ to: "/login" });
        }}
        className="mt-2 flex items-center gap-1.5 text-xs text-sidebar-foreground/70 hover:text-white"
      >
        <LogOut className="size-3.5" /> Sign out
      </button>
    </div>
  );
}

/** The buying company's name and logo, with the product mark underneath. */
function CompanyBrand() {
  const { data: s } = useSettings();
  if (!s || (s.company_name === "Valley X" && !s.logo_url)) return <Logo tone="light" />;
  return (
    <div>
      <div className="flex items-center gap-3">
        {s.logo_url ? (
          <img src={s.logo_url} alt="" className="size-9 shrink-0 rounded-md bg-white object-contain p-0.5" />
        ) : (
          <LogoMark size={36} />
        )}
        <div className="min-w-0 truncate text-[1.05rem] font-semibold text-white">{s.company_name}</div>
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-[0.7rem] text-white/50">
        <LogoMark size={14} /> Powered by Valley X
      </div>
    </div>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="px-5 py-5">
        <CompanyBrand />
      </div>
      <div className="flex-1 overflow-y-auto pb-6">
        <NavLinks onNavigate={onNavigate} />
      </div>
      <UserBlock />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15.5rem_1fr]">
      <aside className="sticky top-0 hidden h-screen lg:block">
        <SidebarBody />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur lg:px-8">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[16rem] border-0 p-0">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SidebarBody onNavigate={() => setMobileOpen(false)} />
            </SheetContent>
          </Sheet>
          <div className="lg:hidden">
            <Logo size={28} subtitle={false} />
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Notifications />
          </div>
        </header>
        <main className="mx-auto max-w-[88rem] px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
