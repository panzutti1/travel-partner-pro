import { Link } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import type { ComponentType } from "react";

// Structural types (mirror NavItem / NavGroup in FoundationShell) so this file has no circular import.
type TabItem = {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  also?: readonly string[];
  stage?: string;
  section?: string;
};
type TabGroup = { key: string; label: string; items: readonly TabItem[] };

const isActive = (x: TabItem, path: string, tab?: string) =>
  x.stage
    ? path === "/booking-stages" && (tab ?? "awaiting") === x.stage
    : x.to === path || (x.also ?? []).includes(path);

/**
 * Pages of the current department as tabs above the page content — replaces the long
 * expandable sidebar. Items that open a `section` start a new pill; the pills filter the tabs.
 */
export function SectionTabs({
  groups,
  path,
  tab,
}: {
  groups: readonly TabGroup[];
  path: string;
  tab?: string;
}) {
  const { t } = useI18n();
  const group = groups.find((g) => g.items.some((x) => isActive(x, path, tab)));
  if (!group || group.items.length < 2) return null;

  // Split into segments by `section` markers (the first segment may have no title).
  const segments: { title: string; items: TabItem[] }[] = [];
  for (const x of group.items) {
    if (x.section || segments.length === 0) segments.push({ title: x.section ?? "", items: [] });
    segments[segments.length - 1]!.items.push(x);
  }
  const current = segments.find((s) => s.items.some((x) => isActive(x, path, tab))) ?? segments[0]!;
  const showPills = segments.length > 1;

  return (
    <div className="mb-5 space-y-2 print:hidden">
      {showPills && (
        <div className="vx-scroll flex gap-1.5 overflow-x-auto pb-1" role="tablist">
          {segments.map((s) => {
            const first = s.items[0]!;
            const on = s === current;
            return (
              <Link
                key={s.title || first.to}
                to={first.to}
                {...(first.stage ? { search: { tab: first.stage } } : {})}
                role="tab"
                aria-selected={on}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  on
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {t(s.title || group.label)}
              </Link>
            );
          })}
        </div>
      )}
      <nav
        aria-label={t(group.label)}
        className="vx-scroll flex gap-1 overflow-x-auto border-b"
      >
        {current.items.map((x) => {
          const on = isActive(x, path, tab);
          return (
            <Link
              key={x.to + x.label}
              to={x.to}
              {...(x.stage ? { search: { tab: x.stage } } : {})}
              aria-current={on ? "page" : undefined}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm transition-colors ${
                on
                  ? "border-primary font-semibold text-foreground"
                  : "border-transparent text-foreground/70 hover:text-foreground"
              }`}
            >
              <x.icon className="size-4 opacity-80" />
              {t(x.label)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
