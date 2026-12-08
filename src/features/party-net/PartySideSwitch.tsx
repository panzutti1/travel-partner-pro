// «الكل · عميل · مورد» beside the name of a party that is a customer and a supplier (owner 2026-12-08: «جنب اسمه …
// تحسها بيلد إن في الشاشة … لما تختارها تنور زيادة … تبدأ بالكل، بعد كده عميل، بعد كده مورد»). A segmented control
// sunk into the header; each option is a link to that page of the same party. «الكل» needs what `/party` needs.
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useCanSeeNet } from "./PartyNetBar";

export type PartySide = "all" | "customer" | "supplier";

const PATH: Record<PartySide, string> = {
  all: "/party",
  customer: "/customer",
  supplier: "/suppliers",
};

export function PartySideSwitch({
  party,
  view,
  both,
}: {
  party: string;
  view: PartySide;
  /** the party is a customer and a supplier */
  both: boolean;
}) {
  const canAll = useCanSeeNet();
  if (!both) return null;
  const opts: [PartySide, string][] = [
    ...(canAll || view === "all" ? ([["all", "الكل"]] as [PartySide, string][]) : []),
    ["customer", "عميل"],
    ["supplier", "مورد"],
  ];
  return (
    <nav
      aria-label="اعرض الحساب"
      className="inline-flex items-center gap-0.5 rounded-full bg-muted p-0.5 shadow-[inset_0_1px_2px_rgb(0_0_0/0.12)] ring-1 ring-inset ring-border print:hidden"
    >
      {opts.map(([k, label]) => (
        <Link
          key={k}
          to={PATH[k] as never}
          search={{ id: party } as never}
          aria-current={view === k ? "page" : undefined}
          className={cn(
            "rounded-full px-3 py-1 text-xs font-medium transition-colors",
            view === k
              ? "bg-primary-solid text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:bg-card hover:text-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
